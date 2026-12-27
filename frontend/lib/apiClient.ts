/**
 * HTTP API client with Bearer auth injection and a single-flight refresh lock.
 *
 * Because the backend rotates refresh tokens and revokes ALL sessions if an
 * already-used refresh token is replayed, concurrent 401 responses MUST share
 * one in-flight POST /api/v1/auth/refresh promise.
 */

import { config } from "./config";
import {
  clearSession,
  getAccessToken,
  getRefreshToken,
  saveTokenResponse,
} from "./auth/storage";
import type { TokenResponse } from "./auth/types";

export class ApiError extends Error {
  public readonly status: number;
  public readonly detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

interface ValidationErrorItem {
  msg?: string;
  loc?: Array<string | number>;
}

export async function extractErrorDetail(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as {
      detail?: string | ValidationErrorItem[];
      message?: string;
    };
    if (typeof data.detail === "string" && data.detail.trim()) {
      return data.detail.trim();
    }
    if (Array.isArray(data.detail) && data.detail.length > 0) {
      const messages = data.detail
        .map((item) => item.msg?.replace(/^Value error,\s*/i, "").trim())
        .filter((msg): msg is string => Boolean(msg));
      if (messages.length > 0) return messages.join(" ");
    }
    if (typeof data.message === "string" && data.message.trim()) {
      return data.message.trim();
    }
  } catch {
    // Non-JSON error body; fall through to generic status text.
  }
  return response.statusText || `Request failed (${response.status}).`;
}

export type SessionExpiredListener = () => void;

let onSessionExpired: SessionExpiredListener | null = null;
let refreshInFlight: Promise<TokenResponse | null> | null = null;

export function setSessionExpiredListener(
  listener: SessionExpiredListener | null
): void {
  onSessionExpired = listener;
}

function handleSessionExpired(): void {
  clearSession();
  if (onSessionExpired) {
    onSessionExpired();
  } else if (typeof window !== "undefined") {
    const path = window.location.pathname;
    if (path !== "/login" && path !== "/signup") {
      window.location.replace("/login");
    }
  }
}

async function performRefresh(): Promise<TokenResponse | null> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) {
    return null;
  }

  try {
    const response = await fetch(`${config.apiBaseUrl}/api/v1/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });

    if (!response.ok) {
      return null;
    }

    const tokens = (await response.json()) as TokenResponse;
    saveTokenResponse(tokens);
    return tokens;
  } catch {
    return null;
  }
}

/**
 * Single-flight refresh mutex: concurrent callers await the same promise so
 * only ONE refresh request hits the backend.
 */
export function refreshSessionLocked(): Promise<TokenResponse | null> {
  if (!refreshInFlight) {
    refreshInFlight = performRefresh().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

export interface ApiRequestOptions extends Omit<RequestInit, "headers"> {
  headers?: HeadersInit;
  /** Skip attaching Bearer token and 401 refresh interception. */
  skipAuth?: boolean;
  /** Internal flag preventing infinite retry loops. */
  _retried?: boolean;
}

function buildUrl(path: string): string {
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }
  return `${config.apiBaseUrl}${path.startsWith("/") ? "" : "/"}${path}`;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const { skipAuth = false, _retried = false, headers: rawHeaders, ...rest } = options;

  const headers = new Headers(rawHeaders);
  if (rest.body && !headers.has("Content-Type") && !(rest.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  if (!skipAuth) {
    const token = getAccessToken();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }

  let response: Response;
  try {
    response = await fetch(buildUrl(path), { ...rest, headers });
  } catch {
    throw new ApiError(
      0,
      "Cannot reach ClipGrid API. Ensure the backend is running on port 8000."
    );
  }

  if (response.status === 401 && !skipAuth && !_retried) {
    const refreshed = await refreshSessionLocked();
    if (refreshed) {
      return apiRequest<T>(path, { ...options, _retried: true });
    }
    handleSessionExpired();
    throw new ApiError(401, "Your session has expired. Please sign in again.");
  }

  if (!response.ok) {
    const detail = await extractErrorDetail(response);
    throw new ApiError(response.status, detail);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}
