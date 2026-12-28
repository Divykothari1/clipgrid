"""FastAPI router exposing ClipGrid slicing, rendering, and media streaming APIs.

Mounted routes (under /api/v1):
- POST   /api/v1/projects/{project_id}/slice
- GET    /api/v1/projects/{project_id}/clips
- POST   /api/v1/projects/{project_id}/clips/render
- GET    /api/v1/clips/{clip_id}/stream       (HTTP Range / 206 Partial Content)
- GET    /api/v1/clips/{clip_id}/download     (Content-Disposition: attachment)
- GET    /api/v1/clips/{clip_id}/thumbnail    (image/jpeg)
- DELETE /api/v1/clips/{clip_id}
"""

from __future__ import annotations

import re
import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from fastapi.responses import FileResponse, JSONResponse
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.events import publish_project_event
from app.core.llm import LLMNotConfiguredError, LLMProviderError
from app.core.storage import StorageProvider, get_storage_provider
from app.modules.auth.dependencies import bearer_scheme, get_current_user
from app.modules.auth.models import User
from app.modules.projects.models import ProjectStatus, StageName, StageStatus
from app.modules.projects.service import build_sse_snapshot, get_user_project, stage_map, utcnow
from app.workers.queue import (
    QueueUnavailableError,
    enqueue_clip_pipeline,
    enqueue_highlights_pipeline,
)
from app.workers.stages.captions_script import (
    CaptionScriptError,
    transcript_has_devanagari,
    transliterate_transcript_to_roman_hinglish,
)

from .models import ClipStatus
from .schemas import (
    CaptionsStatusResponse,
    ClipJobAcceptedResponse,
    ClipListResponse,
    HighlightsRequest,
    RenderClipsRequest,
    SliceProjectRequest,
    TransliterateCaptionsRequest,
)
from .service import build_clip_list_response, get_user_clip, list_project_clips

router = APIRouter(prefix="/api/v1", tags=["clips"])

_UNSAFE_FILENAME_RE = re.compile(r"[^A-Za-z0-9._-]+")


def _storage_dep() -> StorageProvider:
    return get_storage_provider()


def _resolve_media_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    token: str | None = Query(
        default=None,
        description="Optional Bearer token fallback for HTML5 <video>/<img> tags.",
    ),
    db: Session = Depends(get_db),
) -> User:
    """Authenticate media requests via Authorization header or ?token=<access_token>.

    TODO(phase-7): Replace query-param token fallback with short-lived signed
    media URLs or HttpOnly cookies for production cloud deployments.
    """
    effective = credentials
    if effective is None and token:
        effective = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
    return get_current_user(credentials=effective, db=db)


def _safe_download_filename(title: str, part_number: int) -> str:
    cleaned = _UNSAFE_FILENAME_RE.sub("_", title.strip()).strip("._")[:60]
    base = cleaned or f"clip_part_{part_number:03d}"
    return f"{base}_part_{part_number:03d}.mp4"


@router.post(
    "/projects/{project_id}/slice",
    response_model=ClipJobAcceptedResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def slice_project(
    project_id: uuid.UUID,
    payload: SliceProjectRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ClipJobAcceptedResponse:
    project = get_user_project(db, project_id, current_user.id, with_stages=True)
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found.",
        )

    transcribe_stage = stage_map(project).get(StageName.TRANSCRIBE.value)
    if transcribe_stage is None or transcribe_stage.status != StageStatus.COMPLETED.value:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="TRANSCRIBE stage must be completed before slicing clips.",
        )

    if project.status in (ProjectStatus.PROCESSING.value, ProjectStatus.SLICING.value, ProjectStatus.RENDERING.value):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Project is currently busy with an active worker job.",
        )

    options: dict[str, Any] = {
        "run_slice": True,
        "target_seconds": payload.target_seconds,
        "template_type": payload.template_type.value,
        "facecam_box": payload.facecam_box.model_dump() if payload.facecam_box else None,
        "gameplay_box": payload.gameplay_box.model_dump() if payload.gameplay_box else None,
        "blur_strength": payload.blur_strength,
        "show_part_badge": payload.show_part_badge,
        "show_captions": payload.show_captions,
        "caption_script": payload.caption_script,
        "render_batch_size": payload.render_batch_size,
        "render_all": payload.render_all,
        "skip_render": payload.skip_render,
        "apply_render_overrides": True,
    }

    project.template_type = payload.template_type.value
    project.status = ProjectStatus.SLICING.value
    project.current_stage = StageName.DETECT_OR_SLICE.value
    project.failed_stage = None
    project.error_message = None
    project.updated_at = utcnow()
    db.commit()
    db.refresh(project)

    try:
        job_id = await enqueue_clip_pipeline(str(project.id), options)
    except QueueUnavailableError as exc:
        project.status = ProjectStatus.FAILED.value
        project.failed_stage = StageName.DETECT_OR_SLICE.value
        project.error_message = str(exc)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    publish_project_event(str(project.id), build_sse_snapshot(project))
    return ClipJobAcceptedResponse(
        project_id=project.id,
        job_id=job_id,
        status=project.status,
        message=(
            "Slicing queued."
            if payload.skip_render
            else f"Slicing & rendering queued ({payload.template_type.value}, target {payload.target_seconds}s)."
        ),
    )


