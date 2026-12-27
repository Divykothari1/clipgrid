"use client";

import React, { useMemo, useState } from "react";
import {
  Clock,
  FileText,
  Globe,
  Loader2,
  Search,
} from "lucide-react";

import { FormAlert } from "@/components/auth/FormAlert";
import { ApiError } from "@/lib/apiClient";
import { getTranscript } from "@/lib/projects/api";
import {
  formatDuration,
  formatTimestamp,
  type FullTranscript,
  type TranscriptSegment,
  type TranscriptSummary,
} from "@/lib/projects/types";

interface TranscriptPanelProps {
  projectId: string;
  summary: TranscriptSummary | null;
}

export function TranscriptPanel({ projectId, summary }: TranscriptPanelProps) {
  const [query, setQuery] = useState("");
  const [fullData, setFullData] = useState<FullTranscript | null>(null);
  const [loadingFull, setLoadingFull] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedTs, setSelectedTs] = useState<number | null>(null);
  const [showRawJson, setShowRawJson] = useState(false);

  const segments: TranscriptSegment[] = useMemo(() => {
    if (fullData?.segments) return fullData.segments;
    return summary?.preview_segments ?? [];
  }, [fullData, summary]);

  const filteredSegments = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return segments;
    return segments.filter((seg) => seg.text.toLowerCase().includes(trimmed));
  }, [segments, query]);

  async function handleLoadFull() {
    setError(null);
    setLoadingFull(true);
    try {
      const data = await getTranscript(projectId);
      setFullData(data);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.detail
          : "Unable to load full transcript."
      );
    } finally {
      setLoadingFull(false);
    }
  }

  if (!summary && !fullData) {
    return null;
  }

  const totalSegments = fullData?.segments.length ?? summary?.segment_count ?? 0;
  const language = fullData?.language ?? summary?.language ?? "unknown";
  const duration = fullData?.duration ?? summary?.duration ?? null;
  const isPreviewOnly = !fullData && totalSegments > segments.length;

  return (
    <section className="rounded-2xl border border-white/[0.08] bg-[#0f0f17]/90 p-5 sm:p-6">
      <div className="flex flex-col gap-3 border-b border-white/[0.07] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <FileText className="h-4 w-4 text-cyan-400" />
            Transcript
          </h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-zinc-400">
            <span className="inline-flex items-center gap-1 font-mono">
              <Globe className="h-3.5 w-3.5 text-violet-400" />
              {language.toUpperCase()}
            </span>
            <span className="inline-flex items-center gap-1 font-mono">
              <Clock className="h-3.5 w-3.5 text-cyan-400" />
              {formatDuration(duration)}
            </span>
            <span className="font-mono">{totalSegments} segments</span>
            {fullData?.device_used && (
              <span className="rounded border border-white/10 bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                {fullData.model_size ?? "whisper"} · {fullData.device_used}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!fullData && (
            <button
              type="button"
              onClick={() => void handleLoadFull()}
              disabled={loadingFull}
              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-200 transition-colors hover:bg-cyan-500/20 disabled:opacity-50"
            >
              {loadingFull && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {loadingFull ? "Loading..." : "Load Full Transcript"}
            </button>
          )}
          {fullData && (
            <button
              type="button"
              onClick={() => setShowRawJson((prev) => !prev)}
              className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 font-mono text-[11px] text-zinc-300 transition-colors hover:bg-white/[0.08]"
            >
              {showRawJson ? "Segment View" : "Raw JSON"}
            </button>
          )}
        </div>
      </div>

      <FormAlert message={error} className="mt-4" />

      {!showRawJson ? (
        <div className="mt-4 space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search transcript segments..."
              className="w-full rounded-lg border border-white/10 bg-[#0a0a11] py-2 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-cyan-500/60 focus:outline-none focus:ring-2 focus:ring-cyan-500/15"
            />
          </div>

          {filteredSegments.length === 0 ? (
            <p className="rounded-lg border border-dashed border-white/10 bg-[#0a0a11]/60 p-4 text-center text-xs text-zinc-500">
              {segments.length === 0
                ? "No speech segments detected in this audio."
                : "No segments match your search."}
            </p>
          ) : (
            <ul className="max-h-96 space-y-1.5 overflow-y-auto pr-1">
              {filteredSegments.map((seg, idx) => {
                const isSelected = selectedTs === seg.start;
                return (
                  <li
                    key={`${seg.start}-${idx}`}
                    className={`flex items-start gap-3 rounded-lg border px-3 py-2 text-xs transition-colors ${
                      isSelected
                        ? "border-cyan-500/40 bg-cyan-500/[0.07]"
                        : "border-white/[0.05] bg-[#0a0a11]/80 hover:border-white/10"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedTs(seg.start)}
                      className="mt-0.5 shrink-0 rounded border border-violet-500/25 bg-violet-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-violet-300 transition-colors hover:bg-violet-500/20"
                    >
                      {formatTimestamp(seg.start)}
                    </button>
                    <p className="leading-relaxed text-zinc-200">{seg.text}</p>
                  </li>
                );
              })}
            </ul>
          )}

          {isPreviewOnly && (
            <p className="text-[11px] text-zinc-500">
              Showing first {segments.length} of {totalSegments} segments. Click{" "}
              <span className="text-cyan-300">Load Full Transcript</span> to fetch
              all segments and word timestamps.
            </p>
          )}
        </div>
      ) : (
        <pre className="mt-4 max-h-96 overflow-auto rounded-xl border border-white/10 bg-[#07070c] p-4 font-mono text-[11px] leading-relaxed text-zinc-300">
          {JSON.stringify(fullData, null, 2)}
        </pre>
      )}
    </section>
  );
}
