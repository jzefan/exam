import io
import json
import uuid

import pytest
from docx import Document
from PIL import Image
from sqlalchemy import select

from app.config import settings
from app.auth.schemas import UserCreate
from app.auth.security import create_access_token
from app.auth.service import create_user
from app.exams.models import StudentExamSubmission, StudentExamSubmissionAnswer
from app.exams import router as teacher_routes, student_router
from app.grading.models import GradingTask
from app.grading.providers.qwen import QwenVisionGradingProvider
from app.grading.seed import seed_grading_defaults
from app.grading.service import apply_grading_task_result_to_exam_submission, run_grading_task_with_role_binding
from app.learning.models import KnowledgePoint
from app.questions.models import Question, QuestionBank, QuestionType
from app.rbac.models import Organization, TeacherStudent
from app.rbac.seed import seed_permissions, seed_roles
from app.uploads import router as uploads


@pytest.mark.asyncio
async def test_classroom_uses_the_selected_login_role(client, db_session):
    await seed_permissions(db_session)
    await seed_roles(db_session)
    org = Organization(name="Classroom Roles School", type="school", is_active=True)
    db_session.add(org)
    await db_session.flush()

    teacher = await create_user(db_session, UserCreate(
        username="classroom-dual-role", email="classroom-dual-role@example.com", password="testpass123",
        full_name="课堂教师", org_id=org.id, role_names=["teacher", "student"],
    ))
    student = await create_user(db_session, UserCreate(
        username="classroom-role-student", email="classroom-role-student@example.com", password="testpass123",
        full_name="课堂学生", org_id=org.id, role_name="student",
    ))
    course = KnowledgePoint(name="课堂身份验证课程", owner_id=teacher.id)
    db_session.add_all([course, TeacherStudent(teacher_id=teacher.id, student_id=student.id)])
    await db_session.commit()
    student_id = student.id

    async def select_role(role_name):
        login = await client.post("/api/auth/login", json={"username": teacher.username, "password": "testpass123"})
        assert login.status_code == 200 and login.json()["requires_role_selection"]
        response = await client.post("/api/auth/login/select-role", json={
            "selection_token": login.json()["selection_token"], "role_name": role_name,
        })
        assert response.status_code == 200, response.text
        assert response.json()["user"]["primary_org"]["role_name"] == role_name
        # The test client reuses its DB session across requests.
        await db_session.refresh(teacher)
        return {"Authorization": f"Bearer {response.json()['access_token']}"}

    teacher_auth = await select_role("teacher")
    payload = {
        "category": "practice", "title": "课堂身份验证练习", "course_kp_id": str(course.id),
        "student_ids": [str(student_id)], "first_question": {"source": "manual", "question": {
            "type": "short_answer", "title": "请说明原因", "content": {"text": "请说明原因"},
            "answer": {"points": ["参考答案"]}, "score": 2, "difficulty": 1,
        }},
    }
    created = await client.post("/api/exams/classroom", headers=teacher_auth, json=payload)
    assert created.status_code == 201, created.text
    exam_id = created.json()["id"]
    staff_url = f"/api/exams/{exam_id}"

    classroom = await client.get(f"{staff_url}/classroom", headers=teacher_auth)
    assert classroom.status_code == 200, classroom.text
    assert classroom.json()["exam"]["id"] == exam_id
    assert (await client.get(f"{staff_url}/analysis", headers=teacher_auth)).status_code == 200
    assert exam_id in {exam["id"] for exam in (await client.get("/api/exams", headers=teacher_auth)).json()}

    student_session = await select_role("student")
    assert (await client.get(f"{staff_url}/classroom", headers=student_session)).status_code == 403
    assert (await client.get(f"{staff_url}/analysis", headers=student_session)).status_code == 403
    assert (await client.post("/api/exams/classroom", headers=student_session, json=payload)).status_code == 403
    assert (await client.patch(f"{staff_url}/status", headers=student_session, json={"status": "closed"})).status_code == 404

    student_auth = {"Authorization": f"Bearer {create_access_token(student_id, 'student')}"}
    assert (await client.get(f"/api/student/exams/{exam_id}/classroom", headers=student_auth)).status_code == 200
    assert (await client.get(f"{staff_url}/classroom", headers=student_auth)).status_code == 403
    assert (await client.get(f"{staff_url}/analysis", headers=student_auth)).status_code == 403