@router.get("/projects/{project_id}/clips", response_model=ClipListResponse)
def get_project_clips(
    project_id: uuid.UUID,
    db: Session = Depends(get_db),
    storage: StorageProvider = Depends(_storage_dep),
    current_user: User = Depends(get_current_user),
) -> ClipListResponse:
    project = get_user_project(db, project_id, current_user.id, with_stages=False)
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found.",
        )

    clips = list_project_clips(db, project_id, current_user.id)
    return build_clip_list_response(project_id, clips, storage)


@router.post(
    "/projects/{project_id}/clips/render",
    response_model=ClipJobAcceptedResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def render_project_clips(
    project_id: uuid.UUID,
    payload: RenderClipsRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ClipJobAcceptedResponse:
    project = get_user_project(db, project_id, current_user.id, with_stages=True)
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found.",
        )

    clips = list_project_clips(db, project_id, current_user.id)
    if not clips:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="No clips planned yet. Call POST /slice first.",
        )

    if project.status in (ProjectStatus.PROCESSING.value, ProjectStatus.SLICING.value, ProjectStatus.RENDERING.value):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Project is currently busy with an active worker job.",
        )

    has_overrides = any(
        val is not None
        for val in (
            payload.template_type,
            payload.facecam_box,
            payload.gameplay_box,
            payload.blur_strength,
            payload.show_part_badge,
            payload.show_captions,
        )
    )
    options: dict[str, Any] = {
        "run_slice": False,
        "clip_ids": [str(cid) for cid in payload.clip_ids] if payload.clip_ids else None,
        "render_batch_size": payload.batch_size,
        "render_all": payload.render_all,
        "force_rerender": payload.force_rerender,
        "apply_render_overrides": has_overrides,
    }
    if payload.template_type is not None:
        options["template_type"] = payload.template_type.value
    if payload.facecam_box is not None:
        options["facecam_box"] = payload.facecam_box.model_dump()
    if payload.gameplay_box is not None:
        options["gameplay_box"] = payload.gameplay_box.model_dump()
    if payload.blur_strength is not None:
        options["blur_strength"] = payload.blur_strength
    if payload.show_part_badge is not None:
        options["show_part_badge"] = payload.show_part_badge
    if payload.show_captions is not None:
        options["show_captions"] = payload.show_captions
    if payload.caption_script is not None:
        options["caption_script"] = payload.caption_script
        has_overrides = True
        options["apply_render_overrides"] = True

    project.status = ProjectStatus.RENDERING.value
    project.current_stage = StageName.RENDER_9x16.value
    project.failed_stage = None
    project.error_message = None
    project.updated_at = utcnow()
    db.commit()
    db.refresh(project)

    try:
        job_id = await enqueue_clip_pipeline(str(project.id), options)
    except QueueUnavailableError as exc:
        project.status = ProjectStatus.FAILED.value
        project.failed_stage = StageName.RENDER_9x16.value
        project.error_message = str(exc)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    publish_project_event(str(project.id), build_sse_snapshot(project))
    return ClipJobAcceptedResponse(
        project_id=project.id,
        job_id=job_id,
        status=project.status,
        message="Clip rendering batch queued.",
    )


