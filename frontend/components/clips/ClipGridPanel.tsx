"use client";

import React, { useMemo, useState } from "react";
import { Film, Loader2, PlayCircle, RefreshCw } from "lucide-react";

import type { Clip, ClipListResponse } from "@/lib/clips/types";

import { ClipCard } from "./ClipCard";

type ClipFilter = "all" | "rendered" | "planned" | "failed";

interface ClipGridPanelProps {
  clipList: ClipListResponse | null;
  loading: boolean;
  busy: boolean;
  onRefresh: () => void;
  onRenderNextBatch: (batchSize: number) => void;
  onRenderAllRemaining: () => void;
  onPreviewClip: (clip: Clip) => void;
  onRenderClip: (clip: Clip, forceRerender: boolean) => void;
  onDeleteClip: (clip: Clip) => void;
}

export function ClipGridPanel({
  clipList,
  loading,
  busy,
  onRefresh,
  onRenderNextBatch,
  onRenderAllRemaining,
  onPreviewClip,
  onRenderClip,
  onDeleteClip,
}: ClipGridPanelProps) {
  const [filter, setFilter] = useState<ClipFilter>("all");

  const items = useMemo(() => clipList?.items ?? [], [clipList]);
  const filtered = useMemo(() => {
    if (filter === "all") return items;
    if (filter === "planned") {
      return items.filter((c) => c.status === "planned" || c.status === "queued");
    }
    return items.filter((c) => c.status === filter);
  }, [items, filter]);

  const unrenderedCount = items.filter((c) => c.status !== "rendered").length;

  return (
    <section className="rounded-2xl border border-white/[0.08] bg-[#0f0f17]/95 p-5 sm:p-6">
      <div className="flex flex-col gap-4 border-b border-white/[0.07] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <Film className="h-4 w-4 text-violet-400" />
            Generated 9:16 Clips
          </h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-3 font-mono text-[11px] text-zinc-400">
            <span>Total: {clipList?.total ?? 0}</span>
            <span className="text-emerald-300">
              Rendered: {clipList?.rendered_count ?? 0}
            </span>
            <span className="text-zinc-300">
              Planned: {clipList?.planned_count ?? 0}
            </span>
            <span className="text-rose-300">
              Failed: {clipList?.failed_count ?? 0}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/[0.08] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>

          {unrenderedCount > 0 && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => onRenderNextBatch(3)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-cyan-500 disabled:opacity-50"
              >
                {busy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <PlayCircle className="h-3.5 w-3.5" />
                )}
                Render Next Batch (3)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onRenderAllRemaining}
                className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/35 bg-violet-500/15 px-3 py-1.5 text-xs font-semibold text-violet-200 transition-colors hover:bg-violet-500/25 disabled:opacity-50"
              >
                Render All Remaining ({unrenderedCount})
              </button>
            </>
          )}
        </div>
      </div>

      {/* Filter Tabs */}
      {items.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          {(["all", "rendered", "planned", "failed"] as const).map((tab) => {
            const count =
              tab === "all"
                ? items.length
                : tab === "planned"
                  ? items.filter((c) => c.status === "planned" || c.status === "queued").length
                  : items.filter((c) => c.status === tab).length;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`rounded-full border px-3 py-1 text-[11px] font-medium capitalize transition-colors ${
                  filter === tab
                    ? "border-violet-500/45 bg-violet-500/15 text-violet-200"
                    : "border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {tab} <span className="ml-1 font-mono text-[10px] opacity-75">{count}</span>
              </button>
            );
          })}
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="mt-6 flex items-center justify-center py-12 text-xs text-zinc-400">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-violet-400" />
          Loading clips...
        </div>
      ) : items.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-white/10 bg-[#0a0a11]/60 px-6 py-12 text-center">
          <Film className="mx-auto h-7 w-7 text-zinc-600" />
          <p className="mt-2.5 text-sm font-medium text-zinc-300">
            No clips planned yet
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Configure your target slice length and 9:16 template above, then
            click <strong>Slice &amp; Render Batch</strong>.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-white/10 bg-[#0a0a11]/60 px-6 py-10 text-center text-xs text-zinc-500">
          No clips match the <span className="capitalize">{filter}</span> filter.
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtered.map((clip) => (
            <ClipCard
              key={clip.id}
              clip={clip}
              busy={busy}
              onPreview={onPreviewClip}
              onRender={onRenderClip}
              onDelete={onDeleteClip}
            />
          ))}
        </div>
      )}
    </section>
  );
}
