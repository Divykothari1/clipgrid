/**
 * Typed API wrappers for /api/v1/projects (matches backend/app/modules/projects/router.py).
 */

import { ApiError, apiRequest, refreshSessionLocked } from "../apiClient";
import { getAccessToken } from "../auth/storage";
import { config } from "../config";
import type {
  ClippingMode,
  FullTranscript,
  ProjectAcceptedResponse,
  ProjectDetail,
  ProjectListResponse,
  RetryableStageName,
  TemplateType,
  YoutubeProjectCreateRequest,
} from "./types";

const PROJECTS_PREFIX = "/api/v1/projects";

function parseXhrErrorDetail(xhr: XMLHttpRequest): string {
  try {
    const data = JSON.parse(xhr.responseText) as {
      detail?: string | Array<{ msg?: string }>;
      message?: string;
    };
    if (typeof data.detail === "string" && data.detail.trim()) {
      return data.detail.trim();
    }
    if (Array.isArray(data.detail) && data.detail.length > 0) {
      const joined = data.detail
        .map((d) => d.msg?.replace(/^Value error,\s*/i, "").trim())
        .filter((m): m is string => Boolean(m))
        .join(" ");
      if (joined) return joined;
    }
    if (typeof data.message === "string" && data.message.trim()) {
      return data.message.trim();
    }
  } catch {
    // Non-JSON response
  }
  return xhr.statusText || `Upload failed (${xhr.status}).`;
}

function sendUploadXhr(
  formData: FormData,
  accessToken: string | null,
  onProgress?: (pct: number) => void
): Promise<{ status: number; body?: ProjectAcceptedResponse; detail?: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${config.apiBaseUrl}${PROJECTS_PREFIX}/upload`, true);
    if (accessToken) {
      xhr.setRequestHeader("Authorization", `Bearer ${accessToken}`);
    }

    if (xhr.upload && onProgress) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
        }
      };
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve({
            status: xhr.status,
            body: JSON.parse(xhr.responseText) as ProjectAcceptedResponse,
          });
        } catch {
          reject(new ApiError(xhr.status, "Server returned an invalid response."));
        }
      } else {
        resolve({ status: xhr.status, detail: parseXhrErrorDetail(xhr) });
      }
    };

    xhr.onerror = () => {
      reject(
        new ApiError(
          0,
          "Cannot reach ClipGrid API. Ensure FastAPI is running on port 8000."
        )
      );
    };

    xhr.send(formData);
  });
}

export async function uploadProject(
  file: File,
  title: string | null,
  clippingMode: ClippingMode,
  templateType: TemplateType,
  onProgress?: (pct: number) => void
): Promise<ProjectAcceptedResponse> {
  const formData = new FormData();
  formData.append("file", file);
  if (title && title.trim()) {
    formData.append("title", title.trim());
  }
  formData.append("clipping_mode", clippingMode);
  formData.append("template_type", templateType);

  let result = await sendUploadXhr(formData, getAccessToken(), onProgress);

  if (result.status === 401) {
    const refreshed = await refreshSessionLocked();
    if (!refreshed) {
      throw new ApiError(401, "Your session has expired. Please sign in again.");
    }
    result = await sendUploadXhr(formData, refreshed.access_token, onProgress);
  }

  if (!result.body) {
    throw new ApiError(result.status, result.detail ?? "Video upload failed.");
  }
  return result.body;
}

export async function createYoutubeProject(
  payload: YoutubeProjectCreateRequest
): Promise<ProjectAcceptedResponse> {
  return apiRequest<ProjectAcceptedResponse>(`${PROJECTS_PREFIX}/youtube`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function listProjects(
  limit = 20,
  offset = 0
): Promise<ProjectListResponse> {
  const qs = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  return apiRequest<ProjectListResponse>(`${PROJECTS_PREFIX}?${qs.toString()}`, {
    method: "GET",
  });
}

export async function getProject(projectId: string): Promise<ProjectDetail> {
  return apiRequest<ProjectDetail>(`${PROJECTS_PREFIX}/${projectId}`, {
    method: "GET",
  });
}

export async function getTranscript(projectId: string): Promise<FullTranscript> {
  return apiRequest<FullTranscript>(`${PROJECTS_PREFIX}/${projectId}/transcript`, {
    method: "GET",
  });
}

export async function retryProject(
  projectId: string,
  fromStage?: RetryableStageName
): Promise<ProjectAcceptedResponse> {
  return apiRequest<ProjectAcceptedResponse>(
    `${PROJECTS_PREFIX}/${projectId}/retry`,
    {
      method: "POST",
      body: JSON.stringify(fromStage ? { from_stage: fromStage } : {}),
    }
  );
}

export async function deleteProject(projectId: string): Promise<void> {
  return apiRequest<void>(`${PROJECTS_PREFIX}/${projectId}`, {
    method: "DELETE",
  });
}
