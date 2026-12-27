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
