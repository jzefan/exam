"""Exam API router."""

import uuid
from dataclasses import dataclass
from typing import Annotated, Literal
from urllib.parse import quote
from math import isfinite

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, Response, status
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import and_, delete, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload, selectinload

from app.config import settings
from app.auth.capabilities import user_has_capability
from app.auth.dependencies import CurrentUser, get_user_role_names, security
from app.auth.security import decode_access_token
from app.exams.paper_export import build_exam_paper, render_docx, render_pdf
from app.common.resource_access import can_write_owned_resource
from app.common.pagination import (
    PaginationParams,
    apply_filters,
    apply_pagination,
    get_total_count,
    parse_filters,
    parse_pagination,
)
from app.database import get_db
from app.exams.models import (
    Exam,
    ExamQuestion,
    ExamStudent,
    GradingStatus,
    StudentExamAnswer,
    StudentExamAppeal,
    StudentExamSubmission,
    StudentExamSubmissionAnswer,
)
from app.teacher_courses.models import CourseSemester, ExamSemesterAssignment
from app.teacher_courses.access import knowledge_read_filter, question_read_filter
from app.rbac.models import TeacherStudent
from app.auth.models import User
from app.exams.schemas import (
    AnalysisOverall,
    AnswerRecord,
    ClassroomBankQuestion,
    ClassroomCreate,
    ClassroomGradingSettings,
    ClassroomPublishQuestion,
    ClassroomQuestion,
    ClassroomTeacherState,
    ExamAnalysisResponse,
    ExamCreate,
    ExamDetailResponse,
    ExamMockGenerateRequest,
    ExamMockGenerateResponse,
    ExamQuestionItem,
    ExamQuestionResponse,
    ExamResponse,
    ExamStudentResponse,
    ExamUpdate,
    KnowledgePointStatRow,
    QuestionStatRow,
    QuestionAIGradeRequest,
    QuestionAIGradeResponse,
    ScoreBucket,
    StudentResultRow,
)
from app.exams.student_schemas import (
    ClassroomQuestionAnswers,
    ClassroomSubmittedAnswer,
    ManualQuestionScoreRequest,
    ManualQuestionScoreResponse,
    SingleQuestionAIGradeResponse,
    StudentExamCommentRequest,
    StudentExamCommentResponse,
    StudentExamResultQuestionResponse,
    StudentExamResultResponse,
)
from app.exams.student_router import (
    _build_grading_task_payload,
    _build_student_question_content,
    _get_active_role_binding_version,
    _run_subjective_grading_tasks,
)
from app.exams.time_utils import (
    coerce_exam_input_datetime_to_utc,
    coerce_persisted_exam_datetime_to_utc,
)
from app.grading.service import (
    create_grading_task,
    list_active_exam_submission_task_question_ids,
    refresh_student_question_progress_for_regrade,
)
from app.grading.models import GradingAuditEvent, GradingTask
from app.papers.service import generate_question_items_from_source_items
from app.questions.schemas import QuestionResponse
from app.questions.service import cleanup_soft_deleted_question_if_orphaned, create_question
from app.questions.models import Question, QuestionSource, question_knowledge_points
from app.learning.models import KnowledgePoint

router = APIRouter()

_OBJECTIVE_QUESTION_TYPES = {"choice", "true_false", "fill_in"}
_GRADABLE_QUESTION_TYPES = {"short_answer", "essay", "code"}


def _can_student_retake_exam(exam: Exam, exam_student: ExamStudent) -> bool:
    if not exam.allow_retake or exam_student.submitted_at is None:
        return False
    now = datetime.now(timezone.utc)
    start_time = coerce_persisted_exam_datetime_to_utc(exam.start_time)
    end_time = coerce_persisted_exam_datetime_to_utc(exam.end_time)
    if exam.status == "closed":
        return False
    if start_time and start_time > now:
        return False
    if end_time and end_time < now:
        return False
    return True


def _exam_has_gradable_questions(exam: Exam) -> bool:
    return any(
        exam_question.question is not None
        and (
            exam_question.question.type.value
            if hasattr(exam_question.question.type, "value")
            else str(exam_question.question.type)
        )
        in _GRADABLE_QUESTION_TYPES
        for exam_question in exam.exam_questions
    )


async def _exam_has_student_history(db: AsyncSession, exam_id: uuid.UUID) -> bool:
    exam_student_history = await db.scalar(
        select(ExamStudent.exam_id)
        .where(
            ExamStudent.exam_id == exam_id,
            (ExamStudent.started_at.is_not(None) | ExamStudent.submitted_at.is_not(None)),
        )
        .limit(1)
    )
    if exam_student_history is not None:
        return True

    answer_history = await db.scalar(
        select(StudentExamAnswer.exam_id).where(StudentExamAnswer.exam_id == exam_id).limit(1)
    )
    if answer_history is not None:
        return True

    submission_history = await db.scalar(
        select(StudentExamSubmission.exam_id).where(StudentExamSubmission.exam_id == exam_id).limit(1)
    )
    if submission_history is not None:
        return True

    return False


@dataclass(frozen=True)
class _ExamPrincipal:
    account: User
    selected_role: str | None
    is_student: bool
    is_admin: bool

    @property
    def id(self) -> uuid.UUID:
        return self.account.id


