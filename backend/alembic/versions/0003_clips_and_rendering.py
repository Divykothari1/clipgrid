"""Clips table and 9:16 rendering metadata.

Revision ID: 0003_clips_and_rendering
Revises: 0002_projects_and_pipeline
Create Date: 2026-12-27 14:10:00+05:30
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003_clips_and_rendering"
down_revision: str | Sequence[str] | None = "0002_projects_and_pipeline"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "clips",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("project_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("part_number", sa.Integer(), nullable=False),
        sa.Column("total_parts", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("start_seconds", sa.Float(), nullable=False),
        sa.Column("end_seconds", sa.Float(), nullable=False),
        sa.Column("duration_seconds", sa.Float(), nullable=False),
        sa.Column(
            "source_mode",
            sa.String(length=32),
            nullable=False,
            server_default="sequential_slicer",
        ),
        sa.Column("template_type", sa.String(length=32), nullable=False),
        sa.Column("render_config", sa.JSON(), nullable=False),
        sa.Column("transcript_excerpt", sa.Text(), nullable=True),
        sa.Column("highlight_score", sa.Float(), nullable=True),
        sa.Column(
            "status",
            sa.String(length=32),
            nullable=False,
            server_default="planned",
        ),
        sa.Column("output_artifact_key", sa.String(length=512), nullable=True),
        sa.Column("thumbnail_artifact_key", sa.String(length=512), nullable=True),
        sa.Column("file_size_bytes", sa.BigInteger(), nullable=True),
        sa.Column("encoder_used", sa.String(length=64), nullable=True),
        sa.Column("render_duration_ms", sa.Integer(), nullable=True),
        sa.Column(
            "attempt_count",
            sa.Integer(),
            nullable=False,
            server_default="0",
        ),
        sa.Column("error_detail", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.UniqueConstraint("project_id", "part_number", name="uq_clip_project_part"),
    )
    op.create_index("ix_clips_project_id", "clips", ["project_id"], unique=False)
    op.create_index("ix_clips_user_id", "clips", ["user_id"], unique=False)
    op.create_index("ix_clips_status", "clips", ["status"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_clips_status", table_name="clips")
    op.drop_index("ix_clips_user_id", table_name="clips")
    op.drop_index("ix_clips_project_id", table_name="clips")
    op.drop_table("clips")
