"""Integration tests for the job-course graph API."""

import uuid
from datetime import UTC, datetime

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.models import User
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
from app.job_models.models import (
    CompetencyDimension,
    JobModel,
    JobModelGraphLayout,
    JobModelVersion,
    Skill,
    SkillCourseMapping,
    SkillKpMapping,
    SkillKnowledgePoint,
)
from app.learning.models import Direction, KnowledgePoint, Major
from app.questions.models import Question, QuestionType, question_knowledge_points
from app.rbac.models import Organization, Permission, RolePermission, UserOrganization
from app.rbac.seed import seed_permissions
from app.teacher_courses.models import CourseUserWorkspace


async def _router_org(db: AsyncSession) -> Organization:
    org_id = db.info.get("current_org_id")
    assert org_id is not None
    org = await db.get(Organization, org_id)
    assert org is not None
    return org


async def _router_user_id(db: AsyncSession) -> uuid.UUID:
    org = await _router_org(db)
    result = await db.execute(
        select(UserOrganization.user_id).where(UserOrganization.org_id == org.id).limit(1)
    )
    user_id = result.scalar_one()
    return user_id


async def _grant_graph_permissions(db: AsyncSession, *grants: tuple[str, str]) -> None:
    org = await _router_org(db)
    role_id = await db.scalar(select(UserOrganization.role_id).where(UserOrganization.org_id == org.id))
    if await db.scalar(select(Permission.id).limit(1)) is None:
        await seed_permissions(db)
    for resource, action in grants:
        permission_id = await db.scalar(select(Permission.id).where(
            Permission.resource == resource, Permission.action == action,
        ))
        assert permission_id is not None
        db.add(RolePermission(role_id=role_id, permission_id=permission_id))


async def _create_graph_fixture(db: AsyncSession) -> dict[str, uuid.UUID]:
    org = await _router_org(db)
    user_id = await _router_user_id(db)

    model = JobModel(
        job_role="大数据开发工程师",
        model_type="enterprise",
        status="published",
        industry_name="软件和信息服务",
        direction_name="大数据",
        org_id=org.id,
        created_by=user_id,
    )
    db.add(model)
    await db.flush()

    version = JobModelVersion(
        job_model_id=model.id,
        version=1,
        version_note="图谱测试版本",
        is_current=True,
        source_type="manual",
        created_by=user_id,
    )
    db.add(version)
    await db.flush()
    model.current_version_id = version.id

    dimension = CompetencyDimension(
        model_version_id=version.id,
        name="数据处理",
        description="数据平台核心能力",
        sort_order=0,
    )
    db.add(dimension)
    await db.flush()

    skill = Skill(
        dimension_id=dimension.id,
        name="Spark 数据处理",
        level="L3",
        description="使用 Spark 完成批处理任务",
        sort_order=0,
    )
    db.add(skill)
    await db.flush()

    skill_kp = SkillKnowledgePoint(
        skill_id=skill.id,
        name="Spark SQL 优化",
        difficulty="中级",
        sort_order=0,
    )
    db.add(skill_kp)

    major = Major(name="计算机科学与技术", owner_id=user_id)
    db.add(major)
    await db.flush()

    direction = Direction(major_id=major.id, name="大数据技术", owner_id=user_id)
    db.add(direction)
    await db.flush()

    course = KnowledgePoint(
        name="大数据处理技术",
        parent_id=None,
        direction_id=direction.id,
        owner_id=user_id,
        tags=["课程"],
        difficulty="中级",
    )
    db.add(course)
    await db.flush()

    child = KnowledgePoint(
        name="Spark SQL",
        parent_id=course.id,
        direction_id=direction.id,
        owner_id=user_id,
        tags=["子知识点"],
        difficulty="中级",
    )
    db.add(child)
    await db.commit()

    return {
        "model_id": model.id,
        "version_id": version.id,
        "skill_id": skill.id,
        "skill_kp_id": skill_kp.id,
        "course_id": course.id,
        "course_kp_id": child.id,
    }


