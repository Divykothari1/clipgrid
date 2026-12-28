"""AI highlights metadata and Roman Hinglish caption script columns.

Revision ID: 0004_ai_highlights_and_captions
Revises: 0003_clips_and_rendering
Create Date: 2026-12-28 14:05:00+05:30
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004_ai_highlights_and_captions"
down_revision: str | Sequence[str] | None = "0003_clips_and_rendering"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("suggested_template", sa.String(length=32), nullable=True))
    op.add_column("projects", sa.Column("template_reason", sa.Text(), nullable=True))
    op.add_column("projects", sa.Column("roman_transcript_key", sa.String(length=512), nullable=True))

    op.add_column("clips", sa.Column("hook_text", sa.Text(), nullable=True))
    op.add_column("clips", sa.Column("highlight_reason", sa.Text(), nullable=True))
    op.add_column("clips", sa.Column("analysis_mode", sa.String(length=64), nullable=True))
    op.add_column(
        "clips",
        sa.Column(
            "caption_script",
            sa.String(length=32),
            nullable=False,
            server_default="original",
        ),
    )


def downgrade() -> None:
    with op.batch_alter_table("clips") as batch_op:
        batch_op.drop_column("caption_script")
        batch_op.drop_column("analysis_mode")
        batch_op.drop_column("highlight_reason")
        batch_op.drop_column("hook_text")

    with op.batch_alter_table("projects") as batch_op:
        batch_op.drop_column("roman_transcript_key")
        batch_op.drop_column("template_reason")
        batch_op.drop_column("suggested_template")
