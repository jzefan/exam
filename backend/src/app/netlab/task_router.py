import uuid
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Annotated, cast

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import and_, case, func, or_, select, true
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import CurrentUser
from app.auth.models import User
from app.database import get_db
from app.exams.time_utils import coerce_persisted_exam_datetime_to_utc as as_utc
from app.learning.models import KnowledgePoint
from app.netlab.curriculum import CHAPTER_MAP, TIER_META_MAP, TOPIC_MAP, TierKey, compute_user_seed
from app.netlab.models import (
    CourseLabProgram,
    LabProgram,
    LabProgramTopic,
    NetLabClassTierConfig,
    NetLabOrgTierConfig,
    NetLabTask,
    NetLabTaskSubmission,
)
from app.netlab.program_router import build_program_out_list, ensure_builtin_netlab_program, ensure_lab_course_access
from app.netlab.schemas import NetLabTopicOut
from app.netlab.task_schemas import (
    CourseLabTasks,
    LabProgramOut,
    LabTaskAttempt,
    LabTaskClass,
    LabTaskCreate,
    LabTaskResults,
    LabTaskStudentResult,
    LabTaskSubmission,
    LabTaskSummary,
    LabTaskTopic,
    StudentLabTask,
    StudentLabTaskDetail,
)
from app.rbac.models import Class, Role, TeacherStudent, UserOrganization
from app.teacher_courses.access import course_read_filter
from app.teacher_courses.models import CourseSemester

router = APIRouter()
DB = Annotated[AsyncSession, Depends(get_db)]
ADMIN_ROLES = ("school_admin", "admin", "enterprise_admin")
TEACHER_ROLES = ("teacher", "evaluator", "examiner")


def student_role(user_id):
    return (
        select(UserOrganization.user_id)
        .join(Role, Role.id == UserOrganization.role_id)
        .where(
            UserOrganization.user_id == user_id,
            UserOrganization.org_id == Class.org_id,
            Role.deleted_at.is_(None),
            Role.name.in_(("student", "assessee")),
        )
        .exists()
    )


def associated_class_ids(semester: CourseSemester) -> set[uuid.UUID]:
    ids = set()
    for class_id in semester.class_ids or []:
        try:
            ids.add(uuid.UUID(str(class_id)))
        except ValueError:
            continue
    return ids


async def teacher_scope(
    db: AsyncSession, user: User, course_id: uuid.UUID, semester_id: uuid.UUID, *, lock: bool = False
):
    role_rows = (
        await db.execute(
            select(UserOrganization.org_id, Role.name)
            .join(Role, Role.id == UserOrganization.role_id)
            .where(UserOrganization.user_id == user.id, Role.deleted_at.is_(None))
        )
    ).all()
    platform_admin = any(role == "platform_admin" for _, role in role_rows)
    admin_orgs = {org for org, role in role_rows if role in ADMIN_ROLES}
    teacher_orgs = {org for org, role in role_rows if role in TEACHER_ROLES}
    if not (platform_admin or admin_orgs or teacher_orgs):
        raise HTTPException(403, "无权管理课程实训任务")

    query = (
        select(CourseSemester)
        .join(KnowledgePoint, KnowledgePoint.id == CourseSemester.course_id)
        .where(
            CourseSemester.id == semester_id,
            CourseSemester.course_id == course_id,
            CourseSemester.deleted_at.is_(None),
            KnowledgePoint.parent_id.is_(None),
            KnowledgePoint.deleted_at.is_(None),
        )
    )
    if not (platform_admin or admin_orgs):
        query = query.where(CourseSemester.owner_id == user.id, course_read_filter(user.id))
    if lock:
        query = query.with_for_update(of=CourseSemester)
    semester = await db.scalar(query)
    if semester is None:
        raise HTTPException(404, "课程学期不存在或无权访问")
    if platform_admin:
        return semester, true()

    permitted_class = Class.org_id.in_(admin_orgs)
    if semester.owner_id == user.id:
        linked_student = (
            select(User.id)
            .join(TeacherStudent, TeacherStudent.student_id == User.id)
            .where(User.class_id == Class.id, User.deleted_at.is_(None), TeacherStudent.teacher_id == user.id)
            .exists()
        )
        permitted_class = or_(
            permitted_class,
            and_(Class.org_id.in_(teacher_orgs), or_(Class.created_by == user.id, linked_student)),
        )
    return semester, permitted_class


