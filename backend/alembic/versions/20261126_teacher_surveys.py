"""Add teacher surveys and anonymous responses."""

from alembic import op
import sqlalchemy as sa

revision = "20261126_teacher_surveys"
down_revision = "20261126_classroom_grading"
branch_labels = None
depends_on = None


def timestamps():
    return [
        sa.Column(key, sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now())
        for key in ("created_at", "updated_at")
    ]


def upgrade() -> None:
    # The application also creates missing tables at startup.
    tables = set(sa.inspect(op.get_bind()).get_table_names())
    if "surveys" not in tables:
        op.create_table(
            "surveys",
            sa.Column("id", sa.Uuid(), primary_key=True),
            sa.Column("owner_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("share_code", sa.String(64), unique=True, nullable=False),
            sa.Column("status", sa.String(12), nullable=False),
            sa.Column("title", sa.String(180), nullable=False),
            sa.Column("goal", sa.Text(), nullable=False),
            sa.Column("questions", sa.JSON(), nullable=False),
            sa.Column("revision", sa.Integer(), nullable=False),
            sa.Column("teacher_notes", sa.Text(), nullable=False),
            sa.Column("ai_analysis", sa.Text(), nullable=False),
            sa.Column("analyzed_count", sa.Integer(), nullable=False),
            *timestamps(),
        )
        op.create_index("ix_surveys_owner_id", "surveys", ["owner_id"])
    if "survey_responses" not in tables:
        op.create_table(
            "survey_responses",
            sa.Column("survey_id", sa.Uuid(), sa.ForeignKey("surveys.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("submission_key", sa.String(80), primary_key=True),
            sa.Column("answers", sa.JSON(), nullable=False),
            *timestamps(),
        )


def downgrade() -> None:
    op.drop_table("survey_responses")
    op.drop_table("surveys")
