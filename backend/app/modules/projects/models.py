"""SQLAlchemy 2.0 ORM models for ClipGrid projects and checkpointed pipeline stages."""

from __future__ import annotations

import enum
import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import (
    JSON,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class SourceType(str, enum.Enum):
    UPLOAD = "upload"
    YOUTUBE = "youtube"


class ClippingMode(str, enum.Enum):
    AI_HIGHLIGHTS = "ai_highlights"
    SEQUENTIAL_SLICER = "sequential_slicer"


class TemplateType(str, enum.Enum):
    AUTO = "auto"
    GAMING_SPLIT = "gaming_split"
    CINEMA_CENTER = "cinema_center"


class ProjectStatus(str, enum.Enum):
    QUEUED = "queued"
    PROCESSING = "processing"
    FAILED = "failed"
    TRANSCRIBED = "transcribed"
    SLICING = "slicing"
    RENDERING = "rendering"
    PARTIALLY_RENDERED = "partially_rendered"
    READY = "ready"
    CANCELLED = "cancelled"


class StageName(str, enum.Enum):
    DOWNLOAD = "DOWNLOAD"
    EXTRACT_AUDIO = "EXTRACT_AUDIO"
    TRANSCRIBE = "TRANSCRIBE"
    DETECT_OR_SLICE = "DETECT_OR_SLICE"
    RENDER_9x16 = "RENDER_9x16"
    READY = "READY"


class StageStatus(str, enum.Enum):
    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"
    SKIPPED = "skipped"


ORDERED_STAGES: tuple[tuple[StageName, int], ...] = (
    (StageName.DOWNLOAD, 1),
    (StageName.EXTRACT_AUDIO, 2),
    (StageName.TRANSCRIBE, 3),
    (StageName.DETECT_OR_SLICE, 4),
    (StageName.RENDER_9x16, 5),
    (StageName.READY, 6),
)

PHASE2_STAGES: tuple[StageName, ...] = (
    StageName.DOWNLOAD,
    StageName.EXTRACT_AUDIO,
    StageName.TRANSCRIBE,
)

TERMINAL_PHASE2_STATUSES: frozenset[str] = frozenset(
    {
        ProjectStatus.TRANSCRIBED.value,
        ProjectStatus.FAILED.value,
        ProjectStatus.CANCELLED.value,
    }
)

TERMINAL_PHASE3_STATUSES: frozenset[str] = frozenset(
    {
        ProjectStatus.TRANSCRIBED.value,
        ProjectStatus.PARTIALLY_RENDERED.value,
        ProjectStatus.READY.value,
        ProjectStatus.FAILED.value,
        ProjectStatus.CANCELLED.value,
    }
)


def default_render_config() -> dict[str, Any]:
    """Default render_config JSON placeholder for upcoming Phase 3+ rendering."""
    return {
        "template_ratios": {
            "gaming_split": {"facecam": 0.30, "gameplay": 0.40, "captions": 0.30},
            "cinema_center": {"top_blur": 0.30, "frame_16_9": 0.40, "bottom_blur": 0.30},
        },
        "caption_language": "auto",
        "blur_strength": 24,
        "part_badge": True,
    }


class Project(Base):
    """A video clipping project owned by a ClipGrid user."""

    __tablename__ = "projects"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    source_type: Mapped[str] = mapped_column(String(32), nullable=False)
    source_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    original_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    source_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    duration_seconds: Mapped[float | None] = mapped_column(Float, nullable=True)

    clipping_mode: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default=ClippingMode.SEQUENTIAL_SLICER.value,
        server_default=ClippingMode.SEQUENTIAL_SLICER.value,
    )
    template_type: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default=TemplateType.AUTO.value,
        server_default=TemplateType.AUTO.value,
    )
    suggested_template: Mapped[str | None] = mapped_column(String(32), nullable=True)
    template_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    roman_transcript_key: Mapped[str | None] = mapped_column(String(512), nullable=True)
    render_config: Mapped[dict[str, Any]] = mapped_column(
        JSON,
        nullable=False,
        default=default_render_config,
    )

    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        index=True,
        default=ProjectStatus.QUEUED.value,
        server_default=ProjectStatus.QUEUED.value,
    )
    current_stage: Mapped[str | None] = mapped_column(String(64), nullable=True)
    progress_pct: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default="0",
    )
    failed_stage: Mapped[str | None] = mapped_column(String(64), nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=_utcnow,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=_utcnow,
        onupdate=_utcnow,
        server_default=func.now(),
    )

    stages: Mapped[list[ProjectStage]] = relationship(
        back_populates="project",
        cascade="all, delete-orphan",
        order_by="ProjectStage.stage_order",
    )


class ProjectStage(Base):
    """Checkpoint record for each pipeline stage of a project."""

    __tablename__ = "project_stages"
    __table_args__ = (
        UniqueConstraint("project_id", "stage_name", name="uq_project_stage_name"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("projects.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    stage_name: Mapped[str] = mapped_column(String(64), nullable=False)
    stage_order: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default=StageStatus.PENDING.value,
        server_default=StageStatus.PENDING.value,
    )
    attempt_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default="0",
    )
    artifact_key: Mapped[str | None] = mapped_column(String(512), nullable=True)
    duration_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    error_detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    project: Mapped[Project] = relationship(back_populates="stages")
