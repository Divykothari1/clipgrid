"use client";

import React from "react";
import Link from "next/link";
import { ArrowUpRight, Trash2, Upload, Youtube } from "lucide-react";

import { formatDuration, type Project } from "@/lib/projects/types";

import {
  ProjectStatusBadge,
  formatModeLabel,
  formatTemplateLabel,
} from "./ProjectStatusBadge";

interface ProjectCardProps {
  project: Project;
  onRequestDelete?: (project: Project) => void;
}

export function ProjectCard({ project, onRequestDelete }: ProjectCardProps) {
  const isYoutube = project.source_type === "youtube";
  const created = new Date(project.created_at).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <article className="group flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#0f0f17]/90 p-5 transition-colors hover:border-violet-500/35">
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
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
          </div>

          {onRequestDelete && (
            <button
              type="button"
              onClick={() => onRequestDelete(project)}
              aria-label={`Delete ${project.title}`}
              className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-rose-500/10 hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <Link
          href={`/projects/${project.id}`}
          className="mt-3 block focus:outline-none"
        >
          <h3 className="truncate text-sm font-semibold text-white transition-colors group-hover:text-violet-300">
            {project.title}
          </h3>
        </Link>

        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
          <span>{formatModeLabel(project.clipping_mode)}</span>
          <span className="text-zinc-600">·</span>
          <span className="font-mono text-zinc-300">
            {formatTemplateLabel(project.template_type)}
          </span>
          {project.duration_seconds !== null && (
            <>
              <span className="text-zinc-600">·</span>
              <span className="font-mono">
                {formatDuration(project.duration_seconds)}
              </span>
            </>
          )}
        </div>

        <div className="mt-4 space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-mono text-zinc-500">
              {project.failed_stage
                ? `Failed at ${project.failed_stage}`
                : project.current_stage
                  ? `Stage: ${project.current_stage}`
                  : project.status === "transcribed"
                    ? "Ready for Phase 3+"
                    : "Pending"}
            </span>
            <span className="font-mono text-zinc-300">
              {project.progress_pct}%
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                project.status === "failed"
                  ? "bg-rose-500"
                  : project.status === "transcribed"
                    ? "bg-emerald-400"
                    : "bg-gradient-to-r from-violet-500 to-cyan-400"
              }`}
              style={{ width: `${Math.min(100, Math.max(0, project.progress_pct))}%` }}
            />
          </div>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] pt-3 text-[11px] text-zinc-500">
        <span>{created}</span>
        <Link
          href={`/projects/${project.id}`}
          className="inline-flex items-center gap-1 font-medium text-violet-300 transition-colors hover:text-cyan-300"
        >
          Open
          <ArrowUpRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </article>
  );
}
