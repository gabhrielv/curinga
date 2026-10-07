"""matches remember the version of the rules they were played under

Revision ID: 0004
Revises: 0003
Create Date: 2026-10-07 09:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Every match stored so far was played under rules version 1 (fixed chaos triggers).
    op.add_column(
        "matches", sa.Column("rules_version", sa.Integer(), server_default="1", nullable=False)
    )


def downgrade() -> None:
    op.drop_column("matches", "rules_version")
