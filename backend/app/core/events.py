"""Redis pub/sub helpers for live project pipeline progress (SSE)."""

from __future__ import annotations

import json
import logging
from collections.abc import AsyncIterator
from datetime import datetime, timezone
from typing import Any

from redis import Redis
from redis.asyncio import Redis as AsyncRedis

from .config import get_settings

logger = logging.getLogger(__name__)


def project_events_channel(project_id: str) -> str:
    """Canonical Redis pub/sub channel name for a project's pipeline updates."""
    return f"clipgrid:project:{project_id}"


def publish_project_event(
    project_id: str,
    payload: dict[str, Any],
    *,
    redis_url: str | None = None,
) -> bool:
    """Publish a structured JSON progress event safely (sync helper).

    Returns True when published, False if Redis is unavailable so pipeline
    progress never crashes solely due to a transient pub/sub outage.
    """
    url = redis_url or get_settings().redis_url
    event = {
        **payload,
        "project_id": str(project_id),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    client: Redis | None = None
    try:
        client = Redis.from_url(url, socket_connect_timeout=2, socket_timeout=2)
        client.publish(project_events_channel(str(project_id)), json.dumps(event))
        return True
    except Exception as exc:
        logger.warning("Redis event publish skipped for %s: %s", project_id, exc)
        return False
    finally:
        if client is not None:
            try:
                client.close()
            except Exception:
                pass


async def publish_project_event_async(
    project_id: str,
    payload: dict[str, Any],
    *,
    redis_url: str | None = None,
) -> bool:
    """Publish a structured JSON progress event safely (async helper)."""
    url = redis_url or get_settings().redis_url
    event = {
        **payload,
        "project_id": str(project_id),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    client: AsyncRedis | None = None
    try:
        client = AsyncRedis.from_url(url, socket_connect_timeout=2, socket_timeout=2)
        await client.publish(project_events_channel(str(project_id)), json.dumps(event))
        return True
    except Exception as exc:
        logger.warning("Redis async event publish skipped for %s: %s", project_id, exc)
        return False
    finally:
        if client is not None:
            try:
                await client.aclose()
            except Exception:
                pass


async def subscribe_project_events(
    project_id: str,
    *,
    redis_url: str | None = None,
    poll_timeout_seconds: float = 2.0,
) -> AsyncIterator[dict[str, Any] | None]:
    """Yield decoded JSON events from Redis pub/sub, or ``None`` on heartbeat timeout.

    Gracefully returns if Redis cannot be reached so the SSE route can fall back
    to periodic DB snapshot polling instead of throwing a 500 error.
    """
    url = redis_url or get_settings().redis_url
    client: AsyncRedis | None = None
    pubsub = None
    try:
        client = AsyncRedis.from_url(
            url,
            decode_responses=True,
            socket_connect_timeout=2,
            socket_timeout=poll_timeout_seconds + 2,
        )
        pubsub = client.pubsub()
        await pubsub.subscribe(project_events_channel(str(project_id)))

        while True:
            message = await pubsub.get_message(
                ignore_subscribe_messages=True,
                timeout=poll_timeout_seconds,
            )
            if message is None:
                yield None
                continue
            raw_data = message.get("data")
            if not raw_data:
                continue
            try:
                decoded = json.loads(raw_data)
            except (TypeError, ValueError):
                continue
            if isinstance(decoded, dict):
                yield decoded
    except Exception as exc:
        logger.warning("Redis subscribe unavailable for %s: %s", project_id, exc)
        return
    finally:
        if pubsub is not None:
            try:
                await pubsub.unsubscribe(project_events_channel(str(project_id)))
                await pubsub.aclose()
            except Exception:
                pass
        if client is not None:
            try:
                await client.aclose()
            except Exception:
                pass
