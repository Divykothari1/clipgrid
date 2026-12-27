"use client";

import React, { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Loader2,
  Scissors,
  SlidersHorizontal,
} from "lucide-react";

import { FormAlert } from "@/components/auth/FormAlert";
import { ApiError } from "@/lib/apiClient";
import { sliceProject } from "@/lib/clips/api";
import {
  FACECAM_PRESETS,
  type FacecamBox,
  type SliceRequest,
} from "@/lib/clips/types";
import type { TemplateType } from "@/lib/projects/types";

interface SlicerConfigPanelProps {
  projectId: string;
  initialTemplate?: TemplateType | string;
  disabled?: boolean;
  hasExistingClips?: boolean;
  onJobQueued: (message: string) => void;
}

const SLICE_PRESETS = [30, 45, 60, 90];
const BATCH_OPTIONS: Array<{ label: string; value: number | "all" }> = [
  { label: "1", value: 1 },
  { label: "3", value: 3 },
  { label: "5", value: 5 },
  { label: "All", value: "all" },
];

export function SlicerConfigPanel({
  projectId,
  initialTemplate = "auto",
  disabled = false,
  hasExistingClips = false,
  onJobQueued,
}: SlicerConfigPanelProps) {
  const normalizedInitial: TemplateType =
    initialTemplate === "gaming_split" ||
    initialTemplate === "cinema_center" ||
    initialTemplate === "auto"
      ? initialTemplate
      : "auto";

  const [targetSeconds, setTargetSeconds] = useState(45);
  const [templateType, setTemplateType] =
    useState<TemplateType>(normalizedInitial);
  const [activePreset, setActivePreset] = useState<string>("top_left");
  const [facecamBox, setFacecamBox] = useState<FacecamBox>(
    FACECAM_PRESETS.top_left.box
  );
  const [showFineTune, setShowFineTune] = useState(false);
  const [blurStrength, setBlurStrength] = useState(24);
  const [showPartBadge, setShowPartBadge] = useState(true);
  const [showCaptions, setShowCaptions] = useState(true);
  const [batchChoice, setBatchChoice] = useState<number | "all">(3);
  const [skipRender, setSkipRender] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function selectFacecamPreset(key: string) {
    const preset = FACECAM_PRESETS[key];
    if (!preset) return;
    setActivePreset(key);
    setFacecamBox({ ...preset.box });
  }

  function updateBoxField(field: keyof FacecamBox, raw: string) {
    const parsed = Number.parseFloat(raw);
    if (!Number.isFinite(parsed)) return;
    setActivePreset("custom");
    setFacecamBox((prev) => ({
      ...prev,
      [field]: Math.max(0, Math.min(field === "x" || field === "y" ? 0.95 : 1, parsed)),
    }));
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    const clampedTarget = Math.round(targetSeconds);
    if (!Number.isFinite(clampedTarget) || clampedTarget < 15 || clampedTarget > 180) {
      setError("Target clip length must be between 15 and 180 seconds.");
      return;
    }

    const payload: SliceRequest = {
      target_seconds: clampedTarget,
      template_type: templateType,
      facecam_box: templateType === "gaming_split" ? facecamBox : null,
      blur_strength: blurStrength,
      show_part_badge: showPartBadge,
      show_captions: showCaptions,
      render_batch_size: batchChoice === "all" ? 3 : batchChoice,
      render_all: batchChoice === "all",
      skip_render: skipRender,
    };

    setSubmitting(true);
    try {
      const res = await sliceProject(projectId, payload);
      onJobQueued(res.message);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.detail
          : "Could not queue slicing job. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  const busy = disabled || submitting;

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl border border-white/[0.08] bg-[#0f0f17]/95 p-5 sm:p-6"
    >
      <div className="flex flex-col gap-1 border-b border-white/[0.07] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <Scissors className="h-4 w-4 text-cyan-400" />
            Sequential Slicer &amp; 9:16 Template Config
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Cuts snap to sentence endings and pause gaps using your saved
            transcript.
          </p>
        </div>
        {hasExistingClips && (
          <span className="rounded-full border border-amber-500/25 bg-amber-500/10 px-2.5 py-0.5 text-[10px] font-medium text-amber-300">
            Re-slicing replaces current clip plan
          </span>
        )}
      </div>

      <FormAlert message={error} className="mt-4" />

      <div className="mt-5 grid gap-6 lg:grid-cols-12">
        {/* Left column: Slice length + Template picker */}
        <div className="space-y-5 lg:col-span-7">
          {/* Target Clip Length */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <label
                htmlFor="slice-target-seconds"
                className="text-xs font-medium text-zinc-300"
              >
                Target Clip Length
              </label>
              <span className="font-mono text-[11px] text-zinc-500">
                15–180s
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {SLICE_PRESETS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  disabled={busy}
                  onClick={() => setTargetSeconds(sec)}
                  className={`rounded-lg border px-3.5 py-2 font-mono text-xs font-medium transition-colors disabled:opacity-50 ${
                    targetSeconds === sec
                      ? "border-cyan-500/50 bg-cyan-500/15 text-cyan-200"
                      : "border-white/10 bg-[#0a0a11] text-zinc-300 hover:border-white/20"
                  }`}
                >
                  {sec}s
                </button>
              ))}
              <div className="flex items-center gap-1.5 pl-1">
                <input
                  id="slice-target-seconds"
                  type="number"
                  min={15}
                  max={180}
                  disabled={busy}
                  value={targetSeconds}
                  onChange={(e) =>
                    setTargetSeconds(Number.parseInt(e.target.value, 10) || 15)
                  }
                  className="w-20 rounded-lg border border-white/10 bg-[#0a0a11] px-2.5 py-2 font-mono text-xs text-zinc-100 focus:border-cyan-500/60 focus:outline-none focus:ring-2 focus:ring-cyan-500/20 disabled:opacity-50"
                />
                <span className="text-xs text-zinc-500">sec</span>
              </div>
            </div>
          </div>

          {/* 9:16 Template Selector */}
          <div>
            <p className="mb-2 text-xs font-medium text-zinc-300">
              9:16 Vertical Template
            </p>
            <div className="grid gap-2.5 sm:grid-cols-3">
              {/* Auto */}
              <button
                type="button"
                disabled={busy}
                onClick={() => setTemplateType("auto")}
                className={`flex flex-col items-center rounded-xl border p-3 text-center transition-colors disabled:opacity-50 ${
                  templateType === "auto"
                    ? "border-indigo-400/60 bg-indigo-500/10"
                    : "border-white/10 bg-[#0a0a11] hover:border-white/20"
                }`}
              >
                <div className="flex aspect-[9/16] w-11 items-center justify-center rounded-md border border-dashed border-white/25 bg-white/[0.03] font-mono text-[8px] text-zinc-300">
                  AUTO
                </div>
                <span className="mt-2 text-xs font-semibold text-white">
                  Auto
                </span>
                <span className="mt-0.5 text-[10px] leading-snug text-zinc-400">
                  Maps to Cinema Center in Phase 3
                </span>
              </button>

              {/* Cinema Center */}
              <button
                type="button"
                disabled={busy}
                onClick={() => setTemplateType("cinema_center")}
                className={`flex flex-col items-center rounded-xl border p-3 text-center transition-colors disabled:opacity-50 ${
                  templateType === "cinema_center"
                    ? "border-cyan-400/60 bg-cyan-500/10"
                    : "border-white/10 bg-[#0a0a11] hover:border-white/20"
                }`}
              >
                <div className="flex aspect-[9/16] w-11 flex-col overflow-hidden rounded-md border border-white/15">
                  <div className="h-[30%] bg-white/[0.06]" />
                  <div className="flex h-[40%] items-center justify-center border-y border-white/15 bg-indigo-500/40 font-mono text-[7px] text-indigo-100">
                    16:9
                  </div>
                  <div className="h-[30%] bg-white/[0.06]" />
                </div>
                <span className="mt-2 text-xs font-semibold text-white">
                  Cinema Center
                </span>
                <span className="mt-0.5 text-[10px] leading-snug text-zinc-400">
                  Best for talking head, podcasts &amp; movies
                </span>
              </button>

              {/* Gaming Split */}
              <button
                type="button"
                disabled={busy}
                onClick={() => setTemplateType("gaming_split")}
                className={`flex flex-col items-center rounded-xl border p-3 text-center transition-colors disabled:opacity-50 ${
                  templateType === "gaming_split"
                    ? "border-violet-400/60 bg-violet-500/10"
                    : "border-white/10 bg-[#0a0a11] hover:border-white/20"
                }`}
              >
                <div className="flex aspect-[9/16] w-11 flex-col overflow-hidden rounded-md border border-white/15">
                  <div className="flex h-[30%] items-center justify-center border-b border-white/10 bg-violet-500/40 font-mono text-[6px] text-violet-100">
                    30%
                  </div>
                  <div className="flex h-[40%] items-center justify-center border-b border-white/10 bg-cyan-500/40 font-mono text-[6px] text-cyan-100">
                    40%
                  </div>
                  <div className="flex h-[30%] items-center justify-center bg-white/10 font-mono text-[6px] text-zinc-300">
                    30%
                  </div>
                </div>
                <span className="mt-2 text-xs font-semibold text-white">
                  Gaming Split
                </span>
                <span className="mt-0.5 text-[10px] leading-snug text-zinc-400">
                  30% facecam / 40% gameplay / 30% captions
                </span>
              </button>
            </div>
          </div>

          {/* Facecam Presets (only for gaming_split) */}
          {templateType === "gaming_split" && (
            <div className="rounded-xl border border-violet-500/25 bg-violet-500/[0.05] p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-violet-200">
                  Facecam Corner Presets
                </p>
                <button
                  type="button"
                  onClick={() => setShowFineTune((prev) => !prev)}
                  className="inline-flex items-center gap-1 font-mono text-[10px] text-zinc-300 hover:text-white"
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  Fine-tune
                  {showFineTune ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                </button>
              </div>

              <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {Object.entries(FACECAM_PRESETS).map(([key, preset]) => (
                  <button
                    key={key}
                    type="button"
                    disabled={busy}
                    onClick={() => selectFacecamPreset(key)}
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                      activePreset === key
                        ? "border-violet-400/70 bg-violet-500/20 text-white"
                        : "border-white/10 bg-[#0b0b12] text-zinc-300 hover:border-white/20"
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              {showFineTune && (
                <div className="mt-3 grid grid-cols-4 gap-2 border-t border-white/10 pt-3">
                  {(["x", "y", "w", "h"] as const).map((field) => (
                    <div key={field}>
                      <label className="mb-1 block font-mono text-[10px] uppercase text-zinc-400">
                        {field}
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min={field === "x" || field === "y" ? 0 : 0.06}
                        max={field === "x" || field === "y" ? 0.95 : 1}
                        value={facecamBox[field]}
                        onChange={(e) => updateBoxField(field, e.target.value)}
                        className="w-full rounded-md border border-white/10 bg-[#0a0a11] px-2 py-1 font-mono text-[11px] text-zinc-100 focus:border-violet-500/60 focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right column: Style toggles, blur, batch size & CTA */}
        <div className="flex flex-col justify-between space-y-5 rounded-xl border border-white/[0.07] bg-[#0a0a11]/80 p-4 lg:col-span-5">
          <div className="space-y-4">
            {/* Blur strength */}
            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <label
                  htmlFor="blur-strength"
                  className="font-medium text-zinc-300"
                >
                  Background Blur Strength
                </label>
                <span className="font-mono text-cyan-300">{blurStrength}</span>
              </div>
              <input
                id="blur-strength"
                type="range"
                min={4}
                max={40}
                step={2}
                disabled={busy}
                value={blurStrength}
                onChange={(e) =>
                  setBlurStrength(Number.parseInt(e.target.value, 10))
                }
                className="w-full accent-violet-500"
              />
            </div>

            {/* Overlay Toggles */}
            <div className="space-y-2.5">
              <label className="flex cursor-pointer items-center justify-between rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-xs text-zinc-200">
                <span>PART X/N top badge</span>
                <input
                  type="checkbox"
                  checked={showPartBadge}
                  disabled={busy}
                  onChange={(e) => setShowPartBadge(e.target.checked)}
                  className="h-4 w-4 rounded border-white/20 accent-violet-500"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-xs text-zinc-200">
                <span>Animated .ass captions</span>
                <input
                  type="checkbox"
                  checked={showCaptions}
                  disabled={busy}
                  onChange={(e) => setShowCaptions(e.target.checked)}
                  className="h-4 w-4 rounded border-white/20 accent-cyan-500"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-xs text-zinc-300">
                <span>Plan only (skip render)</span>
                <input
                  type="checkbox"
                  checked={skipRender}
                  disabled={busy}
                  onChange={(e) => setSkipRender(e.target.checked)}
                  className="h-4 w-4 rounded border-white/20 accent-indigo-500"
                />
              </label>
            </div>

            {/* Batch size selector */}
            {!skipRender && (
              <div>
                <p className="mb-1.5 text-xs font-medium text-zinc-300">
                  Initial Render Batch
                </p>
                <div className="grid grid-cols-4 gap-1.5">
                  {BATCH_OPTIONS.map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      disabled={busy}
                      onClick={() => setBatchChoice(opt.value)}
                      className={`rounded-lg border py-1.5 font-mono text-xs font-medium transition-colors ${
                        batchChoice === opt.value
                          ? "border-violet-500/50 bg-violet-500/20 text-violet-100"
                          : "border-white/10 bg-[#0d0d15] text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-violet-600/25 transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Scissors className="h-4 w-4" />
            )}
            {submitting
              ? "Queueing..."
              : skipRender
                ? "Plan Slices Only"
                : "Slice & Render Batch"}
          </button>
        </div>
      </div>
    </form>
  );
}