def class_options(semester_id: uuid.UUID, permitted_class, class_ids: Sequence[uuid.UUID]):
    return (
        select(Class.id, Class.name, NetLabClassTierConfig.tier, NetLabOrgTierConfig.default_tier)
        .outerjoin(
            NetLabClassTierConfig,
            and_(
                NetLabClassTierConfig.class_id == Class.id,
                NetLabClassTierConfig.deleted_at.is_(None),
            ),
        )
        .outerjoin(
            NetLabOrgTierConfig,
            and_(
                NetLabOrgTierConfig.org_id == Class.org_id,
                NetLabOrgTierConfig.deleted_at.is_(None),
            ),
        )
        .where(
            Class.deleted_at.is_(None),
            permitted_class,
            or_(
                Class.id.in_(class_ids),
                select(NetLabTask.id)
                .where(
                    NetLabTask.class_id == Class.id,
                    NetLabTask.semester_id == semester_id,
                    NetLabTask.deleted_at.is_(None),
                )
                .exists(),
            ),
        )
        .order_by(Class.name, Class.id)
    )


def class_tier(locked_tier: str | None, default_tier: str | None) -> TierKey:
    return next(
        (cast(TierKey, tier) for tier in (locked_tier, default_tier) if tier in TIER_META_MAP),
        "standard",
    )


def topic_summary(topic_key: str, custom_topics: dict[str, LabTaskTopic] | None = None) -> LabTaskTopic:
    if topic_key in TOPIC_MAP:
        chapter_key, topic = TOPIC_MAP[topic_key]
        return LabTaskTopic(
            key=topic_key,
            title=topic["title"],
            chapter_title=CHAPTER_MAP[chapter_key]["title"],
            is_vm=topic["sim_mode"] == "linux_vm",
        )
    if custom_topics and topic_key in custom_topics:
        return custom_topics[topic_key]
    return LabTaskTopic(
        key=topic_key,
        title="自定义实训课题",
        chapter_title="实训课题",
        is_vm=False,
    )


def task_summary(task: NetLabTask, custom_topics: dict[str, LabTaskTopic] | None = None) -> LabTaskSummary:
    due_at = as_utc(task.due_at)
    return LabTaskSummary(
        id=task.id,
        class_id=task.class_id,
        title=task.title,
        topic=LabTaskTopic.model_validate(task.custom_topic)
        if task.custom_topic
        else topic_summary(task.topic_key, custom_topics),
        tier=cast(TierKey, task.tier),
        starts_at=as_utc(task.starts_at),
        due_at=due_at,
        published_at=as_utc(task.created_at),
        closed=due_at is not None and due_at <= datetime.now(UTC),
    )


def submission_summary(row: NetLabTaskSubmission | None) -> LabTaskSubmission | None:
    if row is None:
        return None
    return LabTaskSubmission(
        best_score=row.best_score,
        attempt_count=row.attempt_count,
        submitted_at=as_utc(row.submitted_at),
        completed_at=as_utc(row.completed_at),
        report=row.report,
    )


async def _course_associated_programs(db: AsyncSession, course_id: uuid.UUID) -> list[LabProgram]:
    await ensure_builtin_netlab_program(db)
    rows = (
        await db.scalars(
            select(LabProgram)
            .join(CourseLabProgram, CourseLabProgram.program_id == LabProgram.id)
            .where(
                CourseLabProgram.course_id == course_id,
                CourseLabProgram.deleted_at.is_(None),
                LabProgram.deleted_at.is_(None),
            )
            .order_by(LabProgram.is_builtin.desc(), LabProgram.created_at.desc(), LabProgram.id)
        )
    ).all()
    return list(rows)


async def _load_custom_topics_map(db: AsyncSession, topic_keys: Sequence[str]) -> dict[str, LabTaskTopic]:
    topic_ids: list[uuid.UUID] = []
    for key in topic_keys:
        if key.startswith("custom:"):
            try:
                topic_ids.append(uuid.UUID(key.split(":", 1)[1]))
            except ValueError:
                continue
    if not topic_ids:
        return {}
    rows = (
        await db.execute(
            select(LabProgramTopic, LabProgram.name)
            .join(LabProgram, LabProgram.id == LabProgramTopic.program_id)
            .where(
                LabProgramTopic.id.in_(topic_ids),
                LabProgramTopic.deleted_at.is_(None),
                LabProgram.deleted_at.is_(None),
            )
        )
    ).all()
    return {
        f"custom:{topic.id}": LabTaskTopic(
            key=f"custom:{topic.id}",
            title=topic.title,
            chapter_title=f"{program_name} · {topic.chapter_title}",
            is_vm=False,
        )
        for topic, program_name in rows
    }


