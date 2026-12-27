"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  FileAudio,
  FileJson,
  FileVideo,
  Loader2,
  Radio,
  RotateCcw,
  Trash2,
  Upload,
  Youtube,
} from "lucide-react";

import { useAuth } from "@/components/auth/AuthProvider";
import { FormAlert } from "@/components/auth/FormAlert";
import { StudioShell } from "@/components/layout/StudioShell";
import { DeleteProjectModal } from "@/components/projects/DeleteProjectModal";
import { PipelineStepper } from "@/components/projects/PipelineStepper";
import {
  ProjectStatusBadge,
  formatModeLabel,
  formatTemplateLabel,
} from "@/components/projects/ProjectStatusBadge";
import { TranscriptPanel } from "@/components/projects/TranscriptPanel";
import { ApiError } from "@/lib/apiClient";
import { deleteProject, getProject, retryProject } from "@/lib/projects/api";
import {
  subscribeToProjectStream,
  type StreamConnectionState,
} from "@/lib/projects/sse";
import {
  TERMINAL_PHASE2_STATUSES,
  formatDuration,
  type ProjectDetail,
  type ProjectSsePayload,
  type RetryableStageName,
} from "@/lib/projects/types";

const RETRY_OPTIONS: RetryableStageName[] = [
  "DOWNLOAD",
  "EXTRACT_AUDIO",
  "TRANSCRIBE",
];

function applySseUpdate(
  current: ProjectDetail,
  event: ProjectSsePayload
): ProjectDetail {
  const updatedStages = current.stages.map((existing) => {
    const incoming = event.stages.find(
      (s) => s.stage_name === existing.stage_name
    );
    if (!incoming) return existing;
    return {
      ...existing,
      status: incoming.status,
      attempt_count: incoming.attempt_count,
      artifact_key: incoming.artifact_key,
      duration_ms: incoming.duration_ms,
      error_detail: incoming.error_detail,
    };
  });

  return {
    ...current,
    status: event.status,
    current_stage: event.current_stage,
    progress_pct: event.progress_pct,
    failed_stage: event.failed_stage,
    error_message: event.error_message,
    duration_seconds: event.duration_seconds ?? current.duration_seconds,
    stages: updatedStages,
  };
}

