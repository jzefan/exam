from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from uuid import UUID, uuid4

import pytest
from sqlalchemy import text

from app.auth.models import User
from app.auth.schemas import UserCreate
from app.auth.security import create_access_token
from app.auth.service import create_user
from app.learning.models import KnowledgePoint
from app.netlab.models import NetLabClassTierConfig, NetLabTask, NetLabTaskSubmission, ensure_netlab_schema
from app.rbac.models import Class, Organization, Role
from app.teacher_courses.models import CourseSemester


@pytest.fixture
async def teaching(db_session):
    school = Organization(name="实训学校", type="school")
    other_school = Organization(name="外校", type="school")
    db_session.add_all([school, other_school, *(Role(name=name) for name in ("teacher", "student", "school_admin"))])
    await db_session.flush()

    async def account(username, role, org):
        return await create_user(
            db_session,
            UserCreate(
                username=username,
                full_name=username,
                password="netlab-test-pass",
                role_name=role,
                org_id=org,
            ),
        )

    teacher = await account("任课教师", "teacher", school.id)
    other_teacher = await account("另一位教师", "teacher", school.id)
    school_admin = await account("外校管理员", "school_admin", other_school.id)
    student = await account("已提交学生", "student", school.id)
    classmate = await account("同班学生", "student", school.id)
    outsider = await account("隔壁班学生", "student", school.id)
    target = Class(name="网络一班", org_id=school.id, created_by=teacher.id)
    other = Class(name="网络二班", org_id=school.id, created_by=other_teacher.id)
    course = KnowledgePoint(name="计算机网络", owner_id=teacher.id)
    db_session.add_all([target, other, course])
    await db_session.flush()
    student.class_id = classmate.class_id = target.id
    outsider.class_id = other.id
    semester = CourseSemester(
        course_id=course.id,
        name="秋季学期",
        owner_id=teacher.id,
        class_ids=[str(target.id), str(other.id)],
    )
    later = CourseSemester(
        course_id=course.id,
        name="春季学期",
        owner_id=teacher.id,
        class_ids=[str(target.id)],
    )
    db_session.add_all([semester, later, NetLabClassTierConfig(class_id=target.id, tier="foundation")])
    await db_session.commit()
    # The shared test session expires ORM instances when a rejected request rolls back.
    return tuple(
        SimpleNamespace(id=item.id, name=getattr(item, "name", None))
        for item in (
            course,
            semester,
            later,
            target,
            other,
            teacher,
            other_teacher,
            school_admin,
            student,
            classmate,
            outsider,
        )
    )


def auth(user):
    return {"Authorization": f"Bearer {create_access_token(user.id, '')}"}


@pytest.mark.asyncio
async def test_startup_repairs_legacy_tables_for_course_tasks_and_results(client, db_session, teaching):
    course, semester, _, target, _, teacher, _, _, student, *_ = teaching
    now = datetime.now(UTC)
    task = NetLabTask(
        semester_id=semester.id,
        class_id=target.id,
        publisher_id=teacher.id,
        topic_key="ch01_vm",
        title="原有实训",
        tier="foundation",
        due_at=now + timedelta(days=1),
    )
    db_session.add(task)
    await db_session.flush()
    task_id = task.id
    db_session.add(
        NetLabTaskSubmission(
            task_id=task_id,
            student_id=student.id,
            best_score=100,
            attempt_count=2,
            submitted_at=now,
            completed_at=now,
        )
    )
    await db_session.commit()

    # Recreate the schema left behind when NetLab first added task tables.
    await db_session.execute(text("ALTER TABLE netlab_tasks DROP COLUMN starts_at"))
    await db_session.execute(text("ALTER TABLE netlab_tasks DROP COLUMN custom_topic"))
    await db_session.execute(text("ALTER TABLE netlab_task_submissions DROP COLUMN report"))
    connection = await db_session.connection()
    await connection.run_sync(ensure_netlab_schema)
    await connection.run_sync(ensure_netlab_schema)
    await db_session.commit()
    db_session.expunge_all()

    url = f"/api/netlab/course-tasks/{course.id}/{semester.id}"
    response = await client.get(url, headers=auth(teacher))
    assert response.status_code == 200, response.text
    assert response.json()["tasks"][0]["title"] == "原有实训"
    assert response.json()["tasks"][0]["starts_at"] is None
    results = await client.get(f"{url}/{task_id}/results", headers=auth(teacher))
    assert results.status_code == 200, results.text
    submission = next(row["submission"] for row in results.json()["students"] if row["student_id"] == str(student.id))
    assert (submission["best_score"], submission["attempt_count"], submission["report"]) == (100, 2, None)