def program_topics(programs: list[LabProgramOut]) -> list[LabTaskTopic]:
    topics = []
    for program in programs:
        if program.kind == "builtin_netlab":
            topics.extend(topic_summary(key) for key, (_, topic) in TOPIC_MAP.items() if not topic["is_sandbox"])
        else:
            topics.extend(
                LabTaskTopic(
                    key=f"custom:{topic.id}",
                    title=topic.title,
                    chapter_title=f"{program.name} · {topic.chapter_title}",
                    is_vm=False,
                )
                for topic in program.topics
            )
    return topics


@router.get("/course-tasks/{course_id}", response_model=CourseLabTasks)
async def list_course_task_catalog(course_id: uuid.UUID, user: CurrentUser, db: DB):
    await ensure_lab_course_access(db, user, course_id)
    programs = await build_program_out_list(db, await _course_associated_programs(db, course_id))
    return CourseLabTasks(
        associated_programs=programs,
        catalog_topics=program_topics(programs),
        classes=[],
        topics_by_tier={},
        tasks=[],
    )


@router.get("/course-tasks/{course_id}/{semester_id}", response_model=CourseLabTasks)
async def list_course_tasks(course_id: uuid.UUID, semester_id: uuid.UUID, user: CurrentUser, db: DB):
    semester, permitted_class = await teacher_scope(db, user, course_id, semester_id)
    programs = await _course_associated_programs(db, course_id)
    associated_programs_out = await build_program_out_list(db, programs)
    associated = associated_class_ids(semester)
    rows = (await db.execute(class_options(semester.id, permitted_class, list(associated)))).all()
    classes = [
        LabTaskClass(id=class_id, name=name, tier=class_tier(locked, default), can_publish=class_id in associated)
        for class_id, name, locked, default in rows
    ]
    task_rows = (
        await db.scalars(
            select(NetLabTask)
            .where(
                NetLabTask.semester_id == semester_id,
                NetLabTask.class_id.in_([item.id for item in classes]),
                NetLabTask.deleted_at.is_(None),
            )
            .order_by(NetLabTask.created_at.desc(), NetLabTask.id),
        )
    ).all()
    custom_topics = await _load_custom_topics_map(db, [t.topic_key for t in task_rows])

    catalog = program_topics(associated_programs_out)
    topics = {
        tier: [topic for topic in catalog if topic.key not in TOPIC_MAP or tier in TOPIC_MAP[topic.key][1]["tiers"]]
        for tier in {item.tier for item in classes if item.can_publish}
    }

    return CourseLabTasks(
        associated_programs=associated_programs_out,
        catalog_topics=catalog,
        classes=classes,
        topics_by_tier=topics,
        tasks=[task_summary(task, custom_topics) for task in task_rows],
    )


@router.post("/course-tasks/{course_id}/{semester_id}", response_model=LabTaskSummary, status_code=201)
async def publish_lab_task(
    course_id: uuid.UUID, semester_id: uuid.UUID, payload: LabTaskCreate, user: CurrentUser, db: DB
):
    semester, permitted_class = await teacher_scope(db, user, course_id, semester_id, lock=True)
    programs = await _course_associated_programs(db, course_id)
    if not programs:
        raise HTTPException(422, "请先为当前课程关联实训项目后再发布任务")

    if payload.class_id not in associated_class_ids(semester):
        raise HTTPException(422, "请选择该学期已关联的班级")
    row = (
        await db.execute(
            class_options(semester_id, permitted_class, [payload.class_id]).where(Class.id == payload.class_id)
        )
    ).one_or_none()
    if row is None:
        raise HTTPException(404, "班级不存在或无权发布")
    tier = class_tier(row[2], row[3])

    custom_topic = None
    default_title = ""
    if payload.topic_key.startswith("custom:"):
        try:
            topic_uuid = uuid.UUID(payload.topic_key.split(":", 1)[1])
        except ValueError as exc:
            raise HTTPException(422, "无效的实训课题") from exc
        program_ids = [p.id for p in programs if p.kind != "builtin_netlab"]
        topic_row = (
            await db.execute(
                select(LabProgramTopic, LabProgram.name)
                .join(LabProgram, LabProgram.id == LabProgramTopic.program_id)
                .where(
                    LabProgramTopic.id == topic_uuid,
                    LabProgramTopic.program_id.in_(program_ids),
                    LabProgramTopic.deleted_at.is_(None),
                )
            )
        ).one_or_none()
        if topic_row is None:
            raise HTTPException(422, "请选择当前课程已关联实训下的课题")
        topic_obj, program_name = topic_row
        default_title = topic_obj.title
        custom_topic = LabTaskTopic(
            key=payload.topic_key,
            title=topic_obj.title,
            chapter_title=f"{program_name} · {topic_obj.chapter_title}",
            is_vm=False,
        ).model_dump()
        custom_topic["instructions"] = topic_obj.description
    else:
        if not any(p.kind == "builtin_netlab" for p in programs):
            raise HTTPException(422, "当前课程未关联网络实训，无法发布网络实训课题")
        entry = TOPIC_MAP.get(payload.topic_key)
        if entry is None or entry[1]["is_sandbox"] or tier not in entry[1]["tiers"]:
            raise HTTPException(422, "请选择当前班级可完成的实训课题")
        default_title = entry[1]["title"]

    now = datetime.now(UTC)
    starts_at = as_utc(payload.starts_at) or now
    due_at = payload.due_at.astimezone(UTC)
    if due_at <= max(starts_at, now):
        raise HTTPException(422, "截止时间须晚于开始时间和当前时间")

    pending = await db.scalar(
        select(NetLabTask.id)
        .where(
            NetLabTask.semester_id == semester_id,
            NetLabTask.class_id == payload.class_id,
            NetLabTask.topic_key == payload.topic_key,
            NetLabTask.due_at > now,
            NetLabTask.deleted_at.is_(None),
        )
        .limit(1)
    )
    if pending is not None:
        raise HTTPException(409, "本班已有未截止的发布，请在截止后再次发布")
    task = NetLabTask(
        semester_id=semester_id,
        class_id=payload.class_id,
        publisher_id=user.id,
        title=payload.title.strip() or default_title,
        topic_key=payload.topic_key,
        tier=tier,
        starts_at=starts_at,
        due_at=due_at,
        custom_topic=custom_topic,
        created_at=now,
    )
    db.add(task)
    await db.flush()
    return task_summary(task)