async def _get_exam_principal(
    user: CurrentUser,
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(security)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> _ExamPrincipal:
    claims = decode_access_token(credentials.credentials) or {}
    if "purpose" in claims:
        raise HTTPException(401, "请先完成登录身份选择。")
    selected_role = claims.get("role") or None
    roles = await get_user_role_names(db, user.id)
    if selected_role is not None:
        if not isinstance(selected_role, str) or selected_role not in roles:
            raise HTTPException(403, "当前登录身份已不可用，请重新登录。")
        roles = {selected_role}

    is_student = bool(roles & {"student", "assessee"})
    is_admin = not is_student and bool(roles & {"platform_admin", "school_admin", "admin", "enterprise_admin"})
    return _ExamPrincipal(user, selected_role, is_student, is_admin)


ExamPrincipal = Annotated[_ExamPrincipal, Depends(_get_exam_principal)]


def _exam_query_for_user(user: _ExamPrincipal):
    # 学生个人生成的「错题强化练习」只在错题本里出现，不进考试/练习列表。
    query = select(Exam).where(Exam.deleted_at.is_(None), Exam.hidden_from_list.is_(False))
    if user.is_student:
        return (
            query.join(ExamStudent, ExamStudent.exam_id == Exam.id)
            .where(
                ExamStudent.student_id == user.id,
                Exam.status != "draft",
            )
            .distinct()
        )
    if not user.is_admin:
        query = query.where(Exam.owner_id == user.id)
    return query


async def _get_visible_exam_or_404(
    db: AsyncSession,
    exam_id: uuid.UUID,
    user: _ExamPrincipal,
    *,
    lock: bool = False,
) -> Exam:
    query = _exam_query_for_user(user).where(Exam.id == exam_id)
    if lock:
        query = query.with_for_update(of=Exam, key_share=True).execution_options(populate_existing=True)
    result = await db.execute(query)
    exam = result.scalars().unique().one_or_none()
    if exam is None or (exam.classroom_mode and user.is_student):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found")
    return exam


async def _get_writable_exam_or_404(
    db: AsyncSession,
    exam_id: uuid.UUID,
    user: _ExamPrincipal,
    *,
    lock: bool = False,
) -> Exam:
    exam = await _get_visible_exam_or_404(db, exam_id, user, lock=lock)
    if not can_write_owned_resource(
        is_platform_admin=user.is_admin,
        current_user_id=user.id,
        owner_id=exam.owner_id,
    ):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No permission to modify this exam")
    return exam


def _build_exam_response(
    exam: Exam, student_id: uuid.UUID | None = None, *, grading_waiting: bool = False,
) -> ExamResponse:
    submitted = sum(1 for s in exam.exam_students if s.submitted_at is not None)
    has_student_history = any(s.started_at is not None or s.submitted_at is not None for s in exam.exam_students)
    knowledge_points_by_id: dict[uuid.UUID, object] = {}
    for exam_question in exam.exam_questions:
        question = exam_question.question
        if question is None:
            continue
        for knowledge_point in question.knowledge_points or []:
            knowledge_points_by_id.setdefault(knowledge_point.id, knowledge_point)
    exam_student = (
        next((s for s in exam.exam_students if s.student_id == student_id), None) if student_id is not None else None
    )
    score_record = exam_student if not exam.classroom_mode or exam.status != "ongoing" else None
    course_kp_id = exam.course_kp_id
    if course_kp_id is None:
        for kp in knowledge_points_by_id.values():
            if getattr(kp, "parent_id", None) is None:
                course_kp_id = kp.id
                break
    return ExamResponse(
        id=exam.id,
        category=exam.category,
        classroom_mode=exam.classroom_mode,
        title=exam.title,
        description=exam.description,
        start_time=coerce_persisted_exam_datetime_to_utc(exam.start_time),
        end_time=coerce_persisted_exam_datetime_to_utc(exam.end_time),
        duration_minutes=exam.duration_minutes,
        total_score=exam.total_score,
        status=exam.status if isinstance(exam.status, str) else exam.status.value,
        course_kp_id=course_kp_id,
        position_id=exam.position_id,
        position_name=exam.position.name if exam.position else None,
        max_switch_count=exam.max_switch_count,
        allow_retake=exam.allow_retake,
        show_result=exam.show_result,
        show_score=exam.show_score,
        notes_template=exam.notes_template,
        question_mode=exam.question_mode,
        total_questions=len(exam.exam_questions),
        total_students=len(exam.exam_students),
        submitted_count=submitted,
        has_student_history=has_student_history,
        has_gradable_questions=_exam_has_gradable_questions(exam),
        knowledge_points=list(knowledge_points_by_id.values()),
        participated=(
            exam_student.started_at is not None or exam_student.submitted_at is not None
            if exam_student is not None
            else None
        ),
        started_at=exam_student.started_at if exam_student is not None else None,
        submitted_at=exam_student.submitted_at if exam_student is not None else None,
        grading_status=score_record.grading_status if score_record is not None else None,
        grading_waiting=grading_waiting,
        objective_score=score_record.objective_score if score_record is not None else None,
        subjective_score=score_record.subjective_score if score_record is not None else None,
        score=score_record.score if score_record is not None and not grading_waiting else None,
        ai_scored_at=score_record.ai_scored_at if score_record is not None else None,
        reviewed_at=score_record.reviewed_at if score_record is not None else None,
        owner_id=exam.owner_id,
        created_by=exam.created_by,
        created_by_name=exam.creator.full_name if exam.creator else "",
        created_at=exam.created_at,
        updated_at=exam.updated_at,
    )


def _build_detail_response(exam: Exam) -> ExamDetailResponse:
    base = _build_exam_response(exam)
    questions = [
        ExamQuestionResponse(
            question_id=eq.question_id,
            order=eq.order,
            score_override=eq.score_override,
            source_exam_id=eq.source_exam_id,
            source_question_id=eq.source_question_id,
            question_title=eq.question.title if eq.question else None,
            question_type=eq.question.type.value if eq.question else None,
            question_score=eq.question.score if eq.question else None,
            question_difficulty=eq.question.difficulty if eq.question else None,
        )
        for eq in sorted(exam.exam_questions, key=lambda x: x.order)
    ]
    students = [
        ExamStudentResponse(
            student_id=es.student_id,
            full_name=es.student.full_name if es.student else None,
            username=es.student.username if es.student else None,
            phone=es.student.phone if es.student else None,
            student_no=es.student.student_id if es.student else None,
            user_type=es.student.user_type if es.student else None,
            started_at=es.started_at,
            submitted_at=es.submitted_at,
            grading_status=es.grading_status,
        )
        for es in exam.exam_students
    ]
    return ExamDetailResponse(
        **base.model_dump(),
        questions=questions,
        students=students,
    )


async def _sync_questions(db: AsyncSession, exam_id: uuid.UUID, question_items: list[ExamQuestionItem]) -> None:
    existing_rows = (
        await db.execute(select(ExamQuestion).where(ExamQuestion.exam_id == exam_id))
    ).scalars().all()
    existing_by_question_id = {row.question_id: row for row in existing_rows}
    await db.execute(delete(ExamQuestion).where(ExamQuestion.exam_id == exam_id))
    for i, item in enumerate(question_items):
        existing = existing_by_question_id.get(item.question_id)
        source_exam_id = item.source_exam_id
        source_question_id = item.source_question_id
        if source_exam_id is None and source_question_id is None and existing is not None:
            source_exam_id = existing.source_exam_id
            source_question_id = existing.source_question_id
        db.add(
            ExamQuestion(
                exam_id=exam_id,
                question_id=item.question_id,
                order=item.order if item.order is not None else i,
                score_override=item.score_override,
                source_exam_id=source_exam_id,
                source_question_id=source_question_id,
            )
        )


async def _validate_exam_references(
    db: AsyncSession, user: _ExamPrincipal, *, question_ids=(), student_ids=(), course_id=None, semester_id=None, exam_id=None
):
    is_admin = user.is_admin
    ids = set(question_ids)
    if ids:
        visible = set(
            await db.scalars(
                select(Question.id).where(
                    Question.id.in_(ids),
                    Question.deleted_at.is_(None),
                    Question.exam_only.is_(False),
                    True if is_admin else question_read_filter(user.id),
                )
            )
        )
        if visible != ids:
            raise HTTPException(404, "题目不存在或无权使用")
    if is_admin:
        return
    ids = {uuid.UUID(str(sid)) for sid in student_ids}
    if ids:
        owned = exists().where(TeacherStudent.teacher_id == user.id, TeacherStudent.student_id == User.id)
        if exam_id is not None:
            owned = or_(owned, exists().where(ExamStudent.exam_id == exam_id, ExamStudent.student_id == User.id))
        visible = set(await db.scalars(select(User.id).where(User.id.in_(ids), User.deleted_at.is_(None), owned)))
        if visible != ids:
            raise HTTPException(404, "学生不存在或不在当前教师名下")
    if course_id is not None and not await db.scalar(
        select(KnowledgePoint.id).where(
            KnowledgePoint.id == course_id,
            KnowledgePoint.deleted_at.is_(None),
            knowledge_read_filter(user.id),
        )
    ):
        raise HTTPException(404, "课程不存在或无权访问")
    if semester_id is not None:
        semester = await db.scalar(
            select(CourseSemester).where(
                CourseSemester.id == semester_id,
                CourseSemester.owner_id == user.id,
                CourseSemester.deleted_at.is_(None),
            )
        )
        if semester is None or (course_id is not None and semester.course_id != course_id):
            raise HTTPException(404, "学期不存在或不属于当前课程")


async def _unique_exam_title_for_owner(
    db: AsyncSession,
    *,
    owner_id: uuid.UUID,
    category: str,
    base_title: str,
) -> str:
    normalized = base_title.strip() or "模拟试卷"
    existing_titles = set(
        await db.scalars(
            select(Exam.title).where(
                Exam.owner_id == owner_id,
                Exam.category == category,
                Exam.deleted_at.is_(None),
                Exam.title.like(f"{normalized}%"),
            )
        )
    )
    if normalized not in existing_titles:
        return normalized

    index = 2
    while True:
        candidate = f"{normalized}-{index}"
        if candidate not in existing_titles:
            return candidate
        index += 1


async def _sync_students(db: AsyncSession, exam_id: uuid.UUID, student_ids: list[uuid.UUID]) -> None:
    existing_rows = (await db.execute(select(ExamStudent).where(ExamStudent.exam_id == exam_id))).scalars().all()
    existing_by_student = {row.student_id: row for row in existing_rows}
    requested_ids = set(student_ids)

    for sid in requested_ids:
        if sid not in existing_by_student:
            db.add(ExamStudent(exam_id=exam_id, student_id=sid))

    for row in existing_rows:
        if row.student_id in requested_ids:
            continue

        has_progress = any(
            [
                row.started_at is not None,
                row.submitted_at is not None,
                bool(row.saved_answers),
                row.switch_count > 0,
                row.score is not None,
                row.graded_at is not None,
            ]
        )
        if not has_progress:
            await db.delete(row)


# ── CRUD ──


@router.get("", response_model=list[ExamResponse])
async def list_exams(
    request: Request,
    response: Response,
    db: Annotated[AsyncSession, Depends(get_db)],
    pagination: Annotated[PaginationParams, Depends(parse_pagination)],
    user: ExamPrincipal,
) -> list[ExamResponse]:
    base_query = _exam_query_for_user(user)

    filters = parse_filters(request, Exam)
    filtered_query = apply_filters(base_query, filters, Exam)

    root_kp_id_str = request.query_params.get("root_knowledge_point_id")
    if root_kp_id_str:
        try:
            root_kp_id = uuid.UUID(root_kp_id_str)
            kp_anchor = (
                select(KnowledgePoint.id).where(KnowledgePoint.id == root_kp_id).cte(name="kp_subtree", recursive=True)
            )
            kp_subtree = kp_anchor.union_all(
                select(KnowledgePoint.id).where(KnowledgePoint.parent_id == kp_anchor.c.id)
            )
            matching_exam_ids = (
                select(ExamQuestion.exam_id)
                .join(question_knowledge_points, ExamQuestion.question_id == question_knowledge_points.c.question_id)
                .where(question_knowledge_points.c.knowledge_point_id.in_(select(kp_subtree.c.id)))
                .distinct()
            )
            filtered_query = filtered_query.where(Exam.id.in_(matching_exam_ids))
        except ValueError:
            pass

    total = await get_total_count(db, filtered_query)
    response.headers["X-Total-Count"] = str(total)

    paginated_query = apply_pagination(filtered_query, pagination, Exam).options(
        selectinload(Exam.exam_questions)
        .selectinload(ExamQuestion.question)
        .selectinload(Question.knowledge_points),
        selectinload(Exam.exam_students),
    )
    result = await db.execute(paginated_query)
    exams = result.scalars().unique().all()

    student_id = user.id if user.is_student else None
    completed_classrooms = [exam.id for exam in exams if exam.classroom_mode and exam.status != "ongoing"]
    waiting_exams = set()
    if student_id is not None and completed_classrooms:
        waiting_exams = set(await db.scalars(
            select(StudentExamAnswer.exam_id).where(
                StudentExamAnswer.student_id == student_id, StudentExamAnswer.exam_id.in_(completed_classrooms),
                StudentExamAnswer.feedback["awaiting_manual_grade"].as_boolean().is_(True),
            ).distinct()
        ))
    return [
        _build_exam_response(exam, student_id=student_id, grading_waiting=exam.id in waiting_exams)
        for exam in exams
    ]


@router.get("/{exam_id}", response_model=ExamDetailResponse)
async def get_exam(
    exam_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> ExamDetailResponse:
    exam = await _get_visible_exam_or_404(db, exam_id, user)
    return _build_detail_response(exam)


_EXPORT_MEDIA_TYPES = {
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "pdf": "application/pdf",
}


@router.get("/{exam_id}/export")
async def export_exam_paper(
    exam_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
    export_format: Annotated[Literal["docx", "pdf"], Query(alias="format")] = "docx",
    answers: bool = False,
) -> Response:
    """Export an exam as a standard-format paper (docx/pdf, with/without answers)."""
    exam = await _get_visible_exam_or_404(db, exam_id, user)
    paper = await build_exam_paper(
        db,
        exam,
        with_answers=answers,
        school_name=settings.exam_export_school_name,
        exam_form=settings.exam_export_form,
    )
    content = render_docx(paper) if export_format == "docx" else render_pdf(paper)

    variant = "（含答案）" if answers else "（空白）"
    name_parts = [p for p in (paper.course_name, paper.class_label, paper.exam_title) if p]
    base = "-".join(name_parts) or "试卷"
    filename = f"{base}{variant}.{export_format}"
    disposition = f'attachment; filename="exam-{exam_id}.{export_format}"; ' f"filename*=UTF-8''{quote(filename)}"
    return Response(
        content=content,
        media_type=_EXPORT_MEDIA_TYPES[export_format],
        headers={"Content-Disposition": disposition},
    )


@router.post("/{exam_id}/mock-generate", response_model=ExamMockGenerateResponse, status_code=status.HTTP_201_CREATED)
async def generate_mock_exam(
    exam_id: uuid.UUID,
    body: ExamMockGenerateRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> ExamMockGenerateResponse:
    source = await _get_writable_exam_or_404(db, exam_id, user)
    source_items = [
        item
        for item in sorted(source.exam_questions, key=lambda question_item: question_item.order)
        if item.question is not None
    ]
    source_question_count = len(source_items)
    if source_question_count == 0:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="原考试没有可用于生成模拟卷的题目")

    target_count = body.question_count or source_question_count
    if target_count < source_question_count:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="模拟试卷题目数不能少于原考试题目数",
        )

    source_start_time = coerce_persisted_exam_datetime_to_utc(source.start_time)
    inferred_mock_end_time = (
        source_start_time - timedelta(minutes=1) if source_start_time is not None else None
    )
    mock_end_time = (
        inferred_mock_end_time
        if inferred_mock_end_time is not None and inferred_mock_end_time > datetime.now(timezone.utc)
        else None
    )

    try:
        generated = await generate_question_items_from_source_items(
            db,
            source_items,
            total_count=target_count,
            source_reuse_rate=body.source_reuse_rate,
            root_knowledge_point_id=source.course_kp_id,
            prefer_root_knowledge_point=False,
            difficulty_strategy=body.difficulty_strategy,
            model=body.model,
            user=user.account,
            is_admin=user.is_admin,
            exam_title=source.title,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    total_score = sum(float(item.score_override or 0) for item in generated.question_items) or source.total_score
    requested_title = (body.title or "").strip() or f"{source.title} - 模拟试卷"
    title = await _unique_exam_title_for_owner(
        db,
        owner_id=user.id,
        category=source.category,
        base_title=requested_title,
    )
    mock_exam = Exam(
        category=source.category,
        title=title,
        description=f"基于「{source.title}」生成的模拟试卷。",
        start_time=None,
        end_time=mock_end_time,
        duration_minutes=source.duration_minutes,
        total_score=total_score,
        status="ongoing",
        position_id=source.position_id,
        max_switch_count=source.max_switch_count,
        allow_retake=source.allow_retake,
        show_result=source.show_result,
        show_score=source.show_score,
        notes_template=source.notes_template,
        question_mode="auto",
        course_kp_id=source.course_kp_id,
        created_by=user.id,
        owner_id=user.id,
    )
    db.add(mock_exam)
    await db.flush()

    for index, item in enumerate(generated.question_items):
        reused_from_source = item.question_id in generated.reused_source_question_ids
        db.add(
            ExamQuestion(
                exam_id=mock_exam.id,
                question_id=item.question_id,
                order=item.order if item.order is not None else index,
                score_override=item.score_override,
                source_exam_id=source.id if reused_from_source else None,
                source_question_id=item.question_id if reused_from_source else None,
            )
        )

    seen_student_ids: set[uuid.UUID] = set()
    for source_student in source.exam_students:
        if source_student.student_id in seen_student_ids:
            continue
        seen_student_ids.add(source_student.student_id)
        db.add(ExamStudent(exam_id=mock_exam.id, student_id=source_student.student_id))

    source_semester_id = await db.scalar(
        select(ExamSemesterAssignment.course_semester_id).where(ExamSemesterAssignment.exam_id == source.id)
    )
    if source_semester_id is not None:
        db.add(ExamSemesterAssignment(exam_id=mock_exam.id, course_semester_id=source_semester_id))

    await db.commit()

    return ExamMockGenerateResponse(
        exam_id=mock_exam.id,
        generated_question_count=generated.generated_question_count,
        reused_source_question_count=generated.reused_source_question_count,
        reused_bank_question_count=generated.reused_bank_question_count,
    )


@router.post("", response_model=ExamDetailResponse, status_code=status.HTTP_201_CREATED)
async def create_exam(
    body: ExamCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> ExamDetailResponse:
    await _validate_exam_references(db, user,
        question_ids=[q.question_id for q in body.question_items] or body.question_ids,
        student_ids=body.student_ids, course_id=body.course_kp_id, semester_id=body.course_semester_id)
    exam = Exam(
        category=body.category,
        title=body.title,
        description=body.description,
        start_time=coerce_exam_input_datetime_to_utc(body.start_time),
        end_time=coerce_exam_input_datetime_to_utc(body.end_time),
        duration_minutes=body.duration_minutes,
        total_score=body.total_score,
        status=body.status,
        position_id=body.position_id,
        max_switch_count=body.max_switch_count,
        allow_retake=body.allow_retake,
        show_result=body.show_result,
        show_score=body.show_score,
        notes_template=body.notes_template,
        question_mode=body.question_mode,
        course_kp_id=body.course_kp_id,
        created_by=user.id,
        owner_id=user.id,
    )
    db.add(exam)
    await db.flush()

    # 在某个学期下创建考试/练习时，直接归档到该学期，无需再手动归档。
    if body.course_semester_id is not None:
        db.add(ExamSemesterAssignment(exam_id=exam.id, course_semester_id=body.course_semester_id))

    question_items = body.question_items or [
        ExamQuestionItem(question_id=qid, order=i, score_override=None) for i, qid in enumerate(body.question_ids)
    ]
    if question_items:
        for i, item in enumerate(question_items):
            db.add(
                ExamQuestion(
                    exam_id=exam.id,
                    question_id=item.question_id,
                    order=item.order if item.order is not None else i,
                    score_override=item.score_override,
                )
            )

    if body.student_ids:
        for sid in body.student_ids:
            db.add(ExamStudent(exam_id=exam.id, student_id=sid))

    await db.commit()
    await db.refresh(exam)

    return _build_detail_response(exam)


async def _publish_classroom_question(
    db: AsyncSession, exam: Exam, question_data: ClassroomQuestion, user: _ExamPrincipal,
) -> None:
    if isinstance(question_data, ClassroomBankQuestion):
        question_id = question_data.question_id
        await _validate_exam_references(db, user, question_ids=[question_id])
        question = await db.get(Question, question_id)
        if question is None or question.question_bank_id is None:
            raise HTTPException(422, "请选择题库中的题目")
        if any(item.question_id == question_id for item in exam.exam_questions):
            raise HTTPException(409, "这道题已发布")
        score = question_data.score if question_data.score is not None else question.score
    else:
        score = question_data.question.score
        if not question_data.question.title.strip():
            raise HTTPException(422, "请填写题目")

    if score is None or not isfinite(score) or score <= 0:
        raise HTTPException(422, "题目分值必须大于 0")

    if not isinstance(question_data, ClassroomBankQuestion):
        question = await create_question(
            db,
            question_data.question.model_copy(update={
                "question_bank_id": None,
                "knowledge_point_ids": [],
                "tag_ids": [],
                "source": QuestionSource.AI_GENERATED if question_data.source == "ai" else QuestionSource.MANUAL,
            }),
            user.id,
            exam_only=True,
        )

    exam.exam_questions.append(ExamQuestion(
        question=question, order=len(exam.exam_questions), score_override=score,
    ))
    exam.total_score += score


@router.post("/classroom", response_model=ExamDetailResponse, status_code=status.HTTP_201_CREATED)
async def create_classroom(
    body: ClassroomCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> ExamDetailResponse:
    if user.is_student or not await user_has_capability(db, user.id, "exam.create", role_name=user.selected_role):
        raise HTTPException(403, "当前登录身份没有发布课堂活动的权限。")
    await _validate_exam_references(
        db, user, student_ids=body.student_ids, course_id=body.course_kp_id, semester_id=body.course_semester_id,
    )
    exam = Exam(
        category=body.category,
        classroom_mode=True,
        title=body.title,
        start_time=datetime.now(timezone.utc),
        status="ongoing",
        total_score=0,
        course_kp_id=body.course_kp_id,
        created_by=user.id,
        owner_id=user.id,
        exam_questions=[],
        exam_students=[ExamStudent(student_id=student_id) for student_id in body.student_ids],
    )
    db.add(exam)
    await _publish_classroom_question(db, exam, body.first_question, user)
    await db.flush()
    if body.course_semester_id is not None:
        db.add(ExamSemesterAssignment(exam_id=exam.id, course_semester_id=body.course_semester_id))
    await db.commit()
    await db.refresh(exam)
    return _build_detail_response(exam)


@router.get("/{exam_id}/classroom", response_model=ClassroomTeacherState)
async def get_classroom(
    exam_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> ClassroomTeacherState:
    if user.is_student:
        raise HTTPException(403, "请使用教师或管理员身份查看课堂活动。")
    exam = await _get_visible_exam_or_404(db, exam_id, user)
    if not exam.classroom_mode:
        raise HTTPException(404, "课堂活动不存在")
    counts = await db.execute(
        select(StudentExamAnswer.question_id, func.count())
        .where(StudentExamAnswer.exam_id == exam.id)
        .group_by(StudentExamAnswer.question_id)
    )
    return ClassroomTeacherState(
        exam=_build_detail_response(exam),
        submissions_by_question=dict(counts.all()),
        ai_grading=ClassroomGradingSettings(
            enabled=exam.classroom_ai_grading_enabled, prompt=exam.classroom_grading_prompt or "",
        ),
    )


async def _queue_question_ai_grading(
    db: AsyncSession,
    exam: Exam,
    question_items: list[ExamQuestion],
    teacher_id: uuid.UUID,
    *,
    waiting_only: bool = False,
) -> list[str]:
    """Queue the latest submitted answer for each affected student and question."""
    by_id = {item.question_id: item for item in question_items}
    query = (
        select(ExamStudent, StudentExamSubmission, StudentExamAnswer)
        .join(StudentExamSubmission, StudentExamSubmission.id == ExamStudent.latest_submission_id)
        .join(StudentExamAnswer, and_(
            StudentExamAnswer.exam_id == ExamStudent.exam_id,
            StudentExamAnswer.student_id == ExamStudent.student_id,
        ))
        .where(ExamStudent.exam_id == exam.id, StudentExamAnswer.question_id.in_(by_id))
        .order_by(ExamStudent.student_id, StudentExamAnswer.question_id)
        .with_for_update(of=ExamStudent)
        .execution_options(populate_existing=True)
    )
    if waiting_only:
        query = query.where(StudentExamAnswer.feedback["awaiting_manual_grade"].as_boolean().is_(True))
    rows = (await db.execute(query)).all()
    submissions = {
        f"{exam.id}:{answer.question_id}:{student.student_id}:{submission.id}": (student, submission, answer)
        for student, submission, answer in rows
    }
    if not submissions:
        return []
    active = set(await db.scalars(
        select(GradingTask.source_business_id).where(
            GradingTask.source_type == "exam_submission",
            GradingTask.source_business_id.in_(submissions),
            GradingTask.status.in_(("pending", "running")),
        )
    ))
    if active and not waiting_only:
        raise HTTPException(409, "这道题还有答案正在 AI 评分，请稍后重试")

    to_queue = submissions.keys() - active
    if not to_queue:
        return []
    binding = await _get_active_role_binding_version(db)
    task_ids = []
    for locator, (student, submission, answer) in submissions.items():
        if locator not in to_queue:
            continue
        item = by_id[answer.question_id]
        prompt = item.grading_prompt if item.grading_prompt is not None else exam.classroom_grading_prompt or ""
        task = await create_grading_task(db, _build_grading_task_payload(
            exam=exam,
            question=item.question,
            question_score=item.score_override if item.score_override is not None else item.question.score,
            answer_content=answer.answer_content or {},
            role_binding_version=binding,
            source_business_id=locator,
            teacher_prompt=prompt,
        ))
        db.add(GradingAuditEvent(
            task_id=task.id,
            event_type="grading.regrade_requested",
            event_payload={"requested_by": "teacher", "prompt": prompt},
            operator_type="teacher",
            operator_id=str(teacher_id),
        ))
        task_ids.append(str(task.id))
        student.grading_status = submission.grading_status = GradingStatus.PENDING_AI.value
    return task_ids


@router.patch("/{exam_id}/classroom/ai-grading", response_model=QuestionAIGradeResponse)
async def update_classroom_grading_settings(
    exam_id: uuid.UUID,
    body: ClassroomGradingSettings,
    background_tasks: BackgroundTasks,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> QuestionAIGradeResponse:
    exam = await _get_writable_exam_or_404(db, exam_id, user, lock=True)
    if not exam.classroom_mode or exam.category != "practice":
        raise HTTPException(404, "逐题练习不存在")
    starting = body.enabled and not exam.classroom_ai_grading_enabled
    exam.classroom_ai_grading_enabled = body.enabled
    exam.classroom_grading_prompt = body.prompt or None
    task_ids = (
        await _queue_question_ai_grading(db, exam, exam.exam_questions, user.id, waiting_only=True)
        if starting else []
    )
    await db.commit()
    if task_ids:
        background_tasks.add_task(_run_subjective_grading_tasks, task_ids)
    return QuestionAIGradeResponse(queued=len(task_ids))


@router.post("/{exam_id}/questions/{question_id}/ai-grade", response_model=QuestionAIGradeResponse, status_code=202)
async def ai_grade_question_submissions(
    exam_id: uuid.UUID,
    question_id: uuid.UUID,
    body: QuestionAIGradeRequest,
    background_tasks: BackgroundTasks,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> QuestionAIGradeResponse:
    exam = await _get_writable_exam_or_404(db, exam_id, user, lock=True)
    item = next((row for row in exam.exam_questions if row.question_id == question_id), None)
    if item is None or item.question is None:
        raise HTTPException(404, "题目不存在")
    item.grading_prompt = body.prompt or None
    task_ids = await _queue_question_ai_grading(db, exam, [item], user.id)
    await db.commit()
    if task_ids:
        background_tasks.add_task(_run_subjective_grading_tasks, task_ids)
    return QuestionAIGradeResponse(queued=len(task_ids))


@router.get("/{exam_id}/classroom/questions/{question_id}/answers", response_model=ClassroomQuestionAnswers)
async def get_classroom_question_answers(
    exam_id: uuid.UUID,
    question_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> ClassroomQuestionAnswers:
    exam = await _get_writable_exam_or_404(db, exam_id, user)
    item = next((row for row in exam.exam_questions if row.question_id == question_id), None)
    if not exam.classroom_mode or item is None or item.question is None:
        raise HTTPException(404, "课堂题目不存在")

    rows = (await db.execute(
        select(
            StudentExamAnswer.student_id, User.full_name, User.username,
            StudentExamAnswer.answer_content, StudentExamAnswer.score_awarded, StudentExamAnswer.feedback,
            ExamStudent.latest_submission_id,
        )
        .join(User, User.id == StudentExamAnswer.student_id)
        .join(ExamStudent, and_(
            ExamStudent.exam_id == StudentExamAnswer.exam_id,
            ExamStudent.student_id == StudentExamAnswer.student_id,
        ))
        .where(StudentExamAnswer.exam_id == exam_id, StudentExamAnswer.question_id == question_id)
        .order_by(User.full_name, User.username)
    )).all()
    prefix = f"{exam_id}:{question_id}:"
    task_statuses = {}
    if rows:
        tasks = (await db.execute(
            select(GradingTask.source_business_id, GradingTask.status)
            .where(GradingTask.source_type == "exam_submission", GradingTask.source_business_id.like(f"{prefix}%"))
            .order_by(GradingTask.created_at.desc())
        )).all()
        for locator, task_status in tasks:
            task_statuses.setdefault(locator, task_status)
    return ClassroomQuestionAnswers(
        total_score=item.score_override if item.score_override is not None else item.question.score,
        grading_prompt=item.grading_prompt,
        default_grading_prompt=exam.classroom_grading_prompt or "",
        answers=[
            ClassroomSubmittedAnswer(
                student_id=student_id, student_name=full_name or username, answer_content=content or {},
                score_awarded=score, feedback=feedback or {},
                ai_status=task_statuses.get(f"{prefix}{student_id}:{submission_id}"),
            )
            for student_id, full_name, username, content, score, feedback, submission_id in rows
        ],
    )


@router.post(
    "/{exam_id}/classroom/questions/{question_id}/answers/{student_id}/ai-grade",
    status_code=status.HTTP_202_ACCEPTED,
)
async def retry_classroom_question_grading(
    exam_id: uuid.UUID,
    question_id: uuid.UUID,
    student_id: uuid.UUID,
    background_tasks: BackgroundTasks,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> dict[str, str]:
    exam = await _get_writable_exam_or_404(db, exam_id, user)
    if not exam.classroom_mode:
        raise HTTPException(404, "课堂题目不存在")
    exam_student = await db.scalar(
        select(ExamStudent)
        .where(ExamStudent.exam_id == exam_id, ExamStudent.student_id == student_id)
        .with_for_update(of=ExamStudent)
        .execution_options(populate_existing=True)
    )
    if exam_student is None or exam_student.latest_submission_id is None:
        raise HTTPException(404, "本题没有可重新评分的提交")
    task = await db.scalar(
        select(GradingTask)
        .where(
            GradingTask.source_type == "exam_submission",
            GradingTask.source_business_id == f"{exam_id}:{question_id}:{student_id}:{exam_student.latest_submission_id}",
        )
        .order_by(GradingTask.created_at.desc())
        .limit(1)
        .with_for_update(of=GradingTask)
    )
    if task is None:
        raise HTTPException(404, "本题没有可重新评分的提交")
    if task.status not in {"failed", "arbitration_required", "completed"}:
        raise HTTPException(409, "该题正在 AI 评分中")

    task_id = str(task.id)
    task.status = "pending"
    db.add(GradingAuditEvent(
        task_id=task.id, event_type="grading.regrade_requested", event_payload={"requested_by": "teacher"},
        operator_type="teacher", operator_id=str(user.id),
    ))
    exam_student.grading_status = GradingStatus.PENDING_AI.value
    submission = await db.get(StudentExamSubmission, exam_student.latest_submission_id)
    if submission is not None:
        submission.grading_status = exam_student.grading_status
    await db.commit()
    background_tasks.add_task(_run_subjective_grading_tasks, [task_id])
    return {"status": "pending"}


@router.post("/{exam_id}/classroom/questions", response_model=ExamDetailResponse, status_code=status.HTTP_201_CREATED)
async def publish_classroom_question(
    exam_id: uuid.UUID,
    body: ClassroomPublishQuestion,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> ExamDetailResponse:
    exam = await _get_writable_exam_or_404(db, exam_id, user, lock=True)
    if not exam.classroom_mode or exam.status != "ongoing":
        raise HTTPException(409, "当前活动无法继续发布题目")
    await _publish_classroom_question(db, exam, body.question, user)
    await db.commit()
    await db.refresh(exam)
    return _build_detail_response(exam)


def _close_classroom(exam: Exam, new_status: str) -> None:
    if new_status not in {"closed", "completed"}:
        raise HTTPException(409, "课堂活动只能结束，不能改为其他状态")
    if exam.end_time is None:
        exam.end_time = datetime.now(timezone.utc)


@router.patch("/{exam_id}", response_model=ExamDetailResponse)
async def update_exam(
    exam_id: uuid.UUID,
    body: ExamUpdate,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> ExamDetailResponse:
    exam = await _get_writable_exam_or_404(db, exam_id, user, lock="status" in body.model_fields_set)
    if exam.classroom_mode:
        if body.model_fields_set.intersection({
            "question_ids", "question_items", "total_score", "start_time", "end_time", "allow_retake",
        }):
            raise HTTPException(409, "请在课堂活动中管理题目和发布状态")
        if "status" in body.model_fields_set:
            _close_classroom(exam, body.status or "")
    await _validate_exam_references(db, user,
        question_ids=[q.question_id for q in body.question_items or []] or body.question_ids or [],
        student_ids=body.student_ids or [], course_id=body.course_kp_id, exam_id=exam_id)

    data = body.model_dump(exclude_unset=True)
    has_explicit_total_score = "total_score" in data
    question_ids = data.pop("question_ids", None)
    question_items = data.pop("question_items", None)
    student_ids = data.pop("student_ids", None)

    for field, value in data.items():
        if field in {"start_time", "end_time"}:
            value = coerce_exam_input_datetime_to_utc(value)
        setattr(exam, field, value)

    if question_items is not None:
        normalized_question_items = [
            ExamQuestionItem(**item) if isinstance(item, dict) else item for item in question_items
        ]
        if not has_explicit_total_score:
            computed_total_score = sum(float(item.score_override or 0) for item in normalized_question_items)
            if computed_total_score > 0:
                exam.total_score = computed_total_score
        await _sync_questions(
            db,
            exam.id,
            normalized_question_items,
        )
    elif question_ids is not None:
        await _sync_questions(
            db,
            exam.id,
            [ExamQuestionItem(question_id=qid, order=i, score_override=None) for i, qid in enumerate(question_ids)],
        )

    if student_ids is not None:
        await _sync_students(db, exam.id, student_ids)

    await db.commit()
    await db.refresh(exam)

    return _build_detail_response(exam)


@router.delete("/{exam_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_exam(
    exam_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> None:
    exam = await _get_writable_exam_or_404(db, exam_id, user, lock=True)
    question_ids = [item.question_id for item in exam.exam_questions]

    await db.execute(
        delete(ExamSemesterAssignment).where(
            ExamSemesterAssignment.exam_id == exam.id,
        )
    )

    if exam.classroom_mode or await _exam_has_student_history(db, exam.id):
        exam.deleted_at = datetime.now(timezone.utc)
    else:
        await db.delete(exam)
        await db.flush()
        for question_id in question_ids:
            await cleanup_soft_deleted_question_if_orphaned(db, question_id)

    await db.commit()


# ── Status change ──


@router.patch("/{exam_id}/status", response_model=ExamResponse)
async def change_exam_status(
    exam_id: uuid.UUID,
    body: dict,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> ExamResponse:
    exam = await _get_writable_exam_or_404(db, exam_id, user, lock=True)

    new_status = body.get("status")
    if new_status is None:
        raise HTTPException(status_code=400, detail="status is required")

    valid = {"draft", "upcoming", "ongoing", "completed", "closed"}
    if new_status not in valid:
        raise HTTPException(status_code=400, detail=f"Invalid status: {new_status}")
    if exam.classroom_mode:
        _close_classroom(exam, new_status)
    exam.status = new_status

    await db.commit()
    await db.refresh(exam)
    return _build_exam_response(exam)


# ── Sub-resource: Questions ──


@router.get("/{exam_id}/questions", response_model=list[ExamQuestionResponse])
async def list_exam_questions(
    exam_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> list[ExamQuestionResponse]:
    exam = await _get_visible_exam_or_404(db, exam_id, user)

    return [
        ExamQuestionResponse(
            question_id=eq.question_id,
            order=eq.order,
            score_override=eq.score_override,
            source_exam_id=eq.source_exam_id,
            source_question_id=eq.source_question_id,
            question_title=eq.question.title if eq.question else None,
            question_type=eq.question.type.value if eq.question else None,
            question_score=eq.question.score if eq.question else None,
            question_difficulty=eq.question.difficulty if eq.question else None,
        )
        for eq in sorted(exam.exam_questions, key=lambda x: x.order)
    ]


@router.get("/{exam_id}/question-details", response_model=list[QuestionResponse])
async def list_exam_question_details(
    exam_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> list[QuestionResponse]:
    """Return full question data within the exam's write permission boundary."""
    exam = await _get_writable_exam_or_404(db, exam_id, user)
    exam_questions = sorted(exam.exam_questions, key=lambda item: item.order)
    question_ids = [item.question_id for item in exam_questions]
    if not question_ids:
        return []

    result = await db.execute(
        select(Question)
        .where(Question.id.in_(question_ids))
        .options(
            joinedload(Question.creator),
            joinedload(Question.question_bank),
            selectinload(Question.tags),
            selectinload(Question.knowledge_points),
        )
    )
    question_by_id = {
        question.id: question for question in result.unique().scalars().all()
    }

    questions: list[QuestionResponse] = []
    for exam_question in exam_questions:
        question = question_by_id.get(exam_question.question_id)
        if question is None:
            continue
        questions.append(QuestionResponse.from_question(question))
    return questions


@router.post("/{exam_id}/questions", status_code=status.HTTP_201_CREATED)
async def add_exam_questions(
    exam_id: uuid.UUID,
    body: list[ExamQuestionItem],
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> dict:
    exam = await _get_writable_exam_or_404(db, exam_id, user)
    if exam.classroom_mode:
        raise HTTPException(409, "请在课堂活动中逐题发布")
    await _validate_exam_references(db, user, question_ids=[q.question_id for q in body])

    for item in body:
        db.add(
            ExamQuestion(
                exam_id=exam_id,
                question_id=item.question_id,
                order=item.order,
                score_override=item.score_override,
            )
        )
    await db.commit()
    return {"added": len(body)}


@router.delete("/{exam_id}/questions", status_code=status.HTTP_204_NO_CONTENT)
async def remove_exam_questions(
    exam_id: uuid.UUID,
    body: dict,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> None:
    exam = await _get_writable_exam_or_404(db, exam_id, user)
    if exam.classroom_mode:
        raise HTTPException(409, "已发布的课堂题目不能移除")
    question_ids = body.get("question_ids", [])
    if question_ids:
        await db.execute(
            delete(ExamQuestion).where(
                ExamQuestion.exam_id == exam_id,
                ExamQuestion.question_id.in_(question_ids),
            )
        )
        await db.commit()


# ── Sub-resource: Students ──


@router.get("/{exam_id}/students", response_model=list[ExamStudentResponse])
async def list_exam_students(
    exam_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> list[ExamStudentResponse]:
    exam = await _get_visible_exam_or_404(db, exam_id, user)

    return [
        ExamStudentResponse(
            student_id=es.student_id,
            full_name=es.student.full_name if es.student else None,
            username=es.student.username if es.student else None,
            phone=es.student.phone if es.student else None,
            student_no=es.student.student_id if es.student else None,
            user_type=es.student.user_type if es.student else None,
            started_at=es.started_at,
            submitted_at=es.submitted_at,
            grading_status=es.grading_status,
        )
        for es in exam.exam_students
    ]


@router.get("/{exam_id}/students/{student_id}/result", response_model=StudentExamResultResponse)
async def get_student_result_for_teacher(
    exam_id: uuid.UUID,
    student_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> StudentExamResultResponse:
    exam = await _get_visible_exam_or_404(db, exam_id, user)

    exam_student_result = await db.execute(
        select(ExamStudent).where(
            ExamStudent.exam_id == exam_id,
            ExamStudent.student_id == student_id,
        )
    )
    exam_student = exam_student_result.scalar_one_or_none()
    if exam_student is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student not found in this exam")

    if exam_student.submitted_at is None:
        return StudentExamResultResponse(
            exam_id=exam.id,
            title=exam.title,
            submitted_at=None,
            total_score=exam.total_score,
            score=exam_student.score,
            objective_score=exam_student.objective_score,
            subjective_score=exam_student.subjective_score,
            grading_status=exam_student.grading_status,
            can_view=False,
            can_retake=False,
            blocked_reason="该考生尚未提交考试",
            teacher_comment=exam_student.teacher_comment,
        )

    is_pending_ai = exam_student.grading_status == GradingStatus.PENDING_AI.value

    answers_result = await db.execute(
        select(StudentExamAnswer).where(
            StudentExamAnswer.exam_id == exam_id,
            StudentExamAnswer.student_id == student_id,
        )
    )
    answers = {item.question_id: item for item in answers_result.scalars().all()}

    appeals_result = await db.execute(
        select(StudentExamAppeal).where(
            StudentExamAppeal.exam_id == exam_id,
            StudentExamAppeal.student_id == student_id,
        )
    )
    appeals = {item.question_id: item for item in appeals_result.scalars().all()}

    pending_question_ids = (
        await list_active_exam_submission_task_question_ids(
            db,
            exam_id=exam.id,
            student_id=student_id,
            submission_id=exam_student.latest_submission_id,
        )
        if is_pending_ai
        else set()
    )
    question_items: list[StudentExamResultQuestionResponse] = []
    for exam_question in sorted(exam.exam_questions, key=lambda item: item.order):
        question = exam_question.question
        answer = answers.get(question.id)
        appeal = appeals.get(question.id)
        answer_feedback = (answer.feedback or {}) if answer else {}
        grading_failed = bool(answer_feedback.get("grading_failed"))
        needs_human_review = bool(answer_feedback.get("needs_human_review"))
        grading_pending = question.id in pending_question_ids and not answer_feedback.get("manual_score")
        question_items.append(
            StudentExamResultQuestionResponse(
                question_id=question.id,
                order=exam_question.order,
                type=question.type.value,
                title=question.title,
                content=_build_student_question_content(question),
                options=question.options,
                total_score=(
                    exam_question.score_override if exam_question.score_override is not None else question.score
                ),
                score_awarded=answer.score_awarded if answer else 0.0,
                is_correct=answer.is_correct if answer else False,
                answer_content=answer.answer_content if answer else {},
                standard_answer=question.answer or {},
                analysis=question.analysis,
                feedback=answer.feedback if answer else {},
                appeal_status=appeal.status if appeal else None,
                appeal_reason=appeal.reason if appeal else None,
                appeal_reply=appeal.teacher_reply if appeal else None,
                grading_pending=grading_pending,
                grading_waiting=bool(answer_feedback.get("awaiting_manual_grade")) and not grading_pending and not grading_failed,
                grading_failed=grading_failed and not grading_pending and not answer_feedback.get("manual_score"),
                needs_human_review=needs_human_review and not grading_pending and not answer_feedback.get("manual_score"),
            )
        )

    return StudentExamResultResponse(
        exam_id=exam.id,
        title=exam.title,
        submitted_at=exam_student.submitted_at,
        total_score=exam.total_score,
        score=exam_student.score,
        objective_score=exam_student.objective_score,
        subjective_score=exam_student.subjective_score,
        grading_status=exam_student.grading_status,
        can_view=True,
        can_retake=_can_student_retake_exam(exam, exam_student),
        blocked_reason=(
            "主观题正在进行 AI 评分，主观题分数将在评估完成后更新。客观题分数已可见。" if is_pending_ai else None
        ),
        teacher_comment=exam_student.teacher_comment,
        questions=question_items,
    )


@router.post(
    "/{exam_id}/students/{student_id}/questions/{question_id}/ai-grade",
    response_model=SingleQuestionAIGradeResponse,
)
async def ai_grade_single_fill_in_for_student(
    exam_id: uuid.UUID,
    student_id: uuid.UUID,
    question_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> SingleQuestionAIGradeResponse:
    """Re-run DeepSeek fill-in grading for one student's one fill-in answer.

    Returns only this question's updated score, correctness, and feedback so
    the answer-detail view can refresh the row in place without re-fetching
    the entire exam result.

    Access: any user who can write the exam — that is, platform/school/
    enterprise admins for any exam, plus the exam owner (typically a teacher
    or evaluator) for their own exams. The frontend "AI 判题" button on the
    answer-detail view targets this endpoint.
    """
    from app.operations.service import regrade_single_student_fill_in

    await _get_writable_exam_or_404(db, exam_id, user)
    try:
        outcome = await regrade_single_student_fill_in(
            db,
            exam_id=exam_id,
            student_id=student_id,
            question_id=question_id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    return SingleQuestionAIGradeResponse(
        question_id=outcome.question_id,
        total_score=outcome.total_score,
        score_awarded=outcome.score_awarded,
        is_correct=outcome.is_correct,
        feedback=outcome.feedback,
    )


@router.patch(
    "/{exam_id}/students/{student_id}/questions/{question_id}/score",
    response_model=ManualQuestionScoreResponse,
)
async def update_student_question_score_for_teacher(
    exam_id: uuid.UUID,
    student_id: uuid.UUID,
    question_id: uuid.UUID,
    body: ManualQuestionScoreRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> ManualQuestionScoreResponse:
    exam = await _get_writable_exam_or_404(db, exam_id, user)

    student_query = select(ExamStudent).where(
        ExamStudent.exam_id == exam_id,
        ExamStudent.student_id == student_id,
    )
    if exam.classroom_mode:
        student_query = student_query.with_for_update(of=ExamStudent).execution_options(populate_existing=True)
    exam_student = await db.scalar(student_query)
    if exam_student is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student not found in this exam")
    if exam_student.submitted_at is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Student has not submitted this exam")
    if exam.classroom_mode:
        await db.refresh(exam, ["exam_questions"])

    exam_question = (
        await db.execute(
            select(ExamQuestion).where(
                ExamQuestion.exam_id == exam_id,
                ExamQuestion.question_id == question_id,
            )
        )
    ).scalar_one_or_none()
    if exam_question is None or exam_question.question is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found in this exam")

    total_score = (
        exam_question.score_override if exam_question.score_override is not None else exam_question.question.score
    )
    total_score = float(total_score or 0.0)
    score_awarded = round(float(body.score_awarded), 2)
    if score_awarded > total_score:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Score cannot exceed question total score ({total_score})",
        )

    answer = (
        await db.execute(
            select(StudentExamAnswer).where(
                StudentExamAnswer.exam_id == exam_id,
                StudentExamAnswer.student_id == student_id,
                StudentExamAnswer.question_id == question_id,
            )
        )
    ).scalar_one_or_none()
    if answer is None:
        if exam.classroom_mode:
            raise HTTPException(409, "学生尚未提交这道题")
        answer = StudentExamAnswer(
            exam_id=exam_id,
            student_id=student_id,
            question_id=question_id,
            answer_content={},
            feedback={},
        )
        db.add(answer)

    now = datetime.now(timezone.utc)
    feedback = dict(answer.feedback or {})
    feedback.pop("awaiting_manual_grade", None)
    feedback["manual_score"] = {
        "score_awarded": score_awarded,
        "updated_by": str(user.id),
        "updated_at": now.isoformat(),
    }
    if body.feedback_comment is not None:
        feedback["teacher_comment"] = body.feedback_comment.strip() or None
    answer.score_awarded = score_awarded
    answer.is_correct = total_score > 0 and score_awarded >= total_score
    answer.feedback = feedback

    latest_submission_id = exam_student.latest_submission_id
    if latest_submission_id is not None:
        submission_answer = (
            await db.execute(
                select(StudentExamSubmissionAnswer).where(
                    StudentExamSubmissionAnswer.submission_id == latest_submission_id,
                    StudentExamSubmissionAnswer.question_id == question_id,
                )
            )
        ).scalar_one_or_none()
        if submission_answer is None:
            submission_answer = StudentExamSubmissionAnswer(
                submission_id=latest_submission_id,
                exam_id=exam_id,
                student_id=student_id,
                question_id=question_id,
                answer_content=answer.answer_content or {},
                feedback={},
            )
            db.add(submission_answer)
        submission_answer.score_awarded = score_awarded
        submission_answer.is_correct = answer.is_correct
        submission_answer.feedback = feedback

    answers_result = await db.execute(
        select(StudentExamAnswer).where(
            StudentExamAnswer.exam_id == exam_id,
            StudentExamAnswer.student_id == student_id,
        )
    )
    answers_by_question = {item.question_id: item for item in answers_result.scalars().all()}

    objective_score = 0.0
    subjective_score = 0.0
    for item in exam.exam_questions:
        question = item.question
        if question is None:
            continue
        row = answers_by_question.get(question.id)
        awarded = float(row.score_awarded) if row is not None else 0.0
        question_type = getattr(question.type, "value", str(question.type))
        if question_type in _OBJECTIVE_QUESTION_TYPES:
            objective_score += awarded
        else:
            subjective_score += awarded

    exam_student.objective_score = round(objective_score, 2)
    exam_student.subjective_score = round(subjective_score, 2)
    exam_student.score = round(objective_score + subjective_score, 2)
    pending = exam.classroom_mode and await list_active_exam_submission_task_question_ids(
        db, exam_id=exam_id, student_id=student_id, submission_id=latest_submission_id,
    )
    exam_student.grading_status = GradingStatus.PENDING_AI.value if pending else GradingStatus.REVIEWED.value
    exam_student.reviewed_at = now
    if exam.classroom_mode:
        await refresh_student_question_progress_for_regrade(db, student_id=student_id, question_id=question_id)

    if latest_submission_id is not None:
        submission = (
            await db.execute(select(StudentExamSubmission).where(StudentExamSubmission.id == latest_submission_id))
        ).scalar_one_or_none()
        if submission is not None:
            submission.objective_score = exam_student.objective_score
            submission.subjective_score = exam_student.subjective_score
            submission.score = exam_student.score
            submission.grading_status = exam_student.grading_status

    await db.commit()
    await db.refresh(answer)
    await db.refresh(exam_student)

    return ManualQuestionScoreResponse(
        question_id=question_id,
        total_score=total_score,
        score_awarded=answer.score_awarded,
        is_correct=answer.is_correct,
        objective_score=exam_student.objective_score,
        subjective_score=exam_student.subjective_score,
        exam_score=exam_student.score,
        grading_status=exam_student.grading_status,
        feedback=answer.feedback or {},
    )


@router.patch(
    "/{exam_id}/students/{student_id}/comment",
    response_model=StudentExamCommentResponse,
)
async def update_student_exam_comment_for_teacher(
    exam_id: uuid.UUID,
    student_id: uuid.UUID,
    body: StudentExamCommentRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> StudentExamCommentResponse:
    await _get_writable_exam_or_404(db, exam_id, user)

    exam_student = (
        await db.execute(
            select(ExamStudent).where(
                ExamStudent.exam_id == exam_id,
                ExamStudent.student_id == student_id,
            )
        )
    ).scalar_one_or_none()
    if exam_student is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student not found in this exam")

    comment = body.comment.strip()
    exam_student.teacher_comment = comment or None
    await db.commit()
    return StudentExamCommentResponse(teacher_comment=exam_student.teacher_comment)


@router.post("/{exam_id}/students", status_code=status.HTTP_201_CREATED)
async def add_exam_students(
    exam_id: uuid.UUID,
    body: dict,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> dict:
    await _get_writable_exam_or_404(db, exam_id, user)

    student_ids = body.get("student_ids", [])
    await _validate_exam_references(db, user, student_ids=student_ids, exam_id=exam_id)
    for sid in student_ids:
        db.add(ExamStudent(exam_id=exam_id, student_id=uuid.UUID(sid)))
    await db.commit()
    return {"added": len(student_ids)}


@router.delete("/{exam_id}/students", status_code=status.HTTP_204_NO_CONTENT)
async def remove_exam_students(
    exam_id: uuid.UUID,
    body: dict,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> None:
    await _get_writable_exam_or_404(db, exam_id, user)
    student_ids = body.get("student_ids", [])
    if student_ids:
        await db.execute(
            delete(ExamStudent).where(
                ExamStudent.exam_id == exam_id,
                ExamStudent.student_id.in_([uuid.UUID(s) for s in student_ids]),
            )
        )
        await db.commit()


# ── Analysis ──


_SCORE_BUCKETS: list[tuple[str, float, float]] = [
    ("不及格", 0.0, 60.0),
    ("及格", 60.0, 70.0),
    ("中等", 70.0, 80.0),
    ("良好", 80.0, 90.0),
    ("优秀", 90.0, 100.0001),
]


def _median(values: list[float]) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    mid = len(ordered) // 2
    if len(ordered) % 2 == 1:
        return ordered[mid]
    return (ordered[mid - 1] + ordered[mid]) / 2


def _build_analysis_response(exam: Exam, answers: list[StudentExamAnswer]) -> ExamAnalysisResponse:
    total_score = exam.total_score or 0.0
    students = list(exam.exam_students)
    exam_questions = sorted(exam.exam_questions, key=lambda q: q.order)

    waiting_students = {answer.student_id for answer in answers if (answer.feedback or {}).get("awaiting_manual_grade")}
    answers = [answer for answer in answers if not (answer.feedback or {}).get("awaiting_manual_grade")]
    submitted = [s for s in students if s.submitted_at is not None]
    graded_scores = [s.score for s in students if s.score is not None and s.student_id not in waiting_students]
    pass_threshold = total_score * 0.6
    pass_count = sum(1 for score in graded_scores if score >= pass_threshold)

    overall = AnalysisOverall(
        total_students=len(students),
        submitted_count=len(submitted),
        graded_count=len(graded_scores),
        average_score=(sum(graded_scores) / len(graded_scores)) if graded_scores else None,
        median_score=_median(graded_scores),
        highest_score=max(graded_scores) if graded_scores else None,
        lowest_score=min(graded_scores) if graded_scores else None,
        pass_count=pass_count,
        pass_rate=(pass_count / len(graded_scores)) if graded_scores else None,
        total_score=total_score,
    )

    buckets: list[ScoreBucket] = []
    for label, lo, hi in _SCORE_BUCKETS:
        count = 0
        for score in graded_scores:
            percent = (score / total_score * 100.0) if total_score > 0 else 0.0
            if lo <= percent < hi:
                count += 1
        buckets.append(ScoreBucket(label=label, min_percent=lo, max_percent=min(hi, 100.0), count=count))

    student_rows: list[StudentResultRow] = []
    for es in students:
        score = None if es.student_id in waiting_students else es.score
        percent = (score / total_score * 100.0) if (score is not None and total_score > 0) else None
        student_rows.append(
            StudentResultRow(
                student_id=es.student_id,
                full_name=es.student.full_name if es.student else None,
                username=es.student.username if es.student else None,
                phone=es.student.phone if es.student else None,
                user_type=es.student.user_type if es.student else None,
                submitted_at=es.submitted_at,
                grading_status=es.grading_status,
                objective_score=es.objective_score,
                subjective_score=es.subjective_score,
                score=score,
                percent=percent,
            )
        )
    student_rows.sort(key=lambda r: (r.score is None, -(r.score or 0.0)))

    answers_by_question: dict[uuid.UUID, list[StudentExamAnswer]] = {}
    for ans in answers:
        answers_by_question.setdefault(ans.question_id, []).append(ans)

    question_rows: list[QuestionStatRow] = []
    for eq in exam_questions:
        q_answers = answers_by_question.get(eq.question_id, [])
        attempt_count = len(q_answers)
        correct_count = sum(1 for a in q_answers if a.is_correct)
        avg_score = sum(a.score_awarded for a in q_answers) / attempt_count if attempt_count else None
        max_score = eq.score_override if eq.score_override is not None else (eq.question.score if eq.question else 0.0)
        question_rows.append(
            QuestionStatRow(
                question_id=eq.question_id,
                order=eq.order,
                title=eq.question.title if eq.question else None,
                type=eq.question.type.value if eq.question else None,
                max_score=max_score or 0.0,
                attempt_count=attempt_count,
                correct_count=correct_count,
                correct_rate=(correct_count / attempt_count) if attempt_count else None,
                average_score=avg_score,
                knowledge_point_ids=[kp.id for kp in (eq.question.knowledge_points or [])] if eq.question else [],
            )
        )

    kp_accumulator: dict[uuid.UUID, dict[str, object]] = {}
    for eq in exam_questions:
        question = eq.question
        if not question:
            continue
        q_answers = answers_by_question.get(eq.question_id, [])
        if not q_answers:
            rate = None
        else:
            rate = sum(1 for a in q_answers if a.is_correct) / len(q_answers)
        for kp in question.knowledge_points or []:
            bucket = kp_accumulator.setdefault(kp.id, {"name": kp.name, "count": 0, "rate_sum": 0.0, "rate_n": 0})
            bucket["count"] = int(bucket["count"]) + 1
            if rate is not None:
                bucket["rate_sum"] = float(bucket["rate_sum"]) + rate
                bucket["rate_n"] = int(bucket["rate_n"]) + 1

    knowledge_points: list[KnowledgePointStatRow] = []
    for kp_id, data in kp_accumulator.items():
        rate_n = int(data["rate_n"])
        avg_rate = (float(data["rate_sum"]) / rate_n) if rate_n else None
        knowledge_points.append(
            KnowledgePointStatRow(
                knowledge_point_id=kp_id,
                name=str(data["name"]),
                question_count=int(data["count"]),
                average_correct_rate=avg_rate,
            )
        )
    knowledge_points.sort(key=lambda r: r.name)

    answer_records = [
        AnswerRecord(
            student_id=ans.student_id,
            question_id=ans.question_id,
            score_awarded=ans.score_awarded,
            is_correct=ans.is_correct,
        )
        for ans in answers
    ]

    return ExamAnalysisResponse(
        exam_id=exam.id,
        title=exam.title,
        start_time=exam.start_time,
        category=exam.category,
        overall=overall,
        score_distribution=buckets,
        students=student_rows,
        questions=question_rows,
        knowledge_points=knowledge_points,
        answer_records=answer_records,
    )


@router.get("/{exam_id}/analysis", response_model=ExamAnalysisResponse)
async def get_exam_analysis(
    exam_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: ExamPrincipal,
) -> ExamAnalysisResponse:
    if user.is_student:
        raise HTTPException(403, "请使用教师或管理员身份查看成绩分析。")
    exam = await _get_writable_exam_or_404(db, exam_id, user)

    answer_rows = (
        (await db.execute(select(StudentExamAnswer).where(StudentExamAnswer.exam_id == exam_id))).scalars().all()
    )

    return _build_analysis_response(exam, list(answer_rows))