@pytest.mark.asyncio
async def test_published_task_is_class_and_semester_scoped(client, db_session, teaching):
    course, semester, later, target, other, teacher, other_teacher, school_admin, student, classmate, outsider = (
        teaching
    )
    base = f"/api/netlab/course-tasks/{course.id}"
    path = f"{base}/{semester.id}"
    deadline = (datetime.now(UTC) + timedelta(days=1)).isoformat()
    payload = {"class_id": str(target.id), "topic_key": "ch01_vm", "title": "回环接口实训", "due_at": deadline}
    config = await client.get(path, headers=auth(teacher))
    assert config.status_code == 200, config.text
    assert [item["id"] for item in config.json()["classes"]] == [str(target.id)]
    assert config.json()["classes"][0]["tier"] == "foundation"
    assert config.json()["associated_programs"] == []
    assert config.json()["topics_by_tier"]["foundation"] == []
    # Unassociated course cannot publish tasks
    assert (await client.post(path, json=payload, headers=auth(teacher))).status_code == 422

    # Associate course with built-in 网络实训 program
    programs = (await client.get("/api/netlab/programs", headers=auth(teacher))).json()
    netlab_prog = next(p for p in programs if p["kind"] == "builtin_netlab")
    assoc_res = await client.put(
        f"/api/netlab/courses/{course.id}/programs",
        json={"program_ids": [netlab_prog["id"]]},
        headers=auth(teacher),
    )
    assert assoc_res.status_code == 200, assoc_res.text

    config = await client.get(path, headers=auth(teacher))
    assert len(config.json()["associated_programs"]) == 1
    assert any(item["key"] == "ch01_vm" for item in config.json()["topics_by_tier"]["foundation"])
    assert any(item["key"] == "ch04_06" for item in config.json()["catalog_topics"])
    course_catalog = (await client.get(base, headers=auth(teacher))).json()
    assert course_catalog["catalog_topics"] == config.json()["catalog_topics"]
    assert (await client.post(path, json=payload, headers=auth(student))).status_code == 403
    assert (
        await client.post(path, json={**payload, "class_id": str(other.id)}, headers=auth(teacher))
    ).status_code == 404
    assert (await client.post(path, json={**payload, "topic_key": "ch04_06"}, headers=auth(teacher))).status_code == 422
    published = await client.post(path, json=payload, headers=auth(teacher))
    assert published.status_code == 201, published.text
    task_id = published.json()["id"]
    later_task = await client.post(f"{base}/{later.id}", json=payload, headers=auth(teacher))
    assert later_task.status_code == 201, later_task.text
    later_id = later_task.json()["id"]
    task_path = f"/api/netlab/tasks/{task_id}"
    results_path = f"{path}/{task_id}/results"
    assert (await client.get(results_path, headers=auth(other_teacher))).status_code == 404
    assert (await client.get(results_path, headers=auth(school_admin))).status_code == 404
    assert (await client.get(f"{base}/{later.id}/{task_id}/results", headers=auth(teacher))).status_code == 404
    assert (await client.get(task_path, headers=auth(outsider))).status_code == 404
    assert (await client.get("/api/netlab/tasks", headers=auth(outsider))).json() == []
    student_tasks = await client.get("/api/netlab/tasks", headers=auth(student))
    assert {item["id"] for item in student_tasks.json()} == {task_id, later_id}
    detail = (await client.get(task_path, headers=auth(student))).json()
    assert detail["course_name"] == course.name
    assert detail["lab_topic"]["sim_mode"] == "linux_vm"
    assert detail["submission"] is None
    assert detail["tier"] == "foundation"

    attempts_path = f"{task_path}/submissions"
    attempt = {"score": 100, "passed": True, "checks": [True, False]}
    assert (await client.post(attempts_path, json=attempt, headers=auth(outsider))).status_code == 404
    first = await client.post(attempts_path, json=attempt, headers=auth(student))
    assert first.status_code == 200, first.text
    assert first.json()["best_score"] == 50
    assert first.json()["completed_at"] is None
    passed = await client.post(attempts_path, json={**attempt, "checks": [True, True]}, headers=auth(student))
    assert passed.status_code == 200, passed.text
    saved = await client.post(attempts_path, json=attempt, headers=auth(student))
    assert saved.json()["best_score"] == 100
    assert saved.json()["attempt_count"] == 3
    assert saved.json()["completed_at"] == passed.json()["completed_at"]

    records = await client.get(results_path, headers=auth(teacher))
    assert records.status_code == 200, records.text
    report = {item["student_id"]: item["submission"] for item in records.json()["students"]}
    assert report[str(student.id)]["best_score"] == 100
    assert report[str(classmate.id)] is None
    assert str(outsider.id) not in report
    assert (await client.get(f"/api/netlab/tasks/{later_id}", headers=auth(student))).json()["submission"] is None
    assert (await client.get("/api/netlab/overview", headers=auth(student))).json()["progress_map"] == {}

    student_row = await db_session.get(User, student.id)
    student_row.class_id = other.id
    await db_session.commit()
    assert (await client.get(task_path, headers=auth(student))).status_code == 404
    report_after_move = (await client.get(results_path, headers=auth(teacher))).json()["students"]
    assert next(row for row in report_after_move if row["student_id"] == str(student.id))["former_member"]


