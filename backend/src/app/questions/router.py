"""Question, Tag, and KnowledgePoint API routers."""

import json
import uuid
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Query, Request, Response, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy import String, and_, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.teacher_courses.access import knowledge_read_filter

from app.activity_logs.service import CATEGORY_QUESTION, log_event
from app.auth.dependencies import CurrentUser, require_roles, user_has_role
from app.auth.models import User
from app.common.pagination import PaginationParams, apply_filters, apply_pagination, get_total_count, parse_filters, parse_pagination
from app.common.resource_access import can_read_shared_resource, can_write_owned_resource
from app.database import get_db
from app.questions.models import KnowledgePoint, Question, QuestionImportJobStatus, QuestionSource, QuestionType
from app.questions.models import question_knowledge_points, question_tags
from app.questions.schemas import (
    KnowledgePointCreate,
    KnowledgePointResponse,
    QuestionBankCreate,
    QuestionBankResponse,
    QuestionBankClearResponse,
    QuestionBulkCreateRequest,
    QuestionBulkCreateResponse,
    SaveGeneratedToCourseBankRequest,
    SaveGeneratedToCourseBankResponse,
    QuestionBulkDeleteRequest,
    QuestionBulkDeleteResponse,
    QuestionBulkMoveRequest,
    QuestionBulkMoveResponse,
    ImportRecognitionMode,
    QuestionImportMatchCreateRequest,
    QuestionImportMatchCreateResponse,
    QuestionImportDocumentRecognizeRequest,
    QuestionImportDocumentRecognizeResponse,
    QuestionImportDraft,
    QuestionImportBulkCreateJobRequest,
    QuestionImportBulkCreateJobResponse,
    QuestionImportEnhanceDraftsRequest,
    QuestionImportJobResponse,
    QuestionImportRecognizeRequest,
    QuestionImportRecognizeResponse,
    QuestionCreate,
    QuestionImportAnalyzeRequest,
    QuestionImportAnalyzeResponse,
    QuestionResponse,
    QuestionTypeCountResponse,
    QuestionUpdate,
    TagCreate,
    TagResponse,
    TagUpdate,
)
from app.questions.docx_render import recognize_docx_visual
from app.questions.service import (
    IN_USE_QUESTION_EDIT_ERROR,
    bulk_create_questions,
    bulk_create_questions_fast,
    build_question_edit_lock_info,
    clear_question_bank_questions,
    complete_question_answer_analysis,
    count_questions_by_type,
    match_and_create_import_question,
    create_knowledge_point,
    create_question,
    create_question_bank,
    create_tag,
    delete_tag,
    get_question_bank_by_id,
    get_question_by_id,
    get_tag_by_id,
    get_or_create_named_private_question_bank,
    get_or_create_root_knowledge_question_bank,
    get_root_knowledge_point_for_questions,
    analyze_imported_question,
    build_import_draft_from_segment,
    complete_import_draft_with_ai,
    recognize_question_document,
    recognize_imported_question,
    list_knowledge_points,
    list_question_banks,
    create_question_import_job,
    get_question_import_job_by_id,
    link_existing_questions_to_course,
    process_question_import_job,
    enhance_import_drafts,
    enhance_import_drafts_stream,
    save_generated_questions_to_default_course_bank,
    soft_delete_question,
    soft_delete_question_bank,
    diff_question_update,
    question_is_in_use,
    regrade_submitted_attempts_for_question_update,
    update_question,
    update_tag,
    validate_in_use_question_update,
)

questions_router = APIRouter()
tags_router = APIRouter()
knowledge_points_router = APIRouter()
question_banks_router = APIRouter()

_CHOICE_DISPLAY_TYPES = {"single_choice", "multi_choice"}


def _choice_multi_condition():
    content_text = cast(Question.content, String)
    answer_text = cast(Question.answer, String)
    return or_(
        content_text.ilike('%"multi": true%'),
        content_text.ilike('%"multi":true%'),
        answer_text.ilike('%"correct": [%'),
        answer_text.ilike('%"correct":[%'),
    )


def _apply_question_type_filter(query, raw_type: str | None, raw_type_in: str | None):
    values: set[str] = set()
    if raw_type:
        values.add(raw_type)
    if raw_type_in:
        values.update(item.strip() for item in raw_type_in.split(",") if item.strip())
    if not values:
        return query

    regular_types = {value for value in values if value not in _CHOICE_DISPLAY_TYPES}
    display_types = values & _CHOICE_DISPLAY_TYPES
    clauses = []
    if regular_types:
        clauses.append(Question.type.in_(regular_types))
    if "single_choice" in display_types and "multi_choice" in display_types:
        clauses.append(Question.type == QuestionType.CHOICE)
    elif "multi_choice" in display_types:
        clauses.append(and_(Question.type == QuestionType.CHOICE, _choice_multi_condition()))
    elif "single_choice" in display_types:
        clauses.append(and_(Question.type == QuestionType.CHOICE, ~_choice_multi_condition()))
    return query.where(or_(*clauses)) if clauses else query


def _build_question_bank_response(
    bank: object,
    *,
    question_count: int = 0,
    owner_username: str | None = None,
    owner_full_name: str | None = None,
) -> QuestionBankResponse:
    payload = QuestionBankResponse.model_validate(bank).model_dump()
    payload["question_count"] = question_count
    payload["owner_username"] = owner_username
    payload["owner_full_name"] = owner_full_name
    return QuestionBankResponse(**payload)