@pytest.mark.asyncio
@pytest.mark.parametrize("category,course_tab", [("practice", "assignments"), ("exam", "exams")])
async def test_classroom_questions_are_published_and_submitted_individually(
    client, db_session, category, course_tab,
):
    await seed_permissions(db_session)
    await seed_roles(db_session)
    org = Organization(name="Classroom School", type="school", is_active=True)
    db_session.add(org)
    await db_session.flush()

    async def user(role_name):
        return await create_user(db_session, UserCreate(
            username=f"classroom-{role_name}", email=f"classroom-{role_name}@example.com",
            password="testpass123", full_name=role_name, role_name=role_name, org_id=org.id,
        ))

    teacher = await user("teacher")
    student = await user("student")
    teacher_auth = {"Authorization": f"Bearer {create_access_token(teacher.id, '')}"}
    student_auth = {"Authorization": f"Bearer {create_access_token(student.id, '')}"}
    course = KnowledgePoint(name="课堂测试课程", owner_id=teacher.id)
    bank = QuestionBank(name="课堂测试课程-题库", owner_id=teacher.id)
    db_session.add_all([course, bank, TeacherStudent(teacher_id=teacher.id, student_id=student.id)])
    await db_session.flush()
    bank_question = Question(
        type=QuestionType.TRUE_FALSE, title="题库题", content={"text": "题库题"},
        answer={"correct": True}, difficulty=1, score=3, question_bank_id=bank.id,
        created_by=teacher.id, owner_id=teacher.id,
    )
    db_session.add(bank_question)
    await db_session.commit()
    course_id = str(course.id)
    bank_id = str(bank.id)
    bank_question_id = str(bank_question.id)
    student_id = str(student.id)

    def temporary_question(source, title, score):
        return {"source": source, "question": {
            "type": "true_false", "title": title, "content": {"text": title},
            "answer": {"correct": True}, "difficulty": 1, "score": score,
            "question_bank_id": bank_id, "knowledge_point_ids": [course_id],
        }}

    created = await client.post("/api/exams/classroom", headers=teacher_auth, json={
        "category": category, "title": "课堂逐题测试", "course_kp_id": course_id,
        "student_ids": [student_id], "first_question": temporary_question("manual", "手动题", 2),
    })
    assert created.status_code == 201, created.text
    exam = created.json()
    assert exam["classroom_mode"] is True
    exam_id = exam["id"]
    first_id = exam["questions"][0]["question_id"]
    teacher_url = f"/api/exams/{exam_id}"
    student_url = f"/api/student/exams/{exam_id}"

    async def student_state():
        response = await client.get(f"{student_url}/classroom", headers=student_auth)
        assert response.status_code == 200, response.text
        return response.json()

    async def submit(question_id):
        return await client.post(f"{student_url}/submit", headers=student_auth, json={
            "classroom_question_id": question_id,
            "answers": [{"question_id": question_id, "answer_content": {"value": True}}],
        })

    assert (await client.get(f"{student_url}/classroom", headers=teacher_auth)).status_code == 404
    assert (await client.get(teacher_url, headers=student_auth)).status_code == 404
    first = (await student_state())["question"]
    assert first["question_id"] == first_id
    assert "answer" not in first
    assert (await submit(first_id)).status_code == 200
    assert (await submit(first_id)).json()["score"] is None
    assert (await student_state())["question"] is None
    if category == "practice":
        feedback = (await student_state())["question_feedback"][0]
        assert feedback["grading_state"] == "waiting" and feedback["score_awarded"] is None
        assert feedback["answer_content"] == {"value": True}
        assert await db_session.scalar(select(GradingTask.id)) is None
    assert (await client.get(f"{student_url}/result", headers=student_auth)).status_code == 409

    bank_payload = {"question": {"source": "bank", "question_id": bank_question_id}}
    second = await client.post(f"{teacher_url}/classroom/questions", headers=teacher_auth, json=bank_payload)
    assert second.status_code == 201, second.text
    assert (await client.post(f"{teacher_url}/classroom/questions", headers=teacher_auth, json=bank_payload)).status_code == 409
    third = await client.post(f"{teacher_url}/classroom/questions", headers=teacher_auth, json={
        "question": temporary_question("ai", "AI 题", 4),
    })
    assert third.status_code == 201, third.text
    third_id = third.json()["questions"][2]["question_id"]
    second_id = bank_question_id
    assert third.json()["total_score"] == 9
    assert (await student_state())["question"]["question_id"] == second_id
    assert (await submit(third_id)).status_code == 409
    unsubmitted_score = await client.patch(
        f"{teacher_url}/students/{student_id}/questions/{second_id}/score",
        headers=teacher_auth, json={"score_awarded": 3},
    )
    assert unsubmitted_score.status_code == 409
    assert (await submit(second_id)).status_code == 200
    assert (await student_state())["question"]["question_id"] == third_id
    assert (await submit(third_id)).status_code == 200
    assert (await student_state())["submitted_count"] == 3

    status = await client.get(f"{teacher_url}/classroom", headers=teacher_auth)
    assert status.json()["submissions_by_question"] == {first_id: 1, second_id: 1, third_id: 1}
    visible = await client.get(f"/api/teacher/courses/{course_id}/{course_tab}", headers=teacher_auth)
    assert visible.json()[0]["classroom_mode"] is True
    reusable = await client.get(f"/api/questions?id_in={first_id},{second_id},{third_id}", headers=teacher_auth)
    assert [question["id"] for question in reusable.json()] == [second_id]
    no_bank = await client.get("/api/question-banks", headers=teacher_auth)
    assert no_bank.headers["X-No-Bank-Count"] == "0"

    assert (await client.patch(teacher_url, headers=teacher_auth, json={"question_items": []})).status_code == 409
    close_url = teacher_url if category == "exam" else f"{teacher_url}/status"
    closed = await client.patch(close_url, headers=teacher_auth, json={"status": "closed"})
    assert closed.status_code == 200, closed.text
    finished_state = await student_state()
    assert finished_state["open"] is False
    if category == "practice":
        assert {item["question_id"]: item["answer_content"] for item in finished_state["question_feedback"]} == {
            first_id: {"value": True}, second_id: {"value": True}, third_id: {"value": True},
        }
    assert (await submit(str(uuid.uuid4()))).status_code == 410
    assert (await client.post(f"{teacher_url}/classroom/questions", headers=teacher_auth, json=bank_payload)).status_code == 409
    result = await client.get(f"{student_url}/result", headers=student_auth)
    assert result.status_code == 200, result.text
    if category == "practice":
        assert result.json()["score"] is None
        assert all(row["grading_waiting"] for row in result.json()["questions"])
        listed = (await client.get("/api/exams", headers=student_auth)).json()
        own_exam = next(row for row in listed if row["id"] == exam_id)
        assert own_exam["grading_waiting"] and own_exam["score"] is None
        analysis = (await client.get(f"{teacher_url}/analysis", headers=teacher_auth)).json()
        assert analysis["overall"]["graded_count"] == 0 and analysis["overall"]["submitted_count"] == 1
        for question_id, score in zip((first_id, second_id, third_id), (2, 3, 4)):
            marked = await client.patch(
                f"{teacher_url}/students/{student_id}/questions/{question_id}/score",
                headers=teacher_auth, json={"score_awarded": score},
            )
            assert marked.status_code == 200, marked.text
        result = await client.get(f"{student_url}/result", headers=student_auth)
    assert result.json()["score"] == result.json()["total_score"] == 9
    assert [question["question_id"] for question in result.json()["questions"]] == [first_id, second_id, third_id]

    submissions = (await db_session.scalars(select(StudentExamSubmission))).all()
    assert len(submissions) == 1
    answers = (await db_session.scalars(select(StudentExamSubmissionAnswer))).all()
    assert {str(answer.question_id) for answer in answers} == {first_id, second_id, third_id}
    temporary_questions = (await db_session.scalars(select(Question).where(Question.exam_only.is_(True)))).all()
    assert {question.source for question in temporary_questions} == {"manual", "ai_generated"}
    assert all(question.question_bank_id is None and not question.knowledge_points for question in temporary_questions)