@pytest.mark.asyncio
async def test_skill_detail_traces_mappings_to_visible_questions(
    admin_client: AsyncClient,
    router_db_session: AsyncSession,
) -> None:
    db = router_db_session
    ids = await _create_graph_fixture(db)
    await _grant_graph_permissions(db, ("job_model", "read"), ("question", "read"))
    user_id = await _router_user_id(db)
    other_user = User(username="private_author", email="private_author@example.test", full_name="Private Author", password_hash="unused")
    own_course = KnowledgePoint(name="分析实训", owner_id=user_id)
    db.add_all([other_user, own_course])
    await db.flush()
    private_course = KnowledgePoint(name="教师私有课程", owner_id=other_user.id)
    db.add(private_course)
    await db.flush()

    kb_point = KnowledgePoint(name="执行计划", parent_id=ids["course_kp_id"], owner_id=user_id)
    another_source = SkillKnowledgePoint(skill_id=ids["skill_id"], name="查询性能评估", sort_order=1)
    db.add_all([kb_point, another_source])
    await db.flush()
    db.add_all([
        SkillCourseMapping(skill_id=ids["skill_id"], course_root_knowledge_point_id=own_course.id),
        SkillCourseMapping(skill_id=ids["skill_id"], course_root_knowledge_point_id=private_course.id),
        SkillKpMapping(skill_kp_id=ids["skill_kp_id"], knowledge_point_id=kb_point.id),
        SkillKpMapping(skill_kp_id=another_source.id, knowledge_point_id=kb_point.id),
        SkillKpMapping(skill_kp_id=ids["skill_kp_id"], knowledge_point_id=ids["course_kp_id"], status="rejected"),
    ])
    visible_questions = [
        Question(
            type=QuestionType.SHORT_ANSWER, title=f"执行计划题 {index}", content={}, answer={},
            difficulty=3, owner_id=user_id, created_by=user_id,
        )
        for index in range(4)
    ]
    hidden_question = Question(
        type=QuestionType.SHORT_ANSWER, title="私有附加题", content={}, answer={},
        difficulty=3, owner_id=other_user.id, created_by=other_user.id,
    )
    deleted_question = Question(
        type=QuestionType.SHORT_ANSWER, title="已删除", content={}, answer={},
        difficulty=3, owner_id=user_id, created_by=user_id, deleted_at=datetime.now(UTC),
    )
    questions = [*visible_questions, hidden_question, deleted_question]
    db.add_all(questions)
    await db.flush()
    await db.execute(question_knowledge_points.insert(), [
        {"question_id": question.id, "knowledge_point_id": kb_point.id} for question in questions
    ])
    await db.commit()

    url = f"/api/job-models/graph/skills/{ids['skill_id']}"
    response = await admin_client.get(url)
    assert response.status_code == 200, response.text
    detail = response.json()
    assert detail["description"] == "使用 Spark 完成批处理任务"
    assert not detail["can_edit_mappings"]
    courses = {course["id"]: course for course in detail["courses"]}
    assert set(courses) == {str(own_course.id), str(ids["course_id"])}
    assert courses[str(own_course.id)]["knowledge_points"] == []
    mapped_course = courses[str(ids["course_id"])]
    assert mapped_course["mapping_status"] is None  # Older records may only have knowledge-point links.
    point, = mapped_course["knowledge_points"]
    assert point["name"] == "执行计划"
    assert point["parent_name"] == "Spark SQL"
    assert len(point["links"]) == 2
    assert point["question_count"] == 4
    assert len(point["questions"]) == 3
    assert {row["id"] for row in point["questions"]} <= {str(question.id) for question in visible_questions}
    forbidden_point = await admin_client.get(f"/api/job-models/graph/knowledge-points/{private_course.id}/skills")
    assert forbidden_point.status_code == 404
    forbidden = await admin_client.get(url, headers={"X-Org-Id": str(uuid.uuid4())})
    assert forbidden.status_code == 403