async def _build_question_response(db: AsyncSession, question: Question) -> QuestionResponse:
    edit_lock = await build_question_edit_lock_info(db, question.id)
    return QuestionResponse.from_question(question, edit_lock=edit_lock)


async def _is_question_admin(db: AsyncSession, user: User) -> bool:
    return await user_has_role(db, user.id, "platform_admin", "school_admin", "admin")


async def _ensure_can_write_question_bank(
    db: AsyncSession,
    bank_id: uuid.UUID | None,
    user: User,
    is_admin: bool,
) -> None:
    if bank_id is None:
        return
    bank = await get_question_bank_by_id(db, bank_id)
    if bank is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question bank not found")
    if not can_read_shared_resource(
        is_platform_admin=is_admin,
        current_user_id=user.id,
        owner_id=bank.owner_id,
        visibility=bank.visibility,
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question bank not found")
    if not can_write_owned_resource(
        is_platform_admin=is_admin,
        current_user_id=user.id,
        owner_id=bank.owner_id,
    ):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No permission to modify this question bank")


async def _get_visible_knowledge_point_or_404(
    db: AsyncSession,
    knowledge_point_id: uuid.UUID,
    user: User,
    is_admin: bool,
) -> KnowledgePoint:
    stmt = select(KnowledgePoint).where(
        KnowledgePoint.id == knowledge_point_id,
        KnowledgePoint.deleted_at.is_(None),
    )
    if not is_admin:
        stmt = stmt.where(knowledge_read_filter(user.id))
    kp = (await db.execute(stmt)).scalar_one_or_none()
    if kp is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Knowledge point not found")
    return kp


async def _ensure_can_write_knowledge_point(
    db: AsyncSession,
    knowledge_point_id: uuid.UUID | None,
    user: User,
    is_admin: bool,
) -> None:
    if knowledge_point_id is None:
        return
    kp = await _get_visible_knowledge_point_or_404(db, knowledge_point_id, user, is_admin)
    if not can_write_owned_resource(
        is_platform_admin=is_admin,
        current_user_id=user.id,
        owner_id=kp.owner_id,
    ):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No permission to modify this knowledge point")


async def _ensure_can_read_knowledge_points(
    db: AsyncSession,
    knowledge_point_ids: list[uuid.UUID],
    user: User,
    is_admin: bool,
) -> None:
    if not knowledge_point_ids:
        return
    requested_ids = set(knowledge_point_ids)
    stmt = select(KnowledgePoint.id).where(
        KnowledgePoint.id.in_(requested_ids),
        KnowledgePoint.deleted_at.is_(None),
    )
    if not is_admin:
        stmt = stmt.where(knowledge_read_filter(user.id))
    visible_ids = set((await db.execute(stmt)).scalars().all())
    if visible_ids != requested_ids:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Knowledge point not found")


def _parse_uuid_filter(value: str, field_name: str) -> uuid.UUID:
    try:
        return uuid.UUID(value)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid {field_name}",
        ) from exc


def _parse_uuid_list_filter(value: str, field_name: str) -> list[uuid.UUID]:
    return [_parse_uuid_filter(item.strip(), field_name) for item in value.split(",") if item.strip()]


# --- Questions ---

def _choice_multi_expression():
    """多选题判定：content.multi=true 或 answer.correct 是数组。"""
    return or_(
        func.lower(cast(Question.content["multi"], String)) == "true",
        func.coalesce(cast(Question.answer["correct"], String), "").like("[%"),
    )


def _knowledge_point_subtree_cte(kp_id: uuid.UUID):
    anchor = select(KnowledgePoint.id).where(
        KnowledgePoint.id == kp_id,
        KnowledgePoint.deleted_at.is_(None),
    )
    subtree = anchor.cte(name="kp_subtree", recursive=True)
    return subtree.union_all(
        select(KnowledgePoint.id).where(
            KnowledgePoint.parent_id == subtree.c.id,
            KnowledgePoint.deleted_at.is_(None),
        )
    )


