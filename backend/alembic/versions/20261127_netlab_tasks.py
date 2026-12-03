"""Add published course lab tasks and their results."""

from alembic import op
import sqlalchemy as sa

revision = "20261127_netlab_tasks"
down_revision = "20261126_teacher_surveys"
branch_labels = None
depends_on = None


def upgrade():
    tables = set(sa.inspect(op.get_bind()).get_table_names())
    if "netlab_tasks" not in tables:
        op.create_table(
            "netlab_tasks",
            sa.Column("id", sa.Uuid(), primary_key=True),
            sa.Column(
                "semester_id", sa.Uuid(), sa.ForeignKey("course_semesters.id", ondelete="CASCADE"), nullable=False
            ),
            sa.Column("class_id", sa.Uuid(), sa.ForeignKey("classes.id", ondelete="CASCADE"), nullable=False),
            sa.Column("publisher_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL")),
            sa.Column("title", sa.String(180), nullable=False),
            sa.Column("topic_key", sa.String(64), nullable=False),
            sa.Column("tier", sa.String(20), nullable=False),
            sa.Column("due_at", sa.DateTime(timezone=True)),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
            sa.Column("deleted_at", sa.DateTime(timezone=True)),
        )
        op.create_index("ix_netlab_tasks_class_semester", "netlab_tasks", ["class_id", "semester_id"])
    if "netlab_task_submissions" not in tables:
        op.create_table(
            "netlab_task_submissions",
            sa.Column("task_id", sa.Uuid(), sa.ForeignKey("netlab_tasks.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("student_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("best_score", sa.Integer(), nullable=False),
            sa.Column("attempt_count", sa.Integer(), nullable=False),
            sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("completed_at", sa.DateTime(timezone=True)),
        )


def downgrade():
    op.drop_table("netlab_task_submissions")
    op.drop_table("netlab_tasks")
