"""Checkpointed Phase 2 pipeline runner (DOWNLOAD -> EXTRACT_AUDIO -> TRANSCRIBE)."""

from __future__ import annotations

import asyncio
import logging
import time
import uuid
from collections.abc import Callable
from typing import Any

from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.events import publish_project_event
from app.core.storage import StorageProvider, get_storage_provider
from app.modules.projects.models import (
    PHASE2_STAGES,
    Project,
    ProjectStage,
    ProjectStatus,
    SourceType,
    StageName,
    StageStatus,
)
from app.modules.projects.service import (
    build_sse_snapshot,
    stage_map,
    utcnow,
)

from .stages.audio import extract_audio_wav
from .stages.ingest import download_youtube_video, probe_duration_seconds
from .stages.transcribe import transcribe_audio_file

logger = logging.getLogger(__name__)

StageRunner = Callable[[Project, dict[str, ProjectStage], StorageProvider], str]

STAGE_PROGRESS_PCT: dict[StageName, int] = {
    StageName.DOWNLOAD: 33,
    StageName.EXTRACT_AUDIO: 66,
    StageName.TRANSCRIBE: 100,
}


def _default_download_stage(
    project: Project,
    stages: dict[str, ProjectStage],
    storage: StorageProvider,
) -> str:
    artifact_key = stages[StageName.DOWNLOAD.value].artifact_key or f"projects/{project.id}/raw.mp4"
    dest_path = storage.get_local_path(artifact_key)

    if project.source_type == SourceType.UPLOAD.value:
        if not storage.exists(artifact_key):
            raise FileNotFoundError(f"Uploaded source video is missing: {artifact_key}")
        duration = probe_duration_seconds(dest_path)
        if duration is not None:
            project.duration_seconds = duration
        return artifact_key

    if not project.source_url:
        raise ValueError("YouTube project is missing source_url.")

    settings = get_settings()
    _, yt_title, yt_duration = download_youtube_video(
        project.source_url,
        dest_path,
        cookies_file=settings.ytdlp_cookies_file or None,
    )
    if yt_title and (not project.title or project.title == "YouTube Import"):
        project.title = yt_title[:255]
    if yt_duration is not None:
        project.duration_seconds = yt_duration
    return artifact_key


def _default_audio_stage(
    project: Project,
    stages: dict[str, ProjectStage],
    storage: StorageProvider,
) -> str:
    raw_key = stages[StageName.DOWNLOAD.value].artifact_key
    if not raw_key or not storage.exists(raw_key):
        raise FileNotFoundError("Cannot extract audio: source video checkpoint is missing.")

    raw_path = storage.get_local_path(raw_key)
    if project.duration_seconds is None:
        probed = probe_duration_seconds(raw_path)
        if probed is not None:
            project.duration_seconds = probed

    audio_key = f"projects/{project.id}/audio.wav"
    audio_path = storage.get_local_path(audio_key)
    extract_audio_wav(raw_path, audio_path)
    return audio_key


def _default_transcribe_stage(
    project: Project,
    stages: dict[str, ProjectStage],
    storage: StorageProvider,
) -> str:
    audio_key = stages[StageName.EXTRACT_AUDIO.value].artifact_key
    if not audio_key or not storage.exists(audio_key):
        raise FileNotFoundError("Cannot transcribe: extracted audio checkpoint is missing.")

    settings = get_settings()
    audio_path = storage.get_local_path(audio_key)
    caption_lang = None
    if isinstance(project.render_config, dict):
        raw_lang = project.render_config.get("caption_language")
        if isinstance(raw_lang, str) and raw_lang.strip() and raw_lang.strip() != "auto":
            caption_lang = raw_lang.strip()

    transcript = transcribe_audio_file(
        audio_path,
        model_size=settings.whisper_model_size,
        device=settings.whisper_device,
        compute_type=settings.whisper_compute_type,
        language=caption_lang,
    )
    if project.duration_seconds is None and transcript.get("duration") is not None:
        project.duration_seconds = float(transcript["duration"])

    transcript_key = f"projects/{project.id}/transcript.json"
    storage.save_json(transcript_key, transcript)
    return transcript_key


DEFAULT_STAGE_RUNNERS: dict[StageName, StageRunner] = {
    StageName.DOWNLOAD: _default_download_stage,
    StageName.EXTRACT_AUDIO: _default_audio_stage,
    StageName.TRANSCRIBE: _default_transcribe_stage,
}