@questions_router.get("", response_model=list[QuestionResponse])
async def list_questions(
    request: Request,
    response: Response,
    db: Annotated[AsyncSession, Depends(get_db)],
    pagination: Annotated[PaginationParams, Depends(parse_pagination)],
    user: CurrentUser,
) -> list[QuestionResponse]:
    from app.questions.service import _question_base_query, _question_scope_query

    is_admin = await _is_question_admin(db, user)

    base_query = _question_scope_query(user=user, is_platform_admin=is_admin)
    filters = parse_filters(request, Question)
    print(f"[list_questions] raw filters: {filters}", flush=True)

    raw_question_ids = filters.pop("id_in", None)
    question_ids = _parse_uuid_list_filter(raw_question_ids, "id_in") if raw_question_ids else []
    if question_ids:
        base_query = base_query.where(Question.id.in_(question_ids))

    # Handle question_bank_id=__none__ as IS NULL filter
    qb_none = False
    qb_id = filters.pop("question_bank_id", None)
    question_bank_id = None
    if qb_id == "__none__":
        qb_none = True
        base_query = base_query.where(Question.question_bank_id.is_(None))
    elif qb_id:
        question_bank_id = _parse_uuid_filter(qb_id, "question_bank_id")
        base_query = base_query.where(Question.question_bank_id == question_bank_id)

    # Handle tag_id filter via M2M join (supports comma-separated for multi-select)
    tag_id_raw = filters.pop("tag_id", None)
    tag_ids: list[uuid.UUID] = []
    if tag_id_raw:
        tag_ids = _parse_uuid_list_filter(tag_id_raw, "tag_id")

    knowledge_point_id_raw = filters.pop("knowledge_point_id", None)
    knowledge_point_id = (
        _parse_uuid_filter(knowledge_point_id_raw, "knowledge_point_id")
        if knowledge_point_id_raw
        else None
    )
    search_text = (filters.pop("search_text_like", None) or filters.pop("search_text", None) or "").strip()
    question_type_raw = filters.pop("type", None)
    question_type_in_raw = filters.pop("type_in", None)
    choice_multi_raw = filters.pop("multi", None)
    choice_multi_filter = None
    if choice_multi_raw is not None:
        multi_expression = func.coalesce(_choice_multi_expression(), False)
        if str(choice_multi_raw).lower() in ("true", "1"):
            choice_multi_filter = multi_expression.is_(True)
        elif str(choice_multi_raw).lower() in ("false", "0"):
            choice_multi_filter = multi_expression.is_(False)

    if tag_ids:
        base_query = base_query.join(question_tags).where(question_tags.c.tag_id.in_(tag_ids))
    if knowledge_point_id:
        kp_subtree = _knowledge_point_subtree_cte(knowledge_point_id)
        base_query = base_query.join(question_knowledge_points).where(
            question_knowledge_points.c.knowledge_point_id.in_(select(kp_subtree.c.id))
        )
    base_query = _apply_question_type_filter(base_query, question_type_raw, question_type_in_raw)
    if choice_multi_filter is not None:
        base_query = base_query.where(choice_multi_filter)
    if search_text:
        like_pattern = f"%{search_text}%"
        base_query = base_query.where(
            or_(
                Question.title.ilike(like_pattern),
                cast(Question.content, String).ilike(like_pattern),
                cast(Question.options, String).ilike(like_pattern),
            )
        )

    filtered_query = apply_filters(base_query, filters, Question)
    if tag_ids or knowledge_point_id:
        count_query = filtered_query.with_only_columns(func.count(func.distinct(Question.id))).order_by(None)
        total = (await db.execute(count_query)).scalar_one()
        filtered_query = filtered_query.distinct()
    else:
        total = await get_total_count(db, filtered_query)
    response.headers["X-Total-Count"] = str(total)

    full_query = _question_base_query(user=user, is_platform_admin=is_admin)
    if question_ids:
        full_query = full_query.where(Question.id.in_(question_ids))
    if qb_none:
        full_query = full_query.where(Question.question_bank_id.is_(None))
    elif question_bank_id:
        full_query = full_query.where(Question.question_bank_id == question_bank_id)
    if tag_ids:
        full_query = full_query.join(question_tags).where(question_tags.c.tag_id.in_(tag_ids))
    if knowledge_point_id:
        kp_subtree = _knowledge_point_subtree_cte(knowledge_point_id)
        full_query = full_query.join(question_knowledge_points).where(
            question_knowledge_points.c.knowledge_point_id.in_(select(kp_subtree.c.id))
        )
    full_query = _apply_question_type_filter(full_query, question_type_raw, question_type_in_raw)
    if choice_multi_filter is not None:
        full_query = full_query.where(choice_multi_filter)
    if search_text:
        like_pattern = f"%{search_text}%"
        full_query = full_query.where(
            or_(
                Question.title.ilike(like_pattern),
                cast(Question.content, String).ilike(like_pattern),
                cast(Question.options, String).ilike(like_pattern),
            )
        )
    full_query = apply_filters(full_query, filters, Question)
    if tag_ids or knowledge_point_id:
        full_query = full_query.distinct()
    full_query = apply_pagination(full_query, pagination, Question)

    result = await db.execute(full_query)
    questions = result.unique().scalars().all()
    return [await _build_question_response(db, question) for question in questions]


@questions_router.get("/type-distribution", response_model=list[QuestionTypeCountResponse])
async def question_type_distribution(
    response: Response,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: CurrentUser,
    question_bank_id: str | None = Query(None),
    difficulty: str | None = Query(None, alias="difficulty_in"),
) -> list[QuestionTypeCountResponse]:
    """按题型返回可用题量（自己的题目 + 平台开放题库），供自动出题题型分布展示。

    用一条 GROUP BY 聚合替代"拉全部题目再前端计数"，刷新更快；可见范围与题目列表一致。
    """
    is_admin = await _is_question_admin(db, user)

    no_bank = question_bank_id == "__none__"
    bank_uuid = None
    if question_bank_id and not no_bank:
        bank_uuid = _parse_uuid_filter(question_bank_id, "question_bank_id")

    difficulties: list[int] = []
    if difficulty:
        for raw in difficulty.split(","):
            raw = raw.strip()
            if raw.isdigit():
                difficulties.append(int(raw))

    counts = await count_questions_by_type(
        db,
        user=user,
        is_platform_admin=is_admin,
        question_bank_id=bank_uuid,
        no_bank=no_bank,
        difficulties=difficulties or None,
    )
    response.headers["X-Total-Count"] = str(sum(counts.values()))
    return [QuestionTypeCountResponse(type=qtype, count=count) for qtype, count in counts.items()]


@questions_router.get("/{question_id}", response_model=QuestionResponse)
async def get_question(
    question_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: CurrentUser,
) -> QuestionResponse:
    is_admin = await _is_question_admin(db, user)
    question = await get_question_by_id(db, question_id, user=user, is_platform_admin=is_admin)
    if question is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found")
    return await _build_question_response(db, question)


