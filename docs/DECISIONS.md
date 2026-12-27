# Architecture Decision Records (ADRs)

Concise record of foundational technical decisions for **ClipGrid**.

## ADR-001: Modular Monolith Sharing SQLAlchemy Models with Workers
- **Status**: Accepted
- **Context**: ClipGrid needs both a responsive REST API and CPU/IO-heavy background media processing without premature microservice overhead.
- **Decision**: Organize the backend as a modular monolith (`backend/app/modules/<domain>/`) where future background workers share the same SQLAlchemy 2.0 ORM models, `Base`, and database configuration as FastAPI.
- **Consequences**: Zero schema drift between API and workers, simpler local development and migrations, and clean module boundaries that can be extracted later if scale demands it.

## ADR-002: Checkpointed Processing Pipeline Stages
- **Status**: Accepted
- **Context**: Video downloads, audio extraction, transcription, LLM scoring, and FFmpeg rendering are expensive and prone to transient failures.
- **Decision**: Persist explicit pipeline stages (`DOWNLOAD -> EXTRACT_AUDIO -> TRANSCRIBE -> DETECT_OR_SLICE -> RENDER_9x16 -> READY`) and stage artifact pointers in PostgreSQL so retries resume from the last failed stage.
- **Consequences**: Lower bandwidth/compute waste, predictable failure recovery, and transparent progress visibility for users.

## ADR-003: Config-Driven Dual 9:16 Template Pattern (`render_config` JSON)
- **Status**: Accepted
- **Context**: Creators clip diverse content (gaming/reaction streams vs movies/stand-up/podcasts) requiring distinct vertical compositions.
- **Decision**: Parameterize rendering through a validated `render_config` JSON document supporting `gaming_split` (30/40/30) and `cinema_center` templates instead of hardcoding separate render pipelines.
- **Consequences**: New layouts and caption presets can be added cleanly via configuration and renderer handlers without altering job orchestration.

## ADR-004: Dedicated PostgreSQL 18 Database (`clipgrid_db`)
- **Status**: Accepted
- **Context**: Other local projects (such as `ledgerguard`) also run on PostgreSQL.
- **Decision**: Isolate ClipGrid in its own PostgreSQL 18 database (`clipgrid_db`), manage all schema changes via Alembic (`AUTO_CREATE_TABLES=false`), and keep `DATABASE_URL` out of `alembic.ini` so URL-encoded credentials (e.g., `%40`) never break ConfigParser interpolation.
- **Consequences**: Strong isolation between projects, reproducible migrations, and safe handling of special characters in database passwords.

## ADR-005: Plug-and-Play Reusable Auth Module
- **Status**: Accepted
- **Context**: A proven, self-contained FastAPI auth module (Argon2id + PyJWT + rotating hashed refresh tokens + Google OAuth) already exists in `ledgerguard`.
- **Decision**: Reuse the `auth/` module verbatim inside `backend/app/modules/auth/` with only the documented DB seam imports (`Base`, `get_db`) pointed at `app.core.database`. Do not mix ClipGrid video/domain logic into `auth/`.
- **Consequences**: Faster, battle-tested Phase 1A delivery, clear separation of concerns, and continued portability across projects.
