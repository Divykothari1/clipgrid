"""Checkpointed pipeline runners: Phase 2 (01-03) and Phase 3 (04-06)."""

from __future__ import annotations

import asyncio
import logging
import time
import uuid
from collections.abc import Callable
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.events import publish_project_event
from app.core.storage import StorageProvider, get_storage_provider
from app.modules.clips.models import Clip, ClipStatus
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
from .stages.renderer import DEFAULT_FACECAM_BOX, render_clip_9x16, resolve_template_type
from .stages.slicer import plan_sequential_slices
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
    """Execute Phase 2 stages (01-03) with checkpoint skipping and failure isolation."""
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
    """Async wrapper running the blocking Phase 2 pipeline inside a worker thread."""
    return await asyncio.to_thread(run_phase2_pipeline_sync, project_id, start_stage)


def _build_clip_render_config(
    project: Project,
    options: dict[str, Any],
    resolved_template: str,
) -> dict[str, Any]:
    base = dict(project.render_config) if isinstance(project.render_config, dict) else {}
    ratios = (
        {"facecam": 0.30, "gameplay": 0.40, "captions": 0.30}
        if resolved_template == "gaming_split"
        else {"top_blur": 0.30, "frame_16_9": 0.40, "bottom_blur": 0.30}
    )
    cfg: dict[str, Any] = {
        "template_type": resolved_template,
        "template_ratios": ratios,
        "facecam_box": options.get("facecam_box") or base.get("facecam_box") or DEFAULT_FACECAM_BOX,
        "gameplay_box": options.get("gameplay_box") or base.get("gameplay_box"),
        "blur_strength": options.get("blur_strength", base.get("blur_strength", 24)),
        "show_part_badge": bool(
            options.get("show_part_badge", base.get("part_badge", True))
        ),
        "show_captions": bool(options.get("show_captions", True)),
        "caption_style": {
            "uppercase": True,
            "words_per_chunk": 4,
            "highlight_color_bgr": "&H0015CCFA&",
        },
    }
    return cfg


def _build_clip_event(project: Project, extra: dict[str, Any] | None = None) -> dict[str, Any]:
    payload = build_sse_snapshot(project)
    if extra:
        payload.update(extra)
    return payload