export default function ProjectDetailPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const projectId = params?.id ?? "";
  const { isLoading, isAuthenticated } = useAuth();

  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [streamState, setStreamState] =
    useState<StreamConnectionState>("closed");
  const [retrying, setRetrying] = useState(false);
  const [retryMenuOpen, setRetryMenuOpen] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [isAuthenticated, isLoading, router]);

  const loadProject = useCallback(async () => {
    if (!projectId) return;
    setError(null);
    setLoading(true);
    try {
      const detail = await getProject(projectId);
      setProject(detail);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.detail
          : "Could not load project details."
      );
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (isAuthenticated && projectId) {
      void loadProject();
    }
  }, [isAuthenticated, projectId, loadProject]);

  // Open SSE stream whenever the project is in a non-terminal state.
  const projectStatus = project?.status;
  useEffect(() => {
    if (!isAuthenticated || !projectId || !projectStatus) return;
    if (TERMINAL_PHASE2_STATUSES.has(projectStatus)) {
      setStreamState("closed");
      return;
    }

    const unsubscribe = subscribeToProjectStream({
      projectId,
      onEvent: (payload) => {
        setProject((prev) => (prev ? applySseUpdate(prev, payload) : prev));
      },
      onFullRefresh: (detail) => {
        setProject(detail);
      },
      onStateChange: (next) => {
        setStreamState(next);
      },
    });

    return () => unsubscribe();
  }, [isAuthenticated, projectId, projectStatus]);

  async function handleRetry(fromStage?: RetryableStageName) {
    if (!project) return;
    setRetryMenuOpen(false);
    setActionError(null);
    setRetrying(true);
    try {
      const res = await retryProject(project.id, fromStage);
      setProject(res.project);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.detail : "Retry request failed."
      );
    } finally {
      setRetrying(false);
    }
  }

  async function handleConfirmDelete() {
    if (!project) return;
    setDeleting(true);
    try {
      await deleteProject(project.id);
      router.replace("/projects");
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.detail : "Could not delete project."
      );
      setDeleteModalOpen(false);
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

  const streamLabel =
    streamState === "live"
      ? "Live"
      : streamState === "polling"
        ? "Polling"
        : streamState === "connecting"
          ? "Connecting"
          : "Closed";

  const streamClasses =
    streamState === "live"
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
      : streamState === "polling" || streamState === "connecting"
        ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
        : "border-white/10 bg-white/[0.03] text-zinc-400";

  const isFailed = project?.status === "failed";
  const isProcessing = project?.status === "processing";
  const isYoutube = project?.source_type === "youtube";
  const failedStage =
    project?.failed_stage &&
    RETRY_OPTIONS.includes(project.failed_stage as RetryableStageName)
      ? (project.failed_stage as RetryableStageName)
      : undefined;

  return (
    <StudioShell
      pageTitle={project?.title ?? "Project Pipeline"}
      pageSubtitle="Live SSE progress, checkpoint inspection & transcript viewer"
    >
      <div className="mb-5">
        <Link
          href="/projects"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 transition-colors hover:text-zinc-200"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Projects
        </Link>
      </div>

      {loading ? (
        <div className="flex items-center justify-center rounded-2xl border border-white/[0.07] bg-[#0e0e16]/60 py-20 text-sm text-zinc-400">
          <Loader2 className="mr-2.5 h-4 w-4 animate-spin text-violet-400" />
          Loading project...
        </div>
      ) : error || !project ? (
        <div className="rounded-2xl border border-rose-500/25 bg-rose-500/10 p-6">
          <FormAlert message={error ?? "Project not found."} />
          <Link
            href="/projects"
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-white/[0.08]"
          >
            Return to Projects
          </Link>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Header Card */}
          <section className="rounded-2xl border border-white/[0.09] bg-[#0f0f17]/95 p-5 sm:p-6">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                      isYoutube
                        ? "border border-rose-500/25 bg-rose-500/10 text-rose-300"
                        : "border border-violet-500/25 bg-violet-500/10 text-violet-300"
                    }`}
                  >
                    {isYoutube ? (
                      <Youtube className="h-3 w-3" />
                    ) : (
                      <Upload className="h-3 w-3" />
                    )}
                    {isYoutube ? "YOUTUBE" : "UPLOAD"}
                  </span>
                  <ProjectStatusBadge status={project.status} />
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-medium ${streamClasses}`}
                  >
                    <Radio
                      className={`h-3 w-3 ${streamState === "live" ? "animate-pulse" : ""}`}
                    />
                    {streamLabel}
                  </span>
                </div>

                <h2 className="mt-3 break-words text-xl font-semibold text-white sm:text-2xl">
                  {project.title}
                </h2>

                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                  <span>Mode: {formatModeLabel(project.clipping_mode)}</span>
                  <span className="text-zinc-600">·</span>
                  <span>
                    Template:{" "}
                    <code className="font-mono text-zinc-200">
                      {formatTemplateLabel(project.template_type)}
                    </code>
                  </span>
                  <span className="text-zinc-600">·</span>
                  <span>
                    Duration:{" "}
                    <code className="font-mono text-zinc-200">
                      {formatDuration(project.duration_seconds)}
                    </code>
                  </span>
                </div>
              </div>

              {/* Actions */}
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {!isProcessing && (
                  <div className="relative inline-flex rounded-lg">
                    <button
                      type="button"
                      disabled={retrying}
                      onClick={() =>
                        void handleRetry(failedStage ?? "TRANSCRIBE")
                      }
                      className="inline-flex items-center gap-1.5 rounded-l-lg bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-violet-500 disabled:opacity-50"
                    >
                      {retrying ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RotateCcw className="h-3.5 w-3.5" />
                      )}
                      {failedStage
                        ? `Retry from ${failedStage}`
                        : "Retry Stage"}
                    </button>
                    <button
                      type="button"
                      disabled={retrying}
                      onClick={() => setRetryMenuOpen((prev) => !prev)}
                      aria-label="Choose retry stage"
                      className="inline-flex items-center rounded-r-lg border-l border-violet-400/30 bg-violet-600 px-2 py-2 text-white hover:bg-violet-500 disabled:opacity-50"
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                    </button>

                    {retryMenuOpen && (
                      <div className="absolute right-0 top-full z-30 mt-1.5 w-52 rounded-xl border border-white/10 bg-[#12121b] p-1 shadow-2xl">
                        {RETRY_OPTIONS.map((stage) => (
                          <button
                            key={stage}
                            type="button"
                            onClick={() => void handleRetry(stage)}
                            className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left font-mono text-[11px] text-zinc-200 transition-colors hover:bg-white/[0.07]"
                          >
                            <span>Retry from {stage}</span>
                            {stage === failedStage && (
                              <span className="text-[9px] text-rose-300">
                                failed
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setDeleteModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-zinc-300 transition-colors hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-200"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              </div>
            </div>

            {/* Overall Progress */}
            <div className="mt-5 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono text-zinc-400">
                  {project.current_stage
                    ? `Current Stage: ${project.current_stage}`
                    : project.status === "transcribed"
                      ? "Phase 2 pipeline complete — ready for Phase 3+"
                      : "Waiting for worker"}
                </span>
                <span className="font-mono font-semibold text-white">
                  {project.progress_pct}%
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-white/[0.07]">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    isFailed
                      ? "bg-rose-500"
                      : project.status === "transcribed"
                        ? "bg-emerald-400"
                        : "bg-gradient-to-r from-violet-500 to-cyan-400"
                  }`}
                  style={{
                    width: `${Math.min(100, Math.max(0, project.progress_pct))}%`,
                  }}
                />
              </div>
            </div>

            {/* Checkpoint Artifacts Strip */}
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-4 text-[11px]">
              <span className="text-zinc-500">Checkpoints:</span>
              {[
                {
                  label: "raw_video",
                  present: project.artifacts.raw_video,
                  icon: FileVideo,
                },
                {
                  label: "audio.wav",
                  present: project.artifacts.audio,
                  icon: FileAudio,
                },
                {
                  label: "transcript.json",
                  present: project.artifacts.transcript,
                  icon: FileJson,
                },
              ].map((art) => {
                const Icon = art.icon;
                return (
                  <span
                    key={art.label}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono ${
                      art.present
                        ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300"
                        : "border-white/[0.07] bg-white/[0.02] text-zinc-500"
                    }`}
                  >
                    {art.present ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : (
                      <Icon className="h-3 w-3" />
                    )}
                    {art.label}
                  </span>
                );
              })}
            </div>
          </section>

          <FormAlert message={actionError} />

          {/* Actionable Failure Banner */}
          {isFailed && project.error_message && (
            <section className="rounded-2xl border border-rose-500/35 bg-rose-500/[0.08] p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-start gap-3">
                  <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
                  <div>
                    <h3 className="text-sm font-semibold text-rose-200">
                      Pipeline failed at{" "}
                      <span className="font-mono">
                        {project.failed_stage ?? "unknown stage"}
                      </span>
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-rose-100/90">
                      {project.error_message}
                    </p>
                    <p className="mt-2 text-[11px] text-rose-200/75">
                      Prior completed stage checkpoints are safely preserved —
                      retrying resumes directly from{" "}
                      <code className="font-mono">
                        {project.failed_stage ?? "the failed stage"}
                      </code>
                      .
                    </p>
                  </div>
                </div>

                {failedStage && (
                  <button
                    type="button"
                    disabled={retrying}
                    onClick={() => void handleRetry(failedStage)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-60"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Retry from {failedStage}
                  </button>
                )}
              </div>
            </section>
          )}

          {/* Pipeline Stepper */}
          <PipelineStepper
            stages={project.stages}
            projectStatus={project.status}
          />

          {/* Transcript Panel */}
          <TranscriptPanel
            projectId={project.id}
            summary={project.transcript_summary}
          />
        </div>
      )}

      <DeleteProjectModal
        projectTitle={deleteModalOpen && project ? project.title : null}
        deleting={deleting}
        onCancel={() => setDeleteModalOpen(false)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </StudioShell>
  );
}