@questions_router.post("/{question_id}/complete-answer", response_model=QuestionResponse)
async def complete_question_answer_endpoint(
    question_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: CurrentUser,
) -> QuestionResponse:
    """若题目缺少答案或解析，调用 AI 补全并持久化后返回。"""
    is_admin = await _is_question_admin(db, user)
    question = await get_question_by_id(db, question_id, user=user, is_platform_admin=is_admin)
    if question is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found")
    try:
        updated = await complete_question_answer_analysis(db, question)
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
    return await _build_question_response(db, updated)


@questions_router.post("", response_model=QuestionResponse, status_code=status.HTTP_201_CREATED)
async def create_question_endpoint(
    data: QuestionCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: Annotated[User, require_roles("admin", "platform_admin", "school_admin", "teacher", "evaluator")],
    request: Request,
) -> QuestionResponse:
    is_admin = await _is_question_admin(db, user)
    if data.question_bank_id is None and data.knowledge_point_ids:
        root_knowledge_point = await get_root_knowledge_point_for_questions(db, [data])
        if root_knowledge_point is not None:
            default_bank = await get_or_create_root_knowledge_question_bank(
                db,
                user_id=user.id,
                root_knowledge_point=root_knowledge_point,
            )
            data = data.model_copy(update={"question_bank_id": default_bank.id})
    await _ensure_can_write_question_bank(db, data.question_bank_id, user, is_admin)
    await _ensure_can_read_knowledge_points(db, data.knowledge_point_ids, user, is_admin)
    question = await create_question(db, data, user.id)
    await log_event(
        db,
        event_category=CATEGORY_QUESTION,
        event_type="question_create",
        user=user,
        target_type="question",
        target_id=question.id,
        metadata={
            "question_type": question.type.value if hasattr(question.type, "value") else str(question.type),
            "title": question.title,
            "question_bank_id": str(data.question_bank_id) if data.question_bank_id else None,
        },
        request=request,
    )
    await db.commit()
    return await _build_question_response(db, question)


@questions_router.put("/{question_id}", response_model=QuestionResponse)
async def update_question_endpoint(
    question_id: uuid.UUID,
    data: QuestionUpdate,
    background_tasks: BackgroundTasks,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: Annotated[User, require_roles("admin", "platform_admin", "school_admin", "teacher", "evaluator")],
) -> QuestionResponse:
    is_admin = await _is_question_admin(db, user)
    question = await get_question_by_id(db, question_id, user=user, is_platform_admin=is_admin)
    if question is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found")
    if not can_write_owned_resource(
        is_platform_admin=is_admin,
        current_user_id=user.id,
        owner_id=question.owner_id,
    ):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No permission to modify this question")
    update_data = data.model_dump(exclude_unset=True)
    if "question_bank_id" in update_data:
        await _ensure_can_write_question_bank(db, data.question_bank_id, user, is_admin)
    if "knowledge_point_ids" in update_data and data.knowledge_point_ids is not None:
        await _ensure_can_read_knowledge_points(db, data.knowledge_point_ids, user, is_admin)
    diff = None
    if await question_is_in_use(db, question.id):
        diff = diff_question_update(question, data)
        try:
            validate_in_use_question_update(question, diff)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=IN_USE_QUESTION_EDIT_ERROR) from exc
    updated = await update_question(db, question, data)
    await db.commit()
    if diff is not None and diff.regrade_fields:
        background_tasks.add_task(
            regrade_submitted_attempts_for_question_update,
            updated.id,
            set(diff.regrade_fields),
        )
    return await _build_question_response(db, updated)


@questions_router.post("/bulk-delete", response_model=QuestionBulkDeleteResponse)
async def bulk_delete_questions_endpoint(
    data: QuestionBulkDeleteRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: Annotated[User, require_roles("admin", "platform_admin", "school_admin", "teacher", "evaluator")],
) -> QuestionBulkDeleteResponse:
    is_admin = await _is_question_admin(db, user)
    question_ids = list(dict.fromkeys(data.question_ids))
    questions: list[Question] = []
    for question_id in question_ids:
        question = await get_question_by_id(db, question_id, user=user, is_platform_admin=is_admin)
        if question is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Some questions were not found")
        if not can_write_owned_resource(
            is_platform_admin=is_admin,
            current_user_id=user.id,
            owner_id=question.owner_id,
        ):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No permission to modify some questions")
        questions.append(question)

    for question in questions:
        await soft_delete_question(db, question)

    return QuestionBulkDeleteResponse(deleted=len(questions))


@questions_router.post("/bulk-move", response_model=QuestionBulkMoveResponse)
async def bulk_move_questions_endpoint(
    data: QuestionBulkMoveRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: Annotated[User, require_roles("admin", "platform_admin", "school_admin", "teacher", "evaluator")],
) -> QuestionBulkMoveResponse:
    is_admin = await _is_question_admin(db, user)
    await _ensure_can_write_question_bank(db, data.question_bank_id, user, is_admin)

    question_ids = list(dict.fromkeys(data.question_ids))
    questions: list[Question] = []
    for question_id in question_ids:
        question = await get_question_by_id(db, question_id, user=user, is_platform_admin=is_admin)
        if question is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Some questions were not found")
        if not can_write_owned_resource(
            is_platform_admin=is_admin,
            current_user_id=user.id,
            owner_id=question.owner_id,
        ):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No permission to modify some questions")
        questions.append(question)

    for question in questions:
        question.question_bank_id = data.question_bank_id

    await db.flush()
    return QuestionBulkMoveResponse(moved=len(questions))