def run_phase2_pipeline_sync(
    project_id: str | uuid.UUID,
    start_stage: str | None = None,
    *,
    session_factory: sessionmaker[Session] = SessionLocal,
    storage: StorageProvider | None = None,
    stage_runners: dict[StageName, StageRunner] | None = None,
    publish_fn: Callable[[str, dict[str, Any]], bool] = publish_project_event,
) -> str:
    """Execute Phase 2 stages with strict checkpoint skipping and failure isolation.

    Returns the final project status string (``transcribed`` or ``failed``).
    """
    pid = uuid.UUID(str(project_id))
    store = storage if storage is not None else get_storage_provider()
    runners = stage_runners if stage_runners is not None else DEFAULT_STAGE_RUNNERS

    with session_factory() as db:
        project = db.get(Project, pid)
        if project is None:
            logger.warning("Pipeline skipped: project %s not found.", pid)
            return "missing"

        if project.status == ProjectStatus.CANCELLED.value:
            return project.status

        stages = stage_map(project)
        start_idx = 0
        if start_stage:
            for idx, candidate in enumerate(PHASE2_STAGES):
                if candidate.value == start_stage:
                    start_idx = idx
                    break

        for stage_enum in PHASE2_STAGES[start_idx:]:
            stage = stages.get(stage_enum.value)
            if stage is None:
                continue

            # Checkpointing: reuse already-completed stages whose artifact exists.
            if (
                stage.status == StageStatus.COMPLETED.value
                and stage.artifact_key
                and store.exists(stage.artifact_key)
            ):
                logger.info(
                    "Checkpoint hit for project=%s stage=%s (reusing %s)",
                    pid,
                    stage_enum.value,
                    stage.artifact_key,
                )
                continue

            # Mark stage running
            stage.attempt_count += 1
            stage.status = StageStatus.RUNNING.value
            stage.started_at = utcnow()
            stage.completed_at = None
            stage.error_detail = None

            project.status = ProjectStatus.PROCESSING.value
            project.current_stage = stage_enum.value
            project.failed_stage = None
            project.error_message = None
            project.updated_at = utcnow()
            db.commit()
            db.refresh(project)
            publish_fn(str(pid), build_sse_snapshot(project))

            t0 = time.perf_counter()
            try:
                runner = runners[stage_enum]
                artifact_key = runner(project, stages, store)
                elapsed_ms = int(round((time.perf_counter() - t0) * 1000))

                stage.status = StageStatus.COMPLETED.value
                stage.artifact_key = artifact_key
                stage.duration_ms = elapsed_ms
                stage.completed_at = utcnow()
                stage.error_detail = None

                project.progress_pct = STAGE_PROGRESS_PCT[stage_enum]
                project.updated_at = utcnow()
                db.commit()
                db.refresh(project)
                publish_fn(str(pid), build_sse_snapshot(project))
            except Exception as exc:
                elapsed_ms = int(round((time.perf_counter() - t0) * 1000))
                err_text = str(exc).strip() or exc.__class__.__name__
                logger.exception(
                    "Pipeline failed for project=%s stage=%s: %s",
                    pid,
                    stage_enum.value,
                    err_text,
                )
                stage.status = StageStatus.FAILED.value
                stage.duration_ms = elapsed_ms
                stage.completed_at = utcnow()
                stage.error_detail = err_text

                project.status = ProjectStatus.FAILED.value
                project.current_stage = stage_enum.value
                project.failed_stage = stage_enum.value
                project.error_message = err_text
                project.updated_at = utcnow()
                db.commit()
                db.refresh(project)
                publish_fn(str(pid), build_sse_snapshot(project))
                return ProjectStatus.FAILED.value

        # Phase 2 complete: leave DETECT_OR_SLICE, RENDER_9x16, READY pending for Phase 3+.
        project.status = ProjectStatus.TRANSCRIBED.value
        project.current_stage = None
        project.failed_stage = None
        project.error_message = None
        project.progress_pct = 100
        project.updated_at = utcnow()
        db.commit()
        db.refresh(project)
        publish_fn(str(pid), build_sse_snapshot(project))
        return ProjectStatus.TRANSCRIBED.value


async def run_phase2_pipeline(
    project_id: str,
    start_stage: str | None = None,
) -> str:
    """Async wrapper running the blocking pipeline inside a worker thread."""
    return await asyncio.to_thread(run_phase2_pipeline_sync, project_id, start_stage)
