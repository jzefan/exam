"""Add lab_programs, lab_program_topics, and course_lab_programs tables."""

from alembic import op
import sqlalchemy as sa

revision = "20261127_lab_programs"
down_revision = "20261127_netlab_tasks"
branch_labels = None
depends_on = None


def upgrade():
    tables = set(sa.inspect(op.get_bind()).get_table_names())
    if "lab_programs" not in tables:
        op.create_table(
            "lab_programs",
            sa.Column("id", sa.Uuid(), primary_key=True),
            sa.Column("name", sa.String(120), nullable=False),
            sa.Column("description", sa.Text(), nullable=False, server_default=""),
            sa.Column("category", sa.String(80), nullable=False, server_default="通用实训"),
            sa.Column("kind", sa.String(32), nullable=False, server_default="custom"),
            sa.Column("entry_path", sa.String(200), nullable=True),
            sa.Column("is_builtin", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("owner_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
            sa.Column("deleted_at", sa.DateTime(timezone=True)),
        )
    if "lab_program_topics" not in tables:
        op.create_table(
            "lab_program_topics",
            sa.Column("id", sa.Uuid(), primary_key=True),
            sa.Column(
                "program_id", sa.Uuid(), sa.ForeignKey("lab_programs.id", ondelete="CASCADE"), nullable=False
            ),
            sa.Column("title", sa.String(180), nullable=False),
            sa.Column("chapter_title", sa.String(120), nullable=False, server_default="实训课题"),
            sa.Column("description", sa.Text(), nullable=False, server_default=""),
            sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
            sa.Column("deleted_at", sa.DateTime(timezone=True)),
        )
        op.create_index("ix_lab_program_topics_program_id", "lab_program_topics", ["program_id"])
    if "course_lab_programs" not in tables:
        op.create_table(
            "course_lab_programs",
            sa.Column("id", sa.Uuid(), primary_key=True),
            sa.Column(
                "course_id", sa.Uuid(), sa.ForeignKey("knowledge_points.id", ondelete="CASCADE"), nullable=False
            ),
            sa.Column(
                "program_id", sa.Uuid(), sa.ForeignKey("lab_programs.id", ondelete="CASCADE"), nullable=False
            ),
            sa.Column("created_by", sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
            sa.Column("deleted_at", sa.DateTime(timezone=True)),
            sa.UniqueConstraint("course_id", "program_id", name="uq_course_lab_program"),
        )
        op.create_index("ix_course_lab_programs_course_id", "course_lab_programs", ["course_id"])
        op.create_index("ix_course_lab_programs_program_id", "course_lab_programs", ["program_id"])


def downgrade():
    op.drop_table("course_lab_programs")
    op.drop_table("lab_program_topics")
    op.drop_table("lab_programs")
