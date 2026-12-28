"""Domain helpers for listing, serializing, and isolating ClipGrid clips."""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.storage import StorageProvider

from .models import Clip, ClipStatus
from .schemas import ClipListResponse, ClipResponse


def get_user_clip(
    db: Session,
    clip_id: uuid.UUID,
    user_id: uuid.UUID,
) -> Clip | None:
    return db.execute(
        select(Clip).where(Clip.id == clip_id, Clip.user_id == user_id)
    ).scalar_one_or_none()


def list_project_clips(
    db: Session,
    project_id: uuid.UUID,
    user_id: uuid.UUID,
) -> list[Clip]:
    return list(
        db.execute(
            select(Clip)
            .where(Clip.project_id == project_id, Clip.user_id == user_id)
            .order_by(Clip.part_number.asc())
        )
        .scalars()
        .all()
    )


def serialize_clip(clip: Clip, storage: StorageProvider) -> ClipResponse:
    has_mp4 = bool(
        clip.status == ClipStatus.RENDERED.value
        and clip.output_artifact_key
        and storage.exists(clip.output_artifact_key)
    )
    has_thumb = bool(
        clip.thumbnail_artifact_key and storage.exists(clip.thumbnail_artifact_key)
    )
    return ClipResponse(
        id=clip.id,
        project_id=clip.project_id,
        user_id=clip.user_id,
        part_number=clip.part_number,
        total_parts=clip.total_parts,
        title=clip.title,
        start_seconds=clip.start_seconds,
        end_seconds=clip.end_seconds,
        duration_seconds=clip.duration_seconds,
        source_mode=clip.source_mode,
        template_type=clip.template_type,
        render_config=clip.render_config,
        transcript_excerpt=clip.transcript_excerpt,
        highlight_score=clip.highlight_score,
        hook_text=clip.hook_text,
        highlight_reason=clip.highlight_reason,
        analysis_mode=clip.analysis_mode,
        caption_script=clip.caption_script or "original",
        template_reason=(
            str(clip.render_config.get("template_reason"))
            if isinstance(clip.render_config, dict) and clip.render_config.get("template_reason")
            else None
        ),
        status=clip.status,
        output_artifact_key=clip.output_artifact_key,
        thumbnail_artifact_key=clip.thumbnail_artifact_key,
        file_size_bytes=clip.file_size_bytes,
        encoder_used=clip.encoder_used,
        render_duration_ms=clip.render_duration_ms,
        attempt_count=clip.attempt_count,
        error_detail=clip.error_detail,
        can_stream=has_mp4,
        can_download=has_mp4,
        has_thumbnail=has_thumb,
        created_at=clip.created_at,
        updated_at=clip.updated_at,
    )


def build_clip_list_response(
    project_id: uuid.UUID,
    clips: list[Clip],
    storage: StorageProvider,
) -> ClipListResponse:
    items = [serialize_clip(c, storage) for c in clips]
    rendered_count = sum(1 for c in clips if c.status == ClipStatus.RENDERED.value)
    planned_count = sum(1 for c in clips if c.status == ClipStatus.PLANNED.value)
    failed_count = sum(1 for c in clips if c.status == ClipStatus.FAILED.value)
    return ClipListResponse(
        project_id=project_id,
        items=items,
        total=len(items),
        rendered_count=rendered_count,
        planned_count=planned_count,
        failed_count=failed_count,
    )