@questions_router.delete("/{question_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_question_endpoint(
    question_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: Annotated[User, require_roles("admin", "platform_admin", "school_admin", "teacher", "evaluator")],
) -> None:
    is_admin = await _is_question_admin(db, user)
    question = await get_question_by_id(db, question_id, user=user, is_platform_admin=is_admin)
    if question is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found")
    if not can_write_owned_resource(
        is_platform_admin=is_admin,
        current_user_id=user.id,
        owner_id=question.owner_id,
    ):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No permission to modify this question")
    await soft_delete_question(db, question)


@questions_router.post("/import/analyze", response_model=QuestionImportAnalyzeResponse)
async def analyze_imported_question_endpoint(
    data: QuestionImportAnalyzeRequest,
    _user: Annotated[User, require_roles("admin", "teacher", "evaluator")],
) -> QuestionImportAnalyzeResponse:
    try:
        return await analyze_imported_question(data.question)
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except (json.JSONDecodeError, ValueError) as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"AI 返回格式无效：{exc}") from exc


@questions_router.post("/import/recognize", response_model=QuestionImportRecognizeResponse)
async def recognize_imported_question_endpoint(
    data: QuestionImportRecognizeRequest,
    _user: Annotated[User, require_roles("admin", "platform_admin", "school_admin", "teacher", "evaluator")],
) -> QuestionImportRecognizeResponse:
    try:
        return await recognize_imported_question(data.raw_text)
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except (json.JSONDecodeError, ValueError) as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"AI 返回格式无效：{exc}") from exc


@questions_router.post("/import/document-recognize", response_model=QuestionImportDocumentRecognizeResponse)
async def document_recognize_import_endpoint(
    data: QuestionImportDocumentRecognizeRequest,
    _user: Annotated[User, require_roles("admin", "platform_admin", "school_admin", "teacher", "evaluator")],
) -> QuestionImportDocumentRecognizeResponse:
    try:
        return await recognize_question_document(data)
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@questions_router.post("/import/pdf-recognize", response_model=QuestionImportDocumentRecognizeResponse)
async def pdf_recognize_endpoint(
    file: Annotated[UploadFile, File(...)],
    _user: Annotated[User, require_roles("admin", "platform_admin", "school_admin", "teacher", "evaluator")],
) -> QuestionImportDocumentRecognizeResponse:
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="仅支持 PDF 文件")
    try:
        file_bytes = await file.read()
        from app.questions.service import recognize_pdf_with_ai
        return await recognize_pdf_with_ai(file_bytes, file.filename or "upload.pdf")
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@questions_router.post("/import/docx-recognize", response_model=QuestionImportDocumentRecognizeResponse)
async def docx_recognize_endpoint(
    file: Annotated[UploadFile, File(...)],
    _user: Annotated[User, require_roles("admin", "platform_admin", "school_admin", "teacher", "evaluator")],
) -> QuestionImportDocumentRecognizeResponse:
    if not file.filename or not file.filename.lower().endswith(".docx"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="仅支持 DOCX 文件")
    try:
        file_bytes = await file.read()
        from app.questions.service import recognize_docx_with_ai
        return await recognize_docx_with_ai(file_bytes, file.filename or "upload.docx")
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@questions_router.post("/import/document-recognize-visual", response_model=QuestionImportDocumentRecognizeResponse)
async def document_recognize_visual_endpoint(
    file: Annotated[UploadFile, File(...)],
    _user: Annotated[User, require_roles("admin", "platform_admin", "school_admin", "teacher", "evaluator")],
) -> QuestionImportDocumentRecognizeResponse:
    try:
        file_bytes = await file.read()
        drafts, summary = await recognize_docx_visual(file_bytes)
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    return QuestionImportDocumentRecognizeResponse(
        mode=ImportRecognitionMode.VISUAL,
        summary=summary,
        drafts=drafts,
    )


@questions_router.post("/import/re-recognize", response_model=QuestionImportDraft)
async def re_recognize_import_draft_endpoint(
    data: QuestionImportRecognizeRequest,
    _user: Annotated[User, require_roles("admin", "platform_admin", "school_admin", "teacher", "evaluator")],
) -> QuestionImportDraft:
    draft = build_import_draft_from_segment(data.raw_text, boundary_confidence="low")
    return await complete_import_draft_with_ai(draft)


@questions_router.post("/bulk", response_model=QuestionBulkCreateResponse, status_code=status.HTTP_201_CREATED)
async def bulk_create_questions_endpoint(
    data: QuestionBulkCreateRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: Annotated[User, require_roles("admin", "platform_admin", "school_admin", "teacher", "evaluator")],
    request: Request,
) -> QuestionBulkCreateResponse:
    is_admin = await _is_question_admin(db, user)
    bank_ids = {question.question_bank_id for question in data.questions if question.question_bank_id is not None}
    for bank_id in bank_ids:
        await _ensure_can_write_question_bank(db, bank_id, user, is_admin)
    knowledge_point_ids = {
        knowledge_point_id
        for question in data.questions
        for knowledge_point_id in question.knowledge_point_ids
    }
    await _ensure_can_read_knowledge_points(db, list(knowledge_point_ids), user, is_admin)
    # /bulk 同时服务导入与 AI 生成，来源由调用方在 QuestionCreate.source 指定。
    result = await bulk_create_questions(db, data.questions, user.id)
    await log_event(
        db,
        event_category=CATEGORY_QUESTION,
        event_type="question_import",
        user=user,
        metadata={
            "submitted": len(data.questions),
            "created": result.created,
            "existing": result.existing,
            "failed": result.failed,
        },
        request=request,
    )
    await db.commit()
    return QuestionBulkCreateResponse(
        created=result.created,
        existing=result.existing,
        failed=result.failed,
        enriched=result.enriched,
    )