@router.post(
    "/projects/{project_id}/highlights",
    response_model=ClipJobAcceptedResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def generate_project_highlights(
    project_id: uuid.UUID,
    payload: HighlightsRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ClipJobAcceptedResponse:
    project = get_user_project(db, project_id, current_user.id, with_stages=True)
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found.",
        )

    transcribe_stage = stage_map(project).get(StageName.TRANSCRIBE.value)
    if transcribe_stage is None or transcribe_stage.status != StageStatus.COMPLETED.value:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="TRANSCRIBE stage must be completed before generating AI highlights.",
        )

    if project.status in (
        ProjectStatus.PROCESSING.value,
        ProjectStatus.SLICING.value,
        ProjectStatus.RENDERING.value,
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Project is currently busy with an active worker job.",
        )

    options: dict[str, Any] = {
        "min_clip_seconds": payload.min_clip_seconds,
        "max_clip_seconds": payload.max_clip_seconds,
        "max_clips": payload.max_clips,
        "template_type": payload.template_type.value,
        "facecam_box": payload.facecam_box.model_dump() if payload.facecam_box else None,
        "gameplay_box": payload.gameplay_box.model_dump() if payload.gameplay_box else None,
        "blur_strength": payload.blur_strength,
        "show_part_badge": payload.show_part_badge,
        "show_captions": payload.show_captions,
        "caption_script": payload.caption_script,
        "render_batch_size": payload.render_batch_size,
        "render_all": payload.render_all,
        "skip_render": payload.skip_render,
        "use_llm": payload.use_llm,
        "allow_fallback": payload.allow_fallback,
        "replace_existing": payload.replace_existing,
    }

    project.clipping_mode = "ai_highlights"
    project.template_type = payload.template_type.value
    project.status = ProjectStatus.SLICING.value
    project.current_stage = StageName.DETECT_OR_SLICE.value
    project.failed_stage = None
    project.error_message = None
    project.updated_at = utcnow()
    db.commit()
    db.refresh(project)

    try:
        job_id = await enqueue_highlights_pipeline(str(project.id), options)
    except QueueUnavailableError as exc:
        project.status = ProjectStatus.FAILED.value
        project.failed_stage = StageName.DETECT_OR_SLICE.value
        project.error_message = str(exc)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    publish_project_event(str(project.id), build_sse_snapshot(project))
    return ClipJobAcceptedResponse(
        project_id=project.id,
        job_id=job_id,
        status=project.status,
        message="AI highlights analysis queued.",
    )


@router.get("/projects/{project_id}/highlights")
def get_project_highlights_plan(
    project_id: uuid.UUID,
    db: Session = Depends(get_db),
    storage: StorageProvider = Depends(_storage_dep),
    current_user: User = Depends(get_current_user),
) -> JSONResponse:
    project = get_user_project(db, project_id, current_user.id, with_stages=False)
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found.",
        )

    plan_key = f"projects/{project_id}/highlights_plan.json"
    if not storage.exists(plan_key):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="AI highlights plan has not been generated yet.",
        )
    return JSONResponse(content=storage.read_json(plan_key))


@router.post(
    "/projects/{project_id}/captions/transliterate",
    response_model=CaptionsStatusResponse,
)
async def transliterate_project_captions(
    project_id: uuid.UUID,
    payload: TransliterateCaptionsRequest | None = None,
    db: Session = Depends(get_db),
    storage: StorageProvider = Depends(_storage_dep),
    current_user: User = Depends(get_current_user),
) -> CaptionsStatusResponse:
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
        or not storage.exists(transcribe_stage.artifact_key)
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Transcript is not ready yet. Complete TRANSCRIBE first.",
        )

    original = storage.read_json(transcribe_stage.artifact_key)
    if not isinstance(original, dict):
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Stored transcript JSON is malformed.",
        )

    has_dev = transcript_has_devanagari(original)
    roman_key = project.roman_transcript_key or f"projects/{project_id}/transcript_roman_hinglish.json"
    force = bool(payload.force) if payload else False

    if not force and storage.exists(roman_key):
        roman_data = storage.read_json(roman_key)
    else:
        try:
            roman_data = await transliterate_transcript_to_roman_hinglish(original)
        except LLMNotConfiguredError as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=str(exc),
            ) from exc
        except (LLMProviderError, CaptionScriptError) as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=str(exc),
            ) from exc

        storage.save_json(roman_key, roman_data)
        project.roman_transcript_key = roman_key
        project.updated_at = utcnow()
        db.commit()

    orig_segs = original.get("segments") if isinstance(original.get("segments"), list) else []
    roman_segs = (
        roman_data.get("segments")
        if isinstance(roman_data, dict) and isinstance(roman_data.get("segments"), list)
        else []
    )
    return CaptionsStatusResponse(
        has_devanagari=has_dev,
        roman_hinglish_ready=True,
        original_segment_count=len(orig_segs),
        roman_segment_count=len(roman_segs),
        preview_segments=roman_segs[:10],
    )