@pytest.mark.asyncio
async def test_deadline_and_publish_validation(client, db_session, teaching):
    course, semester, _, target, _, teacher, _, _, student, *_ = teaching
    programs = (await client.get("/api/netlab/programs", headers=auth(teacher))).json()
    netlab_prog = next(p for p in programs if p["kind"] == "builtin_netlab")
    await client.put(
        f"/api/netlab/courses/{course.id}/programs",
        json={"program_ids": [netlab_prog["id"]]},
        headers=auth(teacher),
    )
    path = f"/api/netlab/course-tasks/{course.id}/{semester.id}"
    future = datetime.now(UTC) + timedelta(days=1)
    starts = datetime.now(UTC) + timedelta(hours=1)
    payload = {"class_id": str(target.id), "topic_key": "ch01_01", "due_at": future.isoformat()}
    assert (
        await client.get(f"/api/netlab/course-tasks/{uuid4()}/{semester.id}", headers=auth(teacher))
    ).status_code == 404
    assert (
        await client.post(path, json={**payload, "class_id": str(uuid4())}, headers=auth(teacher))
    ).status_code == 422
    past = datetime.now(UTC) - timedelta(minutes=1)
    assert (
        await client.post(path, json={**payload, "due_at": past.isoformat()}, headers=auth(teacher))
    ).status_code == 422
    assert (
        await client.post(path, json={**payload, "starts_at": future.isoformat()}, headers=auth(teacher))
    ).status_code == 422
    result = await client.post(path, json={**payload, "starts_at": starts.isoformat()}, headers=auth(teacher))
    assert result.status_code == 201, result.text
    task_id = result.json()["id"]
    assert not result.json()["closed"]
    task_path = f"/api/netlab/tasks/{task_id}"
    attempt = {"score": 85, "passed": True}
    assert datetime.fromisoformat(result.json()["starts_at"]) == starts
    early = await client.post(f"{task_path}/submissions", json=attempt, headers=auth(student))
    assert early.status_code == 409
    assert (await client.post(path, json=payload, headers=auth(teacher))).status_code == 409
    task = await db_session.get(NetLabTask, UUID(task_id))
    task.starts_at = past - timedelta(minutes=1)
    await db_session.commit()
    submission = await client.post(f"{task_path}/submissions", json=attempt, headers=auth(student))
    assert submission.status_code == 200, submission.text
    assert submission.json()["best_score"] == 85
    task = await db_session.get(NetLabTask, UUID(task_id))
    task.due_at = past
    await db_session.commit()
    assert (await client.get(f"/api/netlab/tasks/{task_id}", headers=auth(student))).json()["closed"]
    late = await client.post(
        f"/api/netlab/tasks/{task_id}/submissions", json={"score": 100, "passed": True}, headers=auth(student)
    )
    assert late.status_code == 409
    reopened = await client.post(path, json=payload, headers=auth(teacher))
    assert reopened.status_code == 201, reopened.text
    new_id = reopened.json()["id"]
    assert new_id != task_id
    assert (await client.get(task_path, headers=auth(student))).json()["submission"]["best_score"] == 85
    assert (await client.get(f"/api/netlab/tasks/{new_id}", headers=auth(student))).json()["submission"] is None


