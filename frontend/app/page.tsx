"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Film,
  LayoutGrid,
  Scissors,
  Sparkles,
  Workflow,
} from "lucide-react";

import { useAuth } from "@/components/auth/AuthProvider";
import { ClipGridLogo } from "@/components/brand/ClipGridLogo";
import { HealthStatusPill } from "@/components/system/HealthStatusPill";

const highlights = [
  {
    icon: Sparkles,
    title: "AI Highlights",
    description:
      "Audio energy peaks, faster-whisper transcripts, and LLM moment scoring rank viral hooks automatically.",
    accent: "text-violet-300 bg-violet-500/10 border-violet-500/20",
  },
  {
    icon: Scissors,
    title: "Multi-Part Slicer",
    description:
      "Batch-slice long videos into 30s, 45s, or 60s parts snapped cleanly to sentence boundaries.",
    accent: "text-cyan-300 bg-cyan-500/10 border-cyan-500/20",
  },
  {
    icon: Workflow,
    title: "Checkpointed Pipeline",
    description:
      "Resumes from the exact failed stage instead of re-downloading or re-transcribing source media.",
    accent: "text-indigo-300 bg-indigo-500/10 border-indigo-500/20",
  },
];

export default function LandingPage() {
  const router = useRouter();
  const { isAuthenticated, isLoading } = useAuth();

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      router.replace("/dashboard");
    }
  }, [isAuthenticated, isLoading, router]);

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#08080d] text-zinc-100">
      {/* Ambient studio lighting */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-[-180px] h-[540px] w-[900px] -translate-x-1/2 rounded-full bg-gradient-to-r from-violet-600/20 via-indigo-500/15 to-cyan-500/15 blur-[130px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.05)_1px,transparent_1px)] [background-size:28px_28px] opacity-30"
      />

      {/* Top Navigation */}
      <header className="relative z-10 border-b border-white/[0.06] bg-[#08080d]/70 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link href="/" className="focus:outline-none">
            <ClipGridLogo size="md" />
          </Link>

          <div className="flex items-center gap-3">
            <HealthStatusPill interactive />
            <Link
              href="/login"
              className="hidden rounded-lg px-3.5 py-2 text-sm font-medium text-zinc-300 transition-colors hover:bg-white/5 hover:text-white sm:inline-flex"
            >
              Log in
            </Link>
            <Link
              href="/signup"
              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3.5 py-2 text-sm font-medium text-white shadow-lg shadow-violet-600/25 transition-all hover:bg-violet-500"
            >
              Get Started
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <main className="relative z-10 mx-auto max-w-6xl px-6 pb-20 pt-16 sm:pt-24">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: "easeOut" }}
          className="mx-auto max-w-3xl text-center"
        >
          <span className="inline-flex items-center gap-2 rounded-full border border-violet-500/25 bg-violet-500/10 px-3.5 py-1 text-xs font-medium text-violet-300">
            <LayoutGrid className="h-3.5 w-3.5" />
            Phase 1B · Creator Studio Shell &amp; Auth
          </span>

          <h1 className="mt-6 text-4xl font-semibold tracking-tight text-white sm:text-6xl">
            Clip long-form streams into{" "}
            <span className="bg-gradient-to-r from-violet-400 via-indigo-300 to-cyan-300 bg-clip-text text-transparent">
              high-retention 9:16
            </span>{" "}
            shorts.
          </h1>

          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-zinc-400 sm:text-lg">
            ClipGrid pairs AI highlight scoring and sentence-snapped multi-part
            slicing with config-driven vertical templates—engineered on a
            checkpointed pipeline that never wastes a render.
          </p>

          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              href="/signup"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-xl shadow-violet-600/25 transition-all hover:brightness-110 sm:w-auto"
            >
              Create Studio Account
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/login"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-6 py-3 text-sm font-medium text-zinc-200 transition-colors hover:bg-white/[0.07] sm:w-auto"
            >
              Sign in to Workspace
            </Link>
          </div>
        </motion.div>

        {/* Core Capabilities */}
        <motion.section
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.1 }}
          className="mt-16 grid gap-4 md:grid-cols-3"
        >
          {highlights.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-2xl border border-white/[0.08] bg-[#101018]/80 p-6 backdrop-blur-sm"
              >
                <span
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border ${item.accent}`}
                >
                  <Icon className="h-5 w-5" />
                </span>
                <h2 className="mt-4 text-base font-semibold text-white">
                  {item.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                  {item.description}
                </p>
              </div>
            );
          })}
        </motion.section>

        {/* Dual 9:16 Templates Showcase */}
        <motion.section
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.18 }}
          className="mt-12 rounded-2xl border border-white/[0.08] bg-[#0f0f17]/80 p-6 sm:p-8"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="inline-flex items-center gap-1.5 font-mono text-xs uppercase tracking-wider text-cyan-300">
                <Film className="h-3.5 w-3.5" />
                render_config JSON Templates
              </p>
              <h2 className="mt-1 text-xl font-semibold text-white">
                Dual 9:16 layouts built into the architecture
              </h2>
            </div>
            <span className="text-xs text-zinc-500">
              Pipeline &amp; FFmpeg renderer arrive in Phases 2–4
            </span>
          </div>

          <div className="mt-6 grid gap-5 md:grid-cols-2">
            <div className="flex items-center gap-5 rounded-xl border border-white/[0.07] bg-[#090910] p-4">
              <div className="flex aspect-[9/16] w-20 shrink-0 flex-col overflow-hidden rounded-lg border border-white/10">
                <div className="flex h-[30%] items-center justify-center border-b border-white/10 bg-violet-500/20 text-[8px] font-mono text-violet-200">
                  CAM 30%
                </div>
                <div className="flex h-[40%] items-center justify-center border-b border-white/10 bg-cyan-500/20 text-[8px] font-mono text-cyan-200">
                  PLAY 40%
                </div>
                <div className="flex h-[30%] items-center justify-center bg-white/[0.04] px-1 text-center text-[7px] font-mono text-zinc-400">
                  CAPTIONS
                </div>
              </div>
              <div>
                <p className="font-mono text-sm font-semibold text-violet-300">
                  gaming_split
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">
                  Top 30% creator facecam, middle 40% gameplay, and bottom 30%
                  blurred band with animated captions (CarryMinati / Kai Cenat
                  style).
                </p>
              </div>
            </div>

            <div className="flex items-center gap-5 rounded-xl border border-white/[0.07] bg-[#090910] p-4">
              <div className="flex aspect-[9/16] w-20 shrink-0 flex-col overflow-hidden rounded-lg border border-white/10">
                <div className="flex h-[30%] items-center justify-center bg-white/[0.03] text-[7px] font-mono text-zinc-500">
                  BLUR
                </div>
                <div className="flex h-[40%] items-center justify-center border-y border-white/10 bg-indigo-500/25 text-[8px] font-mono text-indigo-200">
                  16:9
                </div>
                <div className="flex h-[30%] items-center justify-center bg-white/[0.03] px-1 text-center text-[7px] font-mono text-zinc-400">
                  CAPTIONS
                </div>
              </div>
              <div>
                <p className="font-mono text-sm font-semibold text-indigo-300">
                  cinema_center
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">
                  Centered full-width 16:9 frame for movies, stand-up, and
                  podcasts with blurred top &amp; bottom bands and clean lower
                  captions.
                </p>
              </div>
            </div>
          </div>
        </motion.section>
      </main>
    </div>
  );
}
