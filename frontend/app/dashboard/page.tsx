"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Loader2,
  Plus,
  ShieldCheck,
  Workflow,
} from "lucide-react";

import { useAuth } from "@/components/auth/AuthProvider";
import { StudioShell, UPCOMING_MODULES } from "@/components/layout/StudioShell";
import { NewProjectModal } from "@/components/projects/NewProjectModal";
import { ProjectCard } from "@/components/projects/ProjectCard";
import { listProjects } from "@/lib/projects/api";
import type { Project, ProjectAcceptedResponse } from "@/lib/projects/types";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "CG";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function DashboardPage() {
  const router = useRouter();
  const { user, isLoading, isAuthenticated } = useAuth();

  const [recentProjects, setRecentProjects] = useState<Project[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [isAuthenticated, isLoading, router]);

  const loadRecent = useCallback(async () => {
    setLoadingProjects(true);
    try {
      const res = await listProjects(3, 0);
      setRecentProjects(res.items);
    } catch {
      setRecentProjects([]);
    } finally {
      setLoadingProjects(false);
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      void loadRecent();
    }
  }, [isAuthenticated, loadRecent]);

  function handleCreated(res: ProjectAcceptedResponse) {
    setModalOpen(false);
    router.push(`/projects/${res.project.id}`);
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
    <StudioShell
      pageTitle="Creator Studio"
      pageSubtitle="Checkpointed Pipeline Live · Phase 2B"
    >
      {/* Active Profile & Quick Action Banner */}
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
              Signed in as{" "}
              <span className="font-medium text-white">{user.full_name}</span> (
              <span className="font-mono text-xs text-zinc-400">
                {user.email}
              </span>
              ). Upload a video or paste a YouTube URL to run the checkpointed
              pipeline.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet-600/25 transition-all hover:brightness-110"
        >
          <Plus className="h-4 w-4" />
          New Project
        </button>
      </motion.section>

      {/* Recent Pipeline Projects */}
      <section className="mt-8">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Workflow className="h-4 w-4 text-cyan-400" />
            <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-200">
              Recent Pipeline Projects
            </h3>
          </div>
          <Link
            href="/projects"
            className="inline-flex items-center gap-1 text-xs font-medium text-violet-300 transition-colors hover:text-cyan-300"
          >
            View all projects
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {loadingProjects ? (
          <div className="flex items-center justify-center rounded-2xl border border-white/[0.07] bg-[#0e0e16]/60 py-10 text-xs text-zinc-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-violet-400" />
            Loading recent projects...
          </div>
        ) : recentProjects.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.12] bg-[#0e0e16]/60 px-6 py-10 text-center">
            <Workflow className="h-7 w-7 text-violet-400" />
            <p className="mt-3 text-sm font-medium text-zinc-200">
              No pipeline projects yet
            </p>
            <p className="mt-1 max-w-md text-xs text-zinc-400">
              Upload a short MP4/MOV/MKV/WebM or import a public YouTube link to
              test live SSE stage progress, faster-whisper transcription, and
              checkpointed retries.
            </p>
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-violet-500"
            >
              <Plus className="h-3.5 w-3.5" />
              Create First Project
            </button>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {recentProjects.map((project) => (
              <ProjectCard key={project.id} project={project} />
            ))}
          </div>
        )}
      </section>

      {/* Upcoming Roadmap Preview Cards (P3–P6) */}
      <section className="mt-10">
        <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-300">
            Upcoming Roadmap Modules
          </h3>
          <span className="text-xs text-zinc-500">
            Preview cards only — features unlock in Phases 3–6
          </span>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {UPCOMING_MODULES.map((mod, idx) => {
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

      <NewProjectModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreated={handleCreated}
      />
    </StudioShell>
  );
}