@pytest.mark.asyncio
async def test_classroom_grades_student_evidence_and_keeps_teacher_feedback(client, db_session, tmp_path, monkeypatch):
    await seed_permissions(db_session)
    await seed_roles(db_session)
    await seed_grading_defaults(db_session)
    org = Organization(name="Evidence School", type="school", is_active=True)
    db_session.add(org)
    await db_session.flush()
    users = [
        await create_user(db_session, UserCreate(
            username=name, email=f"{name}@example.com", password="testpass123",
            full_name=name, role_name=role, org_id=org.id,
        ))
        for name, role in [("instructor", "teacher"), ("participant", "student"), ("unassigned", "student")]
    ]
    teacher, student, unassigned = users
    course = KnowledgePoint(name="图片与文件练习课程", owner_id=teacher.id)
    db_session.add_all([course, TeacherStudent(teacher_id=teacher.id, student_id=student.id)])
    await db_session.commit()

    student_id = str(student.id)
    teacher_auth, student_auth, unassigned_auth = [
        {"Authorization": f"Bearer {create_access_token(user.id, '')}"} for user in users
    ]

    requests = []
    queued = []

    async def enqueue(task_ids):
        queued.extend(task_ids)

    async def vision_response(_provider, payload):
        requests.append(payload)
        return {"choices": [{"message": {"content": json.dumps({
            "score_total": 8, "dimension_scores": {"answer_point_coverage": 5, "accuracy": 3},
            "deduction_reasons": [], "strengths": ["图中有递增趋势"],
            "improvement_suggestions": ["请补充坐标单位"], "evidence_summary": {}, "risk_flags": [],
        }, ensure_ascii=False)}}]}

    monkeypatch.setattr(settings, "qwen_api_key", "fixture-key")
    monkeypatch.setattr(QwenVisionGradingProvider, "_request_completion", vision_response)
    monkeypatch.setattr(uploads, "UPLOAD_DIR", tmp_path)
    monkeypatch.setattr(student_router, "_run_subjective_grading_tasks", enqueue)
    monkeypatch.setattr(teacher_routes, "_run_subjective_grading_tasks", enqueue)

    created = await client.post("/api/exams/classroom", headers=teacher_auth, json={
        "category": "practice", "title": "图片与文件批改", "student_ids": [student_id],
        "course_kp_id": str(course.id),
        "first_question": {"source": "manual", "question": {
            "type": "short_answer", "title": "说明图表趋势", "content": {"text": "说明图表趋势"},
            "answer": {"points": ["仅教师可见参考答案"]}, "score": 10, "difficulty": 2,
        }},
    })
    assert created.status_code == 201, created.text
    exam_id = created.json()["id"]
    question_id = created.json()["questions"][0]["question_id"]
    exam_url = f"/api/exams/{exam_id}"
    answers_url = f"{exam_url}/classroom/questions/{question_id}/answers"
    state_url = f"/api/student/exams/{exam_id}/classroom"
    image = io.BytesIO()
    Image.new("RGB", (10, 10), "white").save(image, format="PNG")
    doc = Document()
    doc.add_paragraph("附件中的解释：速度随时间增加。")
    word = io.BytesIO()
    doc.save(word)
    scanned = io.BytesIO()
    Image.new("RGB", (20, 20), "white").save(scanned, format="PDF")

    async def upload(path, filename, content, mime_type):
        response = await client.post(f"/api/uploads/{path}", headers=student_auth, files={
            "file": (filename, content.getvalue(), mime_type),
        })
        assert response.status_code == 200, response.text
        return response.json()["url"]

    image_path = await upload("image", "趋势.png", image, "image/png")
    word_path = await upload("file", "过程.docx", word, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    pdf_path = await upload("file", "扫描件.pdf", scanned, "application/pdf")
    answer_content = {
        "html": f'<p><img src="{image_path}"></p>',
        "attachments": [{"name": "过程.docx", "url": word_path}, {"name": "扫描件.pdf", "url": pdf_path}],
    }
    submitted = await client.post(f"/api/student/exams/{exam_id}/submit", headers=student_auth, json={
        "classroom_question_id": question_id,
        "answers": [{"question_id": question_id, "answer_content": answer_content}],
    })
    assert submitted.status_code == 200, submitted.text
    assert queued == []
    waiting = await client.get(state_url, headers=student_auth)
    feedback = waiting.json()["question_feedback"][0]
    assert feedback["grading_state"] == "waiting"
    assert feedback["answer_content"] == answer_content
    assert "仅教师可见参考答案" not in waiting.text
    settings_url = f"{exam_url}/classroom/ai-grading"
    default_settings = (await client.get(f"{exam_url}/classroom", headers=teacher_auth)).json()["ai_grading"]
    assert default_settings == {"enabled": False, "prompt": ""}
    assert (await client.patch(settings_url, headers=student_auth, json={"enabled": True})).status_code == 404
    general_prompt = "重点评价图表标注和论证过程"
    enabled = await client.patch(settings_url, headers=teacher_auth, json={"enabled": True, "prompt": general_prompt})
    assert enabled.status_code == 200, enabled.text
    assert enabled.json()["queued"] == 1
    assert len(queued) == 1
    task = await db_session.get(GradingTask, uuid.UUID(queued[0]))
    assert len(task.attachment_refs) == 3
    assert task.teacher_prompt == general_prompt

    state = (await client.get(state_url, headers=student_auth)).json()
    assert state["ai_grading_pending"]
    assert state["question_feedback"][0]["grading_state"] == "pending"
    assert state["question_feedback"][0]["score_awarded"] is None
    assert (await client.get(state_url, headers=unassigned_auth)).status_code == 404
    assert (await client.get(answers_url, headers=student_auth)).status_code == 404
    answers = (await client.get(answers_url, headers=teacher_auth)).json()["answers"]
    assert len(answers) == 1 and answers[0]["answer_content"] == answer_content

    marked = await client.patch(
        f"{exam_url}/students/{student_id}/questions/{question_id}/score",
        headers=teacher_auth, json={"score_awarded": 9, "feedback_comment": "注意横轴单位"},
    )
    assert marked.status_code == 200, marked.text
    assert (await client.get(state_url, headers=student_auth)).json()["question_feedback"][0]["teacher_comment"] == "注意横轴单位"
    retry_url = f"{answers_url}/{student_id}/ai-grade"
    assert (await client.post(retry_url, headers=teacher_auth)).status_code == 409
    question_grade_url = f"{exam_url}/questions/{question_id}/ai-grade"
    assert (await client.post(question_grade_url, headers=teacher_auth, json={"prompt": "评分中"})).status_code == 409

    assert (await run_grading_task_with_role_binding(db_session, queued[0]))["status"] == "completed"
    await apply_grading_task_result_to_exam_submission(db_session, queued[0])
    await db_session.commit()
    for payload in requests:
        assert general_prompt in payload["messages"][0]["content"]
        parts = payload["messages"][1]["content"]
        assert "附件中的解释：速度随时间增加。" in parts[0]["text"]
        assert len(parts) == 3
        assert all(part["image_url"]["url"].startswith("data:image/jpeg;base64,") for part in parts[1:])
    assert len(requests) >= 2

    live = await client.get(state_url, headers=student_auth)
    assert "仅教师可见参考答案" not in live.text
    feedback = live.json()["question_feedback"][0]
    assert feedback["score_awarded"] == 9
    assert feedback["teacher_comment"] == "注意横轴单位"
    assert feedback["suggestions"] == ["请补充坐标单位"]
    assert not live.json()["ai_grading_pending"]
    snapshot = await db_session.scalar(select(StudentExamSubmissionAnswer))
    assert snapshot.score_awarded == 9 and snapshot.feedback["teacher_comment"] == "注意横轴单位"
    question_prompt = "重新评分时重点看横坐标时间的单位"
    regraded = await client.post(question_grade_url, headers=teacher_auth, json={"prompt": question_prompt})
    assert regraded.status_code == 202 and regraded.json()["queued"] == 1, regraded.text
    assert len(queued) == 2 and queued[0] != queued[1]
    question_state = (await client.get(answers_url, headers=teacher_auth)).json()
    assert question_state["grading_prompt"] == question_prompt
    requests.clear()
    assert (await run_grading_task_with_role_binding(db_session, queued[1]))["status"] == "completed"
    await apply_grading_task_result_to_exam_submission(db_session, queued[1])
    await db_session.commit()
    assert requests and all(question_prompt in payload["messages"][0]["content"] for payload in requests)
    assert (await client.get(state_url, headers=student_auth)).json()["question_feedback"][0]["score_awarded"] == 9
    detail = await client.get(f"/api/grading/inbox/tasks/{queued[1]}", headers=teacher_auth)
    assert detail.status_code == 200, detail.text
    assert detail.json()["suggested_score"] == 8 and detail.json()["confirmed_score"] == 9
    override = await client.post(f"/api/grading/tasks/{queued[1]}/manual-score", headers=teacher_auth, json={
        "score_total": 7, "reason": "教师复核",
    })
    assert override.status_code == 200, override.text
    confirmed = await client.post(f"/api/grading/tasks/{queued[1]}/confirm", headers=teacher_auth)
    assert confirmed.status_code == 200, confirmed.text
    after_override = (await client.get(state_url, headers=student_auth)).json()["question_feedback"][0]
    assert after_override["score_awarded"] == 7 and after_override["teacher_comment"] == "注意横轴单位"

    next_question = {"source": "manual", "question": {
        "type": "true_false", "title": "速度会增加", "content": {"text": "速度会增加"},
        "answer": {"correct": True}, "score": 2, "difficulty": 1,
    }}
    published = await client.post(f"{exam_url}/classroom/questions", headers=teacher_auth, json={"question": next_question})
    assert published.status_code == 201, published.text
    next_id = published.json()["questions"][1]["question_id"]
    submitted_next = await client.post(f"/api/student/exams/{exam_id}/submit", headers=student_auth, json={
        "classroom_question_id": next_id,
        "answers": [{"question_id": next_id, "answer_content": {"value": True}}],
    })
    assert submitted_next.status_code == 200, submitted_next.text
    next_task = await db_session.get(GradingTask, uuid.UUID(queued[2]))
    assert next_task.question_type == "true_false" and next_task.teacher_prompt == general_prompt
    assert next_task.standard_answers == [{"correct": True}]
