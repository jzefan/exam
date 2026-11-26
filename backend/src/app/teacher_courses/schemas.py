"""Schemas for the teacher-facing course workspace.

In this UI, a course is an existing root knowledge point.
"""

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.common.data_visibility import VisibilityScope
from app.questions.schemas import QuestionResponse


class CourseSemesterCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=2000)
    semester_major_label: str | None = Field(default=None, max_length=200)
    semester_major_description: str | None = Field(default=None, max_length=2000)
    class_ids: list[uuid.UUID] = Field(default_factory=list)
    start_date: date | None = None
    end_date: date | None = None
    student_profile: dict | None = None


class CourseGradeWeights(BaseModel):
    """课程成绩权重（百分比）。当前版本支持：章节任务点 / 章节测试 / 作业 / 考试。"""

    chapter_task: int = Field(default=0, ge=0, le=100)
    chapter_quiz: int = Field(default=0, ge=0, le=100)
    assignment: int = Field(default=0, ge=0, le=100)
    exam: int = Field(default=0, ge=0, le=100)


CourseGradeComponentKey = Literal[
    "chapter_task",
    "chapter_quiz",
    "assignment",
    "exam",
]


class CourseGradeComponent(BaseModel):
    score: float | None = None
    system_score: float | None = None
    manual_score: float | None = None
    source: Literal["system", "manual", "none"] = "none"


class CourseGradeClass(BaseModel):
    id: uuid.UUID
    name: str
    student_count: int = 0


class CourseGradeStudent(BaseModel):
    student_id: uuid.UUID
    student_no: str | None = None
    full_name: str | None = None
    username: str | None = None
    class_id: uuid.UUID
    class_name: str
    chapter_task: CourseGradeComponent
    chapter_quiz: CourseGradeComponent
    assignment: CourseGradeComponent
    exam: CourseGradeComponent
    comprehensive_score: float = 0


class CourseGradeDistribution(BaseModel):
    excellent: int = 0
    passing: int = 0
    needs_attention: int = 0


class CourseGradeSummary(BaseModel):
    course_id: uuid.UUID
    semester_id: uuid.UUID | None = None
    weights: CourseGradeWeights
    class_average_score: float | None = None
    student_count: int = 0
    classes: list[CourseGradeClass] = Field(default_factory=list)
    distribution: CourseGradeDistribution = Field(default_factory=CourseGradeDistribution)
    students: list[CourseGradeStudent] = Field(default_factory=list)
    generated_at: datetime


class CourseMasteryUnit(BaseModel):
    id: uuid.UUID
    name: str
    parent_id: uuid.UUID | None = None
    parent_name: str | None = None
    depth: int = 0
    is_leaf: bool = False
    question_count: int = 0
    attempt_count: int = 0
    score_total: float = 0
    max_score_total: float = 0
    accuracy: float | None = None
    practice_accuracy: float | None = None
    exam_accuracy: float | None = None
    trend_delta: float | None = None
    variance: float | None = None
    sample_insufficient: bool = False


class CourseMasteryQuestion(BaseModel):
    id: uuid.UUID
    title: str
    question_type: str
    unit_id: uuid.UUID | None = None
    unit_name: str | None = None
    attempt_count: int = 0
    score_total: float = 0
    max_score_total: float = 0
    accuracy: float | None = None
    discrimination: float | None = None


class CourseMasteryMatrixCell(BaseModel):
    unit_id: uuid.UUID
    accuracy: float | None = None
    practice_accuracy: float | None = None
    exam_accuracy: float | None = None
    trend_delta: float | None = None
    attempt_count: int = 0
    sample_insufficient: bool = False


class CourseMasteryStudent(BaseModel):
    student_id: uuid.UUID
    student_no: str | None = None
    full_name: str | None = None
    username: str | None = None
    class_name: str | None = None
    average_accuracy: float | None = None
    weak_units: list[str] = Field(default_factory=list)
    consistency_alerts: list[str] = Field(default_factory=list)
    cluster_label: str | None = None
    cells: list[CourseMasteryMatrixCell] = Field(default_factory=list)