@pytest.mark.asyncio
async def test_lab_programs_crud_and_course_association(client, db_session, teaching):
    course, semester, _, target, _, teacher, _, _, student, *_ = teaching
    created = await client.post(
        "/api/netlab/programs",
        json={
            "name": "操作系统实训",
            "category": "操作系统",
            "description": "进程调度与内存管理实验",
            "topics": [{"title": "进程调度模拟", "chapter_title": "第1章", "description": ""}],
        },
        headers=auth(teacher),
    )
    assert created.status_code == 201, created.text
    prog = created.json()
    assert prog["name"] == "操作系统实训"
    assert prog["topic_count"] == 1

    updated = await client.patch(
        f"/api/netlab/programs/{prog['id']}",
        json={
            "name": "OS 核心实训",
            "topics": [
                {"title": "进程调度模拟", "chapter_title": "第1章", "description": "记录两次运行结果"},
                {"title": "页式存储管理", "chapter_title": "第2章", "description": ""},
            ],
        },
        headers=auth(teacher),
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["name"] == "OS 核心实训"
    assert updated.json()["topic_count"] == 2
    topic_id = updated.json()["topics"][0]["id"]

    assoc = await client.put(
        f"/api/netlab/courses/{course.id}/programs",
        json={"program_ids": [prog["id"]]},
        headers=auth(teacher),
    )
    assert assoc.status_code == 200, assoc.text
    assert [p["id"] for p in assoc.json()["associated_programs"]] == [prog["id"]]

    course_path = f"/api/netlab/course-tasks/{course.id}/{semester.id}"
    pub = await client.post(
        course_path,
        json={
            "class_id": str(target.id),
            "topic_key": f"custom:{topic_id}",
            "title": "第一次OS实训",
            "due_at": (datetime.now(UTC) + timedelta(days=1)).isoformat(),
        },
        headers=auth(teacher),
    )
    assert pub.status_code == 201, pub.text
    assert pub.json()["topic"]["title"] == "进程调度模拟"
    task_id = pub.json()["id"]
    task_path = f"/api/netlab/tasks/{task_id}"
    detail = (await client.get(task_path, headers=auth(student))).json()
    assert detail["instructions"] == "记录两次运行结果"
    assert detail["lab_topic"] is None
    submitted = await client.post(
        f"{task_path}/submissions",
        headers=auth(student),
        json={
            "score": 100,
            "passed": True,
            "report": "两次运行均已完成",
        },
    )
    assert submitted.status_code == 200, submitted.text
    assert submitted.json()["report"] == "两次运行均已完成"
    assert submitted.json()["best_score"] == 0

    deleted = await client.delete(f"/api/netlab/programs/{prog['id']}", headers=auth(teacher))
    assert deleted.status_code == 204
    course_progs = (await client.get(f"/api/netlab/courses/{course.id}/programs", headers=auth(teacher))).json()
    assert course_progs["associated_programs"] == []
    detail = (await client.get(task_path, headers=auth(student))).json()
    assert detail["instructions"] == "记录两次运行结果"
    results = (await client.get(f"{course_path}/{task_id}/results", headers=auth(teacher))).json()
    result = next(item for item in results["students"] if item["student_id"] == str(student.id))
    assert result["submission"]["report"] == "两次运行均已完成"
