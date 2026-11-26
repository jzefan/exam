"""API routes for the job-course graph workspace."""

import uuid
from dataclasses import dataclass
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import CurrentUser
from app.database import get_db
from app.job_models.graph_analytics import get_job_analysis
from app.job_models.graph_schemas import (
    GraphCourseFocusResponse,
    GraphJobAnalysis,
    GraphJobFocusResponse,
    GraphKnowledgePointSkill,
    GraphLayoutPayload,
    GraphLayoutSaveRequest,
    GraphOverviewResponse,
    GraphSkillCourseMapping,
    GraphSkillDetailResponse,
    GraphSkillMappingWrite,
    SkillCourseMappingCreate,
)
from app.job_models.graph_service import (
    GraphConflictError,
    GraphNotFoundError,
    GraphPermissionError,
    GraphValidationError,
    create_skill_course_mapping,
    delete_skill_course_mapping,
    get_course_focus,
    get_graph_overview,
    get_job_focus,
    get_knowledge_point_skills,
    get_skill_detail,
    save_graph_layout,
    save_skill_mapping,
)
from app.rbac.dependencies import CurrentOrgId
from app.rbac.service import get_user_organizations, get_user_permissions

router = APIRouter()
DbSession = Annotated[AsyncSession, Depends(get_db)]


@dataclass(frozen=True)
class SkillGraphAccess:
    is_admin: bool
    can_edit_job_model: bool
    can_edit_mappings: bool
    can_read_questions: bool
    can_read_assessments: bool


ADMIN_ROLES = {"platform_admin", "school_admin", "admin"}


async def _graph_org_roles(db: AsyncSession, user_id: uuid.UUID, org_id: uuid.UUID) -> set[str]:
    memberships = await get_user_organizations(db, user_id)
    return {membership.role.name for membership in memberships if membership.org_id == org_id}


async def _skill_graph_access(db: DbSession, user: CurrentUser, org_id: CurrentOrgId) -> SkillGraphAccess:
    permissions = await get_user_permissions(db, user.id, org_id)
    granted = {(permission.resource, permission.action) for permission in permissions}
    if ("job_model", "read") not in granted:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="当前角色无权查看岗位技能")
    can_edit_job_model = ("job_model", "update") in granted
    return SkillGraphAccess(
        is_admin=bool(ADMIN_ROLES & await _graph_org_roles(db, user.id, org_id)),
        can_edit_job_model=can_edit_job_model,
        can_edit_mappings=can_edit_job_model or ("course", "update") in granted,
        can_read_questions=("question", "read") in granted,
        can_read_assessments=("exam", "read") in granted,
    )


SkillAccess = Annotated[SkillGraphAccess, Depends(_skill_graph_access)]


@router.get("/overview", response_model=GraphOverviewResponse)
async def graph_overview(
    db: DbSession,
    user: CurrentUser,
    org_id: CurrentOrgId,
) -> GraphOverviewResponse:
    roles = await _graph_org_roles(db, user.id, org_id)
    if not roles:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="当前账号无权查看该组织图谱")
    return await get_graph_overview(db, org_id=org_id, user_id=user.id, is_admin=bool(ADMIN_ROLES & roles))


@router.get("/skills/{skill_id}", response_model=GraphSkillDetailResponse)
async def graph_skill_detail(
    skill_id: uuid.UUID,
    db: DbSession,
    user: CurrentUser,
    org_id: CurrentOrgId,
    access: SkillAccess,
) -> GraphSkillDetailResponse:
    try:
        return await get_skill_detail(
            db,
            org_id=org_id,
            user_id=user.id,
            skill_id=skill_id,
            is_admin=access.is_admin,
            can_edit_mappings=access.can_edit_mappings,
            can_read_questions=access.can_read_questions,
            can_read_assessments=access.can_read_assessments,
        )
    except GraphNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get("/knowledge-points/{knowledge_point_id}/skills", response_model=list[GraphKnowledgePointSkill])