class CourseMasterySummary(BaseModel):
    course_id: uuid.UUID
    semester_id: uuid.UUID | None = None
    sample_threshold: int = 3
    student_count: int = 0
    question_count: int = 0
    overall_accuracy: float | None = None
    units: list[CourseMasteryUnit] = Field(default_factory=list)
    questions: list[CourseMasteryQuestion] = Field(default_factory=list)
    matrix_columns: list[CourseMasteryUnit] = Field(default_factory=list)
    students: list[CourseMasteryStudent] = Field(default_factory=list)
    generated_at: datetime


class CourseStudentGradeUpdate(BaseModel):
    semester_id: uuid.UUID | None = None
    component: CourseGradeComponentKey
    score: float | None = Field(default=None, ge=0, le=100)


class CourseStudentGradeUpdateResponse(BaseModel):
    student_id: uuid.UUID
    semester_id: uuid.UUID | None = None
    component: CourseGradeComponentKey
    manual_score: float | None = None


class CourseSemesterClassesUpdate(BaseModel):
    """更新某个学期关联的班级（选学本课程的班级）。"""

    class_ids: list[uuid.UUID] = Field(default_factory=list)


class CourseSemesterResponse(BaseModel):
    id: uuid.UUID
    course_id: uuid.UUID
    name: str
    description: str | None = None
    semester_major_label: str | None = None
    semester_major_description: str | None = None
    class_ids: list[uuid.UUID] = Field(default_factory=list)
    start_date: date | None = None
    end_date: date | None = None
    student_profile: dict | None = None
    exam_count: int = 0
    assignment_count: int = 0
    created_at: datetime
    updated_at: datetime


class ExamSemesterArchiveRequest(BaseModel):
    semester_id: uuid.UUID | None = None  # null clears the assignment


class CourseQuestionKnowledgeCompleteRequest(BaseModel):
    question_ids: list[uuid.UUID] = Field(default_factory=list, max_length=5000)


class CourseQuestionKnowledgeCompleteResponse(BaseModel):
    job_id: uuid.UUID
    total_count: int
    question_ids: list[uuid.UUID] = Field(default_factory=list)


class TeacherCourseCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)


class TeacherCourseSummary(BaseModel):
    id: uuid.UUID
    name: str
    description: str | None = None
    major_id: uuid.UUID | None = None
    major_name: str | None = None
    direction_id: uuid.UUID | None = None
    direction_name: str | None = None
    display_path: str
    is_major_direct: bool = False
    owner_id: uuid.UUID | None = None
    visibility: VisibilityScope = VisibilityScope.PRIVATE
    can_write: bool = False
    material_count: int = 0
    exam_count: int = 0
    assignment_count: int = 0
    question_count: int = 0
    pending_count: int = 0
    updated_at: datetime
    deleted_at: datetime | None = None
    is_deleted: bool = False
    is_owner: bool = False


class TeacherCourseDetail(TeacherCourseSummary):
    tags: list[str] = Field(default_factory=list)
    difficulty: str | None = None


class KnowledgeFragment(BaseModel):
    """A typed knowledge fragment extracted from a material."""

    type: str  # concept / term / formula / code_example / case / workflow / other
    title: str
    content: str = ""


class TeacherCourseMaterial(BaseModel):
    can_edit: bool = False
    id: uuid.UUID
    node_id: uuid.UUID
    node_name: str | None = None
    resource_type: str
    title: str
    url: str | None = None
    description: str | None = None
    source: str | None = None
    file_path: str | None = None
    knowledge_fragments: list[KnowledgeFragment] = Field(default_factory=list)
    kb_status: str | None = None
    kb_chunk_count: int = 0
    created_at: datetime
    updated_at: datetime


class TeacherCourseExamKnowledgePoint(BaseModel):
    id: uuid.UUID
    name: str


