"use client";

import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Download, Loader2, RotateCcw, X } from "lucide-react";

import { getClipDownloadUrl, getClipStreamUrl } from "@/lib/clips/api";
import { formatFileSize, type Clip } from "@/lib/clips/types";
import {
  formatDuration,
  formatStageDurationMs,
  type TemplateType,
} from "@/lib/projects/types";

interface ClipPreviewModalProps {
  clip: Clip | null;
  busy?: boolean;
  onClose: () => void;
  onRerenderTemplate: (clip: Clip, templateType: TemplateType) => void;
}

export function ClipPreviewModal({
  clip,
  busy = false,
  onClose,
  onRerenderTemplate,
}: ClipPreviewModalProps) {
  const [targetTemplate, setTargetTemplate] =
    useState<TemplateType>("gaming_split");

  const otherTemplate: TemplateType =
    clip?.template_type === "gaming_split" ? "cinema_center" : "gaming_split";

  useEffect(() => {
    if (clip) {
      setTargetTemplate(otherTemplate);
    }
  }, [clip, otherTemplate]);

  return (
    <AnimatePresence>
      {clip && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clip-preview-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/80 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.16 }}
            className="relative z-10 grid max-h-[92vh] w-full max-w-4xl gap-6 overflow-y-auto rounded-2xl border border-white/10 bg-[#0f0f17] p-5 shadow-2xl shadow-black/80 md:grid-cols-12 sm:p-6"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="absolute right-4 top-4 rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>

            {/* 9:16 Video Player */}
            <div className="flex items-center justify-center md:col-span-6">
              <div className="aspect-[9/16] max-h-[75vh] w-auto overflow-hidden rounded-xl border border-white/15 bg-black shadow-2xl">
                <video
                  key={`${clip.id}-${clip.updated_at}`}
                  src={getClipStreamUrl(clip.id, clip.updated_at)}
                  controls
                  playsInline
                  preload="metadata"
                  className="h-full w-full bg-black object-contain"
                />
              </div>
            </div>

            {/* Metadata & Actions */}
            <div className="flex flex-col justify-between space-y-5 pr-4 md:col-span-6">
              <div className="space-y-4">
                <div>
                  <span className="inline-flex rounded-full border border-violet-500/30 bg-violet-500/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-violet-300">
                    PART {clip.part_number}/{clip.total_parts}
                  </span>
                  <h2
                    id="clip-preview-title"
                    className="mt-2.5 text-lg font-semibold leading-snug text-white"
                  >
                    {clip.title}
                  </h2>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-xl border border-white/[0.07] bg-[#090910] p-3">
                    <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                      Template
                    </p>
                    <p className="mt-0.5 font-mono font-semibold text-zinc-100">
                      {clip.template_type}
                    </p>
                  </div>
                  <div className="rounded-xl border border-white/[0.07] bg-[#090910] p-3">
                    <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                      Encoder
                    </p>
                    <p className="mt-0.5 font-mono font-semibold text-cyan-300">
                      {clip.encoder_used ?? "—"}
                    </p>
                  </div>
                  <div className="rounded-xl border border-white/[0.07] bg-[#090910] p-3">
                    <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                      Duration
                    </p>
                    <p className="mt-0.5 font-mono font-semibold text-zinc-100">
                      {formatDuration(clip.duration_seconds)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-white/[0.07] bg-[#090910] p-3">
                    <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                      Size / Render Time
                    </p>
                    <p className="mt-0.5 font-mono font-semibold text-zinc-100">
                      {formatFileSize(clip.file_size_bytes)} ·{" "}
                      {formatStageDurationMs(clip.render_duration_ms)}
                    </p>
                  </div>
                </div>

                {clip.transcript_excerpt && (
                  <div className="rounded-xl border border-white/[0.07] bg-[#090910] p-3.5">
                    <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                      Transcript Excerpt
                    </p>
                    <p className="text-xs leading-relaxed text-zinc-300">
                      {clip.transcript_excerpt}
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-3 border-t border-white/[0.08] pt-4">
                <a
                  href={getClipDownloadUrl(clip.id)}
                  download
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-violet-600/25 transition-all hover:brightness-110"
                >
                  <Download className="h-4 w-4" />
                  Download 1080×1920 MP4
                </a>

                <div className="rounded-xl border border-white/[0.08] bg-[#0a0a11] p-3">
                  <p className="mb-2 text-[11px] font-medium text-zinc-300">
                    Re-render with another template
                  </p>
                  <div className="flex items-center gap-2">
                    <select
                      value={targetTemplate || otherTemplate}
                      onChange={(e) =>
                        setTargetTemplate(e.target.value as TemplateType)
                      }
                      className="flex-1 rounded-lg border border-white/10 bg-[#0d0d16] px-2.5 py-1.5 font-mono text-xs text-zinc-200 focus:border-cyan-500/60 focus:outline-none"
                    >
                      <option value="cinema_center">cinema_center</option>
                      <option value="gaming_split">gaming_split</option>
                    </select>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onRerenderTemplate(clip, targetTemplate)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50"
                    >
                      {busy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RotateCcw className="h-3.5 w-3.5" />
                      )}
                      Re-render
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
