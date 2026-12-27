"use client";

import React from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { CheckCircle2, Layers, Sparkles } from "lucide-react";

import { ClipGridLogo } from "@/components/brand/ClipGridLogo";
import { HealthStatusPill } from "@/components/system/HealthStatusPill";

interface AuthShellProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer: React.ReactNode;
}

export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: AuthShellProps) {
  return (
    <div className="relative min-h-screen overflow-hidden bg-[#08080d] text-zinc-100">
      {/* Ambient studio gradients */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-32 -top-32 h-[520px] w-[520px] rounded-full bg-violet-600/15 blur-[120px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-40 -right-20 h-[520px] w-[520px] rounded-full bg-cyan-500/10 blur-[120px]"
      />

      <div className="relative mx-auto flex min-h-screen max-w-7xl flex-col lg:grid lg:grid-cols-12">
        {/* Left studio preview column */}
        <aside className="hidden flex-col justify-between border-r border-white/[0.06] bg-white/[0.01] p-10 lg:col-span-6 lg:flex xl:p-12">
          <div className="flex items-center justify-between">
            <Link href="/" className="focus:outline-none">
              <ClipGridLogo size="md" />
            </Link>
            <HealthStatusPill interactive={false} />
          </div>

          <div className="my-auto py-10">
            <div className="inline-flex items-center gap-2 rounded-full border border-violet-500/25 bg-violet-500/10 px-3 py-1 text-xs font-medium text-violet-300">
              <Sparkles className="h-3.5 w-3.5" />
              Creator Distribution Studio
            </div>

            <h2 className="mt-5 max-w-md text-3xl font-semibold tracking-tight text-white xl:text-4xl">
              Turn long streams into{" "}
              <span className="bg-gradient-to-r from-violet-400 via-indigo-300 to-cyan-300 bg-clip-text text-transparent">
                vertical clips
              </span>{" "}
              built to scale.
            </h2>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-zinc-400">
              Dual clipping engines, checkpointed background stages, and
              config-driven 9:16 templates crafted for gaming streams, podcasts,
              and stand-up creators.
            </p>

            {/* Dual 9:16 template wireframes */}
            <div className="mt-8 grid max-w-md grid-cols-2 gap-4">
              <div className="rounded-xl border border-white/10 bg-[#0f0f17] p-3">
                <div className="mx-auto flex aspect-[9/16] w-28 flex-col overflow-hidden rounded-lg border border-white/10 bg-[#08080c]">
                  <div className="flex h-[30%] items-center justify-center border-b border-white/10 bg-violet-500/15 text-[9px] font-mono text-violet-300">
                    FACECAM 30%
                  </div>
                  <div className="flex h-[40%] items-center justify-center border-b border-white/10 bg-cyan-500/15 text-[9px] font-mono text-cyan-300">
                    GAMEPLAY 40%
                  </div>
                  <div className="flex h-[30%] items-center justify-center bg-white/[0.04] px-2 text-center text-[8px] font-mono text-zinc-400">
                    BLUR + CAPTIONS 30%
                  </div>
                </div>
                <p className="mt-2.5 text-center font-mono text-[11px] font-medium text-zinc-200">
                  gaming_split
                </p>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#0f0f17] p-3">
                <div className="mx-auto flex aspect-[9/16] w-28 flex-col overflow-hidden rounded-lg border border-white/10 bg-[#08080c]">
                  <div className="flex h-[30%] items-center justify-center bg-white/[0.03] text-[8px] font-mono text-zinc-500">
                    BLUR BAND
                  </div>
                  <div className="flex h-[40%] items-center justify-center border-y border-white/10 bg-indigo-500/20 text-[9px] font-mono text-indigo-200">
                    16:9 FRAME
                  </div>
                  <div className="flex h-[30%] items-center justify-center bg-white/[0.03] px-2 text-center text-[8px] font-mono text-zinc-400">
                    BLUR + CAPTIONS
                  </div>
                </div>
                <p className="mt-2.5 text-center font-mono text-[11px] font-medium text-zinc-200">
                  cinema_center
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-6 text-xs text-zinc-500">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-cyan-400" />
              Argon2id + Rotating JWT
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 text-violet-400" />
              Phase 1B Studio Shell
            </span>
          </div>
        </aside>

        {/* Right auth card column */}
        <main className="flex flex-1 flex-col justify-between p-6 sm:p-10 lg:col-span-6 lg:justify-center lg:p-12">
          <div className="mb-8 flex items-center justify-between lg:hidden">
            <Link href="/">
              <ClipGridLogo size="sm" />
            </Link>
            <HealthStatusPill interactive />
          </div>

          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, ease: "easeOut" }}
            className="mx-auto w-full max-w-md rounded-2xl border border-white/10 bg-[#101018]/90 p-7 shadow-2xl shadow-black/50 backdrop-blur-xl sm:p-8"
          >
            <div className="mb-6">
              <h1 className="text-2xl font-semibold tracking-tight text-white">
                {title}
              </h1>
              <p className="mt-1.5 text-sm text-zinc-400">{subtitle}</p>
            </div>

            {children}

            <div className="mt-6 border-t border-white/[0.08] pt-5 text-center text-sm text-zinc-400">
              {footer}
            </div>
          </motion.div>

          <p className="mt-8 text-center text-xs text-zinc-600 lg:hidden">
            ClipGrid · Phase 1B Creator Studio Shell
          </p>
        </main>
      </div>
    </div>
  );
}