def run_clip_pipeline_sync(
    project_id: str | uuid.UUID,
    options: dict[str, Any] | None = None,
    *,
    session_factory: sessionmaker[Session] = SessionLocal,
    storage: StorageProvider | None = None,
    publish_fn: Callable[[str, dict[str, Any]], bool] = publish_project_event,
) -> str:
    """Execute Phase 3 stages: DETECT_OR_SLICE -> RENDER_9x16 -> READY.

    Supported ``options`` keys:
      - ``run_slice`` (bool, default True when no clips planned yet)
      - ``target_seconds`` (int, default from config)
      - ``template_type`` ("auto" | "gaming_split" | "cinema_center")
      - ``facecam_box`` / ``gameplay_box`` / ``blur_strength``
      - ``show_part_badge`` (bool) / ``show_captions`` (bool)
      - ``render_batch_size`` (int, default from config)
      - ``render_all`` (bool, default False)
      - ``skip_render`` (bool, default False)
      - ``clip_ids`` (list[str], optional specific clips to render)
      - ``force_rerender`` (bool, default False)
    """
    opts = dict(options or {})
    pid = uuid.UUID(str(project_id))
    store = storage if storage is not None else get_storage_provider()
    settings = get_settings()

    with session_factory() as db:
        project = db.get(Project, pid)
        if project is None:
            logger.warning("Clip pipeline skipped: project %s not found.", pid)
            return "missing"

        stages = stage_map(project)
        raw_stage = stages.get(StageName.DOWNLOAD.value)
        transcribe_stage = stages.get(StageName.TRANSCRIBE.value)
        slice_stage = stages.get(StageName.DETECT_OR_SLICE.value)
        render_stage = stages.get(StageName.RENDER_9x16.value)
        ready_stage = stages.get(StageName.READY.value)

        if not raw_stage or not raw_stage.artifact_key or not store.exists(raw_stage.artifact_key):
            project.status = ProjectStatus.FAILED.value
            project.failed_stage = StageName.DETECT_OR_SLICE.value
            project.error_message = "Source video checkpoint is missing."
            db.commit()
            publish_fn(str(pid), _build_clip_event(project))
            return ProjectStatus.FAILED.value

        if (
            not transcribe_stage
            or transcribe_stage.status != StageStatus.COMPLETED.value
            or not transcribe_stage.artifact_key
            or not store.exists(transcribe_stage.artifact_key)
        ):
            project.status = ProjectStatus.FAILED.value
            project.failed_stage = StageName.DETECT_OR_SLICE.value
            project.error_message = "Transcript checkpoint is missing. Complete TRANSCRIBE first."
            db.commit()
            publish_fn(str(pid), _build_clip_event(project))
            return ProjectStatus.FAILED.value

        transcript_data = store.read_json(transcribe_stage.artifact_key)
        if not isinstance(transcript_data, dict):
            transcript_data = {"segments": []}

        resolved_template = resolve_template_type(
            opts.get("template_type") or project.template_type
        )
        clip_render_cfg = _build_clip_render_config(project, opts, resolved_template)

        # ---- Stage 04: DETECT_OR_SLICE ----
        should_slice = bool(opts.get("run_slice", False))
        existing_clips = list(
            db.execute(
                select(Clip).where(Clip.project_id == pid).order_by(Clip.part_number.asc())
            )
            .scalars()
            .all()
        )
        if not existing_clips:
            should_slice = True

        if should_slice and slice_stage is not None:
            slice_stage.attempt_count += 1
            slice_stage.status = StageStatus.RUNNING.value
            slice_stage.started_at = utcnow()
            slice_stage.completed_at = None
            slice_stage.error_detail = None

            project.status = ProjectStatus.SLICING.value
            project.current_stage = StageName.DETECT_OR_SLICE.value
            project.failed_stage = None
            project.error_message = None
            project.updated_at = utcnow()
            db.commit()
            db.refresh(project)
            publish_fn(str(pid), _build_clip_event(project))

            t0 = time.perf_counter()
            try:
                duration = project.duration_seconds
                if duration is None:
                    duration = probe_duration_seconds(store.get_local_path(raw_stage.artifact_key))
                if duration is None and isinstance(transcript_data.get("duration"), (int, float)):
                    duration = float(transcript_data["duration"])
                if not duration or duration <= 0:
                    raise ValueError("Unable to determine source video duration for slicing.")
                project.duration_seconds = duration

                target_seconds = int(opts.get("target_seconds") or settings.default_slice_seconds)
                planned_items = plan_sequential_slices(
                    duration_seconds=duration,
                    transcript_data=transcript_data,
                    target_seconds=target_seconds,
                )

                plan_key = f"projects/{pid}/clips_plan.json"
                store.save_json(
                    plan_key,
                    {
                        "project_id": str(pid),
                        "source_mode": "sequential_slicer",
                        "target_seconds": target_seconds,
                        "template_type": resolved_template,
                        "total_parts": len(planned_items),
                        "slices": planned_items,
                    },
                )

                # Replace prior planned clips cleanly when re-slicing.
                for old in existing_clips:
                    if old.output_artifact_key:
                        store.delete_prefix(old.output_artifact_key)
                    if old.thumbnail_artifact_key:
                        store.delete_prefix(old.thumbnail_artifact_key)
                    db.delete(old)
                db.flush()

                existing_clips = []
                for item in planned_items:
                    clip = Clip(
                        project_id=pid,
                        user_id=project.user_id,
                        part_number=item["part_number"],
                        total_parts=item["total_parts"],
                        title=item["title"],
                        start_seconds=item["start_seconds"],
                        end_seconds=item["end_seconds"],
                        duration_seconds=item["duration_seconds"],
                        source_mode="sequential_slicer",
                        template_type=resolved_template,
                        render_config=clip_render_cfg,
                        transcript_excerpt=item.get("transcript_excerpt"),
                        status=ClipStatus.PLANNED.value,
                    )
                    db.add(clip)
                    existing_clips.append(clip)

                elapsed_ms = int(round((time.perf_counter() - t0) * 1000))
                slice_stage.status = StageStatus.COMPLETED.value
                slice_stage.artifact_key = plan_key
                slice_stage.duration_ms = elapsed_ms
                slice_stage.completed_at = utcnow()
                project.updated_at = utcnow()
                db.commit()
                db.refresh(project)
                publish_fn(str(pid), _build_clip_event(project))
            except Exception as exc:
                err_text = str(exc).strip() or exc.__class__.__name__
                logger.exception("Slicing failed for project=%s: %s", pid, err_text)
                slice_stage.status = StageStatus.FAILED.value
                slice_stage.error_detail = err_text
                slice_stage.completed_at = utcnow()
                project.status = ProjectStatus.FAILED.value
                project.failed_stage = StageName.DETECT_OR_SLICE.value
                project.error_message = err_text
                project.updated_at = utcnow()
                db.commit()
                db.refresh(project)
                publish_fn(str(pid), _build_clip_event(project))
                return ProjectStatus.FAILED.value

        if opts.get("skip_render"):
            project.status = ProjectStatus.PARTIALLY_RENDERED.value
            project.current_stage = StageName.RENDER_9x16.value
            project.updated_at = utcnow()
            db.commit()
            publish_fn(str(pid), _build_clip_event(project))
            return project.status

        # ---- Stage 05: RENDER_9x16 ----
        force_rerender = bool(opts.get("force_rerender", False))
        render_all = bool(opts.get("render_all", False))
        batch_size = int(opts.get("render_batch_size") or settings.default_render_batch_size)
        raw_clip_ids = opts.get("clip_ids")
        requested_ids = {uuid.UUID(str(cid)) for cid in raw_clip_ids} if raw_clip_ids else None

        override_template = bool(opts.get("apply_render_overrides", False))

        if requested_ids is not None:
            targets = [c for c in existing_clips if c.id in requested_ids]
        else:
            candidates = [
                c
                for c in existing_clips
                if force_rerender
                or c.status != ClipStatus.RENDERED.value
                or not c.output_artifact_key
                or not store.exists(c.output_artifact_key)
            ]
            targets = candidates if render_all else candidates[:batch_size]

        if not targets:
            # Everything requested is already rendered.
            all_rendered = bool(existing_clips) and all(
                c.status == ClipStatus.RENDERED.value
                and c.output_artifact_key
                and store.exists(c.output_artifact_key)
                for c in existing_clips
            )
            project.status = (
                ProjectStatus.READY.value if all_rendered else ProjectStatus.PARTIALLY_RENDERED.value
            )
            project.current_stage = None if all_rendered else StageName.RENDER_9x16.value
            project.progress_pct = 100
            project.updated_at = utcnow()
            db.commit()
            publish_fn(str(pid), _build_clip_event(project))
            return project.status

        if render_stage is not None:
            render_stage.attempt_count += 1
            render_stage.status = StageStatus.RUNNING.value
            render_stage.started_at = utcnow()
            render_stage.completed_at = None
            render_stage.error_detail = None

        project.status = ProjectStatus.RENDERING.value
        project.current_stage = StageName.RENDER_9x16.value
        project.failed_stage = None
        project.error_message = None
        project.updated_at = utcnow()
        db.commit()
        db.refresh(project)
        publish_fn(str(pid), _build_clip_event(project))

        raw_path = store.get_local_path(raw_stage.artifact_key)
        render_t0 = time.perf_counter()
        any_failed = False
        last_error: str | None = None

        for clip in targets:
            if (
                not force_rerender
                and clip.status == ClipStatus.RENDERED.value
                and clip.output_artifact_key
                and store.exists(clip.output_artifact_key)
            ):
                logger.info("Checkpoint hit for clip=%s part=%d (skipping)", clip.id, clip.part_number)
                continue

            if override_template:
                clip.template_type = resolved_template
                clip.render_config = clip_render_cfg

            clip.attempt_count += 1
            clip.status = ClipStatus.RENDERING.value
            clip.error_detail = None
            clip.updated_at = utcnow()
            db.commit()
            publish_fn(
                str(pid),
                _build_clip_event(project, {"active_clip_id": str(clip.id), "part_number": clip.part_number}),
            )

            out_key = f"projects/{pid}/clips/part_{clip.part_number:03d}.mp4"
            thumb_key = f"projects/{pid}/clips/part_{clip.part_number:03d}.jpg"
            c_t0 = time.perf_counter()
            try:
                result = render_clip_9x16(
                    source_path=raw_path,
                    output_path=store.get_local_path(out_key),
                    thumbnail_path=store.get_local_path(thumb_key),
                    start_seconds=clip.start_seconds,
                    end_seconds=clip.end_seconds,
                    part_number=clip.part_number,
                    total_parts=clip.total_parts,
                    template_type=clip.template_type,
                    render_config=clip.render_config,
                    transcript_data=transcript_data,
                    requested_encoder=settings.video_encoder,
                    out_width=settings.clip_output_width,
                    out_height=settings.clip_output_height,
                    out_fps=settings.clip_output_fps,
                    subtitle_font=settings.clip_subtitle_font,
                )
                clip.status = ClipStatus.RENDERED.value
                clip.output_artifact_key = out_key
                clip.thumbnail_artifact_key = thumb_key
                clip.file_size_bytes = result.file_size_bytes
                clip.encoder_used = result.encoder_used
                clip.render_duration_ms = int(round((time.perf_counter() - c_t0) * 1000))
                clip.error_detail = None
                clip.updated_at = utcnow()
                db.commit()
            except Exception as exc:
                any_failed = True
                last_error = str(exc).strip() or exc.__class__.__name__
                logger.exception("Render failed for project=%s clip=%s: %s", pid, clip.id, last_error)
                clip.status = ClipStatus.FAILED.value
                clip.render_duration_ms = int(round((time.perf_counter() - c_t0) * 1000))
                clip.error_detail = last_error
                clip.updated_at = utcnow()
                db.commit()

            publish_fn(
                str(pid),
                _build_clip_event(project, {"active_clip_id": str(clip.id), "part_number": clip.part_number}),
            )

        # ---- Stage 06: READY / PARTIALLY_RENDERED / FAILED ----
        refreshed_clips = list(
            db.execute(
                select(Clip).where(Clip.project_id == pid).order_by(Clip.part_number.asc())
            )
            .scalars()
            .all()
        )
        rendered_count = sum(1 for c in refreshed_clips if c.status == ClipStatus.RENDERED.value)
        total_count = len(refreshed_clips)
        elapsed_render_ms = int(round((time.perf_counter() - render_t0) * 1000))

        if rendered_count == total_count and total_count > 0:
            if render_stage is not None:
                render_stage.status = StageStatus.COMPLETED.value
                render_stage.duration_ms = elapsed_render_ms
                render_stage.artifact_key = f"projects/{pid}/clips"
                render_stage.completed_at = utcnow()
            if ready_stage is not None:
                ready_stage.status = StageStatus.COMPLETED.value
                ready_stage.completed_at = utcnow()
                ready_stage.artifact_key = f"projects/{pid}/clips"
            project.status = ProjectStatus.READY.value
            project.current_stage = None
            project.failed_stage = None
            project.error_message = None
            project.progress_pct = 100
        elif rendered_count > 0:
            if render_stage is not None:
                render_stage.status = StageStatus.COMPLETED.value if not any_failed else StageStatus.FAILED.value
                render_stage.duration_ms = elapsed_render_ms
                render_stage.artifact_key = f"projects/{pid}/clips"
                render_stage.error_detail = last_error if any_failed else None
                render_stage.completed_at = utcnow()
            if ready_stage is not None:
                ready_stage.status = StageStatus.COMPLETED.value
                ready_stage.completed_at = utcnow()
                ready_stage.artifact_key = f"projects/{pid}/clips"
            project.status = ProjectStatus.PARTIALLY_RENDERED.value
            project.current_stage = StageName.RENDER_9x16.value
            project.failed_stage = StageName.RENDER_9x16.value if any_failed else None
            project.error_message = last_error if any_failed else None
            project.progress_pct = 100
        else:
            if render_stage is not None:
                render_stage.status = StageStatus.FAILED.value
                render_stage.duration_ms = elapsed_render_ms
                render_stage.error_detail = last_error or "All clip renders failed."
                render_stage.completed_at = utcnow()
            project.status = ProjectStatus.FAILED.value
            project.current_stage = StageName.RENDER_9x16.value
            project.failed_stage = StageName.RENDER_9x16.value
            project.error_message = last_error or "All clip renders failed."

        project.updated_at = utcnow()
        db.commit()
        db.refresh(project)
        publish_fn(str(pid), _build_clip_event(project))
        return project.status


async def run_clip_pipeline(
    project_id: str,
    options: dict[str, Any] | None = None,
) -> str:
    """Async wrapper running the blocking Phase 3 clip pipeline inside a worker thread."""
    return await asyncio.to_thread(run_clip_pipeline_sync, project_id, options or {})