@pytest.mark.asyncio
async def test_job_analysis_deduplicates_reviewed_evidence_and_traces_back_to_current_skill(
    admin_client: AsyncClient,
    router_db_session: AsyncSession,
) -> None:
    db = router_db_session
    ids = await _create_graph_fixture(db)
    await _grant_graph_permissions(db, ("job_model", "read"), ("exam", "read"))
    owner_id = await _router_user_id(db)
    second_point = KnowledgePoint(name="性能排查", parent_id=ids["course_id"], owner_id=owner_id)
    other_course = KnowledgePoint(name="岗位实践", owner_id=owner_id)
    pending_source = SkillKnowledgePoint(skill_id=ids["skill_id"], name="查询分区", sort_order=1)
    students = [
        User(username=f"coverage_{i}", email=f"coverage_{i}@example.test", full_name=f"Student {i}", password_hash="unused")
        for i in range(3)
    ]
    db.add_all([second_point, other_course, pending_source, *students])
    await db.flush()

    db.add_all([
        SkillKpMapping(skill_kp_id=ids["skill_kp_id"], knowledge_point_id=ids["course_kp_id"]),
        SkillKpMapping(skill_kp_id=ids["skill_kp_id"], knowledge_point_id=second_point.id),
        SkillKpMapping(skill_kp_id=pending_source.id, knowledge_point_id=second_point.id, status="suggested"),
        SkillCourseMapping(skill_id=ids["skill_id"], course_root_knowledge_point_id=other_course.id),
    ])
    question, bank_question, untagged = [
        Question(type=QuestionType.SHORT_ANSWER, title=title, content={}, answer={}, difficulty=3,
                 score=10, owner_id=owner_id, created_by=owner_id)
        for title in ("执行计划", "题库练习题", "实训操作")
    ]
    exam = Exam(title="查询优化考试", owner_id=owner_id, created_by=owner_id, status=ExamStatus.COMPLETED.value)
    practice = Exam(
        title="查询优化实训", owner_id=owner_id, created_by=owner_id, category="practice",
        status=ExamStatus.COMPLETED.value, course_kp_id=second_point.id,
    )
    draft = Exam(title="草稿", owner_id=owner_id, created_by=owner_id)
    foreign = Exam(title="其他教师考试", owner_id=students[0].id, created_by=students[0].id, status=ExamStatus.COMPLETED.value)
    db.add_all([question, bank_question, untagged, exam, practice, draft, foreign])
    await db.flush()
    await db.execute(question_knowledge_points.insert(), [
        {"question_id": question.id, "knowledge_point_id": ids["course_kp_id"]},
        {"question_id": question.id, "knowledge_point_id": second_point.id},
        {"question_id": bank_question.id, "knowledge_point_id": second_point.id},
    ])
    db.add_all([
        ExamQuestion(exam_id=exam.id, question_id=question.id, score_override=20),
        ExamQuestion(exam_id=practice.id, question_id=untagged.id),
        ExamQuestion(exam_id=draft.id, question_id=bank_question.id),
        ExamQuestion(exam_id=foreign.id, question_id=bank_question.id),
    ])
    now = datetime.now(UTC)
    for student, latest_status, latest_score in (
        (students[0], GradingStatus.REVIEWED.value, 12),
        (students[1], GradingStatus.AI_SCORED.value, 19),
    ):
        for attempt, status, score in ((1, GradingStatus.REVIEWED.value, 20), (2, latest_status, latest_score)):
            submission = StudentExamSubmission(
                exam_id=exam.id, student_id=student.id, attempt_no=attempt, submitted_at=now, grading_status=status,
            )
            db.add(submission)
            await db.flush()
            db.add(StudentExamSubmissionAnswer(
                submission_id=submission.id, exam_id=exam.id, student_id=student.id,
                question_id=question.id, score_awarded=score,
            ))
        db.add(ExamStudent(exam_id=exam.id, student_id=student.id, latest_submission_id=submission.id,
                           submitted_at=now, grading_status=latest_status))
    db.add_all([
        ExamStudent(exam_id=practice.id, student_id=students[2].id, submitted_at=now),
        StudentExamAnswer(exam_id=practice.id, student_id=students[2].id, question_id=untagged.id, score_awarded=3),
    ])
    await db.commit()

    reverse = await admin_client.get(f"/api/job-models/graph/knowledge-points/{second_point.id}/skills")
    assert reverse.status_code == 200, reverse.text
    [linked_skill] = reverse.json()
    assert linked_skill["skill_id"] == str(ids["skill_id"])
    assert {link["status"] for link in linked_skill["links"]} == {"confirmed", "suggested"}

    detail = await admin_client.get(f"/api/job-models/graph/skills/{ids['skill_id']}")
    assert detail.status_code == 200, detail.text
    [course] = [course for course in detail.json()["courses"] if course["id"] == str(ids["course_id"])]
    [point] = [point for point in course["knowledge_points"] if point["id"] == str(second_point.id)]
    assert {item["title"] for item in point["assessments"]} == {exam.title, practice.title}

    response = await admin_client.get(f"/api/job-models/graph/jobs/{ids['model_id']}/analysis")
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["course"] == {"total_points": 2, "mapped_points": 1, "course_count": 2, "course_only_count": 1}
    assert payload["assessment"] == {"assessed_points": 1, "question_count": 2, "exam_count": 1, "practice_count": 1}
    assert payload["performance"] == {"score_rate": 50, "student_count": 2, "answer_count": 2, "question_count": 2}
    [skill] = payload["skills"]
    assert skill["performance"] == payload["performance"]


