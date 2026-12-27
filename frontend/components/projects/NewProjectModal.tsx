"use client";

import React, { useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  FileVideo,
  Info,
  Loader2,
  Scissors,
  Sparkles,
  Upload,
  X,
  Youtube,
} from "lucide-react";

import { FormAlert } from "@/components/auth/FormAlert";
import { ApiError } from "@/lib/apiClient";
import { createYoutubeProject, uploadProject } from "@/lib/projects/api";
import type {
  ClippingMode,
  ProjectAcceptedResponse,
  TemplateType,
} from "@/lib/projects/types";

interface NewProjectModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (response: ProjectAcceptedResponse) => void;
}

const ACCEPTED_EXTS = [".mp4", ".mov", ".mkv", ".webm"];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function isLikelyYoutubeUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === "youtube.com" ||
      host === "www.youtube.com" ||
      host === "m.youtube.com" ||
      host === "music.youtube.com" ||
      host === "youtu.be" ||
      host === "www.youtu.be"
    );
  } catch {
    return false;
  }
}

export function NewProjectModal({
  open,
  onClose,
  onCreated,
}: NewProjectModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [tab, setTab] = useState<"upload" | "youtube">("upload");
  const [title, setTitle] = useState("");
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [clippingMode, setClippingMode] =
    useState<ClippingMode>("sequential_slicer");
  const [templateType, setTemplateType] = useState<TemplateType>("auto");
  const [uploadPct, setUploadPct] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function resetAndClose() {
    if (submitting) return;
    setError(null);
    setUploadPct(0);
    onClose();
  }

  function validateAndPickFile(file: File | undefined) {
    setError(null);
    if (!file) return;
    const dot = file.name.lastIndexOf(".");
    const ext = dot >= 0 ? file.name.slice(dot).toLowerCase() : "";
    if (!ACCEPTED_EXTS.includes(ext)) {
      setError(`Unsupported file type "${ext || "unknown"}". Use .mp4, .mov, .mkv, or .webm.`);
      return;
    }
    if (file.size === 0) {
      setError("Selected video file is empty.");
      return;
    }
    setSelectedFile(file);
    if (!title.trim()) {
      setTitle(file.name.replace(/\.[^.]+$/, ""));
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    if (tab === "upload") {
      if (!selectedFile) {
        setError("Please select or drop a video file to upload.");
        return;
      }
      setSubmitting(true);
      setUploadPct(0);
      try {
        const res = await uploadProject(
          selectedFile,
          title.trim() || null,
          clippingMode,
          templateType,
          (pct) => setUploadPct(pct)
        );
        setSelectedFile(null);
        setTitle("");
        setUploadPct(0);
        onCreated(res);
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.detail
            : "Video upload failed. Please try again."
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const trimmedUrl = youtubeUrl.trim();
    if (!isLikelyYoutubeUrl(trimmedUrl)) {
      setError("Please enter a valid YouTube URL (youtube.com or youtu.be).");
      return;
    }

    setSubmitting(true);
    try {
      const res = await createYoutubeProject({
        url: trimmedUrl,
        title: title.trim() || null,
        clipping_mode: clippingMode,
        template_type: templateType,
      });
      setYoutubeUrl("");
      setTitle("");
      onCreated(res);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.detail
          : "Could not create YouTube project. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-project-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={resetAndClose}
            className="absolute inset-0 bg-black/75 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            className="relative z-10 max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-white/10 bg-[#101018] p-6 shadow-2xl shadow-black/70"
          >
            <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] pb-4">
              <div>
                <h2
                  id="new-project-title"
                  className="text-lg font-semibold text-white"
                >
                  New Pipeline Project
                </h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Ingests media, extracts 16 kHz audio, and runs faster-whisper
                  transcription with checkpointed retry.
                </p>
              </div>
              <button
                type="button"
                onClick={resetAndClose}
                disabled={submitting}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/5 hover:text-white disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Source Tabs */}
            <div className="mt-5 grid grid-cols-2 gap-1.5 rounded-xl border border-white/[0.07] bg-[#0a0a10] p-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setTab("upload");
                  setError(null);
                }}
                className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                  tab === "upload"
                    ? "bg-violet-600/20 text-violet-200 ring-1 ring-violet-500/40"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
                Direct Video Upload
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setTab("youtube");
                  setError(null);
                }}
                className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                  tab === "youtube"
                    ? "bg-cyan-600/20 text-cyan-200 ring-1 ring-cyan-500/40"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Youtube className="h-3.5 w-3.5" />
                YouTube URL
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-5 space-y-5" noValidate>
              <FormAlert message={error} />

              {tab === "upload" ? (
                <div className="space-y-2.5">
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragActive(true);
                    }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragActive(false);
                      validateAndPickFile(e.dataTransfer.files?.[0]);
                    }}
                    onClick={() => fileInputRef.current?.click()}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-7 text-center transition-colors ${
                      dragActive
                        ? "border-violet-400 bg-violet-500/10"
                        : selectedFile
                          ? "border-cyan-500/40 bg-cyan-500/[0.06]"
                          : "border-white/15 bg-[#0a0a11] hover:border-violet-500/40 hover:bg-white/[0.02]"
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept={ACCEPTED_EXTS.join(",")}
                      className="hidden"
                      disabled={submitting}
                      onChange={(e) => validateAndPickFile(e.target.files?.[0])}
                    />
                    {selectedFile ? (
                      <>
                        <FileVideo className="h-7 w-7 text-cyan-400" />
                        <p className="mt-2 max-w-full truncate text-sm font-medium text-white">
                          {selectedFile.name}
                        </p>
                        <p className="mt-0.5 font-mono text-xs text-cyan-300/80">
                          {formatBytes(selectedFile.size)} · Click to replace
                        </p>
                      </>
                    ) : (
                      <>
                        <Upload className="h-7 w-7 text-violet-400" />
                        <p className="mt-2 text-sm font-medium text-zinc-200">
                          Drop a video file or click to browse
                        </p>
                        <p className="mt-0.5 text-xs text-zinc-500">
                          Supports .mp4, .mov, .mkv, .webm — zero YouTube cookie
                          issues
                        </p>
                      </>
                    )}
                  </div>

                  {submitting && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-zinc-400">
                        <span>Streaming upload to server...</span>
                        <span className="font-mono text-cyan-300">
                          {uploadPct}%
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-400 transition-all duration-150"
                          style={{ width: `${uploadPct}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <label
                    htmlFor="yt-url"
                    className="block text-xs font-medium text-zinc-300"
                  >
                    YouTube Video URL
                  </label>
                  <input
                    id="yt-url"
                    type="url"
                    disabled={submitting}
                    value={youtubeUrl}
                    onChange={(e) => setYoutubeUrl(e.target.value)}
                    placeholder="https://www.youtube.com/watch?v=..."
                    className="w-full rounded-lg border border-white/10 bg-[#0b0b12] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-cyan-500/70 focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
                  />
                  <div className="flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/[0.06] px-3 py-2 text-[11px] leading-snug text-amber-200/90">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span>
                      Public links are fetched via <code className="font-mono">yt-dlp</code>. If
                      YouTube triggers a bot-check or HTTP 403, use{" "}
                      <strong>Direct Video Upload</strong> instead.
                    </span>
                  </div>
                </div>
              )}

              {/* Optional Title */}
              <div>
                <label
                  htmlFor="project-title"
                  className="mb-1.5 block text-xs font-medium text-zinc-300"
                >
                  Title <span className="text-zinc-500">(optional)</span>
                </label>
                <input
                  id="project-title"
                  type="text"
                  maxLength={255}
                  disabled={submitting}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Valorant Ranked Highlights"
                  className="w-full rounded-lg border border-white/10 bg-[#0b0b12] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-violet-500/70 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
                />
              </div>

              {/* Clipping Mode (saved for Phase 3–4) */}
              <div>
                <p className="mb-2 text-xs font-medium text-zinc-300">
                  Clipping Mode{" "}
                  <span className="text-[11px] font-normal text-zinc-500">
                    (saved for Phases 3–4)
                  </span>
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setClippingMode("sequential_slicer")}
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      clippingMode === "sequential_slicer"
                        ? "border-cyan-500/50 bg-cyan-500/10"
                        : "border-white/10 bg-[#0b0b12] hover:border-white/20"
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold text-white">
                      <Scissors className="h-3.5 w-3.5 text-cyan-400" />
                      Sequential Slicer
                    </div>
                    <p className="mt-1 text-[11px] text-zinc-400">
                      30s / 45s / 60s parts snapped to sentences
                    </p>
                  </button>

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setClippingMode("ai_highlights")}
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      clippingMode === "ai_highlights"
                        ? "border-violet-500/50 bg-violet-500/10"
                        : "border-white/10 bg-[#0b0b12] hover:border-white/20"
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold text-white">
                      <Sparkles className="h-3.5 w-3.5 text-violet-400" />
                      AI Highlights
                    </div>
                    <p className="mt-1 text-[11px] text-zinc-400">
                      Audio peaks + LLM moment scoring
                    </p>
                  </button>
                </div>
              </div>

              {/* 9:16 Template Selector */}
              <div>
                <p className="mb-2 text-xs font-medium text-zinc-300">
                  9:16 Template{" "}
                  <span className="text-[11px] font-normal text-zinc-500">
                    (render_config preset)
                  </span>
                </p>
                <div className="grid grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setTemplateType("auto")}
                    className={`flex flex-col items-center rounded-xl border p-2.5 text-center transition-colors ${
                      templateType === "auto"
                        ? "border-indigo-400/60 bg-indigo-500/10"
                        : "border-white/10 bg-[#0b0b12] hover:border-white/20"
                    }`}
                  >
                    <div className="flex aspect-[9/16] w-9 items-center justify-center rounded border border-dashed border-white/25 bg-white/[0.03] font-mono text-[8px] text-zinc-300">
                      AUTO
                    </div>
                    <span className="mt-2 text-[11px] font-medium text-zinc-200">
                      Auto
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setTemplateType("gaming_split")}
                    className={`flex flex-col items-center rounded-xl border p-2.5 text-center transition-colors ${
                      templateType === "gaming_split"
                        ? "border-violet-400/60 bg-violet-500/10"
                        : "border-white/10 bg-[#0b0b12] hover:border-white/20"
                    }`}
                  >
                    <div className="flex aspect-[9/16] w-9 flex-col overflow-hidden rounded border border-white/15">
                      <div className="h-[30%] border-b border-white/10 bg-violet-500/35" />
                      <div className="h-[40%] border-b border-white/10 bg-cyan-500/35" />
                      <div className="h-[30%] bg-white/10" />
                    </div>
                    <span className="mt-2 text-[11px] font-medium text-zinc-200">
                      Gaming 30/40/30
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setTemplateType("cinema_center")}
                    className={`flex flex-col items-center rounded-xl border p-2.5 text-center transition-colors ${
                      templateType === "cinema_center"
                        ? "border-cyan-400/60 bg-cyan-500/10"
                        : "border-white/10 bg-[#0b0b12] hover:border-white/20"
                    }`}
                  >
                    <div className="flex aspect-[9/16] w-9 flex-col overflow-hidden rounded border border-white/15">
                      <div className="h-[30%] bg-white/[0.06]" />
                      <div className="h-[40%] border-y border-white/15 bg-indigo-500/40" />
                      <div className="h-[30%] bg-white/[0.06]" />
                    </div>
                    <span className="mt-2 text-[11px] font-medium text-zinc-200">
                      Cinema Center
                    </span>
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] pt-4">
                <button
                  type="button"
                  onClick={resetAndClose}
                  disabled={submitting}
                  className="rounded-lg border border-white/10 bg-white/[0.03] px-4 py-2 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.07] disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-violet-600/25 transition-all hover:brightness-110 disabled:opacity-60"
                >
                  {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {submitting
                    ? tab === "upload"
                      ? `Uploading ${uploadPct}%...`
                      : "Queueing..."
                    : "Start Pipeline"}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
