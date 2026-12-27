"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Film,
  Loader2,
  Play,
  RotateCcw,
  Trash2,
} from "lucide-react";

import { getClipDownloadUrl, getClipThumbnailUrl } from "@/lib/clips/api";
import { formatFileSize, type Clip } from "@/lib/clips/types";
import {
  formatDuration,
  formatStageDurationMs,
  formatTimestamp,
} from "@/lib/projects/types";

interface ClipCardProps {
  clip: Clip;
  busy?: boolean;
  onPreview: (clip: Clip) => void;
  onRender: (clip: Clip, forceRerender: boolean) => void;
  onDelete: (clip: Clip) => void;
}

const CLIP_STATUS_STYLE: Record<
  string,
  { label: string; className: string; icon: React.ComponentType<{ className?: string }> }
> = {
  planned: {
    label: "Planned",
    className: "border-white/15 bg-white/[0.04] text-zinc-300",
    icon: Clock,
  },
  queued: {
    label: "Queued",
    className: "border-indigo-500/30 bg-indigo-500/10 text-indigo-300",
    icon: Clock,
  },
  rendering: {
    label: "Rendering",
    className: "border-cyan-500/35 bg-cyan-500/15 text-cyan-200",
    icon: Loader2,
  },
  rendered: {
    label: "Rendered",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
    icon: CheckCircle2,
  },
  failed: {
    label: "Failed",
    className: "border-rose-500/35 bg-rose-500/15 text-rose-300",
    icon: AlertCircle,
  },
};