@pytest.mark.asyncio
async def test_teacher_can_add_or_restore_mapping_for_own_course(
    admin_client: AsyncClient,
    router_db_session: AsyncSession,
) -> None:
    db = router_db_session
    ids = await _create_graph_fixture(db)
    await _grant_graph_permissions(db, ("job_model", "read"), ("course", "update"))
    user_id = await _router_user_id(db)
    colleague = User(username="shared_author", email="shared_author@example.test", full_name="Shared Author", password_hash="unused")
    db.add(colleague)
    await db.flush()
    shared_course = KnowledgePoint(name="同事的共享课程", owner_id=colleague.id)
    db.add(shared_course)
    await db.flush()
    db.add(CourseUserWorkspace(course_id=shared_course.id, user_id=user_id))
    await db.commit()

    url = f"/api/job-models/graph/skills/{ids['skill_id']}/mappings"
    response = await admin_client.put(url, json={"knowledge_point_id": str(shared_course.id)})
    assert response.status_code == 403
    response = await admin_client.put(url, json={"knowledge_point_id": str(ids["course_id"])})
    assert response.status_code == 204

    existing = SkillKpMapping(
        skill_kp_id=ids["skill_kp_id"], knowledge_point_id=ids["course_kp_id"],
        deleted_at=datetime.now(UTC), created_by=user_id,
    )
    db.add(existing)
    await db.commit()
    payload = {
        "knowledge_point_id": str(ids["course_kp_id"]),
        "skill_knowledge_point_id": str(ids["skill_kp_id"]),
    }
    for _ in range(2):
        response = await admin_client.put(url, json=payload)
        assert response.status_code == 204, response.text
    await db.refresh(existing)
    assert existing.deleted_at is None
    assert existing.status == "confirmed"
    mapping, = (await db.scalars(select(SkillCourseMapping).where(
        SkillCourseMapping.skill_id == ids["skill_id"],
    ))).all()
    assert mapping.course_root_knowledge_point_id == ids["course_id"]


@pytest.mark.asyncio
async def test_graph_overview_returns_jobs_courses_and_empty_mappings(
    admin_client: AsyncClient,
    router_db_session: AsyncSession,
) -> None:
    ids = await _create_graph_fixture(router_db_session)

    response = await admin_client.get("/api/job-models/graph/overview")

    assert response.status_code == 200
    payload = response.json()
    assert payload["layout"] is None
    assert payload["skill_course_mappings"] == []
    assert payload["jobs"] == [
        {
            "id": str(ids["model_id"]),
            "current_version_id": str(ids["version_id"]),
            "job_role": "大数据开发工程师",
            "model_type": "enterprise",
            "status": "published",
            "industry_name": "软件和信息服务",
            "direction_name": "大数据",
            "skill_count": 1,
            "version": 1,
        }
    ]
    assert payload["skills"] == [
        {
            "id": str(ids["skill_id"]),
            "job_model_id": str(ids["model_id"]),
            "dimension_name": "数据处理",
            "name": "Spark 数据处理",
            "level": "L3",
            "knowledge_point_count": 1,
            "course_mapping_count": 0,
        }
    ]
    assert payload["courses"] == [
        {
            "id": str(ids["course_id"]),
            "name": "大数据处理技术",
            "major_name": "计算机科学与技术",
            "direction_name": "大数据技术",
            "child_knowledge_point_count": 1,
            "mapped_skill_count": 0,
            "resource_count": 0,
        }
    ]


