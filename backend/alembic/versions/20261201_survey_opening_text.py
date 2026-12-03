"""Store the survey introduction separately from questions."""

import sqlalchemy as sa
from alembic import op

revision = "20261201_survey_opening_text"
down_revision = "20261128_lab_task_windows"
branch_labels = None
depends_on = None


def upgrade() -> None:
    columns = sa.inspect(op.get_bind()).get_columns("surveys")
    if not any(column["name"] == "opening_text" for column in columns):
        op.add_column("surveys", sa.Column("opening_text", sa.Text(), nullable=False, server_default=""))


def downgrade() -> None:
    op.drop_column("surveys", "opening_text")
