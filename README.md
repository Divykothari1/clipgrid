# ClipGrid

**ClipGrid** is a video clipping and creator distribution SaaS built with a checkpointed background processing pipeline, dual clipping engines, and config-driven 9:16 vertical templates.

> Status: **Phase 0 + Phase 1A complete** (repo hygiene, architecture documentation, FastAPI backend foundation, Alembic baseline, and plug-and-play auth module).

## Core Capabilities

- **Checkpointed Background Pipeline** — Each job persists stage progress so failures resume from the failed stage instead of re-downloading or re-transcribing source video.
- **Dual Clipping Modes**
  - `ai_highlights`: Audio energy peaks + `faster-whisper` transcription + OpenRouter LLM moment scoring.
  - `sequential_slicer`: Fixed `30s` / `45s` / `60s` multi-part slicing with batch rendering and sentence-boundary snapping.
- **Config-Driven 9:16 Templates** (via `render_config` JSON)
  - `gaming_split`: Top 30% creator facecam / middle 40% gameplay / bottom 30% blurred captions (CarryMinati / Kai Cenat style).
  - `cinema_center`: Centered 16:9 frame (movies, stand-up, podcasts) with blurred top/bottom bands and styled captions.
- **Plug-and-Play Auth** — Email/password (Argon2id via `pwdlib`), short-lived JWT access tokens + rotating SHA-256-hashed refresh tokens with reuse detection, Google OAuth ID token verification, and RBAC dependencies.

## Fixed Tech Stack

| Layer | Technology |
| --- | --- |
| Backend API | FastAPI, Python 3.12, Pydantic v2, pydantic-settings |
| ORM & Migrations | SQLAlchemy 2.0, Alembic |
| Database | PostgreSQL 18 (`clipgrid_db`) |
| Auth | `pwdlib[argon2]`, `PyJWT`, `google-auth` |
| Frontend *(Phase 1B)* | Next.js (App Router, TypeScript), Tailwind CSS, Framer Motion, Lucide |
| Async & Media *(later phases)* | Redis, background workers, S3-compatible object storage, FFmpeg, `yt-dlp`, `faster-whisper` |

## SDLC Roadmap (Build-in-Public Milestones)

| Phase | Milestone | Scope |
| --- | --- | --- |
| **Phase 0** | Repo Hygiene & Docs | `.gitignore`, `README.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` |
| **Phase 1A** | Backend Foundation & Auth | FastAPI core, PostgreSQL health probe, Alembic `0001_auth_baseline`, plug-and-play JWT + Argon2id + Google OAuth |
| **Phase 1B** | Frontend Shell & Auth UI | Next.js App Router scaffold, Tailwind + Framer Motion design system, login/register/Google sign-in |
| **Phase 2** | Source Ingestion & Pipeline Engine | Video projects, checkpointed state machine (`DOWNLOAD` -> `READY`), Redis + worker integration |
| **Phase 3** | Clipping Engines | `ai_highlights` (peaks + `faster-whisper` + OpenRouter scoring) & `sequential_slicer` (30/45/60s snap) |
| **Phase 4** | 9:16 Render Pipeline | FFmpeg renderer driven by `render_config` JSON (`gaming_split` & `cinema_center`) + S3-compatible storage |
| **Phase 5** | Distribution Scheduler | YouTube Shorts & Instagram Reels scheduling queue, token management, and publish retries |
| **Phase 6** | Content Rewards & Payments | Creator vs Clipper campaigns, view tracking, wallet ledger, Razorpay Test Mode & idempotent webhooks |
| **Phase 7** | Containerization & Launch | Docker Compose, production deployment hardening, observability, and optional future mobile client |

## Architecture Docs

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — System architecture, checkpointed pipeline, clipping modes, 9:16 template strategy, and auth flow.
- [docs/DECISIONS.md](docs/DECISIONS.md) — Architecture Decision Records (ADRs).
- [backend/app/modules/auth/README.md](backend/app/modules/auth/README.md) — Plug-and-play auth module reference.