class TeacherCourseExam(BaseModel):
    classroom_mode: bool = False
    id: uuid.UUID
    category: str
    course_kp_id: uuid.UUID | None = None
    title: str
    description: str | None = None
    start_time: datetime | None = None
    end_time: datetime | None = None
    status: str
    total_questions: int = 0
    total_score: float = 0
    total_students: int = 0
    submitted_count: int = 0
    pending_count: int = 0
    has_student_history: bool = False
    has_gradable_questions: bool = False
    knowledge_points: list[TeacherCourseExamKnowledgePoint] = Field(default_factory=list)
    semester_id: uuid.UUID | None = None
    semester_name: str | None = None
    created_at: datetime
    updated_at: datetime


class TeacherCourseAssignmentScoreColumn(BaseModel):
    id: uuid.UUID
    title: str
    total_score: float = 0
    submitted_count: int = 0
    total_students: int = 0
    semester_id: uuid.UUID | None = None
    semester_name: str | None = None
    start_time: datetime | None = None
    end_time: datetime | None = None


class TeacherCourseAssignmentScoreCell(BaseModel):
    assignment_id: uuid.UUID
    assigned: bool = False
    score: float | None = None
    percent: float | None = None
    submitted_at: datetime | None = None
    grading_status: str | None = None


class TeacherCourseAssignmentScoreStudent(BaseModel):
    student_id: uuid.UUID
    student_no: str | None = None
    full_name: str | None = None
    username: str | None = None
    phone: str | None = None
    submitted_count: int = 0
    assignment_count: int = 0
    total_score: float = 0
    max_score: float = 0
    average_percent: float | None = None
    cells: list[TeacherCourseAssignmentScoreCell] = Field(default_factory=list)


class TeacherCourseAssignmentScoreSummary(BaseModel):
    course_id: uuid.UUID
    semester_id: uuid.UUID | None = None
    assignment_count: int = 0
    student_count: int = 0
    class_average_percent: float | None = None
    assignments: list[TeacherCourseAssignmentScoreColumn] = Field(default_factory=list)
    students: list[TeacherCourseAssignmentScoreStudent] = Field(default_factory=list)
    generated_at: datetime


class TeacherCourseQuestion(QuestionResponse):
    pass


class TeacherCourseQuestionList(BaseModel):
    items: list[TeacherCourseQuestion]
    total: int
    type_counts: dict[str, int] = Field(default_factory=dict)


class CourseKnowledgeNode(BaseModel):
    """One node of the course knowledge tree. Counts are rolled up over descendants."""

    id: uuid.UUID
    name: str
    question_count: int = 0
    material_count: int = 0
    children: list["CourseKnowledgeNode"] = Field(default_factory=list)


class CourseShareLinkResponse(BaseModel):
    id: uuid.UUID
    course_id: uuid.UUID
    share_code: str
    share_url: str
    is_active: bool
    created_at: datetime


class CourseSharePublicPreviewResponse(BaseModel):
    course_id: uuid.UUID
    share_code: str
    course_name: str
    description: str | None = None
    major_name: str | None = None
    creator_name: str | None = None
    stats: dict[str, int] = Field(default_factory=dict)


class CourseShareEnterRequest(BaseModel):
    # Legacy fields are ignored; entry always uses the authenticated teacher.
    workspace_key: str | None = None
    password: str | None = None
    alias_name: str | None = None


class CourseShareEnterResponse(BaseModel):
    requires_password: bool = False
    access_token: str | None = None
    token_type: str = "bearer"
    workspace_key: str | None = None
    course_id: uuid.UUID
    course_name: str
    alias_name: str | None = None
    has_password: bool = False
    user: dict | None = None


class CourseWorkspaceSecurityResponse(BaseModel):
    has_password: bool
    alias_name: str | None = None
    workspace_key: str | None = None


class CourseWorkspacePasswordSetRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)
    old_password: str | None = None
    alias_name: str | None = None
