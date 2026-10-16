"""chess matches keep their end-of-match review

Revision ID: 0005
Revises: 0004
Create Date: 2026-10-16 09:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Spec F3 §6.5: written after the match ends; empty for 21, poker and older chess matches.
    op.add_column("matches", sa.Column("analysis", postgresql.JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("matches", "analysis")
