import uuid
from datetime import datetime

from pydantic import AwareDatetime, BaseModel, Field

from app.netlab.curriculum import TierKey
from app.netlab.schemas import NetLabTopicOut


class LabTaskCreate(BaseModel):
    class_id: uuid.UUID
    topic_key: str = Field(min_length=1, max_length=64)
    title: str = Field(default="", max_length=180)
    starts_at: AwareDatetime | None = None
    due_at: AwareDatetime


class LabProgramTopicIn(BaseModel):
    id: uuid.UUID | None = None
    title: str = Field(min_length=1, max_length=180)
    chapter_title: str = Field(default="实训课题", max_length=120)
    description: str = Field(default="", max_length=2000)


class LabProgramTopicOut(BaseModel):
    id: uuid.UUID
    title: str
    chapter_title: str
    description: str
    sort_order: int


class LabProgramCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=2000)
    category: str = Field(default="通用实训", max_length=80)
    topics: list[LabProgramTopicIn] = Field(default_factory=list)


class LabProgramUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=2000)
    category: str | None = Field(default=None, max_length=80)
    topics: list[LabProgramTopicIn] | None = None


class LabProgramOut(BaseModel):
    id: uuid.UUID
    name: str
    description: str
    category: str
    kind: str
    entry_path: str | None
    is_builtin: bool
    topic_count: int
    associated_course_count: int
    topics: list[LabProgramTopicOut] = Field(default_factory=list)
    created_at: datetime


class CourseLabProgramsOut(BaseModel):
    associated_programs: list[LabProgramOut]
    available_programs: list[LabProgramOut]


class CourseLabProgramsUpdate(BaseModel):
    program_ids: list[uuid.UUID]


class LabTaskTopic(BaseModel):
    key: str
    title: str
    chapter_title: str
    is_vm: bool


class LabTaskSummary(BaseModel):
    id: uuid.UUID
    class_id: uuid.UUID
    title: str
    topic: LabTaskTopic
    tier: TierKey
    starts_at: datetime | None
    due_at: datetime | None
    published_at: datetime
    closed: bool


class LabTaskClass(BaseModel):
    id: uuid.UUID
    name: str
    tier: TierKey
    can_publish: bool


class CourseLabTasks(BaseModel):
    associated_programs: list[LabProgramOut] = Field(default_factory=list)
    catalog_topics: list[LabTaskTopic] = Field(default_factory=list)
    classes: list[LabTaskClass]
    topics_by_tier: dict[TierKey, list[LabTaskTopic]]
    tasks: list[LabTaskSummary]


class LabTaskAttempt(BaseModel):
    score: int = Field(ge=0, le=100)
    passed: bool
    checks: tuple[bool, bool] | None = None
    report: str | None = Field(default=None, max_length=5000)


class LabTaskSubmission(BaseModel):
    best_score: int
    attempt_count: int
    submitted_at: datetime
    completed_at: datetime | None
    report: str | None


class StudentLabTask(LabTaskSummary):
    course_name: str
    semester_name: str
    class_name: str
    submission: LabTaskSubmission | None


class StudentLabTaskDetail(StudentLabTask):
    chapter_key: str
    lab_topic: NetLabTopicOut | None
    instructions: str | None = None
    user_seed: int


class LabTaskStudentResult(BaseModel):
    student_id: uuid.UUID
    student_name: str
    student_number: str | None
    former_member: bool
    submission: LabTaskSubmission | None


class LabTaskResults(BaseModel):
    task: LabTaskSummary
    students: list[LabTaskStudentResult]
