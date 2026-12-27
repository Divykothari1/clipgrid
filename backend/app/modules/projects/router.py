"""FastAPI router exposing /api/v1/projects endpoints."""

from __future__ import annotations

import asyncio
import json
import uuid
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
    status,
)
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import SessionLocal, get_db
from app.core.events import publish_project_event, subscribe_project_events
from app.core.storage import (
    PathTraversalError,
    StorageProvider,
    UploadTooLargeError,
    get_storage_provider,
)
from app.modules.auth.dependencies import bearer_scheme, get_current_user
from app.modules.auth.models import User
from app.workers.queue import QueueUnavailableError, enqueue_pipeline

from .models import (
    TERMINAL_PHASE3_STATUSES,
    ClippingMode,
    Project,
    ProjectStatus,
    SourceType,
    StageName,
    StageStatus,
    TemplateType,
)
from .schemas import (
    ProjectAcceptedResponse,
    ProjectDetailResponse,
    ProjectListResponse,
    RetryProjectRequest,
    YoutubeProjectCreate,
)
from .service import (
    build_project_detail,
    build_sse_snapshot,
    build_stage_rows,
    get_user_project,
    list_user_projects,
    merge_render_config,
    reset_stages_for_retry,
    resolve_retry_stage,
    stage_map,
    utcnow,
    validate_upstream_artifact,
)

router = APIRouter(prefix="/api/v1/projects", tags=["projects"])

ALLOWED_UPLOAD_EXTENSIONS = frozenset({".mp4", ".mov", ".mkv", ".webm"})


def _storage_dep() -> StorageProvider:
    return get_storage_provider()


def _format_sse(event_name: str, data: dict[str, Any]) -> str:
    return f"event: {event_name}\ndata: {json.dumps(data)}\n\n"


def _resolve_sse_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    token: str | None = Query(
        default=None,
        description="Optional Bearer token fallback for browser EventSource connections.",
    ),
    db: Session = Depends(get_db),
) -> User:
    """Authenticate SSE clients via Authorization header or ?token=<access_token>.

    Browser EventSource cannot attach custom Authorization headers, so we allow
    an explicit query-param fallback solely on this read-only event stream.
    """
    effective = credentials
    if effective is None and token:
        effective = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
    return get_current_user(credentials=effective, db=db)


async def _enqueue_or_mark_failed(
    db: Session,
    project: Project,
    start_stage: StageName,
) -> str:
    try:
        return await enqueue_pipeline(str(project.id), start_stage.value)
    except QueueUnavailableError as exc:
        project.status = ProjectStatus.FAILED.value
        project.failed_stage = start_stage.value
        project.error_message = str(exc)
        project.updated_at = utcnow()
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc


