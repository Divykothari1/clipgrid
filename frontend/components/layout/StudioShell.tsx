"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarClock,
  Film,
  LayoutDashboard,
  Loader2,
  LogOut,
  Scissors,
  Sparkles,
  Trophy,
  Workflow,
} from "lucide-react";

import { useAuth } from "@/components/auth/AuthProvider";
import { ClipGridLogo } from "@/components/brand/ClipGridLogo";
import { HealthStatusPill } from "@/components/system/HealthStatusPill";

export interface RoadmapModuleItem {
  title: string;
  shortLabel: string;
  phase: string;
  phaseBadge: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
  href?: string;
}

export const UPCOMING_MODULES: RoadmapModuleItem[] = [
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

const ACTIVE_STUDIO_LINKS: Array<{
  label: string;
  phaseBadge: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { label: "Pipeline", phaseBadge: "P2", href: "/projects", icon: Workflow },
  { label: "Multi-Part Slicer", phaseBadge: "P3", href: "/projects", icon: Scissors },
  { label: "9:16 Templates", phaseBadge: "P3", href: "/projects", icon: Film },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "CG";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

interface StudioShellProps {
  pageTitle: string;
  pageSubtitle?: string;
  children: React.ReactNode;
}

export function StudioShell({
  pageTitle,
  pageSubtitle = "Creator Studio · Phase 3B",
  children,
}: StudioShellProps) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);

  const isDashboard = pathname === "/dashboard";
  const isProjects = pathname === "/projects" || pathname.startsWith("/projects/");

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logout(false);
    } finally {
      setLoggingOut(false);
    }
  }

  const providerLabel = (user?.auth_provider ?? "local").toUpperCase();

  return (
    <div className="flex min-h-screen bg-[#08080d] text-zinc-100">
      {/* Sticky Studio Sidebar */}
      <aside className="hidden h-screen w-64 shrink-0 flex-col border-r border-white/[0.07] bg-[#0b0b12] md:sticky md:top-0 md:flex">
        <div className="flex h-16 shrink-0 items-center border-b border-white/[0.07] px-5">
          <Link href="/dashboard" className="focus:outline-none">
            <ClipGridLogo size="sm" />
          </Link>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          <div className="px-3 pb-2 pt-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Workspace
          </div>

          <Link
            href="/dashboard"
            className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
              isDashboard
                ? "border-violet-500/25 bg-violet-500/10 text-violet-200"
                : "border-transparent text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
            }`}
          >
            <LayoutDashboard
              className={`h-4 w-4 ${isDashboard ? "text-violet-400" : "text-zinc-500"}`}
            />
            Overview
          </Link>

          {ACTIVE_STUDIO_LINKS.map((item) => {
            const Icon = item.icon;
            const active = isProjects && item.label === "Pipeline";
            return (
              <Link
                key={item.label}
                href={item.href}
                className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? "border-cyan-500/25 bg-cyan-500/10 text-cyan-200"
                    : "border-transparent text-zinc-300 hover:bg-white/[0.04] hover:text-white"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? "text-cyan-400" : "text-violet-400"
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                <span
                  className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                    item.phaseBadge === "P3"
                      ? "border-violet-500/30 bg-violet-500/10 text-violet-300"
                      : "border-cyan-500/30 bg-cyan-500/10 text-cyan-300"
                  }`}
                >
                  {item.phaseBadge}
                </span>
              </Link>
            );
          })}

          <div className="px-3 pb-2 pt-5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Upcoming Modules
          </div>
          {UPCOMING_MODULES.map((mod) => {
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
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-white/[0.07] bg-[#08080d]/85 px-4 backdrop-blur-xl sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/dashboard" className="md:hidden">
              <ClipGridLogo size="sm" showWordmark={false} />
            </Link>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold text-white sm:text-base">
                {pageTitle}
              </h1>
              <p className="hidden truncate text-[11px] text-zinc-500 sm:block">
                {pageSubtitle}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
            {/* Compact mobile nav shortcut to Projects */}
            <Link
              href="/projects"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-zinc-300 md:hidden"
            >
              <Workflow className="h-3.5 w-3.5 text-cyan-400" />
              Projects
            </Link>

            <HealthStatusPill interactive />

            {user && (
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
            )}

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
              <span className="hidden sm:inline">
                {loggingOut ? "Signing out..." : "Log out"}
              </span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-5 sm:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