@pytest.mark.asyncio
async def test_create_skill_course_mapping_updates_overview(
    admin_client: AsyncClient,
    router_db_session: AsyncSession,
) -> None:
    ids = await _create_graph_fixture(router_db_session)

    create_response = await admin_client.post(
        "/api/job-models/graph/skill-course-mappings",
        json={
            "skill_id": str(ids["skill_id"]),
            "course_root_knowledge_point_id": str(ids["course_id"]),
            "relation_type": "required",
        },
    )

    assert create_response.status_code == 201
    created = create_response.json()
    assert created["skill_id"] == str(ids["skill_id"])
    assert created["course_root_knowledge_point_id"] == str(ids["course_id"])
    assert created["status"] == "confirmed"
    assert created["match_type"] == "manual"

    overview_response = await admin_client.get("/api/job-models/graph/overview")
    assert overview_response.status_code == 200
    overview = overview_response.json()
    assert overview["skill_course_mappings"] == [
        {
            "id": created["id"],
            "skill_id": str(ids["skill_id"]),
            "course_root_knowledge_point_id": str(ids["course_id"]),
            "relation_type": "required",
            "match_type": "manual",
            "status": "confirmed",
            "source_type": "skill",
            "target_type": "course",
        }
    ]
    skill_card = next(item for item in overview["skills"] if item["id"] == str(ids["skill_id"]))
    course_card = next(item for item in overview["courses"] if item["id"] == str(ids["course_id"]))
    assert skill_card["course_mapping_count"] == 1
    assert course_card["mapped_skill_count"] == 1


@pytest.mark.asyncio
async def test_delete_skill_course_mapping_soft_deletes_related_kp_mappings(
    admin_client: AsyncClient,
    router_db_session: AsyncSession,
) -> None:
    ids = await _create_graph_fixture(router_db_session)
    user_id = await _router_user_id(router_db_session)

    mapping = SkillCourseMapping(
        skill_id=ids["skill_id"],
        course_root_knowledge_point_id=ids["course_id"],
        relation_type="required",
        match_type="manual",
        status="confirmed",
        created_by=user_id,
    )
    router_db_session.add(mapping)
    kp_mapping = SkillKpMapping(
        skill_kp_id=ids["skill_kp_id"],
        knowledge_point_id=ids["course_kp_id"],
        match_type="manual",
        relation_type="required",
        status="confirmed",
        confidence=1.0,
        created_by=user_id,
    )
    router_db_session.add(kp_mapping)
    await router_db_session.commit()

    delete_response = await admin_client.delete(
        f"/api/job-models/graph/skill-course-mappings/{mapping.id}"
    )

    assert delete_response.status_code == 204
    deleted_mapping = await router_db_session.get(SkillCourseMapping, mapping.id)
    assert deleted_mapping is not None
    assert deleted_mapping.deleted_at is not None
    result = await router_db_session.execute(
        select(SkillKpMapping).where(
            SkillKpMapping.skill_kp_id == ids["skill_kp_id"],
            SkillKpMapping.knowledge_point_id == ids["course_kp_id"],
        )
    )
    deleted_kp_mapping = result.scalar_one()
    assert deleted_kp_mapping.deleted_at is not None


