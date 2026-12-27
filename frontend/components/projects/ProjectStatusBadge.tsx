"use client";

import React from "react";
import { AlertCircle, CheckCircle2, Clock, Loader2, SkipForward } from "lucide-react";

const STATUS_META: Record<
  string,
  { label: string; className: string; icon: React.ComponentType<{ className?: string }> }
> = {
  queued: {
    label: "Queued",
    className: "border-indigo-500/30 bg-indigo-500/10 text-indigo-300",
    icon: Clock,
  },
  processing: {
    label: "Processing",
    className: "border-cyan-500/30 bg-cyan-500/10 text-cyan-300",
    icon: Loader2,
  },
  transcribed: {
    label: "Transcribed",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
    icon: CheckCircle2,
  },
  slicing: {
    label: "Slicing",
    className: "border-violet-500/30 bg-violet-500/10 text-violet-300",
    icon: Loader2,
  },
  rendering: {
    label: "Rendering",
    className: "border-cyan-500/30 bg-cyan-500/10 text-cyan-300",
    icon: Loader2,
  },
  partially_rendered: {
    label: "Partial Ready",
    className: "border-amber-500/30 bg-amber-500/10 text-amber-300",
    icon: CheckCircle2,
  },
  ready: {
    label: "Ready",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
    icon: CheckCircle2,
  },
  failed: {
    label: "Failed",
    className: "border-rose-500/30 bg-rose-500/10 text-rose-300",
    icon: AlertCircle,
  },
  cancelled: {
    label: "Cancelled",
    className: "border-zinc-600/40 bg-zinc-700/20 text-zinc-300",
    icon: SkipForward,
  },
};

export function ProjectStatusBadge({ status }: { status: string }) {
  const meta = STATUS_META[status] ?? {
    label: status,
    className: "border-white/10 bg-white/[0.04] text-zinc-300",
    icon: Clock,
  };
  const Icon = meta.icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${meta.className}`}
    >
      <Icon
        className={`h-3 w-3 ${
          status === "processing" || status === "slicing" || status === "rendering"
            ? "animate-spin"
            : ""
        }`}
      />
      {meta.label}
    </span>
  );
}

export function formatModeLabel(mode: string): string {
  if (mode === "ai_highlights") return "AI Highlights";
  if (mode === "sequential_slicer") return "Sequential Slicer";
  return mode;
}

export function formatTemplateLabel(template: string): string {
  if (template === "gaming_split") return "gaming_split";
  if (template === "cinema_center") return "cinema_center";
  if (template === "auto") return "auto";
  return template;
}