@router.get("/course-tasks/{course_id}/{semester_id}/{task_id}/results", response_model=LabTaskResults)
async def get_lab_task_results(
    course_id: uuid.UUID,
    semester_id: uuid.UUID,
    task_id: uuid.UUID,
    user: CurrentUser,
    db: DB,
):
    _, permitted_class = await teacher_scope(db, user, course_id, semester_id)
    task = await db.scalar(
        select(NetLabTask)
        .join(Class, Class.id == NetLabTask.class_id)
        .where(
            NetLabTask.id == task_id,
            NetLabTask.semester_id == semester_id,
            NetLabTask.deleted_at.is_(None),
            Class.deleted_at.is_(None),
            permitted_class,
        )
    )
    if task is None:
        raise HTTPException(404, "实训任务不存在或无权查看")
    in_class = and_(User.class_id == task.class_id, User.is_active.is_(True), student_role(User.id))
    rows = (
        await db.execute(
            select(User.id, User.full_name, User.student_id, in_class.label("in_class"), NetLabTaskSubmission)
            .select_from(User)
            .join(Class, Class.id == task.class_id)
            .outerjoin(
                NetLabTaskSubmission,
                and_(
                    NetLabTaskSubmission.task_id == task_id,
                    NetLabTaskSubmission.student_id == User.id,
                ),
            )
            .where(User.deleted_at.is_(None), or_(in_class, NetLabTaskSubmission.task_id.is_not(None)))
            .order_by(User.full_name, User.student_id, User.id)
        )
    ).all()
    custom_topics = await _load_custom_topics_map(db, [task.topic_key])
    return LabTaskResults(
        task=task_summary(task, custom_topics),
        students=[
            LabTaskStudentResult(
                student_id=student_id,
                student_name=name,
                student_number=number,
                former_member=not is_member,
                submission=submission_summary(submission),
            )
            for student_id, name, number, is_member, submission in rows
        ],
    )


def student_tasks_query(user: User):
    return (
        select(NetLabTask, KnowledgePoint.name, CourseSemester.name, Class.name, NetLabTaskSubmission)
        .join(CourseSemester, CourseSemester.id == NetLabTask.semester_id)
        .join(KnowledgePoint, KnowledgePoint.id == CourseSemester.course_id)
        .join(Class, Class.id == NetLabTask.class_id)
        .outerjoin(
            NetLabTaskSubmission,
            and_(
                NetLabTaskSubmission.task_id == NetLabTask.id,
                NetLabTaskSubmission.student_id == user.id,
            ),
        )
        .where(
            NetLabTask.class_id == user.class_id,
            student_role(user.id),
            NetLabTask.deleted_at.is_(None),
            CourseSemester.deleted_at.is_(None),
            KnowledgePoint.deleted_at.is_(None),
            Class.deleted_at.is_(None),
        )
    )