@questions_router.post(
    "/save-generated-to-course-bank",
    response_model=SaveGeneratedToCourseBankResponse,
    status_code=status.HTTP_201_CREATED,
)
async def save_generated_to_course_bank_endpoint(
    data: SaveGeneratedToCourseBankRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: CurrentUser,
) -> SaveGeneratedToCourseBankResponse:
    is_admin = await _is_question_admin(db, user)
    knowledge_point_ids = {
        knowledge_point_id
        for question in data.questions
        for knowledge_point_id in question.knowledge_point_ids
    }
    try:
        await _ensure_can_read_knowledge_points(db, list(knowledge_point_ids), user, is_admin)
    except HTTPException as exc:
        if exc.status_code == status.HTTP_404_NOT_FOUND:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="No permission to read some knowledge points",
            ) from exc
        raise
    result = await save_generated_questions_to_default_course_bank(db, data.questions, user.id)
    return SaveGeneratedToCourseBankResponse(
        created=result.created,
        existing=result.existing,
        failed=result.failed,
        created_question_ids=[str(question_id) for question_id in result.created_question_ids],
    )


@questions_router.post(
    "/import/bulk-create-job",
    response_model=QuestionImportBulkCreateJobResponse,
    status_code=status.HTTP_201_CREATED,
)
async def import_bulk_create_job_endpoint(
    data: QuestionImportBulkCreateJobRequest,
    background_tasks: BackgroundTasks,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: Annotated[User, require_roles("admin", "platform_admin", "school_admin", "teacher", "evaluator")],
) -> QuestionImportBulkCreateJobResponse:
    is_admin = await _is_question_admin(db, user)
    bank_ids = {question.question_bank_id for question in data.questions if question.question_bank_id is not None}
    for bank_id in bank_ids:
        await _ensure_can_write_question_bank(db, bank_id, user, is_admin)
    root_knowledge_point_id = data.root_knowledge_point_id
    if root_knowledge_point_id is None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="root_knowledge_point_id is required")
    knowledge_point_ids = {root_knowledge_point_id}
    knowledge_point_ids.update(
        knowledge_point_id
        for question in data.questions
        for knowledge_point_id in question.knowledge_point_ids
    )
    await _ensure_can_read_knowledge_points(db, list(knowledge_point_ids), user, is_admin)

    # 题目随课程进入时未显式选题库的，落入该主知识（课程）对应的默认题库。
    # 每位教师使用自己的私有题库，并立即关联课程，导入完成后即可在课程中查看。
    root_kp = await db.get(KnowledgePoint, root_knowledge_point_id)
    default_bank = None
    if root_kp is not None:
        default_bank = await get_or_create_root_knowledge_question_bank(
            db, user_id=user.id, root_knowledge_point=root_kp
        )
        data.questions = [
            q if q.question_bank_id is not None else q.model_copy(update={"question_bank_id": default_bank.id})
            for q in data.questions
        ]

    # 课程/批量导入入库的题目统一标记为"导入"来源。
    data.questions = [
        question.model_copy(update={
            "source": QuestionSource.IMPORTED,
            "knowledge_point_ids": question.knowledge_point_ids or [root_knowledge_point_id],
        })
        for question in data.questions
    ]
    result = await bulk_create_questions_fast(db, data.questions, user.id)
    # 重复导入：已存在于题库的题目（被去重跳过创建）若还没挂到本课程，补挂到课程根，
    # 使其出现在课程题目列表中；已在课程子树内的则跳过。
    adopted = 0
    if root_kp is not None and result.existing_question_ids:
        _, adopted = await link_existing_questions_to_course(
            db, result.existing_question_ids, root_kp, default_bank
        )
    job = await create_question_import_job(db, user_id=user.id, total_count=result.created)
    job.created_question_ids = [str(question_id) for question_id in result.created_question_ids]
    await db.flush()
    await db.commit()

    if result.created_question_ids and not data.skip_knowledge_matching:
        background_tasks.add_task(
            process_question_import_job,
            job_id=job.id,
            user_id=user.id,
            root_knowledge_point_id=root_knowledge_point_id,
            questions=[question.model_dump() for question in result.created_questions],
        )
    else:
        # skip_knowledge_matching 时题目已自带知识点（created 为 0 也属正常完成），直接收尾。
        job.status = QuestionImportJobStatus.COMPLETED
        job.completed_at = datetime.now(timezone.utc)
        await db.commit()
    return QuestionImportBulkCreateJobResponse(
        job_id=job.id,
        created=result.created,
        existing=result.existing,
        failed=result.failed,
        enriched=result.enriched,
        adopted=adopted,
        status=job.status,
    )


@questions_router.get("/import/jobs/{job_id}", response_model=QuestionImportJobResponse)
async def get_question_import_job_endpoint(
    job_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: CurrentUser,
) -> QuestionImportJobResponse:
    job = await get_question_import_job_by_id(db, job_id, user_id=user.id)
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question import job not found")
    return QuestionImportJobResponse.model_validate(job)