export function ClipCard({
  clip,
  busy = false,
  onPreview,
  onRender,
  onDelete,
}: ClipCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [showError, setShowError] = useState(false);

  const meta = CLIP_STATUS_STYLE[clip.status] ?? CLIP_STATUS_STYLE.planned;
  const StatusIcon = meta.icon;
  const isRendered = clip.status === "rendered" && clip.can_stream;
  const isRendering = clip.status === "rendering";
  const thumbUrl =
    clip.has_thumbnail && !imgFailed
      ? getClipThumbnailUrl(clip.id, clip.updated_at)
      : null;

  return (
    <article className="flex flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0e0e16]/95 transition-colors hover:border-violet-500/35">
      {/* Vertical 9:16 Thumbnail Area */}
      <div className="relative aspect-[9/16] w-full overflow-hidden bg-[#07070c]">
        {thumbUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={thumbUrl}
            alt={clip.title}
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-b from-[#11111a] to-[#08080e] p-4 text-center">
            {isRendering ? (
              <Loader2 className="h-8 w-8 animate-spin text-cyan-400" />
            ) : (
              <Film className="h-8 w-8 text-zinc-600" />
            )}
            <span className="font-mono text-[11px] font-semibold text-zinc-300">
              PART {clip.part_number}/{clip.total_parts}
            </span>
            <span className="font-mono text-[10px] text-zinc-500">
              {clip.template_type}
            </span>
          </div>
        )}

        {/* Top badges */}
        <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex items-center justify-between gap-2">
          <span className="rounded-md bg-black/70 px-2 py-0.5 font-mono text-[10px] font-semibold text-white backdrop-blur-sm">
            {clip.part_number}/{clip.total_parts}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium backdrop-blur-sm ${meta.className}`}
          >
            <StatusIcon
              className={`h-2.5 w-2.5 ${isRendering ? "animate-spin" : ""}`}
            />
            {meta.label}
          </span>
        </div>

        {/* Play overlay button for rendered clips */}
        {isRendered && (
          <button
            type="button"
            onClick={() => onPreview(clip)}
            aria-label={`Preview ${clip.title}`}
            className="group absolute inset-0 flex items-center justify-center bg-black/0 transition-colors hover:bg-black/35"
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-full border border-white/25 bg-black/60 text-white opacity-90 shadow-xl backdrop-blur-sm transition-transform group-hover:scale-105 group-hover:bg-violet-600/85">
              <Play className="ml-0.5 h-5 w-5 fill-current" />
            </span>
          </button>
        )}

        {/* Bottom time overlay */}
        <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5 flex items-center justify-between text-[10px] font-mono">
          <span className="rounded bg-black/75 px-1.5 py-0.5 text-zinc-200 backdrop-blur-sm">
            {formatTimestamp(clip.start_seconds).slice(0, 7)} →{" "}
            {formatTimestamp(clip.end_seconds).slice(0, 7)}
          </span>
          <span className="rounded bg-black/75 px-1.5 py-0.5 text-cyan-300 backdrop-blur-sm">
            {formatDuration(clip.duration_seconds)}
          </span>
        </div>
      </div>

      {/* Metadata & Actions */}
      <div className="flex flex-1 flex-col justify-between p-3.5">
        <div>
          <h3 className="line-clamp-2 text-xs font-semibold leading-snug text-white">
            {clip.title}
          </h3>

          <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
            <span className="rounded border border-white/10 bg-white/[0.03] px-1.5 py-0.5 text-zinc-300">
              {clip.template_type}
            </span>
            {clip.encoder_used && (
              <span
                className={`rounded border px-1.5 py-0.5 ${
                  clip.encoder_used === "h264_nvenc"
                    ? "border-cyan-500/30 bg-cyan-500/10 text-cyan-300"
                    : "border-white/10 bg-white/[0.03] text-zinc-400"
                }`}
              >
                {clip.encoder_used}
              </span>
            )}
          </div>

          <div className="mt-2 flex items-center justify-between font-mono text-[10px] text-zinc-500">
            <span>{formatFileSize(clip.file_size_bytes)}</span>
            <span>
              {clip.render_duration_ms !== null
                ? formatStageDurationMs(clip.render_duration_ms)
                : "—"}
            </span>
          </div>

          {clip.error_detail && (
            <div className="mt-2">
              <button
                type="button"
                onClick={() => setShowError((prev) => !prev)}
                className="inline-flex items-center gap-1 text-[10px] font-medium text-rose-300 hover:text-rose-200"
              >
                Error detail
                {showError ? (
                  <ChevronUp className="h-3 w-3" />
                ) : (
                  <ChevronDown className="h-3 w-3" />
                )}
              </button>
              {showError && (
                <p className="mt-1 rounded-lg border border-rose-500/25 bg-rose-500/10 p-2 font-mono text-[10px] leading-snug text-rose-200">
                  {clip.error_detail}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-3">
          {isRendered ? (
            <>
              <button
                type="button"
                onClick={() => onPreview(clip)}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-violet-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-violet-500"
              >
                <Play className="h-3 w-3 fill-current" />
                Preview
              </button>
              <a
                href={getClipDownloadUrl(clip.id)}
                download
                aria-label={`Download ${clip.title}`}
                className="inline-flex items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] p-1.5 text-zinc-200 transition-colors hover:border-cyan-500/35 hover:bg-cyan-500/10 hover:text-cyan-200"
              >
                <Download className="h-3.5 w-3.5" />
              </a>
              <button
                type="button"
                disabled={busy || isRendering}
                onClick={() => onRender(clip, true)}
                aria-label={`Re-render ${clip.title}`}
                title="Re-render"
                className="inline-flex items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] p-1.5 text-zinc-300 transition-colors hover:bg-white/10 disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={busy || isRendering}
              onClick={() => onRender(clip, clip.status === "failed")}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-200 transition-colors hover:bg-cyan-500/20 disabled:opacity-40"
            >
              {isRendering ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Play className="h-3 w-3" />
              )}
              {isRendering ? "Rendering..." : clip.status === "failed" ? "Retry" : "Render"}
            </button>
          )}

          <button
            type="button"
            disabled={busy || isRendering}
            onClick={() => onDelete(clip)}
            aria-label={`Delete ${clip.title}`}
            className="inline-flex items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] p-1.5 text-zinc-400 transition-colors hover:border-rose-500/35 hover:bg-rose-500/10 hover:text-rose-200 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </article>
  );
}
