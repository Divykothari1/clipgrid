"""SQLAlchemy 2.0 ORM model for planned and rendered 9:16 ClipGrid clips."""

from __future__ import annotations

import enum
import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import (
    JSON,
    BigInteger,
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
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class ClipStatus(str, enum.Enum):
    PLANNED = "planned"
    QUEUED = "queued"
    RENDERING = "rendering"
    RENDERED = "rendered"
    FAILED = "failed"


class Clip(Base):
    """A single sequential or AI-selected vertical clip belonging to a project."""

    __tablename__ = "clips"
    __table_args__ = (
        UniqueConstraint("project_id", "part_number", name="uq_clip_project_part"),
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
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )

    part_number: Mapped[int] = mapped_column(Integer, nullable=False)
    total_parts: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)

    start_seconds: Mapped[float] = mapped_column(Float, nullable=False)
    end_seconds: Mapped[float] = mapped_column(Float, nullable=False)
    duration_seconds: Mapped[float] = mapped_column(Float, nullable=False)

    source_mode: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="sequential_slicer",
        server_default="sequential_slicer",
    )
    template_type: Mapped[str] = mapped_column(String(32), nullable=False)
    render_config: Mapped[dict[str, Any]] = mapped_column(
        JSON,
        nullable=False,
        default=dict,
    )

    transcript_excerpt: Mapped[str | None] = mapped_column(Text, nullable=True)
    highlight_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    hook_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    highlight_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    analysis_mode: Mapped[str | None] = mapped_column(String(64), nullable=True)
    caption_script: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="original",
        server_default="original",
    )

    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        index=True,
        default=ClipStatus.PLANNED.value,
        server_default=ClipStatus.PLANNED.value,
    )
    output_artifact_key: Mapped[str | None] = mapped_column(String(512), nullable=True)
    thumbnail_artifact_key: Mapped[str | None] = mapped_column(String(512), nullable=True)
    file_size_bytes: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    encoder_used: Mapped[str | None] = mapped_column(String(64), nullable=True)
    render_duration_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    attempt_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default="0",
    )
    error_detail: Mapped[str | None] = mapped_column(Text, nullable=True)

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
