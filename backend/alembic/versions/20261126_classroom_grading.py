"""Store classroom AI grading settings and teacher instructions."""

import sqlalchemy as sa
from alembic import op

revision = "20261126_classroom_grading"
down_revision = "20261125_classroom_mode"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("exams", sa.Column("classroom_ai_grading_enabled", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("exams", sa.Column("classroom_grading_prompt", sa.Text()))
    op.add_column("exam_questions", sa.Column("grading_prompt", sa.Text()))
    op.add_column("grading_tasks", sa.Column("teacher_prompt", sa.Text()))


def downgrade() -> None:
    op.drop_column("grading_tasks", "teacher_prompt")
    op.drop_column("exam_questions", "grading_prompt")
    op.drop_column("exams", "classroom_grading_prompt")
    op.drop_column("exams", "classroom_ai_grading_enabled")
