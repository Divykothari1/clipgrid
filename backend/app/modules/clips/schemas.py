"""Pydantic v2 schemas for clips, AI highlights, and Roman Hinglish captions APIs."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.modules.projects.models import TemplateType
from app.modules.projects.schemas import TranscriptSegment

CaptionScriptType = Literal["original", "roman_hinglish"]


class NormalizedBox(BaseModel):
    x: float = Field(ge=0.0, le=0.95)
    y: float = Field(ge=0.0, le=0.95)
    w: float = Field(gt=0.05, le=1.0)
    h: float = Field(gt=0.05, le=1.0)


class SliceProjectRequest(BaseModel):
    target_seconds: int = Field(default=45, ge=15, le=180)
    template_type: TemplateType = TemplateType.AUTO
    facecam_box: NormalizedBox | None = None
    gameplay_box: NormalizedBox | None = None
    blur_strength: int = Field(default=24, ge=4, le=40)
    show_part_badge: bool = True
    show_captions: bool = True
    caption_script: CaptionScriptType = "original"
    render_batch_size: int = Field(default=3, ge=1, le=50)
    render_all: bool = False
    skip_render: bool = False


class RenderClipsRequest(BaseModel):
    clip_ids: list[uuid.UUID] | None = None
    batch_size: int | None = Field(default=None, ge=1, le=50)
    render_all: bool = False
    force_rerender: bool = False
    template_type: TemplateType | None = None
    facecam_box: NormalizedBox | None = None
    gameplay_box: NormalizedBox | None = None
    blur_strength: int | None = Field(default=None, ge=4, le=40)
    show_part_badge: bool | None = None
    show_captions: bool | None = None
    caption_script: CaptionScriptType | None = None


class HighlightsRequest(BaseModel):
    min_clip_seconds: int | None = Field(default=None, ge=10, le=180)
    max_clip_seconds: int | None = Field(default=None, ge=15, le=180)
    max_clips: int | None = Field(default=None, ge=1, le=30)
    template_type: TemplateType = TemplateType.AUTO
    facecam_box: NormalizedBox | None = None
    gameplay_box: NormalizedBox | None = None
    blur_strength: int = Field(default=24, ge=4, le=40)
    show_part_badge: bool = True
    show_captions: bool = True
    caption_script: CaptionScriptType = "original"
    render_batch_size: int = Field(default=3, ge=1, le=50)
    render_all: bool = False
    skip_render: bool = False
    use_llm: bool = True
    allow_fallback: bool = True
    replace_existing: bool = True


class TransliterateCaptionsRequest(BaseModel):
    force: bool = False


class CaptionsStatusResponse(BaseModel):
    has_devanagari: bool
    roman_hinglish_ready: bool
    original_segment_count: int
    roman_segment_count: int
    preview_segments: list[TranscriptSegment] = Field(default_factory=list)


class ClipResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    user_id: uuid.UUID
    part_number: int
    total_parts: int
    title: str
    start_seconds: float
    end_seconds: float
    duration_seconds: float
    source_mode: str
    template_type: str
    render_config: dict[str, Any]
    transcript_excerpt: str | None
    highlight_score: float | None
    hook_text: str | None = None
    highlight_reason: str | None = None
    analysis_mode: str | None = None
    caption_script: str = "original"
    template_reason: str | None = None
    status: str
    output_artifact_key: str | None
    thumbnail_artifact_key: str | None
    file_size_bytes: int | None
    encoder_used: str | None
    render_duration_ms: int | None
    attempt_count: int
    error_detail: str | None
    can_stream: bool = False
    can_download: bool = False
    has_thumbnail: bool = False
    created_at: datetime
    updated_at: datetime


class ClipListResponse(BaseModel):
    project_id: uuid.UUID
    items: list[ClipResponse]
    total: int
    rendered_count: int
    planned_count: int
    failed_count: int


class ClipJobAcceptedResponse(BaseModel):
    project_id: uuid.UUID
    job_id: str | None = None
    status: str
    message: str
