"""ARQ Redis queue enqueue helpers."""

from __future__ import annotations

import logging
import uuid
from typing import Any

from arq import create_pool
from arq.connections import RedisSettings

from app.core.config import get_settings

logger = logging.getLogger(__name__)

PIPELINE_JOB_NAME = "process_project_pipeline"
CLIP_PIPELINE_JOB_NAME = "process_clip_pipeline"
HIGHLIGHTS_PIPELINE_JOB_NAME = "process_highlights_pipeline"


class QueueUnavailableError(Exception):
    """Raised when Redis queue cannot be reached to enqueue a job."""


async def _enqueue(
    task_name: str,
    job_prefix: str,
    project_id: str,
    arg: Any,
    *,
    redis_url: str | None = None,
) -> str:
    url = redis_url or get_settings().redis_url
    job_id = f"{job_prefix}:{project_id}:{uuid.uuid4().hex[:8]}"
    pool = None
    try:
        settings = RedisSettings.from_dsn(url)
        pool = await create_pool(settings)
        job = await pool.enqueue_job(
            task_name,
            str(project_id),
            arg,
            _job_id=job_id,
        )
        return job.job_id if job is not None else job_id
    except Exception as exc:
        logger.warning("Failed to enqueue %s for %s: %s", task_name, project_id, exc)
        raise QueueUnavailableError(
            "Background queue (Redis) is unavailable. Start clipgrid-redis and retry."
        ) from exc
    finally:
        if pool is not None:
            try:
                await pool.aclose()
            except Exception:
                pass


async def enqueue_pipeline(
    project_id: str,
    start_stage: str | None = None,
    *,
    redis_url: str | None = None,
) -> str:
    """Enqueue a checkpointed Phase 2 pipeline job in Redis via ARQ."""
    return await _enqueue(
        PIPELINE_JOB_NAME,
        "pipeline",
        project_id,
        start_stage,
        redis_url=redis_url,
    )


async def enqueue_clip_pipeline(
    project_id: str,
    options: dict[str, Any],
    *,
    redis_url: str | None = None,
) -> str:
    """Enqueue a Phase 3 DETECT_OR_SLICE / RENDER_9x16 job in Redis via ARQ."""
    return await _enqueue(
        CLIP_PIPELINE_JOB_NAME,
        "clips",
        project_id,
        options,
        redis_url=redis_url,
    )


async def enqueue_highlights_pipeline(
    project_id: str,
    options: dict[str, Any],
    *,
    redis_url: str | None = None,
) -> str:
    """Enqueue a Phase 4 AI highlights scoring + render job in Redis via ARQ."""
    return await _enqueue(
        HIGHLIGHTS_PIPELINE_JOB_NAME,
        "highlights",
        project_id,
        options,
        redis_url=redis_url,
    )
