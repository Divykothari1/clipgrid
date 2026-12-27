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


class QueueUnavailableError(Exception):
    """Raised when Redis queue cannot be reached to enqueue a job."""


async def enqueue_pipeline(
    project_id: str,
    start_stage: str | None = None,
    *,
    redis_url: str | None = None,
) -> str:
    """Enqueue a checkpointed Phase 2 pipeline job in Redis via ARQ."""
    url = redis_url or get_settings().redis_url
    job_id = f"pipeline:{project_id}:{uuid.uuid4().hex[:8]}"
    pool = None
    try:
        settings = RedisSettings.from_dsn(url)
        pool = await create_pool(settings)
        job = await pool.enqueue_job(
            PIPELINE_JOB_NAME,
            str(project_id),
            start_stage,
            _job_id=job_id,
        )
        return job.job_id if job is not None else job_id
    except Exception as exc:
        logger.warning("Failed to enqueue pipeline job for %s: %s", project_id, exc)
        raise QueueUnavailableError(
            "Background queue (Redis) is unavailable. Start clipgrid-redis and retry."
        ) from exc
    finally:
        if pool is not None:
            try:
                await pool.aclose()
            except Exception:
                pass


async def enqueue_clip_pipeline(
    project_id: str,
    options: dict[str, Any],
    *,
    redis_url: str | None = None,
) -> str:
    """Enqueue a Phase 3 DETECT_OR_SLICE / RENDER_9x16 job in Redis via ARQ."""
    url = redis_url or get_settings().redis_url
    job_id = f"clips:{project_id}:{uuid.uuid4().hex[:8]}"
    pool = None
    try:
        settings = RedisSettings.from_dsn(url)
        pool = await create_pool(settings)
        job = await pool.enqueue_job(
            CLIP_PIPELINE_JOB_NAME,
            str(project_id),
            options,
            _job_id=job_id,
        )
        return job.job_id if job is not None else job_id
    except Exception as exc:
        logger.warning("Failed to enqueue clip job for %s: %s", project_id, exc)
        raise QueueUnavailableError(
            "Background queue (Redis) is unavailable. Start clipgrid-redis and retry."
        ) from exc
    finally:
        if pool is not None:
            try:
                await pool.aclose()
            except Exception:
                pass
