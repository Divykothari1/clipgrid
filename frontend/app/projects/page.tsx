"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  Plus,
  RefreshCw,
  Workflow,
} from "lucide-react";

import { useAuth } from "@/components/auth/AuthProvider";
import { FormAlert } from "@/components/auth/FormAlert";
import { StudioShell } from "@/components/layout/StudioShell";
import { DeleteProjectModal } from "@/components/projects/DeleteProjectModal";
import { NewProjectModal } from "@/components/projects/NewProjectModal";
import { ProjectCard } from "@/components/projects/ProjectCard";
import { ApiError } from "@/lib/apiClient";
import { deleteProject, listProjects } from "@/lib/projects/api";
import type { Project, ProjectAcceptedResponse } from "@/lib/projects/types";

const PAGE_SIZE = 12;

export default function ProjectsPage() {
  const router = useRouter();
  const { isLoading, isAuthenticated } = useAuth();

  const [projects, setProjects] = useState<Project[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [isAuthenticated, isLoading, router]);

  const fetchProjects = useCallback(async (pageOffset: number) => {
    setError(null);
    setLoading(true);
    try {
      const res = await listProjects(PAGE_SIZE, pageOffset);
      setProjects(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.detail
          : "Failed to load projects from API."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      void fetchProjects(offset);
    }
  }, [isAuthenticated, offset, fetchProjects]);

  function handleCreated(res: ProjectAcceptedResponse) {
    setModalOpen(false);
    router.push(`/projects/${res.project.id}`);
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteProject(deleteTarget.id);
      setDeleteTarget(null);
      const nextOffset =
        projects.length === 1 && offset >= PAGE_SIZE
          ? Math.max(0, offset - PAGE_SIZE)
          : offset;
      setOffset(nextOffset);
      await fetchProjects(nextOffset);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.detail
          : "Could not delete project."
      );
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  if (isLoading || !isAuthenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#08080d] text-zinc-400">
        <div className="flex items-center gap-2.5 text-sm">
          <Loader2 className="h-4 w-4 animate-spin text-violet-400" />
          Verifying studio session...
        </div>
      </div>
    );
  }

  const hasPrev = offset > 0;
  const hasNext = offset + PAGE_SIZE < total;

  return (
    <StudioShell
      pageTitle="Checkpointed Pipeline"
      pageSubtitle="Direct uploads, YouTube imports & live transcription · Phase 2B"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold text-white">Pipeline Projects</h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            {total} {total === 1 ? "project" : "projects"} stored in your
            workspace
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void fetchProjects(offset)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-violet-600/25 transition-all hover:brightness-110"
          >
            <Plus className="h-3.5 w-3.5" />
            New Project
          </button>
        </div>
      </div>

      <FormAlert message={error} className="mt-5" />

      {loading ? (
        <div className="mt-6 flex items-center justify-center rounded-2xl border border-white/[0.07] bg-[#0e0e16]/60 py-16 text-sm text-zinc-400">
          <Loader2 className="mr-2.5 h-4 w-4 animate-spin text-violet-400" />
          Loading projects...
        </div>
      ) : projects.length === 0 ? (
        <div className="mt-6 flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.12] bg-[#0e0e16]/60 px-6 py-16 text-center">
          <Workflow className="h-8 w-8 text-violet-400" />
          <h3 className="mt-3 text-base font-semibold text-white">
            Start your first clipping pipeline
          </h3>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-zinc-400">
            Upload a local video file (.mp4, .mov, .mkv, .webm) or paste a
            YouTube URL to watch every checkpointed stage complete live via SSE.
          </p>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-violet-600/25 transition-all hover:brightness-110"
          >
            <Plus className="h-4 w-4" />
            New Project
          </button>
        </div>
      ) : (
        <>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                onRequestDelete={(p) => setDeleteTarget(p)}
              />
            ))}
          </div>

          {total > PAGE_SIZE && (
            <div className="mt-6 flex items-center justify-between border-t border-white/[0.07] pt-4 text-xs text-zinc-400">
              <span>
                Showing {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} of{" "}
                {total}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!hasPrev}
                  onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 hover:bg-white/[0.08] disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={!hasNext}
                  onClick={() => setOffset((prev) => prev + PAGE_SIZE)}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 hover:bg-white/[0.08] disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      <NewProjectModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreated={handleCreated}
      />

      <DeleteProjectModal
        projectTitle={deleteTarget?.title ?? null}
        deleting={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </StudioShell>
  );
}
