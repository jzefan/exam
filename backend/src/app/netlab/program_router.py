import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import CurrentUser
from app.auth.models import User
from app.database import get_db
from app.exams.time_utils import coerce_persisted_exam_datetime_to_utc as as_utc
from app.learning.models import KnowledgePoint
from app.netlab.curriculum import TOPIC_MAP
from app.netlab.models import CourseLabProgram, LabProgram, LabProgramTopic
from app.netlab.task_schemas import (
    CourseLabProgramsOut,
    CourseLabProgramsUpdate,
    LabProgramCreate,
    LabProgramOut,
    LabProgramTopicIn,
    LabProgramTopicOut,
    LabProgramUpdate,
)
from app.rbac.models import Role, UserOrganization
from app.teacher_courses.access import course_read_filter

router = APIRouter()
DB = Annotated[AsyncSession, Depends(get_db)]
ADMIN_ROLES = ("platform_admin", "school_admin", "admin", "enterprise_admin")
TEACHER_ROLES = ("teacher", "evaluator", "examiner")

BUILTIN_NETLAB_TOPIC_COUNT = sum(1 for _, topic in TOPIC_MAP.values() if not topic["is_sandbox"])


async def _require_staff_role(db: AsyncSession, user: User) -> tuple[bool, set[str]]:
    role_rows = (
        await db.execute(
            select(Role.name)
            .join(UserOrganization, UserOrganization.role_id == Role.id)
            .where(UserOrganization.user_id == user.id, Role.deleted_at.is_(None))
        )
    ).scalars().all()
    roles = set(role_rows)
    is_admin = bool(roles & set(ADMIN_ROLES))
    if not (is_admin or (roles & set(TEACHER_ROLES))):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="无权访问实训管理")
    return is_admin, roles


async def ensure_builtin_netlab_program(db: AsyncSession) -> None:
    existing = await db.scalar(
        select(LabProgram.id).where(LabProgram.kind == "builtin_netlab").limit(1)
    )
    if existing is None:
        db.add(
            LabProgram(
                name="网络实训",
                description="计算机网络分层实验、协议抓包与 Linux 虚拟机实训平台",
                category="计算机网络",
                kind="builtin_netlab",
                entry_path="/netlab",
                is_builtin=True,
            )
        )
        await db.flush()


async def build_program_out_list(db: AsyncSession, programs: list[LabProgram]) -> list[LabProgramOut]:
    if not programs:
        return []
    program_ids = [p.id for p in programs]
    topic_rows = (
        await db.scalars(
            select(LabProgramTopic)
            .where(
                LabProgramTopic.program_id.in_(program_ids),
                LabProgramTopic.deleted_at.is_(None),
            )
            .order_by(LabProgramTopic.sort_order, LabProgramTopic.created_at, LabProgramTopic.id)
        )
    ).all()
    topics_by_program: dict[uuid.UUID, list[LabProgramTopicOut]] = {}
    for t in topic_rows:
        topics_by_program.setdefault(t.program_id, []).append(
            LabProgramTopicOut(
                id=t.id,
                title=t.title,
                chapter_title=t.chapter_title,
                description=t.description,
                sort_order=t.sort_order,
            )
        )

    assoc_counts = dict(
        (
            await db.execute(
                select(CourseLabProgram.program_id, func.count(CourseLabProgram.id))
                .join(KnowledgePoint, KnowledgePoint.id == CourseLabProgram.course_id)
                .where(
                    CourseLabProgram.program_id.in_(program_ids),
                    CourseLabProgram.deleted_at.is_(None),
                    KnowledgePoint.deleted_at.is_(None),
                )
                .group_by(CourseLabProgram.program_id)
            )
        ).all()
    )

    result: list[LabProgramOut] = []
    for p in programs:
        topics = topics_by_program.get(p.id, [])
        topic_count = BUILTIN_NETLAB_TOPIC_COUNT if p.kind == "builtin_netlab" else len(topics)
        result.append(
            LabProgramOut(
                id=p.id,
                name=p.name,
                description=p.description,
                category=p.category,
                kind=p.kind,
                entry_path=p.entry_path,
                is_builtin=p.is_builtin,
                topic_count=topic_count,
                associated_course_count=int(assoc_counts.get(p.id, 0)),
                topics=topics,
                created_at=as_utc(p.created_at),
            )
        )
    return result


async def _sync_program_topics(
    db: AsyncSession, program_id: uuid.UUID, topics: list[LabProgramTopicIn]
) -> None:
    await db.execute(
        delete(LabProgramTopic).where(LabProgramTopic.program_id == program_id)
    )
    for idx, item in enumerate(topics):
        db.add(
            LabProgramTopic(
                program_id=program_id,
                title=item.title.strip(),
                chapter_title=item.chapter_title.strip() or "实训课题",
                description=item.description.strip(),
                sort_order=idx,
            )
        )