@questions_router.post(
    "/import/match-create",
    response_model=QuestionImportMatchCreateResponse,
    status_code=status.HTTP_201_CREATED,
)
async def import_match_create_endpoint(
    data: QuestionImportMatchCreateRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: Annotated[User, require_roles("admin", "platform_admin", "school_admin", "teacher", "evaluator")],
) -> QuestionImportMatchCreateResponse:
    is_admin = await _is_question_admin(db, user)
    await _ensure_can_write_question_bank(db, data.question.question_bank_id, user, is_admin)
    root_knowledge_point_id = data.root_knowledge_point_id
    if root_knowledge_point_id is None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="root_knowledge_point_id is required")
    question, matched = await match_and_create_import_question(db, data.question, root_knowledge_point_id, user.id)
    return QuestionImportMatchCreateResponse(
        question_id=question.id,
        matched_knowledge_point_ids=[kp.id for kp in matched],
        matched_knowledge_point_names=[kp.name for kp in matched],
    )


@questions_router.post("/import/enhance-drafts")
async def enhance_import_drafts_endpoint(
    data: QuestionImportEnhanceDraftsRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: Annotated[User, require_roles("admin", "platform_admin", "school_admin", "teacher", "evaluator")],
):
    """Batch-enhance import drafts: AI answer completion/check + knowledge point matching."""
    result = await enhance_import_drafts(
        db,
        data.drafts,
        data.root_knowledge_point_id,
        mode=data.mode,
    )
    return {"drafts": [d.model_dump() for d in result]}


@questions_router.post("/import/enhance-drafts-stream")
async def enhance_import_drafts_stream_endpoint(
    data: QuestionImportEnhanceDraftsRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: Annotated[User, require_roles("admin", "platform_admin", "school_admin", "teacher", "evaluator")],
):
    """Stream-enhanced version: SSE per-draft results with real-time progress."""
    total = len(data.drafts)

    async def event_stream():
        answers_completed = 0
        analyses_completed = 0
        doubts_flagged = 0
        kps_matched = 0

        async for index, result in enhance_import_drafts_stream(
            db,
            data.drafts,
            data.root_knowledge_point_id,
            mode=data.mode,
        ):
            if result.answer_text:
                answers_completed += 1
            if result.analysis:
                analyses_completed += 1
            if result.doubt:
                doubts_flagged += 1
            if result.suggested_knowledge_points:
                kps_matched += 1

            payload = json.dumps({
                "type": "progress",
                "index": index,
                "total": total,
                "draft_id": result.draft_id,
                "answer_text": result.answer_text,
                "analysis": result.analysis,
                "doubt": result.doubt,
                "doubt_reason": result.doubt_reason,
                "suggested_knowledge_points": [
                    {"id": str(kp.id), "name": kp.name}
                    for kp in result.suggested_knowledge_points
                ],
                "answers_completed": answers_completed,
                "analyses_completed": analyses_completed,
                "doubts_flagged": doubts_flagged,
                "kps_matched": kps_matched,
            }, ensure_ascii=False)
            yield f"data: {payload}\n\n"

        done = json.dumps({
            "type": "done",
            "answers_completed": answers_completed,
            "analyses_completed": analyses_completed,
            "doubts_flagged": doubts_flagged,
            "kps_matched": kps_matched,
        }, ensure_ascii=False)
        yield f"data: {done}\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


# --- Tags ---

@tags_router.get("", response_model=list[TagResponse])
async def list_tags_endpoint(
    request: Request,
    response: Response,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser,
    pagination: Annotated[PaginationParams, Depends(parse_pagination)],
    question_bank_id: str | None = None,
) -> list[TagResponse]:
    from app.questions.models import Tag
    from sqlalchemy import func, select

    count_base = (
        select(question_tags.c.tag_id, func.count().label("cnt"))
        .join(Question, Question.id == question_tags.c.question_id)
        .where(Question.deleted_at.is_(None))
    )
    if question_bank_id == "__none__":
        count_base = count_base.where(Question.question_bank_id.is_(None))
    elif question_bank_id:
        count_base = count_base.where(Question.question_bank_id == question_bank_id)
    count_subq = count_base.group_by(question_tags.c.tag_id).subquery()

    filters = parse_filters(request, Tag)
    # question_bank_id is handled via the count subquery, not as a Tag column filter
    filters.pop("question_bank_id", None)

    base_query = (
        select(Tag)
        .where(Tag.deleted_at.is_(None))
    )
    filtered_query = apply_filters(base_query, filters, Tag)
    total = await get_total_count(db, filtered_query)
    response.headers["X-Total-Count"] = str(total)

    full_query = (
        select(Tag, func.coalesce(count_subq.c.cnt, 0).label("question_count"))
        .outerjoin(count_subq, Tag.id == count_subq.c.tag_id)
        .where(Tag.deleted_at.is_(None))
    )
    full_query = apply_filters(full_query, filters, Tag)
    full_query = apply_pagination(full_query, pagination, Tag)

    result = await db.execute(full_query)
    rows = result.all()
    return [
        TagResponse(
            **{**TagResponse.model_validate(row[0]).model_dump(), "question_count": row[1]}
        )
        for row in rows
    ]


@tags_router.post("", response_model=TagResponse, status_code=status.HTTP_201_CREATED)
async def create_tag_endpoint(
    data: TagCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: CurrentUser,
) -> TagResponse:
    from app.questions.models import TagType
    if data.type != TagType.CUSTOM:
        # Standard tags require admin or teacher role via RBAC
        if not await user_has_role(db, user.id, "platform_admin", "school_admin", "teacher", "evaluator"):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
    tag = await create_tag(db, data)
    return TagResponse.model_validate(tag)