@router.post(
    "/upload",
    response_model=ProjectAcceptedResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def create_upload_project(
    file: UploadFile = File(...),
    title: str | None = Form(default=None),
    clipping_mode: ClippingMode = Form(default=ClippingMode.SEQUENTIAL_SLICER),
    template_type: TemplateType = Form(default=TemplateType.AUTO),
    db: Session = Depends(get_db),
    storage: StorageProvider = Depends(_storage_dep),
    current_user: User = Depends(get_current_user),
) -> ProjectAcceptedResponse:
    original_filename = Path(file.filename or "upload.mp4").name
    ext = Path(original_filename).suffix.lower()
    if ext not in ALLOWED_UPLOAD_EXTENSIONS:
        allowed = ", ".join(sorted(ALLOWED_UPLOAD_EXTENSIONS))
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported video format '{ext or 'unknown'}'. Allowed: {allowed}.",
        )

    settings = get_settings()
    max_bytes = settings.max_upload_mb * 1024 * 1024

    project_id = uuid.uuid4()
    artifact_key = f"projects/{project_id}/raw{ext}"

    try:
        bytes_written, sha256_hex = await asyncio.to_thread(
            storage.save_stream,
            artifact_key,
            file.file,
            max_bytes=max_bytes,
        )
    except UploadTooLargeError as exc:
        storage.delete_prefix(f"projects/{project_id}")
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=str(exc),
        ) from exc
    except PathTraversalError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    finally:
        await file.close()

    if bytes_written == 0:
        storage.delete_prefix(f"projects/{project_id}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file is empty.",
        )

    now = utcnow()
    project_title = (title or "").strip() or Path(original_filename).stem or "Untitled Project"

    project = Project(
        id=project_id,
        user_id=current_user.id,
        title=project_title[:255],
        source_type=SourceType.UPLOAD.value,
        original_filename=original_filename[:255],
        source_sha256=sha256_hex,
        clipping_mode=clipping_mode.value,
        template_type=template_type.value,
        render_config=merge_render_config(None),
        status=ProjectStatus.QUEUED.value,
        current_stage=StageName.EXTRACT_AUDIO.value,
        progress_pct=33,
    )
    project.stages = build_stage_rows(project_id)
    download_stage = stage_map(project)[StageName.DOWNLOAD.value]
    download_stage.status = StageStatus.COMPLETED.value
    download_stage.attempt_count = 1
    download_stage.artifact_key = artifact_key
    download_stage.duration_ms = 0
    download_stage.started_at = now
    download_stage.completed_at = now

    db.add(project)
    db.commit()
    db.refresh(project)

    job_id = await _enqueue_or_mark_failed(db, project, StageName.EXTRACT_AUDIO)
    db.refresh(project)
    publish_project_event(str(project.id), build_sse_snapshot(project))

    return ProjectAcceptedResponse(
        project=build_project_detail(project, storage),
        job_id=job_id,
        start_stage=StageName.EXTRACT_AUDIO.value,
        message="Video uploaded. Pipeline queued starting from EXTRACT_AUDIO.",
    )


@router.post(
    "/youtube",
    response_model=ProjectAcceptedResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def create_youtube_project(
    payload: YoutubeProjectCreate,
    db: Session = Depends(get_db),
    storage: StorageProvider = Depends(_storage_dep),
    current_user: User = Depends(get_current_user),
) -> ProjectAcceptedResponse:
    project_id = uuid.uuid4()
    project = Project(
        id=project_id,
        user_id=current_user.id,
        title=(payload.title or "YouTube Import")[:255],
        source_type=SourceType.YOUTUBE.value,
        source_url=payload.url,
        clipping_mode=payload.clipping_mode.value,
        template_type=payload.template_type.value,
        render_config=merge_render_config(payload.render_config),
        status=ProjectStatus.QUEUED.value,
        current_stage=StageName.DOWNLOAD.value,
        progress_pct=0,
    )
    project.stages = build_stage_rows(project_id)

    db.add(project)
    db.commit()
    db.refresh(project)

    job_id = await _enqueue_or_mark_failed(db, project, StageName.DOWNLOAD)
    db.refresh(project)
    publish_project_event(str(project.id), build_sse_snapshot(project))

    return ProjectAcceptedResponse(
        project=build_project_detail(project, storage),
        job_id=job_id,
        start_stage=StageName.DOWNLOAD.value,
        message="YouTube project created. Pipeline queued starting from DOWNLOAD.",
    )


@router.get("", response_model=ProjectListResponse)
def list_projects(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ProjectListResponse:
    items, total = list_user_projects(
        db,
        current_user.id,
        limit=limit,
        offset=offset,
    )
    return ProjectListResponse(
        items=items,
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/{project_id}", response_model=ProjectDetailResponse)
def get_project(
    project_id: uuid.UUID,
    db: Session = Depends(get_db),
    storage: StorageProvider = Depends(_storage_dep),
    current_user: User = Depends(get_current_user),
) -> ProjectDetailResponse:
    project = get_user_project(db, project_id, current_user.id, with_stages=True)
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found.",
        )
    return build_project_detail(project, storage)


@router.get("/{project_id}/transcript")
def get_project_transcript(
    project_id: uuid.UUID,
    db: Session = Depends(get_db),
    storage: StorageProvider = Depends(_storage_dep),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    project = get_user_project(db, project_id, current_user.id, with_stages=True)
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found.",
        )

    transcribe_stage = stage_map(project).get(StageName.TRANSCRIBE.value)
    if (
        transcribe_stage is None
        or transcribe_stage.status != StageStatus.COMPLETED.value
        or not transcribe_stage.artifact_key
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Transcript is not ready yet. Complete the TRANSCRIBE stage first.",
        )

    if not storage.exists(transcribe_stage.artifact_key):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Transcript artifact file is missing from storage.",
        )

    payload = storage.read_json(transcribe_stage.artifact_key)
    return JSONResponse(content=payload)


@router.post(
    "/{project_id}/retry",
    response_model=ProjectAcceptedResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def retry_project(
    project_id: uuid.UUID,
    payload: RetryProjectRequest | None = None,
    db: Session = Depends(get_db),
    storage: StorageProvider = Depends(_storage_dep),
    current_user: User = Depends(get_current_user),
) -> ProjectAcceptedResponse:
    project = get_user_project(db, project_id, current_user.id, with_stages=True)
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found.",
        )

    if project.status == ProjectStatus.PROCESSING.value:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Project is currently processing and cannot be retried right now.",
        )

    requested = payload.from_stage if payload else None
    try:
        from_stage = resolve_retry_stage(project, requested)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc

    try:
        validate_upstream_artifact(project, from_stage, storage)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc

    reset_stages_for_retry(project, from_stage)
    db.commit()
    db.refresh(project)

    job_id = await _enqueue_or_mark_failed(db, project, from_stage)
    db.refresh(project)
    publish_project_event(str(project.id), build_sse_snapshot(project))

    return ProjectAcceptedResponse(
        project=build_project_detail(project, storage),
        job_id=job_id,
        start_stage=from_stage.value,
        message=f"Pipeline re-queued from {from_stage.value}.",
    )


