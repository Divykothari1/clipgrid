"""Application configuration loaded from environment variables and backend/.env."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
ENV_FILE = BACKEND_DIR / ".env"


class Settings(BaseSettings):
    """Typed runtime configuration for ClipGrid API."""

    model_config = SettingsConfigDict(
        env_file=ENV_FILE,
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    database_url: str = Field(
        default="postgresql://postgres:CHANGE_ME@localhost:5432/clipgrid_db",
        alias="DATABASE_URL",
    )
    jwt_secret_key: str = Field(default="", alias="JWT_SECRET_KEY")
    jwt_algorithm: str = Field(default="HS256", alias="JWT_ALGORITHM")
    access_token_expire_minutes: int = Field(
        default=15, gt=0, alias="ACCESS_TOKEN_EXPIRE_MINUTES"
    )
    refresh_token_expire_days: int = Field(
        default=7, gt=0, alias="REFRESH_TOKEN_EXPIRE_DAYS"
    )
    google_client_id: str = Field(default="", alias="GOOGLE_CLIENT_ID")
    cors_origins: str = Field(default="http://localhost:3000", alias="CORS_ORIGINS")
    app_env: str = Field(default="development", alias="APP_ENV")
    app_name: str = Field(default="ClipGrid", alias="APP_NAME")
    auto_create_tables: bool = Field(default=False, alias="AUTO_CREATE_TABLES")

    # Phase 2A: Queue, storage, ingestion & transcription
    redis_url: str = Field(default="redis://localhost:6381/0", alias="REDIS_URL")
    storage_backend: str = Field(default="local", alias="STORAGE_BACKEND")
    storage_local_dir: str = Field(default="storage", alias="STORAGE_LOCAL_DIR")
    max_upload_mb: int = Field(default=1024, gt=0, alias="MAX_UPLOAD_MB")
    whisper_model_size: str = Field(default="small", alias="WHISPER_MODEL_SIZE")
    whisper_device: str = Field(default="auto", alias="WHISPER_DEVICE")
    whisper_compute_type: str = Field(default="auto", alias="WHISPER_COMPUTE_TYPE")
    ytdlp_cookies_file: str = Field(default="", alias="YTDLP_COOKIES_FILE")

    # Phase 3A: Slicer & dual 9:16 FFmpeg render engine
    video_encoder: str = Field(default="auto", alias="VIDEO_ENCODER")
    clip_output_width: int = Field(default=1080, gt=0, alias="CLIP_OUTPUT_WIDTH")
    clip_output_height: int = Field(default=1920, gt=0, alias="CLIP_OUTPUT_HEIGHT")
    clip_output_fps: int = Field(default=30, gt=0, alias="CLIP_OUTPUT_FPS")
    default_slice_seconds: int = Field(
        default=45, ge=15, le=180, alias="DEFAULT_SLICE_SECONDS"
    )
    default_render_batch_size: int = Field(
        default=3, ge=1, le=50, alias="DEFAULT_RENDER_BATCH_SIZE"
    )
    clip_subtitle_font: str = Field(default="Arial", alias="CLIP_SUBTITLE_FONT")

    # Phase 4A: OpenRouter LLM scoring & AI highlights defaults
    openrouter_api_key: str = Field(default="", alias="OPENROUTER_API_KEY")
    openrouter_base_url: str = Field(
        default="https://openrouter.ai/api/v1", alias="OPENROUTER_BASE_URL"
    )
    openrouter_model: str = Field(default="", alias="OPENROUTER_MODEL")
    openrouter_fallback_models: str = Field(
        default="", alias="OPENROUTER_FALLBACK_MODELS"
    )
    openrouter_timeout_seconds: float = Field(
        default=60.0, gt=0, alias="OPENROUTER_TIMEOUT_SECONDS"
    )
    openrouter_app_name: str = Field(default="ClipGrid", alias="OPENROUTER_APP_NAME")
    openrouter_site_url: str = Field(
        default="http://localhost:3000", alias="OPENROUTER_SITE_URL"
    )
    default_highlight_min_seconds: int = Field(
        default=20, ge=10, le=180, alias="DEFAULT_HIGHLIGHT_MIN_SECONDS"
    )
    default_highlight_max_seconds: int = Field(
        default=60, ge=15, le=180, alias="DEFAULT_HIGHLIGHT_MAX_SECONDS"
    )
    default_highlight_max_clips: int = Field(
        default=6, ge=1, le=30, alias="DEFAULT_HIGHLIGHT_MAX_CLIPS"
    )

    @property
    def openrouter_fallback_models_list(self) -> list[str]:
        return [
            m.strip()
            for m in self.openrouter_fallback_models.split(",")
            if m.strip()
        ]

    @property
    def openrouter_configured(self) -> bool:
        return bool(self.openrouter_api_key.strip())

    @property
    def storage_local_path(self) -> Path:
        raw = Path(self.storage_local_dir)
        return raw if raw.is_absolute() else (BACKEND_DIR / raw).resolve()

    @property
    def sqlalchemy_database_url(self) -> str:
        return normalize_database_url(self.database_url)

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


def normalize_database_url(url: str) -> str:
    """Ensure bare postgres:// / postgresql:// URLs use the installed psycopg2 driver."""
    cleaned = url.strip()
    if cleaned.startswith("postgres://"):
        return "postgresql+psycopg2://" + cleaned[len("postgres://") :]
    if cleaned.startswith("postgresql://"):
        return "postgresql+psycopg2://" + cleaned[len("postgresql://") :]
    return cleaned


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance."""
    return Settings()