@router.get(
    "/projects/{project_id}/captions",
    response_model=CaptionsStatusResponse,
)
def get_project_captions_status(
    project_id: uuid.UUID,
    db: Session = Depends(get_db),
    storage: StorageProvider = Depends(_storage_dep),
    current_user: User = Depends(get_current_user),
) -> CaptionsStatusResponse:
    project = get_user_project(db, project_id, current_user.id, with_stages=True)
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found.",
        )

    transcribe_stage = stage_map(project).get(StageName.TRANSCRIBE.value)
    orig_segs: list[Any] = []
    has_dev = False
    if (
        transcribe_stage
        and transcribe_stage.status == StageStatus.COMPLETED.value
        and transcribe_stage.artifact_key
        and storage.exists(transcribe_stage.artifact_key)
    ):
        original = storage.read_json(transcribe_stage.artifact_key)
        if isinstance(original, dict):
            has_dev = transcript_has_devanagari(original)
            raw_s = original.get("segments")
            if isinstance(raw_s, list):
                orig_segs = raw_s

    roman_key = project.roman_transcript_key or f"projects/{project_id}/transcript_roman_hinglish.json"
    roman_ready = storage.exists(roman_key)
    roman_segs: list[Any] = []
    if roman_ready:
        roman_data = storage.read_json(roman_key)
        if isinstance(roman_data, dict) and isinstance(roman_data.get("segments"), list):
            roman_segs = roman_data["segments"]

    preview = roman_segs[:10] if roman_ready else orig_segs[:10]
    return CaptionsStatusResponse(
        has_devanagari=has_dev,
        roman_hinglish_ready=roman_ready,
        original_segment_count=len(orig_segs),
        roman_segment_count=len(roman_segs),
        preview_segments=preview,
    )


@router.get("/clips/{clip_id}/stream")
def stream_clip(
    clip_id: uuid.UUID,
    db: Session = Depends(get_db),
    storage: StorageProvider = Depends(_storage_dep),
    current_user: User = Depends(_resolve_media_user),
) -> FileResponse:
    clip = get_user_clip(db, clip_id, current_user.id)
    if clip is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Clip not found.")
    if (
        clip.status != ClipStatus.RENDERED.value
        or not clip.output_artifact_key
        or not storage.exists(clip.output_artifact_key)
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Rendered video file is not available.",
        )

    return FileResponse(
        path=storage.get_local_path(clip.output_artifact_key),
        media_type="video/mp4",
        filename=f"part_{clip.part_number:03d}.mp4",
        content_disposition_type="inline",
    )


@router.get("/clips/{clip_id}/download")
def download_clip(
    clip_id: uuid.UUID,
    db: Session = Depends(get_db),
    storage: StorageProvider = Depends(_storage_dep),
    current_user: User = Depends(_resolve_media_user),
) -> FileResponse:
    clip = get_user_clip(db, clip_id, current_user.id)
    if clip is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Clip not found.")
    if (
        clip.status != ClipStatus.RENDERED.value
        or not clip.output_artifact_key
        or not storage.exists(clip.output_artifact_key)
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Rendered video file is not available.",
        )

    return FileResponse(
        path=storage.get_local_path(clip.output_artifact_key),
        media_type="video/mp4",
        filename=_safe_download_filename(clip.title, clip.part_number),
        content_disposition_type="attachment",
    )


@router.get("/clips/{clip_id}/thumbnail")
def get_clip_thumbnail(
    clip_id: uuid.UUID,
    db: Session = Depends(get_db),
    storage: StorageProvider = Depends(_storage_dep),
    current_user: User = Depends(_resolve_media_user),
) -> FileResponse:
    clip = get_user_clip(db, clip_id, current_user.id)
    if clip is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Clip not found.")
    if not clip.thumbnail_artifact_key or not storage.exists(clip.thumbnail_artifact_key):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Thumbnail is not available.",
        )

    return FileResponse(
        path=storage.get_local_path(clip.thumbnail_artifact_key),
        media_type="image/jpeg",
        filename=f"part_{clip.part_number:03d}.jpg",
        content_disposition_type="inline",
    )


@router.delete("/clips/{clip_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_clip(
    clip_id: uuid.UUID,
    db: Session = Depends(get_db),
    storage: StorageProvider = Depends(_storage_dep),
    current_user: User = Depends(get_current_user),
) -> Response:
    clip = get_user_clip(db, clip_id, current_user.id)
    if clip is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Clip not found.")

    mp4_key = clip.output_artifact_key
    thumb_key = clip.thumbnail_artifact_key

    db.delete(clip)
    db.commit()

    if mp4_key:
        storage.delete_prefix(mp4_key)
    if thumb_key:
        storage.delete_prefix(thumb_key)

    return Response(status_code=status.HTTP_204_NO_CONTENT)
