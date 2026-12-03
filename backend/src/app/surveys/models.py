import secrets
import uuid

from sqlalchemy import JSON, ForeignKey, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.models import Base, TimestampMixin


class Survey(Base, TimestampMixin):
    __tablename__ = "surveys"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    share_code: Mapped[str] = mapped_column(String(64), unique=True, default=lambda: secrets.token_urlsafe(24))
    status: Mapped[str] = mapped_column(String(12), default="draft")
    title: Mapped[str] = mapped_column(String(180))
    goal: Mapped[str] = mapped_column(Text)
    opening_text: Mapped[str] = mapped_column(Text, server_default="")
    questions: Mapped[list[dict]] = mapped_column(JSON)
    revision: Mapped[int] = mapped_column(default=1)
    teacher_notes: Mapped[str] = mapped_column(Text, default="")
    ai_analysis: Mapped[str] = mapped_column(Text, default="")
    analyzed_count: Mapped[int] = mapped_column(default=0)


class SurveyResponse(Base, TimestampMixin):
    __tablename__ = "survey_responses"

    survey_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("surveys.id", ondelete="CASCADE"), primary_key=True)
    submission_key: Mapped[str] = mapped_column(String(80), primary_key=True)
    answers: Mapped[dict] = mapped_column(JSON)
