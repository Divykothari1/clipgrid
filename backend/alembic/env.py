"""Alembic migration environment for ClipGrid.

Resolves ``DATABASE_URL`` dynamically from application config / environment
variables (including ``backend/.env``), safely escapes ``%`` before handing it
to ConfigParser, and creates the SQLAlchemy engine directly with
``pool.NullPool`` so URL-encoded characters such as ``%40`` never break
interpolation.
"""

from __future__ import annotations

import os
import sys
from logging.config import fileConfig
from pathlib import Path

from alembic import context
from dotenv import load_dotenv
from sqlalchemy import create_engine, pool

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

load_dotenv(BACKEND_DIR / ".env")

# Import Base and all active ORM model modules so target_metadata sees every table.
from app.core.config import get_settings, normalize_database_url  # noqa: E402
from app.core.database import Base  # noqa: E402
from app.modules.auth import models as auth_models  # noqa: E402, F401
from app.modules.clips import models as clip_models  # noqa: E402, F401
from app.modules.projects import models as project_models  # noqa: E402, F401

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def _get_database_url() -> str:
    env_url = os.getenv("DATABASE_URL", "").strip()
    raw_url = env_url if env_url else get_settings().database_url.strip()
    if not raw_url:
        raise RuntimeError(
            "DATABASE_URL is not set. Define it in backend/.env or the environment."
        )
    url = normalize_database_url(raw_url)
    # Escape '%' so ConfigParser interpolation never fails on URL-encoded passwords (e.g. %40).
    config.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    return url


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode without creating a live DB connection."""
    database_url = _get_database_url()
    context.configure(
        url=database_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations in 'online' mode using create_engine directly (safe for %40)."""
    database_url = _get_database_url()
    connectable = create_engine(
        database_url,
        poolclass=pool.NullPool,
        future=True,
    )

    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            compare_type=True,
        )

        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