@router.get("/programs", response_model=list[LabProgramOut])
async def list_lab_programs(user: CurrentUser, db: DB):
    await _require_staff_role(db, user)
    await ensure_builtin_netlab_program(db)
    programs = (
        await db.scalars(
            select(LabProgram)
            .where(LabProgram.deleted_at.is_(None))
            .order_by(LabProgram.is_builtin.desc(), LabProgram.created_at.desc(), LabProgram.id)
        )
    ).all()
    return await build_program_out_list(db, list(programs))


@router.post("/programs", response_model=LabProgramOut, status_code=status.HTTP_201_CREATED)
async def create_lab_program(payload: LabProgramCreate, user: CurrentUser, db: DB):
    await _require_staff_role(db, user)
    program = LabProgram(
        name=payload.name.strip(),
        description=payload.description.strip(),
        category=payload.category.strip() or "通用实训",
        kind="custom",
        entry_path=None,
        is_builtin=False,
        owner_id=user.id,
    )
    db.add(program)
    await db.flush()
    if payload.topics:
        await _sync_program_topics(db, program.id, payload.topics)
        await db.flush()
    return (await build_program_out_list(db, [program]))[0]


@router.patch("/programs/{program_id}", response_model=LabProgramOut)
async def update_lab_program(program_id: uuid.UUID, payload: LabProgramUpdate, user: CurrentUser, db: DB):
    is_admin, _ = await _require_staff_role(db, user)
    program = await db.scalar(
        select(LabProgram).where(LabProgram.id == program_id, LabProgram.deleted_at.is_(None))
    )
    if program is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="实训项目不存在")
    if not is_admin and not program.is_builtin and program.owner_id not in (None, user.id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="无权修改该实训项目")

    if payload.name is not None:
        program.name = payload.name.strip()
    if payload.description is not None:
        program.description = payload.description.strip()
    if payload.category is not None:
        program.category = payload.category.strip() or "通用实训"
    if payload.topics is not None and program.kind != "builtin_netlab":
        await _sync_program_topics(db, program.id, payload.topics)
    await db.flush()
    return (await build_program_out_list(db, [program]))[0]


@router.delete("/programs/{program_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_lab_program(program_id: uuid.UUID, user: CurrentUser, db: DB):
    is_admin, _ = await _require_staff_role(db, user)
    program = await db.scalar(
        select(LabProgram).where(LabProgram.id == program_id, LabProgram.deleted_at.is_(None))
    )
    if program is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="实训项目不存在")
    if not is_admin and not program.is_builtin and program.owner_id not in (None, user.id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="无权删除该实训项目")
    program.deleted_at = datetime.now(UTC)
    await db.execute(
        delete(CourseLabProgram).where(CourseLabProgram.program_id == program.id)
    )
    await db.flush()


async def ensure_lab_course_access(db: AsyncSession, user: User, course_id: uuid.UUID) -> KnowledgePoint:
    is_admin, _ = await _require_staff_role(db, user)
    query = select(KnowledgePoint).where(
        KnowledgePoint.id == course_id,
        KnowledgePoint.parent_id.is_(None),
        KnowledgePoint.deleted_at.is_(None),
    )
    if not is_admin:
        query = query.where(course_read_filter(user.id))
    course = await db.scalar(query)
    if course is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="课程不存在或无权访问")
    return course


@router.get("/courses/{course_id}/programs", response_model=CourseLabProgramsOut)
async def get_course_lab_programs(course_id: uuid.UUID, user: CurrentUser, db: DB):
    await ensure_lab_course_access(db, user, course_id)
    await ensure_builtin_netlab_program(db)
    all_programs = (
        await db.scalars(
            select(LabProgram)
            .where(LabProgram.deleted_at.is_(None))
            .order_by(LabProgram.is_builtin.desc(), LabProgram.created_at.desc(), LabProgram.id)
        )
    ).all()
    assoc_ids = set(
        (
            await db.scalars(
                select(CourseLabProgram.program_id).where(
                    CourseLabProgram.course_id == course_id,
                    CourseLabProgram.deleted_at.is_(None),
                )
            )
        ).all()
    )
    built = await build_program_out_list(db, list(all_programs))
    return CourseLabProgramsOut(
        associated_programs=[p for p in built if p.id in assoc_ids],
        available_programs=built,
    )


@router.put("/courses/{course_id}/programs", response_model=CourseLabProgramsOut)
async def update_course_lab_programs(
    course_id: uuid.UUID, payload: CourseLabProgramsUpdate, user: CurrentUser, db: DB
):
    await ensure_lab_course_access(db, user, course_id)
    target_ids = list(dict.fromkeys(payload.program_ids))
    if target_ids:
        found_ids = set(
            (
                await db.scalars(
                    select(LabProgram.id).where(
                        LabProgram.id.in_(target_ids),
                        LabProgram.deleted_at.is_(None),
                    )
                )
            ).all()
        )
        if len(found_ids) != len(target_ids):
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="包含不存在的实训项目")

    await db.execute(
        delete(CourseLabProgram).where(CourseLabProgram.course_id == course_id)
    )
    for pid in target_ids:
        db.add(CourseLabProgram(course_id=course_id, program_id=pid, created_by=user.id))
    await db.flush()
    return await get_course_lab_programs(course_id, user, db)
