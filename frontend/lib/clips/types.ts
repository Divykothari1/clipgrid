/**
 * Exact TypeScript mirror of backend/app/modules/clips/schemas.py & models.py.
 */

import type { TemplateType } from "../projects/types";

export type ClipStatus =
  | "planned"
  | "queued"
  | "rendering"
  | "rendered"
  | "failed";

export interface FacecamBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SliceRequest {
  target_seconds: number;
  template_type: TemplateType;
  facecam_box?: FacecamBox | null;
  gameplay_box?: FacecamBox | null;
  blur_strength: number;
  show_part_badge: boolean;
  show_captions: boolean;
  render_batch_size: number;
  render_all?: boolean;
  skip_render?: boolean;
}

export interface RenderClipsRequest {
  clip_ids?: string[] | null;
  batch_size?: number | null;
  render_all?: boolean;
  force_rerender?: boolean;
  template_type?: TemplateType | null;
  facecam_box?: FacecamBox | null;
  gameplay_box?: FacecamBox | null;
  blur_strength?: number | null;
  show_part_badge?: boolean | null;
  show_captions?: boolean | null;
}

export interface Clip {
  id: string;
  project_id: string;
  user_id: string;
  part_number: number;
  total_parts: number;
  title: string;
  start_seconds: number;
  end_seconds: number;
  duration_seconds: number;
  source_mode: string;
  template_type: string;
  render_config: Record<string, unknown>;
  transcript_excerpt: string | null;
  highlight_score: number | null;
  status: ClipStatus | (string & {});
  output_artifact_key: string | null;
  thumbnail_artifact_key: string | null;
  file_size_bytes: number | null;
  encoder_used: string | null;
  render_duration_ms: number | null;
  attempt_count: number;
  error_detail: string | null;
  can_stream: boolean;
  can_download: boolean;
  has_thumbnail: boolean;
  created_at: string;
  updated_at: string;
}

export interface ClipListResponse {
  project_id: string;
  items: Clip[];
  total: number;
  rendered_count: number;
  planned_count: number;
  failed_count: number;
}

export interface ClipJobAcceptedResponse {
  project_id: string;
  job_id: string | null;
  status: string;
  message: string;
}

export const FACECAM_PRESETS: Record<string, { label: string; box: FacecamBox }> = {
  top_left: { label: "Top-Left", box: { x: 0.02, y: 0.02, w: 0.28, h: 0.35 } },
  top_right: { label: "Top-Right", box: { x: 0.70, y: 0.02, w: 0.28, h: 0.35 } },
  bottom_left: { label: "Bottom-Left", box: { x: 0.02, y: 0.63, w: 0.28, h: 0.35 } },
  bottom_right: { label: "Bottom-Right", box: { x: 0.70, y: 0.63, w: 0.28, h: 0.35 } },
};

export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return "—";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
