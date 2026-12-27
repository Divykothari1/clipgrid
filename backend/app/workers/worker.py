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
from app.workers.pipeline import run_phase2_pipeline  # noqa: E402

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


class WorkerSettings:
    """ARQ worker configuration."""

    functions = [process_project_pipeline]
    redis_settings = RedisSettings.from_dsn(get_settings().redis_url)
    # Conservative concurrency suited for local RTX 3050 (4 GB VRAM).
    max_jobs = 2
    job_timeout = 3600
    keep_result = 3600
