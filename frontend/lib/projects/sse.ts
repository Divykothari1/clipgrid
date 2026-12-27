/**
 * Live SSE subscription helper for GET /api/v1/projects/{project_id}/events.
 *
 * Uses native EventSource with `?token=<access_token>` (the exact fallback
 * supported by backend `_resolve_sse_user`), and gracefully falls back to
 * periodic REST polling if EventSource drops or cannot connect.
 */

import { refreshSessionLocked } from "../apiClient";
import { getAccessToken } from "../auth/storage";
import { config } from "../config";
import { getProject } from "./api";
import {
  TERMINAL_STATUSES,
  type ProjectDetail,
  type ProjectSsePayload,
} from "./types";

export type StreamConnectionState = "connecting" | "live" | "polling" | "closed";

export interface SubscribeProjectOptions {
  projectId: string;
  onEvent: (payload: ProjectSsePayload) => void;
  onFullRefresh?: (detail: ProjectDetail) => void;
  onStateChange?: (state: StreamConnectionState) => void;
  pollIntervalMs?: number;
}

export function subscribeToProjectStream({
  projectId,
  onEvent,
  onFullRefresh,
  onStateChange,
  pollIntervalMs = 2500,
}: SubscribeProjectOptions): () => void {
  let closed = false;
  let source: EventSource | null = null;
  let pollTimer: number | null = null;
  let retriedAuth = false;

  const setState = (next: StreamConnectionState) => {
    if (!closed) {
      onStateChange?.(next);
    }
  };

  const cleanup = () => {
    closed = true;
    if (source) {
      source.close();
      source = null;
    }
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
    onStateChange?.("closed");
  };

  const startPolling = () => {
    if (closed || pollTimer !== null) return;
    setState("polling");

    const tick = async () => {
      if (closed) return;
      try {
        const detail = await getProject(projectId);
        if (closed) return;
        onFullRefresh?.(detail);
        if (TERMINAL_STATUSES.has(detail.status)) {
          cleanup();
        }
      } catch {
        // Keep polling gently unless component unmounts.
      }
    };

    void tick();
    pollTimer = window.setInterval(() => {
      void tick();
    }, pollIntervalMs);
  };

  const connect = (token: string | null) => {
    if (closed) return;
    if (!token || typeof EventSource === "undefined") {
      startPolling();
      return;
    }

    setState("connecting");
    const url = `${config.apiBaseUrl}/api/v1/projects/${projectId}/events?token=${encodeURIComponent(token)}`;
    source = new EventSource(url);

    source.onopen = () => {
      if (!closed) setState("live");
    };

    const handleMessage = (event: MessageEvent<string>) => {
      if (closed || !event.data) return;
      try {
        const payload = JSON.parse(event.data) as ProjectSsePayload;
        onEvent(payload);
        if (TERMINAL_STATUSES.has(payload.status)) {
          // Fetch full detail immediately so checkpoint pills & clip counts stay fresh without manual refresh.
          void getProject(projectId)
            .then((detail) => {
              if (!closed) onFullRefresh?.(detail);
            })
            .catch(() => {})
            .finally(() => {
              cleanup();
            });
        }
      } catch {
        // Ignore malformed SSE chunks safely.
      }
    };

    source.addEventListener("snapshot", handleMessage as EventListener);
    source.addEventListener("update", handleMessage as EventListener);

    source.onerror = () => {
      if (closed) return;
      if (source) {
        source.close();
        source = null;
      }

      if (!retriedAuth) {
        retriedAuth = true;
        void refreshSessionLocked().then((tokens) => {
          if (closed) return;
          if (tokens?.access_token) {
            connect(tokens.access_token);
          } else {
            startPolling();
          }
        });
      } else {
        startPolling();
      }
    };
  };

  connect(getAccessToken());
  return cleanup;
}
