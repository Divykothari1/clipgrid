/**
 * Typed client for GET /api/v1/health (backend/app/core/health.py).
 */

import { config } from "../config";

export interface PostgresHealth {
  status: "up" | "down" | string;
  latency_ms: number | null;
  error: string | null;
}

export interface HealthResponse {
  status: "ok" | "error" | string;
  service: string;
  version: string;
  phase: string;
  postgres: PostgresHealth;
}

export interface HealthResult {
  reachable: boolean;
  healthy: boolean;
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
    const healthy =
      response.ok && data.status === "ok" && data.postgres?.status === "up";

    return {
      reachable: true,
      healthy,
      httpStatus: response.status,
      data,
      error: healthy ? null : data.postgres?.error ?? "Database health check failed.",
      checkedAt,
    };
  } catch {
    return {
      reachable: false,
      healthy: false,
      httpStatus: null,
      data: null,
      error: "API unreachable. Start FastAPI on port 8000.",
      checkedAt,
    };
  }
}
