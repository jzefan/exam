"""Published assessment items and reviewed results for the job-course graph."""

import uuid
from collections.abc import Collection

from sqlalchemy import and_, exists, func, select, union_all

from app.common.resource_access import teacher_owned_resource_filter
from app.exams.models import (
    Exam,
    ExamQuestion,
    ExamStatus,
    ExamStudent,
    GradingStatus,
    StudentExamAnswer,
    StudentExamSubmission,
    StudentExamSubmissionAnswer,
)
from app.questions.models import Question, question_knowledge_points
from app.rbac.models import UserOrganization


def assessment_items(
    knowledge_point_ids: Collection[uuid.UUID],
    *,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    is_admin: bool,
):
    """One row per visible published assessment question and matched course point."""
    matches = question_knowledge_points.c
    tagged = (
        select(matches.knowledge_point_id.label("point_id"), ExamQuestion.exam_id, ExamQuestion.question_id)
        .join(ExamQuestion, ExamQuestion.question_id == matches.question_id)
        .where(matches.knowledge_point_id.in_(knowledge_point_ids))
    )
    # An explicitly pinned assessment can cover its point with untagged questions.
    pinned = (
        select(Exam.course_kp_id.label("point_id"), ExamQuestion.exam_id, ExamQuestion.question_id)
        .join(ExamQuestion, ExamQuestion.exam_id == Exam.id)
        .where(
            Exam.course_kp_id.in_(knowledge_point_ids),
            ~exists().where(matches.question_id == ExamQuestion.question_id),
        )
    )
    linked = union_all(tagged, pinned).subquery()
    query = (
        select(
            linked.c.point_id,
            Exam.id.label("exam_id"),
            Exam.title,
            Exam.category,
            Question.id.label("question_id"),
            func.coalesce(ExamQuestion.score_override, Question.score).label("maximum"),
            Exam.created_at,
        )
        .join(Exam, Exam.id == linked.c.exam_id)
        .join(Question, Question.id == linked.c.question_id)
        .join(ExamQuestion, and_(ExamQuestion.exam_id == Exam.id, ExamQuestion.question_id == Question.id))
        .where(
            Exam.deleted_at.is_(None),
            Exam.hidden_from_list.is_(False),
            Exam.category.in_(("exam", "practice")),
            Exam.status.in_(tuple(status.value for status in ExamStatus if status != ExamStatus.DRAFT)),
            Question.deleted_at.is_(None),
        )
    )
    if is_admin:
        org_members = select(UserOrganization.user_id).where(UserOrganization.org_id == org_id)
        return query.where(func.coalesce(Exam.owner_id, Exam.created_by).in_(org_members))
    return query.where(teacher_owned_resource_filter(Exam, user_id))


def reviewed_assessment_answers(items):
    """Latest reviewed submission per student and assessment, with legacy answer support."""
    keys = select(items.c.exam_id, items.c.question_id, items.c.maximum).distinct().cte()

    def answers_for(answer):
        return (
            select(keys.c.exam_id, keys.c.question_id, answer.student_id, answer.score_awarded, keys.c.maximum)
            .select_from(keys)
            .join(answer, and_(answer.exam_id == keys.c.exam_id, answer.question_id == keys.c.question_id))
            .join(ExamStudent, and_(ExamStudent.exam_id == answer.exam_id, ExamStudent.student_id == answer.student_id))
            .where(answer.deleted_at.is_(None), keys.c.maximum > 0)
        )

    latest = (
        answers_for(StudentExamSubmissionAnswer)
        .join(StudentExamSubmission, StudentExamSubmission.id == ExamStudent.latest_submission_id)
        .where(
            StudentExamSubmissionAnswer.submission_id == StudentExamSubmission.id,
            StudentExamSubmission.exam_id == ExamStudent.exam_id,
            StudentExamSubmission.student_id == ExamStudent.student_id,
            StudentExamSubmission.deleted_at.is_(None),
            StudentExamSubmission.grading_status == GradingStatus.REVIEWED.value,
        )
    )
    legacy = answers_for(StudentExamAnswer).where(
        ExamStudent.latest_submission_id.is_(None),
        ExamStudent.submitted_at.is_not(None),
        ExamStudent.grading_status == GradingStatus.REVIEWED.value,
    )
    return union_all(latest, legacy)
