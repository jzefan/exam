"""Add start times and custom lab instructions and submissions."""

from alembic import op
import sqlalchemy as sa

revision = "20261128_lab_task_windows"
down_revision = "20261127_lab_programs"
branch_labels = None
depends_on = None


def upgrade():
    inspector = sa.inspect(op.get_bind())
    for table, columns in (
        (
            "netlab_tasks",
            (
                sa.Column("starts_at", sa.DateTime(timezone=True)),
                sa.Column("custom_topic", sa.JSON()),
            ),
        ),
        ("netlab_task_submissions", (sa.Column("report", sa.Text()),)),
    ):
        existing = {column["name"] for column in inspector.get_columns(table)}
        for column in columns:
            if column.name not in existing:
                op.add_column(table, column)


def downgrade():
    op.drop_column("netlab_task_submissions", "report")
    op.drop_column("netlab_tasks", "custom_topic")
    op.drop_column("netlab_tasks", "starts_at")
