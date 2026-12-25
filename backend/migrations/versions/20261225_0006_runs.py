"""solo runs, their log and what each account unlocked

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-25 18:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _when(name: str, *, now: bool = True) -> sa.Column[sa.DateTime]:
    default = sa.text("now()") if now else None
    return sa.Column(name, sa.DateTime(timezone=True), server_default=default, nullable=not now)


def upgrade() -> None:
    op.create_table(
        "runs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("creditor", sa.String(length=16), nullable=False),
        sa.Column("ascension", sa.Integer(), nullable=False),
        sa.Column("infinite", sa.Integer(), nullable=False),
        sa.Column("seed", sa.LargeBinary(length=16), nullable=False),
        sa.Column("commit", sa.String(length=64), nullable=False),
        sa.Column("run_version", sa.Integer(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("state", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("result", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        _when("created_at"),
        _when("updated_at"),
        _when("finished_at", now=False),
        sa.CheckConstraint(
            "status IN ('active', 'won', 'lost', 'abandoned')", name=op.f("ck_runs_status")
        ),
        sa.CheckConstraint("octet_length(seed) = 16", name=op.f("ck_runs_seed_16_bytes")),
        sa.CheckConstraint("commit ~ '^[0-9a-f]{64}$'", name=op.f("ck_runs_commit_hex")),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_runs_user_id_users"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_runs")),
    )
    op.create_index(op.f("ix_runs_user_id"), "runs", ["user_id"], unique=False)
    # One run at a time for each account.
    op.create_index(
        "uq_runs_active_user",
        "runs",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("status = 'active'"),
    )
    op.create_table(
        "run_progress",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("ascension", sa.Integer(), nullable=False),
        sa.Column("infinite", sa.Integer(), nullable=False),
        sa.Column("titles", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("bosses", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_run_progress_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", name=op.f("pk_run_progress")),
    )
    op.create_table(
        "run_actions",
        sa.Column("run_id", sa.Uuid(), nullable=False),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column("action", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("match_id", sa.Uuid(), nullable=True),
        _when("created_at"),
        sa.CheckConstraint("seq >= 1", name=op.f("ck_run_actions_seq_positive")),
        sa.ForeignKeyConstraint(
            ["match_id"],
            ["matches.id"],
            name=op.f("fk_run_actions_match_id_matches"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["run_id"], ["runs.id"], name=op.f("fk_run_actions_run_id_runs"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("run_id", "seq", name=op.f("pk_run_actions")),
        # A fight settles once.
        sa.UniqueConstraint("match_id", name=op.f("uq_run_actions_match_id")),
    )
    op.create_index(op.f("ix_matches_run_id"), "matches", ["run_id"], unique=False)
    op.create_foreign_key(
        op.f("fk_matches_run_id_runs"), "matches", "runs", ["run_id"], ["id"], ondelete="SET NULL"
    )


def downgrade() -> None:
    op.drop_constraint(op.f("fk_matches_run_id_runs"), "matches", type_="foreignkey")
    op.drop_index(op.f("ix_matches_run_id"), table_name="matches")
    op.drop_table("run_actions")
    op.drop_table("run_progress")
    op.drop_index(
        "uq_runs_active_user", table_name="runs", postgresql_where=sa.text("status = 'active'")
    )
    op.drop_index(op.f("ix_runs_user_id"), table_name="runs")
    op.drop_table("runs")
