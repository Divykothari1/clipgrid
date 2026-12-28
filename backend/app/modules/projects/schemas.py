"""Pydantic v2 request and response schemas for /api/v1/projects endpoints."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, Field, field_validator

from .models import ClippingMode, TemplateType

ALLOWED_RETRY_STAGES = Literal["DOWNLOAD", "EXTRACT_AUDIO", "TRANSCRIBE"]
VALID_YOUTUBE_HOSTS = frozenset(
    {
        "youtube.com",
        "www.youtube.com",
        "m.youtube.com",
        "music.youtube.com",
        "youtu.be",
        "www.youtu.be",
    }
)


def is_valid_youtube_url(raw_url: str) -> bool:
    try:
        parsed = urlparse(raw_url.strip())
    except ValueError:
        return False
    if parsed.scheme not in ("http", "https"):
        return False
    host = (parsed.hostname or "").lower()
    if host not in VALID_YOUTUBE_HOSTS:
        return False
    if host.endswith("youtu.be"):
        return bool(parsed.path.strip("/"))
    return bool(parsed.path.strip("/"))


class YoutubeProjectCreate(BaseModel):
    url: str = Field(min_length=10, max_length=2048)
    title: str | None = Field(default=None, max_length=255)
    clipping_mode: ClippingMode = ClippingMode.SEQUENTIAL_SLICER
    template_type: TemplateType = TemplateType.AUTO
    render_config: dict[str, Any] | None = None

    @field_validator("url")
    @classmethod
    def validate_youtube_url(cls, value: str) -> str:
        cleaned = value.strip()
        if not is_valid_youtube_url(cleaned):
            raise ValueError(
                "Please provide a valid YouTube URL (youtube.com or youtu.be)."
            )
        return cleaned

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class RetryProjectRequest(BaseModel):
    from_stage: ALLOWED_RETRY_STAGES | None = None


class ProjectStageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    stage_name: str
    stage_order: int
    status: str
    attempt_count: int
    artifact_key: str | None
    duration_ms: int | None
    error_detail: str | None
    started_at: datetime | None
    completed_at: datetime | None


class ArtifactPresence(BaseModel):
    raw_video: bool = False
    audio: bool = False
    transcript: bool = False


class TranscriptWord(BaseModel):
    start: float
    end: float
    word: str
    probability: float | None = None


class TranscriptSegment(BaseModel):
    start: float
    end: float
    text: str
    words: list[TranscriptWord] = Field(default_factory=list)


class TranscriptSummary(BaseModel):
    language: str | None = None
    duration: float | None = None
    segment_count: int = 0
    preview_segments: list[TranscriptSegment] = Field(default_factory=list)


class ProjectResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    title: str
    source_type: str
    source_url: str | None
    original_filename: str | None
    source_sha256: str | None
    duration_seconds: float | None
    clipping_mode: str
    template_type: str
    suggested_template: str | None = None
    template_reason: str | None = None
    roman_transcript_key: str | None = None
    render_config: dict[str, Any]
    status: str
    current_stage: str | None
    progress_pct: int
    failed_stage: str | None
    error_message: str | None
    created_at: datetime
    updated_at: datetime


class ProjectDetailResponse(ProjectResponse):
    stages: list[ProjectStageResponse] = Field(default_factory=list)
    artifacts: ArtifactPresence = Field(default_factory=ArtifactPresence)
    transcript_summary: TranscriptSummary | None = None


class ProjectListResponse(BaseModel):
    items: list[ProjectResponse]
    total: int
    limit: int
    offset: int


class ProjectAcceptedResponse(BaseModel):
    project: ProjectDetailResponse
    job_id: str | None = None
    start_stage: str
    message: str
