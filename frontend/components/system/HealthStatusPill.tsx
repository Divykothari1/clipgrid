"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Database, Layers, RefreshCw, Server, WifiOff } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";

import { fetchBackendHealth, type HealthResult } from "@/lib/system/health";

interface HealthStatusPillProps {
  /** Show interactive popover with Postgres & Redis latency details on click. */
  interactive?: boolean;
  /** Polling interval in ms (defaults to 30s). */
  pollIntervalMs?: number;
  className?: string;
}

export function HealthStatusPill({
  interactive = true,
  pollIntervalMs = 30000,
  className = "",
}: HealthStatusPillProps) {
  const [result, setResult] = useState<HealthResult | null>(null);
  const [checking, setChecking] = useState(true);
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  const checkHealth = useCallback(async (signal?: AbortSignal) => {
    setChecking(true);
    const next = await fetchBackendHealth(signal);
    if (!signal?.aborted) {
      setResult(next);
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void checkHealth(controller.signal);

    const timer = window.setInterval(() => {
      void checkHealth();
    }, pollIntervalMs);

    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [checkHealth, pollIntervalMs]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    function onClickOutside(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onClickOutside);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onClickOutside);
    };
  }, [open]);

  const state = result?.state ?? null;

  const pillLabel =
    state === null
      ? "Checking API..."
      : state === "healthy"
        ? "API Healthy"
        : state === "degraded"
          ? "Degraded"
          : state === "down"
            ? "DB Down"
            : "API Offline";

  const pillClasses =
    state === null
      ? "border-white/10 bg-white/[0.04] text-zinc-400"
      : state === "healthy"
        ? "border-cyan-500/25 bg-cyan-500/10 text-cyan-300"
        : state === "degraded"
          ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
          : "border-rose-500/30 bg-rose-500/10 text-rose-300";

  const dotClasses =
    state === null
      ? "bg-zinc-500"
      : state === "healthy"
        ? "bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.8)]"
        : state === "degraded"
          ? "bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.65)]"
          : "bg-rose-400";

  const content = (
    <>
      <span className={`h-2 w-2 rounded-full ${dotClasses}`} />
      <span className="font-medium">{pillLabel}</span>
      {state === "healthy" &&
        result?.data?.postgres.latency_ms !== null &&
        result?.data && (
          <span className="hidden font-mono text-[11px] text-cyan-300/75 sm:inline">
            {result.data.postgres.latency_ms.toFixed(1)}ms
          </span>
        )}
    </>
  );

  if (!interactive) {
    return (
      <div
        className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs ${pillClasses} ${className}`}
      >
        {content}
      </div>
    );
  }

  const pg = result?.data?.postgres;
  const redis = result?.data?.redis;

  return (
    <div ref={wrapperRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs transition-all hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-violet-500/40 ${pillClasses}`}
      >
        {content}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="Backend health status"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.15 }}
            className="absolute right-0 z-50 mt-2 w-80 rounded-xl border border-white/10 bg-[#111119]/95 p-4 text-left shadow-2xl shadow-black/60 backdrop-blur-xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
              <div className="flex items-center gap-2">
                {result?.reachable ? (
                  <Server className="h-4 w-4 text-violet-400" />
                ) : (
                  <WifiOff className="h-4 w-4 text-rose-400" />
                )}
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                  System Health
                </span>
              </div>
              <button
                type="button"
                onClick={() => void checkHealth()}
                disabled={checking}
                className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 text-[11px] text-zinc-300 transition-colors hover:bg-white/10 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3 w-3 ${checking ? "animate-spin" : ""}`}
                />
                Probe
              </button>
            </div>

            <div className="mt-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">Service</span>
                <span className="font-mono text-zinc-200">
                  {result?.data?.service ?? "clipgrid-api"}
                </span>
              </div>
              <div className="flex items-center justify-between pb-1">
                <span className="text-zinc-400">Version / Phase</span>
                <span className="font-mono text-zinc-200">
                  {result?.data
                    ? `${result.data.version} · ${result.data.phase}`
                    : "—"}
                </span>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-white/5 bg-white/[0.02] px-2.5 py-2">
                <span className="inline-flex items-center gap-1.5 text-zinc-300">
                  <Database className="h-3.5 w-3.5 text-violet-400" />
                  PostgreSQL 18
                </span>
                <span
                  className={`font-mono font-medium ${
                    pg?.status === "up" ? "text-cyan-300" : "text-rose-300"
                  }`}
                >
                  {pg?.status === "up"
                    ? `UP · ${pg.latency_ms?.toFixed(2) ?? "?"} ms`
                    : pg?.status === "down"
                      ? "DOWN"
                      : "OFFLINE"}
                </span>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-white/5 bg-white/[0.02] px-2.5 py-2">
                <span className="inline-flex items-center gap-1.5 text-zinc-300">
                  <Layers className="h-3.5 w-3.5 text-cyan-400" />
                  Redis 7
                </span>
                <span
                  className={`font-mono font-medium ${
                    redis?.status === "up"
                      ? "text-cyan-300"
                      : redis?.status === "down"
                        ? "text-amber-300"
                        : "text-zinc-400"
                  }`}
                >
                  {redis?.status === "up"
                    ? `UP · ${redis.latency_ms?.toFixed(2) ?? "?"} ms`
                    : redis?.status === "down"
                      ? "DOWN"
                      : "—"}
                </span>
              </div>

              {result?.error && (
                <p
                  className={`rounded-lg border px-2.5 py-2 text-[11px] leading-snug ${
                    state === "degraded"
                      ? "border-amber-500/25 bg-amber-500/10 text-amber-200"
                      : "border-rose-500/20 bg-rose-500/10 text-rose-200"
                  }`}
                >
                  {result.error}
                </p>
              )}

              <div className="pt-1 text-[10px] text-zinc-500">
                Endpoint: <span className="font-mono">GET /api/v1/health</span>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
