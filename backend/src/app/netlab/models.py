"""SQLAlchemy models for the Computer Networks Virtual Lab (NetLab) module."""

import uuid
from datetime import datetime

from sqlalchemy import (
    JSON,
    Boolean,
    Connection,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    Uuid,
    inspect,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models import BaseModel


class NetLabOrgTierConfig(BaseModel):
    """Organization/School-wide default training tier (foundation / standard / advanced)."""

    __tablename__ = "netlab_org_tier_configs"

    org_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        index=True,
    )
    default_tier: Mapped[str] = mapped_column(String(20), nullable=False, default="standard")
    updated_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )


class NetLabClassTierConfig(BaseModel):
    """Per-class locked training tier assigned by teachers or school admins."""

    __tablename__ = "netlab_class_tier_configs"

    class_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("classes.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        index=True,
    )
    tier: Mapped[str] = mapped_column(String(20), nullable=False, default="standard")
    updated_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )


class NetLabTopicProgress(BaseModel):
    """Per-user, per-tier completion, star rating (1-3), challenge mastery, and best metrics."""

    __tablename__ = "netlab_topic_progress"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    tier: Mapped[str] = mapped_column(String(20), nullable=False, default="standard", index=True)
    chapter_key: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    topic_key: Mapped[str] = mapped_column(String(64), nullable=False)
    stars: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    score: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    attempt_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    hint_level_used: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    challenge_passed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    best_metrics: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        UniqueConstraint("user_id", "tier", "topic_key", name="uq_netlab_user_tier_topic"),
        Index("ix_netlab_user_tier_chapter", "user_id", "tier", "chapter_key"),
    )


class NetLabQuizAttempt(BaseModel):
    """Per-user, per-tier end-of-chapter quiz submission record for NetLab."""

    __tablename__ = "netlab_quiz_attempts"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    tier: Mapped[str] = mapped_column(String(20), nullable=False, default="standard", index=True)
    chapter_key: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    score: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    correct_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    passed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    answers: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    __table_args__ = (
        Index("ix_netlab_quiz_user_tier_chapter", "user_id", "tier", "chapter_key"),
    )


def ensure_netlab_schema(conn: Connection) -> None:
    """Idempotently upgrade pre-existing dev netlab tables with tier & feedback columns."""
    inspector = inspect(conn)
    dialect = conn.dialect.name
    tables = set(inspector.get_table_names())

    if "netlab_topic_progress" in tables:
        cols = {c["name"] for c in inspector.get_columns("netlab_topic_progress")}
        if "tier" not in cols:
            conn.execute(
                text(
                    "ALTER TABLE netlab_topic_progress "
                    "ADD COLUMN tier VARCHAR(20) NOT NULL DEFAULT 'standard'"
                )
            )
        if "hint_level_used" not in cols:
            conn.execute(
                text(
                    "ALTER TABLE netlab_topic_progress "
                    "ADD COLUMN hint_level_used INTEGER NOT NULL DEFAULT 0"
                )
            )
        if "challenge_passed" not in cols:
            default_false = "FALSE" if dialect == "postgresql" else "0"
            conn.execute(
                text(
                    f"ALTER TABLE netlab_topic_progress "
                    f"ADD COLUMN challenge_passed BOOLEAN NOT NULL DEFAULT {default_false}"
                )
            )
        if dialect == "postgresql":
            uniques = {u["name"] for u in inspector.get_unique_constraints("netlab_topic_progress")}
            if "uq_netlab_user_topic" in uniques:
                conn.execute(
                    text("ALTER TABLE netlab_topic_progress DROP CONSTRAINT uq_netlab_user_topic")
                )
            if "uq_netlab_user_tier_topic" not in uniques:
                conn.execute(
                    text(
                        "ALTER TABLE netlab_topic_progress "
                        "ADD CONSTRAINT uq_netlab_user_tier_topic UNIQUE (user_id, tier, topic_key)"
                    )
                )

    if "netlab_quiz_attempts" in tables:
        cols = {c["name"] for c in inspector.get_columns("netlab_quiz_attempts")}
        if "tier" not in cols:
            conn.execute(
                text(
                    "ALTER TABLE netlab_quiz_attempts "
                    "ADD COLUMN tier VARCHAR(20) NOT NULL DEFAULT 'standard'"
                )
            )