async def graph_knowledge_point_skills(
    knowledge_point_id: uuid.UUID,
    db: DbSession,
    user: CurrentUser,
    org_id: CurrentOrgId,
    access: SkillAccess,
) -> list[GraphKnowledgePointSkill]:
    try:
        return await get_knowledge_point_skills(
            db, knowledge_point_id=knowledge_point_id, org_id=org_id, user_id=user.id, is_admin=access.is_admin,
        )
    except GraphNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get("/jobs/{job_model_id}/analysis", response_model=GraphJobAnalysis)
async def graph_job_analysis(
    job_model_id: uuid.UUID,
    db: DbSession,
    user: CurrentUser,
    org_id: CurrentOrgId,
    access: SkillAccess,
) -> GraphJobAnalysis:
    try:
        return await get_job_analysis(
            db,
            job_model_id=job_model_id,
            org_id=org_id,
            user_id=user.id,
            is_admin=access.is_admin,
            can_read_assessments=access.can_read_assessments,
        )
    except GraphNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.put("/skills/{skill_id}/mappings", status_code=status.HTTP_204_NO_CONTENT)
async def save_skill_mapping_endpoint(
    skill_id: uuid.UUID,
    body: GraphSkillMappingWrite,
    db: DbSession,
    user: CurrentUser,
    org_id: CurrentOrgId,
    access: SkillAccess,
) -> Response:
    if not access.can_edit_mappings:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="当前角色无权补录映射")
    try:
        await save_skill_mapping(
            db,
            org_id=org_id,
            user_id=user.id,
            skill_id=skill_id,
            is_admin=access.is_admin,
            can_edit_job_model=access.can_edit_job_model,
            data=body,
        )
    except GraphNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except GraphPermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except GraphValidationError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/jobs/{job_model_id}", response_model=GraphJobFocusResponse)
async def graph_job_focus(
    job_model_id: uuid.UUID,
    db: DbSession,
    _user: CurrentUser,
    org_id: CurrentOrgId,
) -> GraphJobFocusResponse:
    try:
        return await get_job_focus(db, org_id=org_id, job_model_id=job_model_id)
    except GraphNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get("/courses/{course_root_id}", response_model=GraphCourseFocusResponse)
async def graph_course_focus(
    course_root_id: uuid.UUID,
    db: DbSession,
    _user: CurrentUser,
    org_id: CurrentOrgId,
) -> GraphCourseFocusResponse:
    try:
        return await get_course_focus(db, org_id=org_id, course_root_id=course_root_id)
    except GraphNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post(
    "/skill-course-mappings",
    response_model=GraphSkillCourseMapping,
    status_code=status.HTTP_201_CREATED,
)
async def create_skill_course_mapping_endpoint(
    body: SkillCourseMappingCreate,
    db: DbSession,
    user: CurrentUser,
    org_id: CurrentOrgId,
) -> GraphSkillCourseMapping:
    try:
        mapping = await create_skill_course_mapping(
            db,
            org_id=org_id,
            user_id=user.id,
            data=body,
        )
    except GraphNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except GraphValidationError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    except GraphConflictError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    await db.commit()
    return mapping


@router.delete("/skill-course-mappings/{mapping_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_skill_course_mapping_endpoint(
    mapping_id: uuid.UUID,
    db: DbSession,
    _user: CurrentUser,
    org_id: CurrentOrgId,
) -> Response:
    try:
        await delete_skill_course_mapping(db, org_id=org_id, mapping_id=mapping_id)
    except GraphNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/layouts/{scope_type}/{scope_id}", response_model=GraphLayoutPayload)
async def save_graph_layout_endpoint(
    scope_type: str,
    scope_id: uuid.UUID,
    body: GraphLayoutSaveRequest,
    db: DbSession,
    user: CurrentUser,
    org_id: CurrentOrgId,
) -> GraphLayoutPayload:
    try:
        layout = await save_graph_layout(
            db,
            org_id=org_id,
            user_id=user.id,
            scope_type=scope_type,
            scope_id=scope_id,
            layout_json=body.layout_json,
        )
    except GraphValidationError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    await db.commit()
    return layout
