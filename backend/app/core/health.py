"""Unauthenticated infrastructure health probe for ClipGrid API."""

from __future__ import annotations

import logging
import time
from typing import Any

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from sqlalchemy import text

from . import database
from .config import get_settings

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1", tags=["health"])

APP_SERVICE = "clipgrid-api"
APP_VERSION = "0.1.0"
APP_PHASE = "phase-4a"


def _ping_postgres() -> dict[str, Any]:
    start = time.perf_counter()
    try:
        with database.engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        latency_ms = round((time.perf_counter() - start) * 1000.0, 2)
        return {"status": "up", "latency_ms": latency_ms, "error": None}
    except Exception as exc:
        logger.warning("Postgres health probe failed: %s", exc)
        return {"status": "down", "latency_ms": None, "error": str(exc)}


def _ping_redis() -> dict[str, Any]:
    start = time.perf_counter()
    client = None
    try:
        from redis import Redis

        client = Redis.from_url(
            get_settings().redis_url,
            socket_connect_timeout=1.5,
            socket_timeout=1.5,
        )
        client.ping()
        latency_ms = round((time.perf_counter() - start) * 1000.0, 2)
        return {"status": "up", "latency_ms": latency_ms, "error": None}
    except Exception as exc:
        logger.warning("Redis health probe failed: %s", exc)
        return {"status": "down", "latency_ms": None, "error": str(exc)}
    finally:
        if client is not None:
            try:
                client.close()
            except Exception:
                pass


@router.get("/health")
def api_health() -> JSONResponse:
    pg_status = _ping_postgres()
    redis_status = _ping_redis()

    if pg_status["status"] != "up":
        overall = "error"
        http_status = 503
    elif redis_status["status"] != "up":
        overall = "degraded"
        http_status = 200
    else:
        overall = "ok"
        http_status = 200

    return JSONResponse(
        status_code=http_status,
        content={
            "status": overall,
            "service": APP_SERVICE,
            "version": APP_VERSION,
            "phase": APP_PHASE,
            "postgres": pg_status,
            "redis": redis_status,
            "openrouter_configured": get_settings().openrouter_configured,
        },
    )