@tags_router.patch("/{tag_id}", response_model=TagResponse)
async def update_tag_endpoint(
    tag_id: uuid.UUID,
    data: TagUpdate,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: CurrentUser,
) -> TagResponse:
    from app.questions.models import TagType
    existing = await get_tag_by_id(db, tag_id)
    if existing is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tag not found")
    if existing.type != TagType.CUSTOM:
        if not await user_has_role(db, user.id, "platform_admin", "school_admin", "teacher", "evaluator"):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
    tag = await update_tag(db, tag_id, data)
    if tag is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tag not found")
    return TagResponse.model_validate(tag)


@tags_router.delete("/{tag_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_tag_endpoint(
    tag_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: CurrentUser,
) -> None:
    from app.questions.models import TagType
    existing = await get_tag_by_id(db, tag_id)
    if existing is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tag not found")
    if existing.type != TagType.CUSTOM:
        if not await user_has_role(db, user.id, "platform_admin", "school_admin", "teacher", "evaluator"):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
    await delete_tag(db, tag_id)


# --- KnowledgePoints ---

@knowledge_points_router.get("", response_model=list[KnowledgePointResponse])
async def list_knowledge_points_endpoint(
    db: Annotated[AsyncSession, Depends(get_db)],
    user: CurrentUser,
) -> list[KnowledgePointResponse]:
    is_admin = await _is_question_admin(db, user)
    kps = await list_knowledge_points(db, user=user, is_platform_admin=is_admin)
    return [KnowledgePointResponse.model_validate(kp) for kp in kps]


@knowledge_points_router.post("", response_model=KnowledgePointResponse, status_code=status.HTTP_201_CREATED)
async def create_knowledge_point_endpoint(
    data: KnowledgePointCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: Annotated[User, require_roles("admin", "platform_admin", "school_admin", "teacher", "evaluator")],
) -> KnowledgePointResponse:
    is_admin = await _is_question_admin(db, user)
    await _ensure_can_write_knowledge_point(db, data.parent_id, user, is_admin)
    kp = await create_knowledge_point(db, data, user.id)
    return KnowledgePointResponse.model_validate(kp)


# --- QuestionBanks ---

@question_banks_router.get("", response_model=list[QuestionBankResponse])
async def list_question_banks_endpoint(
    response: Response,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: CurrentUser,
) -> list[QuestionBankResponse]:
    is_admin = await _is_question_admin(db, user)
    rows, no_bank_count = await list_question_banks(db, user=user, is_platform_admin=is_admin)
    response.headers["X-No-Bank-Count"] = str(no_bank_count)
    return [
        _build_question_bank_response(
            row["bank"],
            question_count=row["question_count"],
            owner_username=row["owner_username"],
            owner_full_name=row["owner_full_name"],
        )
        for row in rows
    ]


@question_banks_router.post("", response_model=QuestionBankResponse, status_code=status.HTTP_201_CREATED)
async def create_question_bank_endpoint(
    data: QuestionBankCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: Annotated[User, require_roles("admin", "platform_admin", "school_admin", "teacher", "evaluator")],
) -> QuestionBankResponse:
    bank = await create_question_bank(db, data, user.id)
    return _build_question_bank_response(
        bank,
        owner_username=user.username,
        owner_full_name=user.full_name,
    )


@question_banks_router.post("/ensure-course-bank", response_model=QuestionBankResponse)
async def ensure_course_question_bank_endpoint(
    db: Annotated[AsyncSession, Depends(get_db)],
    user: CurrentUser,
) -> QuestionBankResponse:
    bank = await get_or_create_named_private_question_bank(
        db,
        user_id=user.id,
        name="课程题库",
        description="课程学习资料关联的智能出题结果",
    )
    return _build_question_bank_response(
        bank,
        owner_username=user.username,
        owner_full_name=user.full_name,
    )


@question_banks_router.post("/{bank_id}/clear", response_model=QuestionBankClearResponse)
async def clear_question_bank_questions_endpoint(
    bank_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: Annotated[User, require_roles("admin", "platform_admin", "school_admin", "teacher", "evaluator")],
) -> QuestionBankClearResponse:
    is_admin = await _is_question_admin(db, user)
    bank = await get_question_bank_by_id(db, bank_id)
    if bank is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question bank not found")
    if not can_read_shared_resource(
        is_platform_admin=is_admin,
        current_user_id=user.id,
        owner_id=bank.owner_id,
        visibility=bank.visibility,
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question bank not found")
    if not can_write_owned_resource(
        is_platform_admin=is_admin,
        current_user_id=user.id,
        owner_id=bank.owner_id,
    ):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No permission to modify this question bank")

    result = await clear_question_bank_questions(db, bank)
    return QuestionBankClearResponse(**result)


@question_banks_router.delete("/{bank_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_question_bank_endpoint(
    bank_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: Annotated[User, require_roles("admin", "platform_admin", "school_admin", "teacher", "evaluator")],
) -> None:
    is_admin = await _is_question_admin(db, user)
    bank = await get_question_bank_by_id(db, bank_id)
    if bank is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question bank not found")
    if not can_read_shared_resource(
        is_platform_admin=is_admin,
        current_user_id=user.id,
        owner_id=bank.owner_id,
        visibility=bank.visibility,
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question bank not found")
    if not can_write_owned_resource(
        is_platform_admin=is_admin,
        current_user_id=user.id,
        owner_id=bank.owner_id,
    ):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No permission to modify this question bank")
    await soft_delete_question_bank(db, bank)
