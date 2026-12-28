"""ARQ worker entrypoint: run via `python -m arq app.workers.worker.WorkerSettings`."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

from arq.connections import RedisSettings
from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parents[2]
load_dotenv(BACKEND_DIR / ".env")

from app.core.config import get_settings  # noqa: E402
from app.workers.pipeline import (  # noqa: E402
    run_clip_pipeline,
    run_highlights_pipeline,
    run_phase2_pipeline,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)-5.5s [%(name)s] %(message)s",
)
logger = logging.getLogger(__name__)


async def process_project_pipeline(
    ctx: dict[str, Any],
    project_id: str,
    start_stage: str | None = None,
) -> str:
    """ARQ task executing the checkpointed Phase 2 pipeline."""
    logger.info(
        "Worker picked up project=%s start_stage=%s job_id=%s",
        project_id,
        start_stage or "DOWNLOAD",
        ctx.get("job_id"),
    )
    final_status = await run_phase2_pipeline(project_id, start_stage)
    logger.info("Worker finished project=%s status=%s", project_id, final_status)
    return final_status


async def process_clip_pipeline(
    ctx: dict[str, Any],
    project_id: str,
    options: dict[str, Any] | None = None,
) -> str:
    """ARQ task executing Phase 3 DETECT_OR_SLICE -> RENDER_9x16 -> READY."""
    logger.info(
        "Worker picked up clip pipeline project=%s job_id=%s",
        project_id,
        ctx.get("job_id"),
    )
    final_status = await run_clip_pipeline(project_id, options or {})
    logger.info("Worker finished clip pipeline project=%s status=%s", project_id, final_status)
    return final_status


async def process_highlights_pipeline(
    ctx: dict[str, Any],
    project_id: str,
    options: dict[str, Any] | None = None,
) -> str:
    """ARQ task executing Phase 4 AI highlights scoring + render pipeline."""
    logger.info(
        "Worker picked up highlights pipeline project=%s job_id=%s",
        project_id,
        ctx.get("job_id"),
    )
    final_status = await run_highlights_pipeline(project_id, options or {})
    logger.info("Worker finished highlights pipeline project=%s status=%s", project_id, final_status)
    return final_status


class WorkerSettings:
    """ARQ worker configuration."""

    functions = [
        process_project_pipeline,
        process_clip_pipeline,
        process_highlights_pipeline,
    ]
    redis_settings = RedisSettings.from_dsn(get_settings().redis_url)
    # Single concurrent GPU/media job keeps RTX 3050 (4 GB VRAM) safely bounded.
    max_jobs = 1
    job_timeout = 3600
    keep_result = 3600
