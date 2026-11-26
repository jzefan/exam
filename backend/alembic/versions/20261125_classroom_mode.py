"""Add classroom exams and exam-only questions."""

import sqlalchemy as sa
from alembic import op

revision = "20261125_classroom_mode"
down_revision = "20261108_question_filter_idx"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("exams", sa.Column("classroom_mode", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("questions", sa.Column("exam_only", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    op.drop_column("questions", "exam_only")
    op.drop_column("exams", "classroom_mode")