@router.get("/{project_id}/events")
async def stream_project_events(
    project_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(_resolve_sse_user),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    project = get_user_project(db, project_id, current_user.id, with_stages=True)
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found.",
        )

    initial_snapshot = build_sse_snapshot(project)
    user_id = current_user.id

    async def event_generator() -> AsyncIterator[str]:
        yield _format_sse("snapshot", initial_snapshot)
        if initial_snapshot["status"] in TERMINAL_PHASE3_STATUSES:
            return

        last_status = initial_snapshot["status"]
        received_pubsub = False

        async for event in subscribe_project_events(
            str(project_id), poll_timeout_seconds=2.0
        ):
            received_pubsub = True
            if await request.is_disconnected():
                return
            if event is None:
                yield ": heartbeat\n\n"
                with SessionLocal() as poll_db:
                    current = get_user_project(poll_db, project_id, user_id, with_stages=True)
                    if current is None:
                        return
                    if current.status in TERMINAL_PHASE3_STATUSES and current.status != last_status:
                        yield _format_sse("update", build_sse_snapshot(current))
                        return
                continue

            yield _format_sse("update", event)
            event_status = event.get("status")
            if isinstance(event_status, str):
                last_status = event_status
                if event_status in TERMINAL_PHASE3_STATUSES:
                    return

        # Graceful DB-polling fallback if Redis pub/sub is temporarily offline.
        if not received_pubsub:
            while not await request.is_disconnected():
                await asyncio.sleep(2.0)
                with SessionLocal() as poll_db:
                    current = get_user_project(poll_db, project_id, user_id, with_stages=True)
                    if current is None:
                        return
                    snap = build_sse_snapshot(current)
                yield _format_sse("update", snap)
                if snap["status"] in TERMINAL_PHASE3_STATUSES:
                    return

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(
    project_id: uuid.UUID,
    db: Session = Depends(get_db),
    storage: StorageProvider = Depends(_storage_dep),
    current_user: User = Depends(get_current_user),
) -> Response:
    project = get_user_project(db, project_id, current_user.id, with_stages=False)
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found.",
        )

    db.delete(project)
    db.commit()
    storage.delete_prefix(f"projects/{project_id}")
    return Response(status_code=status.HTTP_204_NO_CONTENT)
