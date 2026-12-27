/**
 * Exact TypeScript mirror of backend/app/modules/projects/schemas.py & models.py.
 */

export type SourceType = "upload" | "youtube";
export type ClippingMode = "ai_highlights" | "sequential_slicer";
export type TemplateType = "auto" | "gaming_split" | "cinema_center";
export type ProjectStatus =
  | "queued"
  | "processing"
  | "failed"
  | "transcribed"
  | "slicing"
  | "rendering"
  | "partially_rendered"
  | "ready"
  | "cancelled";

export type StageName =
  | "DOWNLOAD"
  | "EXTRACT_AUDIO"
  | "TRANSCRIBE"
  | "DETECT_OR_SLICE"
  | "RENDER_9x16"
  | "READY";

export type RetryableStageName = "DOWNLOAD" | "EXTRACT_AUDIO" | "TRANSCRIBE";

export type StageStatus =
  | "pending"
  | "running"
  | "completed"
  | "failed"
  | "skipped";

export const TERMINAL_PHASE2_STATUSES: ReadonlySet<string> = new Set([
  "transcribed",
  "failed",
  "cancelled",
]);

export const TERMINAL_STATUSES: ReadonlySet<string> = new Set([
  "transcribed",
  "partially_rendered",
  "ready",
  "failed",
  "cancelled",
]);

export const ACTIVE_PHASE3_STATUSES: ReadonlySet<string> = new Set([
  "slicing",
  "rendering",
]);

export interface ProjectStage {
  id: string;
  stage_name: StageName | (string & {});
  stage_order: number;
  status: StageStatus | (string & {});
  attempt_count: number;
  artifact_key: string | null;
  duration_ms: number | null;
  error_detail: string | null;
  started_at: string | null;
  completed_at: string | null;
}

export interface ArtifactPresence {
  raw_video: boolean;
  audio: boolean;
  transcript: boolean;
}

export interface TranscriptWord {
  start: number;
  end: number;
  word: string;
  probability?: number | null;
}

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
  words: TranscriptWord[];
}

export interface TranscriptSummary {
  language: string | null;
  duration: number | null;
  segment_count: number;
  preview_segments: TranscriptSegment[];
}

export interface FullTranscript {
  language?: string | null;
  language_probability?: number | null;
  duration?: number | null;
  model_size?: string;
  device_used?: string;
  compute_type_used?: string;
  segments: TranscriptSegment[];
}

export interface Project {
  id: string;
  user_id: string;
  title: string;
  source_type: SourceType | (string & {});
  source_url: string | null;
  original_filename: string | null;
  source_sha256: string | null;
  duration_seconds: number | null;
  clipping_mode: ClippingMode | (string & {});
  template_type: TemplateType | (string & {});
  render_config: Record<string, unknown>;
  status: ProjectStatus | (string & {});
  current_stage: string | null;
  progress_pct: number;
  failed_stage: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectDetail extends Project {
  stages: ProjectStage[];
  artifacts: ArtifactPresence;
  transcript_summary: TranscriptSummary | null;
}

export interface ProjectListResponse {
  items: Project[];
  total: number;
  limit: number;
  offset: number;
}

export interface ProjectAcceptedResponse {
  project: ProjectDetail;
  job_id: string | null;
  start_stage: string;
  message: string;
}

export interface YoutubeProjectCreateRequest {
  url: string;
  title?: string | null;
  clipping_mode: ClippingMode;
  template_type: TemplateType;
  render_config?: Record<string, unknown> | null;
}

export interface ProjectSseStage {
  stage_name: string;
  stage_order: number;
  status: string;
  attempt_count: number;
  artifact_key: string | null;
  duration_ms: number | null;
  error_detail: string | null;
}

export interface ProjectSsePayload {
  project_id: string;
  status: string;
  current_stage: string | null;
  progress_pct: number;
  failed_stage: string | null;
  error_message: string | null;
  duration_seconds: number | null;
  stages: ProjectSseStage[];
  timestamp: string;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) {
    return "—";
  }
  const total = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatTimestamp(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const hundredths = Math.floor((safe % 1) * 100);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(hundredths).padStart(2, "0")}`;
}

export function formatStageDurationMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const mins = Math.floor(ms / 60_000);
  const secs = Math.round((ms % 60_000) / 1000);
  return `${mins}m ${secs}s`;
}
