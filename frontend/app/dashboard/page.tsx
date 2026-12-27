"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  CalendarClock,
  Film,
  LayoutDashboard,
  Loader2,
  LogOut,
  Scissors,
  ShieldCheck,
  Sparkles,
  Trophy,
  Workflow,
} from "lucide-react";

import { useAuth } from "@/components/auth/AuthProvider";
import { ClipGridLogo } from "@/components/brand/ClipGridLogo";
import { HealthStatusPill } from "@/components/system/HealthStatusPill";

interface RoadmapModule {
  title: string;
  shortLabel: string;
  phase: string;
  phaseBadge: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
}

const ROADMAP_MODULES: RoadmapModule[] = [
  {
    title: "Checkpointed Pipeline",
    shortLabel: "Checkpointed Pipeline",
    phase: "Phase 2",
    phaseBadge: "P2",
    description:
      "Resumable background stages (DOWNLOAD -> EXTRACT_AUDIO -> TRANSCRIBE -> DETECT_OR_SLICE -> RENDER_9x16 -> READY).",
    icon: Workflow,
    accent: "text-indigo-300 bg-indigo-500/10 border-indigo-500/20",
  },
  {
    title: "Multi-Part Slicer",
    shortLabel: "Multi-Part Slicer",
    phase: "Phase 3",
    phaseBadge: "P3",
    description:
      "Fixed 30s, 45s, and 60s sequential slicing with sentence-boundary snapping and deterministic batch numbering.",
    icon: Scissors,
    accent: "text-cyan-300 bg-cyan-500/10 border-cyan-500/20",
  },
  {
    title: "9:16 Templates: Gaming Split & Cinema Center",
    shortLabel: "9:16 Templates",
    phase: "Phase 3",
    phaseBadge: "P3",
    description:
      "Config-driven FFmpeg layouts via render_config JSON: 30/40/30 gaming_split and blurred-band cinema_center.",
    icon: Film,
    accent: "text-violet-300 bg-violet-500/10 border-violet-500/20",
  },
  {
    title: "AI Highlights",
    shortLabel: "AI Highlights",
    phase: "Phase 4",
    phaseBadge: "P4",
    description:
      "Audio energy peak detection combined with faster-whisper transcription and OpenRouter LLM moment scoring.",
    icon: Sparkles,
    accent: "text-fuchsia-300 bg-fuchsia-500/10 border-fuchsia-500/20",
  },
  {
    title: "Social Scheduler",
    shortLabel: "Social Scheduler",
    phase: "Phase 5",
    phaseBadge: "P5",
    description:
      "Automated publishing queue for YouTube Shorts and Instagram Reels with token management and retry safety.",
    icon: CalendarClock,
    accent: "text-sky-300 bg-sky-500/10 border-sky-500/20",
  },
  {
    title: "Content Rewards",
    shortLabel: "Content Rewards",
    phase: "Phase 6",
    phaseBadge: "P6",
    description:
      "Creator vs Clipper campaigns, view tracking, wallet ledger, and Razorpay Test Mode webhooks.",
    icon: Trophy,
    accent: "text-amber-300 bg-amber-500/10 border-amber-500/20",
  },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "CG";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function DashboardPage() {
  const router = useRouter();
  const { user, isLoading, isAuthenticated, logout } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [isAuthenticated, isLoading, router]);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logout(false);
    } finally {
      setLoggingOut(false);
    }
  }

  if (isLoading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#08080d] text-zinc-400">
        <div className="flex items-center gap-2.5 text-sm">
          <Loader2 className="h-4 w-4 animate-spin text-violet-400" />
          Verifying studio session...
        </div>
      </div>
    );
  }

  const providerLabel = user.auth_provider.toUpperCase();

  return (
    <div className="flex min-h-screen bg-[#08080d] text-zinc-100">
      {/* Studio Sidebar */}
      <aside className="hidden h-screen w-64 shrink-0 flex-col border-r border-white/[0.07] bg-[#0b0b12] md:sticky md:top-0 md:flex">
        <div className="flex h-16 shrink-0 items-center border-b border-white/[0.07] px-5">
          <ClipGridLogo size="sm" />
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          <div className="px-3 pb-2 pt-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Workspace
          </div>
          <div className="flex items-center gap-2.5 rounded-lg border border-violet-500/25 bg-violet-500/10 px-3 py-2 text-sm font-medium text-violet-200">
            <LayoutDashboard className="h-4 w-4 text-violet-400" />
            Overview
          </div>

          <div className="px-3 pb-2 pt-5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Upcoming Modules
          </div>
          {ROADMAP_MODULES.map((mod) => {
            const Icon = mod.icon;
            return (
              <div
                key={mod.title}
                aria-disabled="true"
                className="flex cursor-default items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs text-zinc-500"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon className="h-3.5 w-3.5 shrink-0 opacity-60" />
                  <span className="truncate">{mod.shortLabel}</span>
                </span>
                <span className="shrink-0 rounded border border-white/[0.06] bg-white/[0.02] px-1.5 py-0.5 font-mono text-[9px] text-zinc-500">
                  {mod.phaseBadge}
                </span>
              </div>
            );
          })}
        </nav>

        <div className="shrink-0 border-t border-white/[0.07] p-3">
          <button
            type="button"
            onClick={() => void handleLogout()}
            disabled={loggingOut}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-zinc-300 transition-colors hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-200 disabled:opacity-50"
          >
            {loggingOut ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <LogOut className="h-3.5 w-3.5" />
            )}
            {loggingOut ? "Signing out..." : "Log out"}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topbar */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-white/[0.07] bg-[#08080d]/85 px-4 backdrop-blur-xl sm:px-6">
          <div className="flex items-center gap-3">
            <div className="md:hidden">
              <ClipGridLogo size="sm" showWordmark={false} />
            </div>
            <div>
              <h1 className="text-sm font-semibold text-white sm:text-base">
                Creator Studio
              </h1>
              <p className="hidden text-[11px] text-zinc-500 sm:block">
                Authenticated session · Phase 1B
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <HealthStatusPill interactive />

            <div className="hidden items-center gap-2.5 rounded-full border border-white/[0.08] bg-[#11111a] py-1 pl-1 pr-3 lg:flex">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-cyan-500 text-xs font-semibold text-white">
                {getInitials(user.full_name)}
              </div>
              <div className="min-w-0 leading-tight">
                <p className="truncate text-xs font-medium text-zinc-100">
                  {user.full_name}
                </p>
                <p className="truncate text-[10px] text-zinc-400">
                  {user.email}
                </p>
              </div>
              <span
                className={`ml-1 rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wider ${
                  providerLabel === "GOOGLE"
                    ? "border border-cyan-500/30 bg-cyan-500/10 text-cyan-300"
                    : "border border-violet-500/30 bg-violet-500/10 text-violet-300"
                }`}
              >
                {providerLabel}
              </span>
            </div>

            <button
              type="button"
              onClick={() => void handleLogout()}
              disabled={loggingOut}
              aria-label="Log out"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-200 disabled:opacity-50"
            >
              {loggingOut ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <LogOut className="h-3.5 w-3.5" />
              )}
              {loggingOut ? "Signing out..." : "Log out"}
            </button>
          </div>
        </header>

        {/* Dashboard Body */}
        <main className="mx-auto w-full max-w-6xl flex-1 p-5 sm:p-8">
          {/* Active Profile Banner (compact, always visible including mobile/tablet) */}
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25 }}
            className="flex flex-col gap-5 rounded-2xl border border-white/[0.09] bg-gradient-to-br from-[#131320] via-[#0f0f18] to-[#0b1019] p-6 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 via-indigo-500 to-cyan-500 text-base font-semibold text-white shadow-lg shadow-violet-500/20">
                {getInitials(user.full_name)}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold text-white sm:text-xl">
                    Studio Workspace Ready
                  </h2>
                  <span className="inline-flex items-center gap-1 rounded-full border border-cyan-500/25 bg-cyan-500/10 px-2.5 py-0.5 font-mono text-[10px] font-medium text-cyan-300">
                    <ShieldCheck className="h-3 w-3" />
                    {providerLabel}
                  </span>
                </div>
                <p className="mt-1 text-sm text-zinc-300">
                  Phase 2 Pipeline Coming Next — signed in as{" "}
                  <span className="font-medium text-white">{user.full_name}</span>{" "}
                  (<span className="font-mono text-xs text-zinc-400">{user.email}</span>).
                </p>
              </div>
            </div>

            <div className="shrink-0 rounded-lg border border-white/[0.08] bg-black/25 px-3.5 py-2 font-mono text-[11px] text-zinc-400">
              Role: <span className="text-zinc-200">{user.role}</span>
            </div>
          </motion.section>

          {/* Roadmap Preview Cards (Honest non-interactive empty state) */}
          <section className="mt-8">
            <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-300">
                Planned ClipGrid Roadmap
              </h3>
              <span className="text-xs text-zinc-500">
                Preview cards only — features unlock in Phases 2–6
              </span>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {ROADMAP_MODULES.map((mod, idx) => {
                const Icon = mod.icon;
                return (
                  <motion.article
                    key={mod.title}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.25, delay: 0.04 * idx }}
                    aria-disabled="true"
                    className="flex cursor-default flex-col justify-between rounded-2xl border border-dashed border-white/[0.1] bg-[#0e0e16]/75 p-5"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <span
                          className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border ${mod.accent}`}
                        >
                          <Icon className="h-5 w-5" />
                        </span>
                        <span className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                          {mod.phase} · Upcoming
                        </span>
                      </div>
                      <h4 className="mt-4 text-sm font-semibold text-zinc-100">
                        {mod.title}
                      </h4>
                      <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                        {mod.description}
                      </p>
                    </div>

                    <div className="mt-4 border-t border-white/[0.06] pt-3 font-mono text-[10px] text-zinc-500">
                      Not yet enabled
                    </div>
                  </motion.article>
                );
              })}
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
