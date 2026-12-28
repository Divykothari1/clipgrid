"""Domain service helpers for ClipGrid projects and checkpointed stages."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.core.storage import StorageProvider

from .models import (
    ORDERED_STAGES,
    PHASE2_STAGES,
    Project,
    ProjectStage,
    ProjectStatus,
    StageName,
    StageStatus,
    default_render_config,
)
from .schemas import (
    ArtifactPresence,
    ProjectDetailResponse,
    ProjectStageResponse,
    TranscriptSegment,
    TranscriptSummary,
)

UPSTREAM_REQUIREMENTS: dict[StageName, StageName | None] = {
    StageName.DOWNLOAD: None,
    StageName.EXTRACT_AUDIO: StageName.DOWNLOAD,
    StageName.TRANSCRIBE: StageName.EXTRACT_AUDIO,
}


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def build_stage_rows(project_id: uuid.UUID) -> list[ProjectStage]:
    return [
        ProjectStage(
            project_id=project_id,
            stage_name=stage.value,
            stage_order=order,
            status=StageStatus.PENDING.value,
            attempt_count=0,
        )
        for stage, order in ORDERED_STAGES
    ]


def merge_render_config(custom: dict[str, Any] | None) -> dict[str, Any]:
    base = default_render_config()
    if custom:
        base.update(custom)
    return base


def get_user_project(
    db: Session,
    project_id: uuid.UUID,
    user_id: uuid.UUID,
    *,
    with_stages: bool = True,
) -> Project | None:
    stmt = select(Project).where(
        Project.id == project_id,
        Project.user_id == user_id,
    )
    if with_stages:
        stmt = stmt.options(selectinload(Project.stages))
    return db.execute(stmt).scalar_one_or_none()


def list_user_projects(
    db: Session,
    user_id: uuid.UUID,
    *,
    limit: int = 20,
    offset: int = 0,
) -> tuple[list[Project], int]:
    total = (
        db.execute(
            select(func.count()).select_from(Project).where(Project.user_id == user_id)
        ).scalar_one()
    )
    rows = (
        db.execute(
            select(Project)
            .where(Project.user_id == user_id)
            .order_by(Project.created_at.desc())
            .limit(limit)
            .offset(offset)
        )
        .scalars()
        .all()
    )
    return list(rows), int(total)


def stage_map(project: Project) -> dict[str, ProjectStage]:
    return {stage.stage_name: stage for stage in project.stages}


def compute_artifact_presence(
    project: Project,
    storage: StorageProvider,
) -> ArtifactPresence:
    stages = stage_map(project)

    def _has(name: StageName) -> bool:
        st = stages.get(name.value)
        return bool(st and st.artifact_key and storage.exists(st.artifact_key))

    return ArtifactPresence(
        raw_video=_has(StageName.DOWNLOAD),
        audio=_has(StageName.EXTRACT_AUDIO),
        transcript=_has(StageName.TRANSCRIBE),
    )


def build_transcript_summary(
    project: Project,
    storage: StorageProvider,
) -> TranscriptSummary | None:
    transcribe_stage = stage_map(project).get(StageName.TRANSCRIBE.value)
    if (
        transcribe_stage is None
        or transcribe_stage.status != StageStatus.COMPLETED.value
        or not transcribe_stage.artifact_key
        or not storage.exists(transcribe_stage.artifact_key)
    ):
        return None

    try:
        raw = storage.read_json(transcribe_stage.artifact_key)
    except Exception:
        return None

    if not isinstance(raw, dict):
        return None

    segments_raw = raw.get("segments")
    if not isinstance(segments_raw, list):
        segments_raw = []

    preview: list[TranscriptSegment] = []
    for seg in segments_raw[:10]:
        if isinstance(seg, dict):
            try:
                preview.append(TranscriptSegment.model_validate(seg))
            except Exception:
                continue

    duration = raw.get("duration")
    return TranscriptSummary(
        language=raw.get("language") if isinstance(raw.get("language"), str) else None,
        duration=float(duration) if isinstance(duration, (int, float)) else None,
        segment_count=len(segments_raw),
        preview_segments=preview,
    )


def build_project_detail(
    project: Project,
    storage: StorageProvider,
) -> ProjectDetailResponse:
    ordered_stages = sorted(project.stages, key=lambda s: s.stage_order)
    return ProjectDetailResponse(
        id=project.id,
        user_id=project.user_id,
        title=project.title,
        source_type=project.source_type,
        source_url=project.source_url,
        original_filename=project.original_filename,
        source_sha256=project.source_sha256,
        duration_seconds=project.duration_seconds,
        clipping_mode=project.clipping_mode,
        template_type=project.template_type,
        suggested_template=project.suggested_template,
        template_reason=project.template_reason,
        roman_transcript_key=project.roman_transcript_key,
        render_config=project.render_config,
        status=project.status,
        current_stage=project.current_stage,
        progress_pct=project.progress_pct,
        failed_stage=project.failed_stage,
        error_message=project.error_message,
        created_at=project.created_at,
        updated_at=project.updated_at,
        stages=[ProjectStageResponse.model_validate(s) for s in ordered_stages],
        artifacts=compute_artifact_presence(project, storage),
        transcript_summary=build_transcript_summary(project, storage),
    )


def build_sse_snapshot(project: Project) -> dict[str, Any]:
    ordered_stages = sorted(project.stages, key=lambda s: s.stage_order)
    return {
        "project_id": str(project.id),
        "status": project.status,
        "current_stage": project.current_stage,
        "progress_pct": project.progress_pct,
        "failed_stage": project.failed_stage,
        "error_message": project.error_message,
        "duration_seconds": project.duration_seconds,
        "stages": [
            {
                "stage_name": s.stage_name,
                "stage_order": s.stage_order,
                "status": s.status,
                "attempt_count": s.attempt_count,
                "artifact_key": s.artifact_key,
                "duration_ms": s.duration_ms,
                "error_detail": s.error_detail,
            }
            for s in ordered_stages
        ],
        "timestamp": utcnow().isoformat(),
    }


def resolve_retry_stage(
    project: Project,
    requested_stage: str | None,
) -> StageName:
    """Determine which stage to resume from on retry."""
    if requested_stage:
        return StageName(requested_stage)
    if project.failed_stage in {s.value for s in PHASE2_STAGES}:
        return StageName(project.failed_stage)
    for stage in sorted(project.stages, key=lambda s: s.stage_order):
        if stage.stage_name in {s.value for s in PHASE2_STAGES}:
            if stage.status == StageStatus.FAILED.value:
                return StageName(stage.stage_name)
    raise ValueError("No failed Phase 2 stage found to retry. Specify from_stage explicitly.")


def validate_upstream_artifact(
    project: Project,
    target_stage: StageName,
    storage: StorageProvider,
) -> None:
    """Ensure the required upstream checkpoint artifact exists in storage."""
    required = UPSTREAM_REQUIREMENTS.get(target_stage)
    if required is None:
        return
    upstream = stage_map(project).get(required.value)
    if (
        upstream is None
        or not upstream.artifact_key
        or not storage.exists(upstream.artifact_key)
    ):
        raise FileNotFoundError(
            f"Cannot resume from {target_stage.value}: required upstream artifact "
            f"from {required.value} is missing. Retry from {required.value} instead."
        )


def reset_stages_for_retry(project: Project, from_stage: StageName) -> None:
    """Reset target and downstream Phase 2 stages to pending, keeping earlier checkpoints."""
    target_order = next(order for stage, order in ORDERED_STAGES if stage == from_stage)
    phase2_names = {s.value for s in PHASE2_STAGES}

    for stage in project.stages:
        if stage.stage_name in phase2_names and stage.stage_order >= target_order:
            stage.status = StageStatus.PENDING.value
            stage.error_detail = None
            stage.started_at = None
            stage.completed_at = None
            stage.duration_ms = None
            # Clear artifact_key only for the stage(s) being re-run; keep upstream intact.
            stage.artifact_key = None

    project.status = ProjectStatus.QUEUED.value
    project.current_stage = from_stage.value
    project.failed_stage = None
    project.error_message = None
    # Preserve rough progress representing completed upstream stages.
    completed_orders = [
        s.stage_order
        for s in project.stages
        if s.stage_name in phase2_names and s.status == StageStatus.COMPLETED.value
    ]
    project.progress_pct = int((len(completed_orders) / len(PHASE2_STAGES)) * 100)
    project.updated_at = utcnow()
