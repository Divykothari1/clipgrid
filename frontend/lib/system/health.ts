/**
 * Typed client for GET /api/v1/health (backend/app/core/health.py).
 */

import { config } from "../config";

export interface ServiceHealth {
  status: "up" | "down" | string;
  latency_ms: number | null;
  error: string | null;
}

export interface HealthResponse {
  status: "ok" | "degraded" | "error" | string;
  service: string;
  version: string;
  phase: string;
  postgres: ServiceHealth;
  redis?: ServiceHealth;
}

export type HealthState = "healthy" | "degraded" | "down" | "offline";

export interface HealthResult {
  reachable: boolean;
  healthy: boolean;
  state: HealthState;
  httpStatus: number | null;
  data: HealthResponse | null;
  error: string | null;
  checkedAt: string;
}

export async function fetchBackendHealth(
  signal?: AbortSignal
): Promise<HealthResult> {
  const checkedAt = new Date().toISOString();
  try {
    const response = await fetch(`${config.apiBaseUrl}/api/v1/health`, {
      method: "GET",
      cache: "no-store",
      signal,
    });

    const data = (await response.json()) as HealthResponse;
    const pgUp = data.postgres?.status === "up";
    const redisUp = !data.redis || data.redis.status === "up";

    let state: HealthState;
    let error: string | null = null;

    if (!response.ok || !pgUp || data.status === "error") {
      state = "down";
      error = data.postgres?.error ?? "PostgreSQL health check failed.";
    } else if (!redisUp || data.status === "degraded") {
      state = "degraded";
      error =
        data.redis?.error ??
        "Redis queue is offline. Start clipgrid-redis on port 6381.";
    } else {
      state = "healthy";
    }

    return {
      reachable: true,
      healthy: state === "healthy",
      state,
      httpStatus: response.status,
      data,
      error,
      checkedAt,
    };
  } catch {
    return {
      reachable: false,
      healthy: false,
      state: "offline",
      httpStatus: null,
      data: null,
      error: "API unreachable. Start FastAPI on port 8000.",
      checkedAt,
    };
  }
}
