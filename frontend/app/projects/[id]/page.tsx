"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  FileAudio,
  FileJson,
  FileText,
  FileVideo,
  Film,
  Loader2,
  Radio,
  RotateCcw,
  Trash2,
  Upload,
  Workflow,
  Youtube,
} from "lucide-react";

import { useAuth } from "@/components/auth/AuthProvider";
import { FormAlert } from "@/components/auth/FormAlert";
import { ClipGridPanel } from "@/components/clips/ClipGridPanel";
import { ClipPreviewModal } from "@/components/clips/ClipPreviewModal";
import { SlicerConfigPanel } from "@/components/clips/SlicerConfigPanel";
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
import { deleteClip, listClips, renderClips } from "@/lib/clips/api";
import type { Clip, ClipListResponse } from "@/lib/clips/types";
import { deleteProject, getProject, retryProject } from "@/lib/projects/api";
import {
  subscribeToProjectStream,
  type StreamConnectionState,
} from "@/lib/projects/sse";
import {
  ACTIVE_PHASE3_STATUSES,
  TERMINAL_STATUSES,
  formatDuration,
  type ProjectDetail,
  type ProjectSsePayload,
  type RetryableStageName,
  type TemplateType,
} from "@/lib/projects/types";

type DetailTab = "studio" | "pipeline" | "transcript";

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
  const [clipList, setClipList] = useState<ClipListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingClips, setLoadingClips] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DetailTab>("pipeline");
  const tabInitializedRef = useRef(false);

  const [streamState, setStreamState] =
    useState<StreamConnectionState>("closed");
  const [streamEpoch, setStreamEpoch] = useState(0);

  const [retrying, setRetrying] = useState(false);
  const [clipActionBusy, setClipActionBusy] = useState(false);
  const [retryMenuOpen, setRetryMenuOpen] = useState(false);
  const [previewClip, setPreviewClip] = useState<Clip | null>(null);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [isAuthenticated, isLoading, router]);

  const loadClips = useCallback(async (quiet = false) => {
    if (!projectId) return;
    if (!quiet) setLoadingClips(true);
    try {
      const res = await listClips(projectId);
      setClipList(res);
    } catch {
      // Keep previous clip list if a background refresh briefly fails.
    } finally {
      if (!quiet) setLoadingClips(false);
    }
  }, [projectId]);

  const loadProject = useCallback(
    async (quiet = false) => {
      if (!projectId) return;
      if (!quiet) {
        setError(null);
        setLoading(true);
      }
      try {
        const detail = await getProject(projectId);
        setProject(detail);
        if (!tabInitializedRef.current) {
          tabInitializedRef.current = true;
          const transcribeDone = detail.stages.some(
            (s) => s.stage_name === "TRANSCRIBE" && s.status === "completed"
          );
          if (
            transcribeDone ||
            detail.status === "transcribed" ||
            detail.status === "slicing" ||
            detail.status === "rendering" ||
            detail.status === "partially_rendered" ||
            detail.status === "ready"
          ) {
            setActiveTab("studio");
          }
        }
      } catch (err) {
        if (!quiet) {
          setError(
            err instanceof ApiError
              ? err.detail
              : "Could not load project details."
          );
        }
      } finally {
        if (!quiet) setLoading(false);
      }
    },
    [projectId]
  );

  useEffect(() => {
    if (isAuthenticated && projectId) {
      void loadProject();
      void loadClips();
    }
  }, [isAuthenticated, projectId, loadProject, loadClips]);

  // Subscribe to SSE whenever project is in a non-terminal status or after a new job starts.
  const projectStatus = project?.status;
  useEffect(() => {
    if (!isAuthenticated || !projectId || !projectStatus) return;
    if (TERMINAL_STATUSES.has(projectStatus)) {
      setStreamState("closed");
      return;
    }

    const unsubscribe = subscribeToProjectStream({
      projectId,
      onEvent: (payload) => {
        setProject((prev) => (prev ? applySseUpdate(prev, payload) : prev));
        if (TERMINAL_STATUSES.has(payload.status)) {
          // Immediately refresh project & clips so checkpoint pills update without Ctrl+R.
          void loadProject(true);
          void loadClips(true);
        }
      },
      onFullRefresh: (detail) => {
        setProject(detail);
        void loadClips(true);
      },
      onStateChange: (next) => {
        setStreamState(next);
      },
    });

    return () => unsubscribe();
  }, [isAuthenticated, projectId, projectStatus, streamEpoch, loadProject, loadClips]);

  // Poll clips list every 3s while slicing/rendering or while any clip is queued/rendering.
  const hasActiveClipJob =
    Boolean(projectStatus && ACTIVE_PHASE3_STATUSES.has(projectStatus)) ||
    Boolean(
      clipList?.items.some(
        (c) => c.status === "queued" || c.status === "rendering"
      )
    );

  useEffect(() => {
    if (!isAuthenticated || !projectId || !hasActiveClipJob) return;
    const timer = window.setInterval(() => {
      void loadClips(true);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [isAuthenticated, projectId, hasActiveClipJob, loadClips]);

  // Keep preview modal metadata synced when clips update live.
  useEffect(() => {
    if (!previewClip || !clipList) return;
    const fresh = clipList.items.find((c) => c.id === previewClip.id);
    if (fresh && fresh.updated_at !== previewClip.updated_at) {
      setPreviewClip(fresh);
    }
  }, [clipList, previewClip]);

  async function handleRetry(fromStage?: RetryableStageName) {
    if (!project) return;
    setRetryMenuOpen(false);
    setActionError(null);
    setActionNotice(null);
    setRetrying(true);
    try {
      const res = await retryProject(project.id, fromStage);
      setProject(res.project);
      setStreamEpoch((e) => e + 1);
      setActionNotice(res.message);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.detail : "Retry request failed."
      );
    } finally {
      setRetrying(false);
    }
  }

  async function handleClipJobQueued(message: string) {
    setActionError(null);
    setActionNotice(message);
    setActiveTab("studio");
    await Promise.all([loadProject(true), loadClips(true)]);
    setStreamEpoch((e) => e + 1);
  }

  async function handleRenderNextBatch(batchSize: number) {
    if (!project) return;
    setActionError(null);
    setActionNotice(null);
    setClipActionBusy(true);
    try {
      const res = await renderClips(project.id, { batch_size: batchSize });
      await handleClipJobQueued(res.message);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.detail : "Could not queue render batch."
      );
    } finally {
      setClipActionBusy(false);
    }
  }

  async function handleRenderAllRemaining() {
    if (!project) return;
    setActionError(null);
    setActionNotice(null);
    setClipActionBusy(true);
    try {
      const res = await renderClips(project.id, { render_all: true });
      await handleClipJobQueued(res.message);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.detail
          : "Could not queue remaining renders."
      );
    } finally {
      setClipActionBusy(false);
    }
  }

  async function handleRenderSingleClip(clip: Clip, forceRerender: boolean) {
    if (!project) return;
    setActionError(null);
    setActionNotice(null);
    setClipActionBusy(true);
    try {
      const res = await renderClips(project.id, {
        clip_ids: [clip.id],
        force_rerender: forceRerender,
      });
      await handleClipJobQueued(res.message);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.detail : "Could not queue clip render."
      );
    } finally {
      setClipActionBusy(false);
    }
  }

  async function handleRerenderWithTemplate(
    clip: Clip,
    templateType: TemplateType
  ) {
    if (!project) return;
    setActionError(null);
    setActionNotice(null);
    setClipActionBusy(true);
    try {
      const res = await renderClips(project.id, {
        clip_ids: [clip.id],
        force_rerender: true,
        template_type: templateType,
      });
      setPreviewClip(null);
      await handleClipJobQueued(`Re-rendering Part ${clip.part_number} with ${templateType}...`);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.detail : "Could not re-render clip."
      );
    } finally {
      setClipActionBusy(false);
    }
  }

  async function handleDeleteClip(clip: Clip) {
    setActionError(null);
    setActionNotice(null);
    setClipActionBusy(true);
    try {
      await deleteClip(clip.id);
      if (previewClip?.id === clip.id) {
        setPreviewClip(null);
      }
      await loadClips(true);
      setActionNotice(`Deleted ${clip.title}.`);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.detail : "Could not delete clip."
      );
    } finally {
      setClipActionBusy(false);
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
  const isBusy =
    project?.status === "processing" ||
    project?.status === "slicing" ||
    project?.status === "rendering";
  const isYoutube = project?.source_type === "youtube";
  const transcribeCompleted = Boolean(
    project?.stages.some(
      (s) => s.stage_name === "TRANSCRIBE" && s.status === "completed"
    )
  );
  const failedStage =
    project?.failed_stage &&
    RETRY_OPTIONS.includes(project.failed_stage as RetryableStageName)
      ? (project.failed_stage as RetryableStageName)
      : undefined;

  return (
    <StudioShell
      pageTitle={project?.title ?? "Project Studio"}
      pageSubtitle="Clip Studio, live SSE pipeline & transcript viewer"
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
                  {clipList && clipList.total > 0 && (
                    <>
                      <span className="text-zinc-600">·</span>
                      <span className="font-mono text-emerald-300">
                        {clipList.rendered_count}/{clipList.total} rendered
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Actions */}
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {!isBusy && (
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
                    : project.status === "ready"
                      ? "All 9:16 clips rendered and ready"
                      : project.status === "partially_rendered"
                        ? "Clips partially rendered — ready to render remaining batch"
                        : project.status === "transcribed"
                          ? "Transcript ready — slice & render 9:16 clips below"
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
                      : project.status === "ready" ||
                          project.status === "transcribed"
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

          {actionNotice && !actionError && (
            <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 px-4 py-2.5 text-xs text-cyan-200">
              {actionNotice}
            </div>
          )}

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

          {/* Workspace Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 border-b border-white/[0.08] pb-px">
            {(
              [
                {
                  id: "studio" as const,
                  label: "Clip Studio",
                  icon: Film,
                  count: clipList?.total,
                },
                {
                  id: "pipeline" as const,
                  label: "Pipeline & Checkpoints",
                  icon: Workflow,
                },
                {
                  id: "transcript" as const,
                  label: "Transcript",
                  icon: FileText,
                  count: project.transcript_summary?.segment_count,
                },
              ]
            ).map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-semibold transition-colors ${
                    isActive
                      ? "border-violet-400 text-white"
                      : "border-transparent text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 ${
                      isActive ? "text-cyan-400" : "text-zinc-500"
                    }`}
                  />
                  {tab.label}
                  {typeof tab.count === "number" && tab.count > 0 && (
                    <span className="rounded-full bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Active Tab Content */}
          {activeTab === "studio" && (
            <div className="space-y-6">
              {transcribeCompleted ? (
                <>
                  <SlicerConfigPanel
                    projectId={project.id}
                    initialTemplate={project.template_type}
                    disabled={isBusy || clipActionBusy}
                    hasExistingClips={Boolean(clipList && clipList.total > 0)}
                    onJobQueued={(msg) => void handleClipJobQueued(msg)}
                  />
                  <ClipGridPanel
                    clipList={clipList}
                    loading={loadingClips}
                    busy={isBusy || clipActionBusy}
                    onRefresh={() => void loadClips()}
                    onRenderNextBatch={(size) => void handleRenderNextBatch(size)}
                    onRenderAllRemaining={() => void handleRenderAllRemaining()}
                    onPreviewClip={(clip) => setPreviewClip(clip)}
                    onRenderClip={(clip, force) =>
                      void handleRenderSingleClip(clip, force)
                    }
                    onDeleteClip={(clip) => void handleDeleteClip(clip)}
                  />
                </>
              ) : (
                <div className="rounded-2xl border border-dashed border-white/10 bg-[#0d0d15]/80 p-10 text-center">
                  <Film className="mx-auto h-8 w-8 text-zinc-600" />
                  <h3 className="mt-3 text-sm font-semibold text-zinc-200">
                    Waiting for Transcription Checkpoint
                  </h3>
                  <p className="mt-1 text-xs text-zinc-500">
                    Complete the <code className="font-mono">TRANSCRIBE</code>{" "}
                    stage in <strong>Pipeline &amp; Checkpoints</strong> to
                    unlock sequential slicing and 9:16 rendering.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("pipeline")}
                    className="mt-4 rounded-lg border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-white/[0.08]"
                  >
                    View Pipeline Progress
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === "pipeline" && (
            <PipelineStepper
              stages={project.stages}
              projectStatus={project.status}
            />
          )}

          {activeTab === "transcript" && (
            <>
              {project.transcript_summary ? (
                <TranscriptPanel
                  projectId={project.id}
                  summary={project.transcript_summary}
                />
              ) : (
                <div className="rounded-2xl border border-dashed border-white/10 bg-[#0d0d15]/80 p-10 text-center text-xs text-zinc-500">
                  Transcript will appear here automatically once the{" "}
                  <code className="font-mono">TRANSCRIBE</code> stage completes.
                </div>
              )}
            </>
          )}
        </div>
      )}

      <ClipPreviewModal
        clip={previewClip}
        busy={isBusy || clipActionBusy}
        onClose={() => setPreviewClip(null)}
        onRerenderTemplate={(clip, tpl) =>
          void handleRerenderWithTemplate(clip, tpl)
        }
      />

      <DeleteProjectModal
        projectTitle={deleteModalOpen && project ? project.title : null}
        deleting={deleting}
        onCancel={() => setDeleteModalOpen(false)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </StudioShell>
  );
}