@pytest.mark.asyncio
async def test_save_org_overview_layout_round_trips(
    admin_client: AsyncClient,
    router_db_session: AsyncSession,
) -> None:
    ids = await _create_graph_fixture(router_db_session)
    org = await _router_org(router_db_session)
    layout_json = {
        "nodes": {
            f"job:{ids['model_id']}": {"x": 120, "y": 80},
            f"course:{ids['course_id']}": {"x": 720, "y": 120},
        }
    }

    save_response = await admin_client.put(
        f"/api/job-models/graph/layouts/org_overview/{org.id}",
        json={"layout_json": layout_json},
    )

    assert save_response.status_code == 200
    saved = save_response.json()
    assert saved["scope_type"] == "org_overview"
    assert saved["scope_id"] == str(org.id)
    assert saved["layout_json"] == layout_json

    overview_response = await admin_client.get("/api/job-models/graph/overview")
    assert overview_response.status_code == 200
    assert overview_response.json()["layout"]["layout_json"] == layout_json

    result = await router_db_session.execute(
        select(JobModelGraphLayout).where(
            JobModelGraphLayout.scope_type == "org_overview",
            JobModelGraphLayout.scope_id == org.id,
        )
    )
    assert len(result.scalars().all()) == 1


@pytest.mark.asyncio
async def test_job_focus_flattens_dimensions_into_skills_and_knowledge_points(
    admin_client: AsyncClient,
    router_db_session: AsyncSession,
) -> None:
    ids = await _create_graph_fixture(router_db_session)
    user_id = await _router_user_id(router_db_session)
    mapping = SkillCourseMapping(
        skill_id=ids["skill_id"],
        course_root_knowledge_point_id=ids["course_id"],
        relation_type="required",
        match_type="manual",
        status="confirmed",
        created_by=user_id,
    )
    router_db_session.add(mapping)
    await router_db_session.commit()

    response = await admin_client.get(f"/api/job-models/graph/jobs/{ids['model_id']}")

    assert response.status_code == 200
    payload = response.json()
    assert payload["job"]["id"] == str(ids["model_id"])
    assert payload["skills"] == [
        {
            "id": str(ids["skill_id"]),
            "job_model_id": str(ids["model_id"]),
            "dimension_name": "数据处理",
            "name": "Spark 数据处理",
            "level": "L3",
            "knowledge_point_count": 1,
            "course_mapping_count": 1,
        }
    ]
    assert payload["skill_knowledge_points"] == [
        {
            "id": str(ids["skill_kp_id"]),
            "skill_id": str(ids["skill_id"]),
            "name": "Spark SQL 优化",
            "difficulty": "中级",
        }
    ]
    assert payload["skill_course_mappings"][0]["id"] == str(mapping.id)


@pytest.mark.asyncio
async def test_course_focus_returns_first_level_children_and_linked_skills(
    admin_client: AsyncClient,
    router_db_session: AsyncSession,
) -> None:
    ids = await _create_graph_fixture(router_db_session)
    user_id = await _router_user_id(router_db_session)
    mapping = SkillCourseMapping(
        skill_id=ids["skill_id"],
        course_root_knowledge_point_id=ids["course_id"],
        relation_type="required",
        match_type="manual",
        status="confirmed",
        created_by=user_id,
    )
    router_db_session.add(mapping)
    router_db_session.add(
        SkillKpMapping(
            skill_kp_id=ids["skill_kp_id"],
            knowledge_point_id=ids["course_kp_id"],
            match_type="manual",
            relation_type="required",
            status="confirmed",
            confidence=1.0,
            created_by=user_id,
        )
    )
    await router_db_session.commit()

    response = await admin_client.get(f"/api/job-models/graph/courses/{ids['course_id']}")

    assert response.status_code == 200
    payload = response.json()
    assert payload["course"]["id"] == str(ids["course_id"])
    assert payload["course"]["mapped_skill_count"] == 1
    assert payload["child_knowledge_points"] == [
        {
            "id": str(ids["course_kp_id"]),
            "course_root_id": str(ids["course_id"]),
            "parent_id": str(ids["course_id"]),
            "name": "Spark SQL",
            "mapped_skill_knowledge_point_count": 1,
        }
    ]
    assert payload["linked_skills"] == [
        {
            "skill_id": str(ids["skill_id"]),
            "skill_name": "Spark 数据处理",
            "job_model_id": str(ids["model_id"]),
            "job_role": "大数据开发工程师",
            "dimension_name": "数据处理",
        }
    ]
