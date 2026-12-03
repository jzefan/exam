from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import require_roles
from app.auth.models import User
from app.database import get_db
from app.surveys import service
from app.surveys.models import Survey, SurveyResponse
from app.surveys.schemas import (
    Notes,
    PublicSurvey,
    Revision,
    Submission,
    Suggestion,
    SuggestionRequest,
    SurveyDraft,
    SurveyEdit,
    SurveyListItem,
    TeacherSurvey,
)

router = APIRouter(prefix="/teacher/surveys", tags=["teacher-surveys"])
public = APIRouter(prefix="/public/surveys", tags=["public-surveys"])
DB = Annotated[AsyncSession, Depends(get_db)]
Teacher = Annotated[User, require_roles("teacher")]


async def owned_survey(survey_id: UUID, user: Teacher, db: DB) -> Survey:
    survey = await db.scalar(select(Survey).where(Survey.id == survey_id, Survey.owner_id == user.id))
    if survey is None:
        raise HTTPException(404, "问卷不存在")
    return survey


Owned = Annotated[Survey, Depends(owned_survey)]


async def change(db: AsyncSession, survey: Survey, revision: int, **values) -> Survey:
    if revision != survey.revision:
        raise HTTPException(409, "问卷已在其他页面更新，请刷新后重试")
    stmt = (
        update(Survey)
        .where(Survey.id == survey.id, Survey.revision == revision)
        .values(**values, revision=revision + 1)
        .returning(Survey)
    )
    changed = await db.scalar(stmt.execution_options(populate_existing=True))
    if changed is None:
        raise HTTPException(409, "问卷已在其他页面更新，请刷新后重试")
    return changed


@router.get("", response_model=list[SurveyListItem])
async def list_surveys(user: Teacher, db: DB):
    count = select(func.count()).where(SurveyResponse.survey_id == Survey.id).scalar_subquery()
    stmt = (
        select(Survey.id, Survey.title, Survey.status, Survey.updated_at, count.label("response_count"))
        .where(Survey.owner_id == user.id)
        .order_by(Survey.updated_at.desc(), Survey.id)
    )
    return (await db.execute(stmt)).mappings().all()


@router.post("", response_model=TeacherSurvey, status_code=201)
async def create_survey(payload: SurveyDraft, user: Teacher, db: DB):
    survey = Survey(owner_id=user.id, **payload.survey_fields())
    db.add(survey)
    await db.flush()
    return survey


@router.post("/suggest", response_model=Suggestion)
async def suggest_question(payload: SuggestionRequest, user: Teacher, db: DB):
    return await service.suggest(db, user.id, payload)


@router.get("/{survey_id}", response_model=TeacherSurvey)
async def detail(survey: Owned):
    return survey


@router.put("/{survey_id}", response_model=TeacherSurvey)
async def edit(payload: SurveyEdit, survey: Owned, db: DB):
    if survey.status != "draft":
        raise HTTPException(409, "发布后的问卷已锁定题目")
    return await change(db, survey, payload.revision, **payload.survey_fields())


@router.post("/{survey_id}/close", response_model=TeacherSurvey)
async def close(payload: Revision, survey: Owned, db: DB):
    if survey.status != "open":
        raise HTTPException(409, "问卷未在收集中")
    return await change(db, survey, payload.revision, status="closed")


@router.get("/{survey_id}/results")
async def results(survey: Owned, db: DB):
    return await service.summarize(db, survey)


@router.get("/{survey_id}/responses")
async def responses(survey: Owned, db: DB, offset: Annotated[int, Query(ge=0)] = 0):
    stmt = (
        select(SurveyResponse.created_at, SurveyResponse.answers)
        .where(SurveyResponse.survey_id == survey.id)
        .order_by(SurveyResponse.created_at.desc(), SurveyResponse.submission_key)
        .offset(offset)
        .limit(10)
    )
    return (await db.execute(stmt)).mappings().all()


@router.put("/{survey_id}/notes", response_model=TeacherSurvey)
async def save_notes(payload: Notes, survey: Owned, db: DB):
    return await change(db, survey, payload.revision, teacher_notes=payload.teacher_notes)


@router.post("/{survey_id}/analyze", response_model=TeacherSurvey)
async def analyze(payload: Revision, survey: Owned, db: DB):
    if survey.revision != payload.revision:
        raise HTTPException(409, "问卷已更新，请刷新后重试")
    analysis, count = await service.analyze(db, survey)
    return await change(db, survey, payload.revision, ai_analysis=analysis, analyzed_count=count)


async def shared_survey(db: AsyncSession, code: str, *, lock: bool = False) -> Survey:
    stmt = select(Survey).where(Survey.share_code == code, Survey.status != "draft")
    survey = await db.scalar(stmt.with_for_update() if lock else stmt)
    if survey is None:
        raise HTTPException(404, "问卷链接无效或尚未发布")
    return survey


@public.get("/{code}", response_model=PublicSurvey)
async def public_form(code: str, db: DB):
    survey = await shared_survey(db, code)
    if survey.status == "closed":
        raise HTTPException(410, "本问卷已停止收集")
    return survey


@public.post("/{code}", status_code=204)
async def submit(code: str, payload: Submission, db: DB):
    survey = await shared_survey(db, code, lock=True)
    answers = service.validate_answers(survey, payload)
    previous = await db.get(SurveyResponse, (survey.id, payload.submission_key))
    if previous:
        if previous.answers != answers:
            raise HTTPException(409, "本次答卷已提交")
        return
    if survey.status != "open":
        raise HTTPException(410, "本问卷已停止收集")
    db.add(SurveyResponse(survey_id=survey.id, submission_key=payload.submission_key, answers=answers))
    await db.flush()
