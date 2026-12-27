"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Loader2,
  SkipForward,
} from "lucide-react";

import {
  formatStageDurationMs,
  type ProjectStage,
} from "@/lib/projects/types";

const STAGE_META: Record<string, { label: string; description: string; phase3Plus?: boolean }> = {
  DOWNLOAD: {
    label: "DOWNLOAD",
    description: "Stream upload checkpoint or yt-dlp video fetch + ffprobe metadata.",
  },
  EXTRACT_AUDIO: {
    label: "EXTRACT_AUDIO",
    description: "FFmpeg mono 16 kHz PCM WAV extraction for speech recognition.",
  },
  TRANSCRIBE: {
    label: "TRANSCRIBE",
    description: "faster-whisper transcription with word timestamps & VAD filter.",
  },
  DETECT_OR_SLICE: {
    label: "DETECT_OR_SLICE",
    description: "Sequential slicer (30/45/60s) or AI highlight moment detection.",
    phase3Plus: true,
  },
  RENDER_9x16: {
    label: "RENDER_9x16",
    description: "Composite vertical gaming_split or cinema_center MP4 clips.",
    phase3Plus: true,
  },
  READY: {
    label: "READY",
    description: "Clips ready for preview, download, and social scheduling.",
    phase3Plus: true,
  },
};

interface PipelineStepperProps {
  stages: ProjectStage[];
  projectStatus: string;
}

export function PipelineStepper({
  stages,
  projectStatus,
}: PipelineStepperProps) {
  const [expandedErrors, setExpandedErrors] = useState<Record<string, boolean>>({});
  const ordered = [...stages].sort((a, b) => a.stage_order - b.stage_order);

  function toggleError(stageName: string) {
    setExpandedErrors((prev) => ({ ...prev, [stageName]: !prev[stageName] }));
  }

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#0f0f17]/90 p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-white">
            Checkpointed Pipeline Stages
          </h2>
          <p className="text-xs text-zinc-400">
            Completed stages with saved artifacts are skipped automatically on
            retry.
          </p>
        </div>
        {projectStatus === "transcribed" && (
          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[10px] font-medium text-emerald-300">
            Phase 2 Complete
          </span>
        )}
      </div>

      <ol className="space-y-2.5">
        {ordered.map((stage, idx) => {
          const meta = STAGE_META[stage.stage_name] ?? {
            label: stage.stage_name,
            description: "Pipeline stage",
          };
          const isPendingFuture =
            Boolean(meta.phase3Plus) && stage.status === "pending";
          const isErrorExpanded =
            expandedErrors[stage.stage_name] ?? stage.status === "failed";

          const statusStyles =
            stage.status === "completed"
              ? "border-emerald-500/25 bg-emerald-500/[0.05]"
              : stage.status === "running"
                ? "border-cyan-500/40 bg-cyan-500/[0.07]"
                : stage.status === "failed"
                  ? "border-rose-500/35 bg-rose-500/[0.07]"
                  : "border-white/[0.07] bg-[#0a0a11]/70";

          const badgeStyles =
            stage.status === "completed"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
              : stage.status === "running"
                ? "border-cyan-500/30 bg-cyan-500/10 text-cyan-300"
                : stage.status === "failed"
                  ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
                  : stage.status === "skipped"
                    ? "border-zinc-600/40 bg-zinc-700/20 text-zinc-300"
                    : "border-white/10 bg-white/[0.03] text-zinc-400";

          return (
            <li
              key={stage.stage_name}
              className={`rounded-xl border p-3.5 transition-colors ${statusStyles}`}
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 shrink-0">
                    {stage.status === "completed" ? (
                      <CheckCircle2 className="h-4.5 w-4.5 text-emerald-400" />
                    ) : stage.status === "running" ? (
                      <Loader2 className="h-4.5 w-4.5 animate-spin text-cyan-400" />
                    ) : stage.status === "failed" ? (
                      <AlertCircle className="h-4.5 w-4.5 text-rose-400" />
                    ) : stage.status === "skipped" ? (
                      <SkipForward className="h-4.5 w-4.5 text-zinc-400" />
                    ) : (
                      <Circle className="h-4.5 w-4.5 text-zinc-600" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[10px] text-zinc-500">
                        0{idx + 1}
                      </span>
                      <span className="font-mono text-xs font-semibold text-white">
                        {meta.label}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${badgeStyles}`}
                      >
                        {isPendingFuture && projectStatus === "transcribed"
                          ? "Phase 3+ pending"
                          : stage.status}
                      </span>
                      {stage.attempt_count > 0 && (
                        <span className="font-mono text-[10px] text-zinc-500">
                          attempts: {stage.attempt_count}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      {meta.description}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 pl-7 sm:pl-0">
                  {stage.duration_ms !== null && (
                    <span className="font-mono text-[11px] text-zinc-400">
                      {formatStageDurationMs(stage.duration_ms)}
                    </span>
                  )}
                  {stage.error_detail && (
                    <button
                      type="button"
                      onClick={() => toggleError(stage.stage_name)}
                      className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-500/20"
                    >
                      Error
                      {isErrorExpanded ? (
                        <ChevronUp className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )}
                    </button>
                  )}
                </div>
              </div>

              {stage.error_detail && isErrorExpanded && (
                <div className="mt-3 rounded-lg border border-rose-500/25 bg-black/40 p-3 font-mono text-[11px] leading-relaxed text-rose-200">
                  {stage.error_detail}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