def student_summary(
    task, course_name, semester_name, class_name, submission, custom_topics: dict[str, LabTaskTopic] | None = None
):
    return StudentLabTask(
        **task_summary(task, custom_topics).model_dump(),
        course_name=course_name,
        semester_name=semester_name,
        class_name=class_name,
        submission=submission_summary(submission),
    )


async def student_task(db: AsyncSession, user: User, task_id: uuid.UUID):
    row = (await db.execute(student_tasks_query(user).where(NetLabTask.id == task_id))).one_or_none()
    if row is None:
        raise HTTPException(404, "实训任务不存在或未向你所在的班级发布")
    return row


@router.get("/tasks", response_model=list[StudentLabTask])
async def list_student_tasks(user: CurrentUser, db: DB):
    rows = (await db.execute(student_tasks_query(user).order_by(NetLabTask.created_at.desc(), NetLabTask.id))).all()
    custom_topics = await _load_custom_topics_map(db, [row[0].topic_key for row in rows])
    return [student_summary(*row, custom_topics=custom_topics) for row in rows]


@router.get("/tasks/{task_id}", response_model=StudentLabTaskDetail)
async def get_student_task(task_id: uuid.UUID, user: CurrentUser, db: DB):
    row = await student_task(db, user, task_id)
    task = row[0]
    if task.topic_key.startswith("custom:"):
        custom_topics = await _load_custom_topics_map(db, [task.topic_key]) if not task.custom_topic else None
        instructions = (task.custom_topic or {}).get("instructions")
        if instructions is None:
            topic = await db.get(LabProgramTopic, uuid.UUID(task.topic_key.removeprefix("custom:")))
            instructions = topic.description if topic else ""
        return StudentLabTaskDetail(
            **student_summary(*row, custom_topics=custom_topics).model_dump(),
            chapter_key="custom",
            lab_topic=None,
            instructions=instructions,
            user_seed=compute_user_seed(user.id),
        )
    chapter_key, topic = TOPIC_MAP[task.topic_key]
    return StudentLabTaskDetail(
        **student_summary(*row).model_dump(),
        chapter_key=chapter_key,
        lab_topic=NetLabTopicOut(
            **{
                **topic,
                "summary": topic["tier_summaries"].get(task.tier, topic["summary"]),
            }
        ),
        user_seed=compute_user_seed(user.id),
    )


@router.post("/tasks/{task_id}/submissions", response_model=LabTaskSubmission)
async def submit_lab_task(task_id: uuid.UUID, payload: LabTaskAttempt, user: CurrentUser, db: DB):
    task = (await student_task(db, user, task_id))[0]
    now = datetime.now(UTC)
    starts_at = as_utc(task.starts_at)
    if starts_at is not None and now < starts_at:
        raise HTTPException(409, "实训任务尚未开始")
    due_at = as_utc(task.due_at)
    if due_at is not None and now >= due_at:
        raise HTTPException(409, "实训任务已截止")
    score, passed = payload.score, payload.passed
    report = None
    if task.topic_key.startswith("custom:"):
        report = (payload.report or "").strip()
        if not report:
            raise HTTPException(422, "请填写实训记录")
        score, passed = 0, True
    elif topic_summary(task.topic_key).is_vm:
        if payload.checks is None:
            raise HTTPException(422, "请在虚拟机中完成检查后提交")
        score, passed = 50 * sum(payload.checks), all(payload.checks)

    # Use one upsert so simultaneous attempts cannot overwrite a higher score or lose a count.
    result = NetLabTaskSubmission
    insert = sqlite_insert if db.get_bind().dialect.name == "sqlite" else pg_insert
    stmt = insert(result).values(
        task_id=task_id,
        student_id=user.id,
        best_score=score,
        attempt_count=1,
        submitted_at=now,
        completed_at=now if passed else None,
        report=report,
    )
    stmt = stmt.on_conflict_do_update(
        index_elements=[result.task_id, result.student_id],
        set_={
            "best_score": case((result.best_score >= score, result.best_score), else_=score),
            "attempt_count": result.attempt_count + 1,
            "submitted_at": case((result.submitted_at > now, result.submitted_at), else_=now),
            "completed_at": func.coalesce(result.completed_at, stmt.excluded.completed_at),
            "report": case((result.submitted_at > now, result.report), else_=stmt.excluded.report),
        },
    ).returning(result)
    saved = (await db.scalars(stmt, execution_options={"populate_existing": True})).one()
    return submission_summary(saved)
