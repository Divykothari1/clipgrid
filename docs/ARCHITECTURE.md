# ClipGrid Architecture

This document defines the target architecture for **ClipGrid** across Phases 0–7. Only **Phase 0 + Phase 1A** components exist in the repository today; later-phase infrastructure is documented here to keep module boundaries clean.

## 1. High-Level System Architecture

```mermaid
flowchart LR
    Web["Next.js Web App (App Router, TS)"]
    Mobile["Future Mobile Client"]
    API["FastAPI Backend (Modular Monolith)"]
    PG[("PostgreSQL 18 (clipgrid_db)")]
    Redis[("Redis (Queue + Cache)")]
    Workers["Background Media Workers"]
    Storage[("S3-Compatible Object Storage")]
    External["External APIs (OpenRouter, Google OAuth, YouTube, IG, Razorpay)"]

    Web --> API
    Mobile --> API
    API --> PG
    API --> Redis
    API --> Storage
    API --> External
    Redis --> Workers
    Workers --> PG
    Workers --> Storage
    Workers --> External
```

- **Shared Data Model**: Background workers import the same SQLAlchemy 2.0 ORM models and database configuration from `backend/app/` to avoid schema drift.
- **Stateless API**: FastAPI handles auth, CRUD, job submission, signed URL issuance, and webhook ingestion. All heavy media/AI work runs asynchronously in workers.
- **Future Client Readiness**: All endpoints live under `/api/v1/*` with standard Bearer JWTs so web and future mobile clients share the same contract.

## 2. Checkpointed Background Processing Pipeline

Each clipping job tracks its current stage, attempt count, artifact URIs, and last error in PostgreSQL. If a stage fails or a worker restarts, retry execution resumes from the failed stage instead of restarting from scratch.

```mermaid
flowchart LR
    D["DOWNLOAD"] --> EA["EXTRACT_AUDIO"]
    EA --> T["TRANSCRIBE"]
    T --> DS["DETECT_OR_SLICE"]
    DS --> R["RENDER_9x16"]
    R --> OK["READY"]
```

| Stage | Responsibility | Persisted Checkpoint Artifact |
| --- | --- | --- |
| `DOWNLOAD` | Fetch source video (`yt-dlp` or direct upload) and probe metadata | Source video key in object storage, duration, resolution, checksum |
| `EXTRACT_AUDIO` | Demux audio track (`ffmpeg`) as normalized mono WAV | Audio object key, loudness/energy profile |
| `TRANSCRIBE` | Generate word/segment timestamps (`faster-whisper`) | Transcript JSON object key (with sentence boundaries) |
| `DETECT_OR_SLICE` | Produce clip candidate ranges using the selected clipping mode | Candidate clip rows (`start_ms`, `end_ms`, score/part index, metadata) |
| `RENDER_9x16` | Composite vertical 9:16 videos + burned captions using `render_config` | Rendered MP4 object keys, thumbnails, durations |
| `READY` | Mark job and generated clips ready for preview, download, and scheduling | Completion timestamps and final status |

## 3. Dual Clipping Modes

ClipGrid supports two first-class modes within the `DETECT_OR_SLICE` stage:

### `ai_highlights`
- Combines audio energy peak detection, transcript semantics from `faster-whisper`, and OpenRouter LLM moment scoring.
- Produces ranked, non-overlapping candidate windows tuned for hook strength, pacing, and narrative completeness.
- Stores scores and rationale metadata alongside each clip for creator review.

### `sequential_slicer`
- Splits a source video into contiguous multi-part clips using fixed target durations (`30s`, `45s`, or `60s`).
- Snaps cut points to nearby sentence boundaries derived from the transcript so speech is never cut mid-word.
- Supports batch rendering with deterministic part numbering (e.g., Part 1..N) for serialized Reels/Shorts feeds.

## 4. Dual 9:16 Template Strategy (`render_config` JSON)

Rendering layouts are decoupled from pipeline orchestration via a validated `render_config` JSON payload stored per project or clip. Output target is vertical `9:16` (e.g., `1080x1920`).

### `gaming_split` (30 / 40 / 30)
Designed for gaming and reaction streams (CarryMinati / Kai Cenat style):
- **Top 30% (`0–576px`)**: Cropped creator facecam region (from normalized crop coordinates).
- **Middle 40% (`576–1344px`)**: Primary gameplay region.
- **Bottom 30% (`1344–1920px`)**: Blurred background fill hosting high-contrast animated captions.

### `cinema_center`
Designed for movies, stand-up comedy, and horizontal podcasts:
- **Center Band**: Original `16:9` frame scaled cleanly to full vertical width without cropping subjects.
- **Top & Bottom Bands**: Blurred, scaled backdrop derived from the active source frame.
- **Captions**: Positioned cleanly below the centered frame (or configurable safe zone) inside the lower blurred band.

```json
{
  "template": "gaming_split",
  "aspect_ratio": "9:16",
  "facecam_crop": { "x": 0.0, "y": 0.0, "w": 0.28, "h": 0.35 },
  "gameplay_crop": { "x": 0.0, "y": 0.0, "w": 1.0, "h": 1.0 },
  "caption_style": { "font": "Inter", "highlight_color": "#FACC15", "position": "bottom_band" }
}
```

*(Example schema; exact fields will be enforced with Pydantic models in Phase 4.)*

## 5. Authentication & Session Strategy

ClipGrid reuses a self-contained, plug-and-play FastAPI authentication module (`backend/app/modules/auth/`):

- **Password Hashing**: Argon2id via `pwdlib[argon2]` with automatic hash upgrade support on login (`verify_and_update_password`).
- **Access Tokens**: Short-lived signed JWTs (`HS256`, default 15 minutes) via `PyJWT`, verified on every protected request through `get_current_user` (plus `require_role(...)` for RBAC).
- **Refresh Tokens**: Long-lived signed JWTs (default 7 days) persisted only as SHA-256 hashes in PostgreSQL (`refresh_tokens`).
  - **Rotation**: Every `POST /api/v1/auth/refresh` revokes the used token (`revoked_at`, `replaced_by_jti`) and issues a fresh pair.
  - **Reuse Detection**: Presenting an already-revoked refresh token immediately revokes all active refresh tokens for that user.
  - **Logout**: Revokes a single session token or all active sessions (`all_sessions: true`).
- **Google OAuth**: Server-side ID token verification via `google-auth` (`POST /api/v1/auth/google`), verifying issuer, audience (`GOOGLE_CLIENT_ID`), and `email_verified`.
- **Health Probe**: `GET /api/v1/health` is unauthenticated and executes `SELECT 1` against PostgreSQL, returning HTTP `503` when the database is unavailable.
