/**
 * Typed API wrappers and media URL builders for ClipGrid clips
 * (matches backend/app/modules/clips/router.py verbatim).
 */

import { apiRequest } from "../apiClient";
import { getAccessToken } from "../auth/storage";
import { config } from "../config";
import type {
  ClipJobAcceptedResponse,
  ClipListResponse,
  RenderClipsRequest,
  SliceRequest,
} from "./types";

export async function sliceProject(
  projectId: string,
  body: SliceRequest
): Promise<ClipJobAcceptedResponse> {
  return apiRequest<ClipJobAcceptedResponse>(
    `/api/v1/projects/${projectId}/slice`,
    {
      method: "POST",
      body: JSON.stringify(body),
    }
  );
}

export async function listClips(projectId: string): Promise<ClipListResponse> {
  return apiRequest<ClipListResponse>(`/api/v1/projects/${projectId}/clips`, {
    method: "GET",
  });
}

export async function renderClips(
  projectId: string,
  body: RenderClipsRequest
): Promise<ClipJobAcceptedResponse> {
  return apiRequest<ClipJobAcceptedResponse>(
    `/api/v1/projects/${projectId}/clips/render`,
    {
      method: "POST",
      body: JSON.stringify(body),
    }
  );
}

export async function deleteClip(clipId: string): Promise<void> {
  return apiRequest<void>(`/api/v1/clips/${clipId}`, {
    method: "DELETE",
  });
}

/**
 * Append ?token=<access_token> so HTML5 <video>, <img>, and download links
 * authenticate cleanly against FastAPI's `_resolve_media_user` fallback.
 *
 * TODO(phase-7): Replace query-param tokens with short-lived signed media URLs
 * or HttpOnly cookies for production cloud deployments.
 */
function buildMediaUrl(path: string, cacheBust?: string): string {
  const params = new URLSearchParams();
  const token = getAccessToken();
  if (token) {
    params.set("token", token);
  }
  if (cacheBust) {
    params.set("v", cacheBust);
  }
  const qs = params.toString();
  return `${config.apiBaseUrl}${path}${qs ? `?${qs}` : ""}`;
}

export function getClipStreamUrl(clipId: string, cacheBust?: string): string {
  return buildMediaUrl(`/api/v1/clips/${clipId}/stream`, cacheBust);
}

export function getClipDownloadUrl(clipId: string): string {
  return buildMediaUrl(`/api/v1/clips/${clipId}/download`);
}

export function getClipThumbnailUrl(clipId: string, cacheBust?: string): string {
  return buildMediaUrl(`/api/v1/clips/${clipId}/thumbnail`, cacheBust);
}
