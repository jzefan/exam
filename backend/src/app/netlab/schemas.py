"""Pydantic schemas for the tiered Computer Networks Virtual Lab (NetLab) module."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

NetLabTierLiteral = Literal["foundation", "standard", "advanced"]


class NetLabTierOptionOut(BaseModel):
    key: NetLabTierLiteral
    label: str
    badge: str
    subtitle: str


class NetLabTierContextOut(BaseModel):
    active_tier: NetLabTierLiteral
    tier_label: str
    tier_badge: str
    tier_subtitle: str
    locked: bool
    lock_source: str
    can_manage_tiers: bool
    user_seed: int
    available_tiers: list[NetLabTierOptionOut] = Field(default_factory=list)


class NetLabTopicOut(BaseModel):
    key: str
    order: str
    title: str
    en_title: str
    summary: str
    sim_mode: Literal["topology_sim", "protocol_bench", "sandbox"] = "protocol_bench"
    is_sandbox: bool = False
    takeaway_title: str = ""
    takeaway_rule: str = ""


class NetLabChapterOut(BaseModel):
    key: str
    order: str
    title: str
    en_title: str
    description: str
    topics: list[NetLabTopicOut]


class NetLabTopicProgressOut(BaseModel):
    tier: NetLabTierLiteral = "standard"
    chapter_key: str
    topic_key: str
    stars: int = Field(ge=0, le=3)
    score: int = Field(ge=0, le=100)
    attempt_count: int = 0
    hint_level_used: int = 0
    challenge_passed: bool = False
    best_metrics: dict[str, Any] = Field(default_factory=dict)
    completed_at: datetime | None = None


class NetLabQuizStatusOut(BaseModel):
    chapter_key: str
    best_score: int = 0
    passed: bool = False
    attempt_count: int = 0
    last_submitted_at: datetime | None = None


class NetLabOverviewStats(BaseModel):
    total_topics: int
    completed_topics: int
    mastered_challenges: int = 0
    total_stars: int
    max_stars: int
    passed_quizzes: int
    total_quizzes: int


class NetLabOverviewResponse(BaseModel):
    tier_context: NetLabTierContextOut
    chapters: list[NetLabChapterOut]
    progress_map: dict[str, NetLabTopicProgressOut]
    quiz_map: dict[str, NetLabQuizStatusOut]
    stats: NetLabOverviewStats


class TopicProgressSubmitRequest(BaseModel):
    chapter_key: str = Field(min_length=1, max_length=32)
    topic_key: str = Field(min_length=1, max_length=64)
    tier: NetLabTierLiteral | None = None
    stars: int = Field(ge=1, le=3)
    score: int = Field(ge=0, le=100)
    hint_level_used: int = Field(default=0, ge=0, le=3)
    metrics: dict[str, Any] = Field(default_factory=dict)


class MicroChallengePublicOut(BaseModel):
    topic_key: str
    tier: NetLabTierLiteral
    prompt: str
    options: list[str]
    already_passed: bool = False


class MicroChallengeSubmitRequest(BaseModel):
    selected_index: int = Field(ge=0, le=10)
    tier: NetLabTierLiteral | None = None


class MicroChallengeSubmitResponse(BaseModel):
    topic_key: str
    tier: NetLabTierLiteral
    is_correct: bool
    correct_index: int
    explanation: str
    takeaway_title: str
    takeaway_rule: str
    challenge_passed: bool


class QuizQuestionPublicOut(BaseModel):
    id: str
    prompt: str
    options: list[str]


class ChapterQuizResponse(BaseModel):
    chapter_key: str
    chapter_title: str
    tier: NetLabTierLiteral
    tier_label: str
    questions: list[QuizQuestionPublicOut]


class QuizSubmitRequest(BaseModel):
    answers: dict[str, int] = Field(default_factory=dict)
    tier: NetLabTierLiteral | None = None


class QuizQuestionResultOut(BaseModel):
    id: str
    selected_index: int | None = None
    correct_index: int
    is_correct: bool
    explanation: str


class QuizSubmitResponse(BaseModel):
    chapter_key: str
    tier: NetLabTierLiteral
    score: int
    correct_count: int
    total_count: int
    passed: bool
    results: list[QuizQuestionResultOut]


class ClassTierItemOut(BaseModel):
    class_id: str
    class_name: str
    student_count: int
    assigned_tier: NetLabTierLiteral | None = None
    effective_tier: NetLabTierLiteral
    completed_students: int = 0
    avg_stars: float = 0.0


class TierManagementOverviewOut(BaseModel):
    org_id: str
    org_name: str
    org_default_tier: NetLabTierLiteral
    can_edit_org_default: bool
    available_tiers: list[NetLabTierOptionOut]
    classes: list[ClassTierItemOut]


class UpdateOrgTierRequest(BaseModel):
    default_tier: NetLabTierLiteral


class UpdateClassTierRequest(BaseModel):
    tier: NetLabTierLiteral | None = None
