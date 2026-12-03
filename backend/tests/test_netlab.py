"""Tests for the tiered Computer Networks Virtual Lab (NetLab) module."""

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.schemas import UserCreate
from app.auth.security import create_access_token
from app.auth.service import create_user
from app.rbac.models import Class, Organization, Role, UserOrganization


@pytest.mark.asyncio
async def test_netlab_overview_includes_graded_vm_labs_in_standard_track(admin_client: AsyncClient):
    res = await admin_client.get("/api/netlab/overview")
    assert res.status_code == 200
    data = res.json()
    assert data["tier_context"]["active_tier"] == "standard"
    assert data["tier_context"]["can_manage_tiers"] is True
    assert len(data["chapters"]) == 7
    total_topics = sum(len(ch["topics"]) for ch in data["chapters"])
    assert total_topics == 32
    vm_topics = [t["key"] for ch in data["chapters"] for t in ch["topics"] if t["sim_mode"] == "linux_vm"]
    assert vm_topics == ["ch01_vm", "ch04_vm", "ch06_vm"]
    assert data["chapters"][0]["topics"][0]["key"] == "ch01_vm"
    assert data["stats"]["total_topics"] == 31  # 31 graded + 1 sandbox
    assert data["stats"]["max_stars"] == 93
    assert data["stats"]["total_quizzes"] == 7


@pytest.mark.asyncio
async def test_netlab_three_tiers_have_differentiated_curriculum_and_isolated_progress(
    admin_client: AsyncClient,
):
    l1 = (await admin_client.get("/api/netlab/overview?tier=foundation")).json()
    l2 = (await admin_client.get("/api/netlab/overview?tier=standard")).json()
    l3 = (await admin_client.get("/api/netlab/overview?tier=advanced")).json()

    l1_count = sum(len(ch["topics"]) for ch in l1["chapters"])
    l2_count = sum(len(ch["topics"]) for ch in l2["chapters"])
    l3_count = sum(len(ch["topics"]) for ch in l3["chapters"])

    # L1 (vocational/college) < L2 (standard undergrad) < L3 (985/211 elite)
    assert l1_count < l2_count < l3_count
    assert l3_count == 34

    # Progress submitted on L3 does not leak into L1
    sub = await admin_client.post(
        "/api/netlab/progress",
        json={
            "chapter_key": "ch04",
            "topic_key": "ch04_06",
            "tier": "advanced",
            "stars": 3,
            "score": 96,
            "metrics": {"aggregated_prefix": "172.16.4.0/22"},
        },
    )
    assert sub.status_code == 200
    assert sub.json()["tier"] == "advanced"

    l1_after = (await admin_client.get("/api/netlab/overview?tier=foundation")).json()
    l3_after = (await admin_client.get("/api/netlab/overview?tier=advanced")).json()
    assert l1_after["stats"]["completed_topics"] == 0
    assert l3_after["stats"]["completed_topics"] == 1


@pytest.mark.asyncio
async def test_netlab_progress_persists_keeps_max_stars_and_enforces_hint_cap(
    admin_client: AsyncClient,
):
    # Using full level-3 hint caps stars at 2 on server
    res_hint = await admin_client.post(
        "/api/netlab/progress",
        json={
            "chapter_key": "ch05",
            "topic_key": "ch05_03",
            "stars": 3,
            "score": 100,
            "hint_level_used": 3,
            "metrics": {"ssthresh": 16, "rounds": 14},
        },
    )
    assert res_hint.status_code == 200
    assert res_hint.json()["stars"] == 2
    assert res_hint.json()["attempt_count"] == 1

    # Upgrade to 3 stars without level-3 hint
    res2 = await admin_client.post(
        "/api/netlab/progress",
        json={
            "chapter_key": "ch05",
            "topic_key": "ch05_03",
            "stars": 3,
            "score": 98,
            "hint_level_used": 0,
            "metrics": {"ssthresh": 16, "rounds": 11},
        },
    )
    assert res2.status_code == 200
    assert res2.json()["stars"] == 3
    assert res2.json()["score"] == 98
    assert res2.json()["attempt_count"] == 2

    # Lower score later must not downgrade existing 3 stars
    res3 = await admin_client.post(
        "/api/netlab/progress",
        json={
            "chapter_key": "ch05",
            "topic_key": "ch05_03",
            "stars": 1,
            "score": 60,
            "metrics": {"ssthresh": 8, "rounds": 20},
        },
    )
    assert res3.status_code == 200
    assert res3.json()["stars"] == 3
    assert res3.json()["score"] == 98


@pytest.mark.asyncio
async def test_netlab_micro_challenge_consolidation_loop(admin_client: AsyncClient):
    ch_res = await admin_client.get("/api/netlab/topics/ch03_05/challenge")
    assert ch_res.status_code == 200
    ch_data = ch_res.json()
    assert "answer_index" not in ch_data
    assert len(ch_data["options"]) == 4

    wrong = await admin_client.post(
        "/api/netlab/topics/ch03_05/challenge",
        json={"selected_index": 0},
    )
    assert wrong.status_code == 200
    assert wrong.json()["is_correct"] is False
    assert wrong.json()["challenge_passed"] is False

    right = await admin_client.post(
        "/api/netlab/topics/ch03_05/challenge",
        json={"selected_index": 1},
    )
    assert right.status_code == 200
    assert right.json()["is_correct"] is True
    assert right.json()["challenge_passed"] is True
    assert "802.1Q" in right.json()["takeaway_rule"]

    overview = (await admin_client.get("/api/netlab/overview")).json()
    assert overview["stats"]["mastered_challenges"] == 1


@pytest.mark.asyncio
async def test_netlab_quiz_fetch_and_submit_across_tiers(admin_client: AsyncClient):
    quiz_res = await admin_client.get("/api/netlab/chapters/ch01/quiz")
    assert quiz_res.status_code == 200
    quiz = quiz_res.json()
    assert len(quiz["questions"]) == 4
    for q in quiz["questions"]:
        assert "answer_index" not in q
        assert "explanation" not in q

    submit_res = await admin_client.post(
        "/api/netlab/chapters/ch01/quiz/submit",
        json={"answers": {"ch01_q1": 1, "ch01_q2": 1, "ch01_q3": 2, "ch01_q4": 1}},
    )
    assert submit_res.status_code == 200
    result = submit_res.json()
    assert result["score"] == 100
    assert result["passed"] is True

    # L3 advanced quiz serves 408 quantitative questions
    adv_quiz = (await admin_client.get("/api/netlab/chapters/ch01/quiz?tier=advanced")).json()
    assert adv_quiz["tier"] == "advanced"
    assert any(q["id"] == "ch01_a1" for q in adv_quiz["questions"])


@pytest.mark.asyncio
async def test_plan_b_student_class_tier_lock_forbids_cross_tier_access(
    client: AsyncClient,
    admin_token: str,
    db_session: AsyncSession,
):
    # Fetch admin's primary org
    org = (await db_session.execute(Organization.__table__.select())).first()
    assert org is not None
    org_id = org.id

    student_role = Role(name="student", display_name="Student", is_system=True)
    db_session.add(student_role)
    vocational_cls = Class(name="24级计算机网络高职1班", org_id=org_id)
    elite_cls = Class(name="24级计科拔尖实验班", org_id=org_id)
    db_session.add_all([vocational_cls, elite_cls])
    await db_session.flush()

    stu_l1 = await create_user(
        db_session,
        UserCreate(
            username="stu_voc",
            email="stu_voc@example.com",
            password="password123",
            full_name="高职学生甲",
            role_name="student",
        ),
    )
    stu_l1.class_id = vocational_cls.id

    stu_l3 = await create_user(
        db_session,
        UserCreate(
            username="stu_985",
            email="stu_985@example.com",
            password="password123",
            full_name="拔尖学生乙",
            role_name="student",
        ),
    )
    stu_l3.class_id = elite_cls.id
    vocational_cls_id = vocational_cls.id
    elite_cls_id = elite_cls.id
    stu_l1_id = stu_l1.id
    stu_l3_id = stu_l3.id
    await db_session.commit()

    # Admin configures class tier locks via management API
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    r1 = await client.put(
        f"/api/netlab/tier-management/classes/{vocational_cls_id}",
        json={"tier": "foundation"},
        headers=admin_headers,
    )
    assert r1.status_code == 200
    r2 = await client.put(
        f"/api/netlab/tier-management/classes/{elite_cls_id}",
        json={"tier": "advanced"},
        headers=admin_headers,
    )
    assert r2.status_code == 200

    # Student 1 (locked to foundation)
    stu_l1_headers = {"Authorization": f"Bearer {create_access_token(stu_l1_id, '')}"}
    ov1 = await client.get("/api/netlab/overview", headers=stu_l1_headers)
    assert ov1.status_code == 200
    assert ov1.json()["tier_context"]["active_tier"] == "foundation"
    assert ov1.json()["tier_context"]["locked"] is True
    assert "24级计算机网络高职1班" in ov1.json()["tier_context"]["lock_source"]

    # Student 1 CANNOT switch to advanced or standard (403)
    forbidden_ov = await client.get("/api/netlab/overview?tier=advanced", headers=stu_l1_headers)
    assert forbidden_ov.status_code == 403

    # Student 1 CANNOT submit an advanced-only topic (403)
    forbidden_prog = await client.post(
        "/api/netlab/progress",
        json={"chapter_key": "ch04", "topic_key": "ch04_06", "stars": 3, "score": 100, "metrics": {}},
        headers=stu_l1_headers,
    )
    assert forbidden_prog.status_code == 403

    # Student 1 CANNOT open teacher tier management API (403)
    forbidden_mgmt = await client.get("/api/netlab/tier-management", headers=stu_l1_headers)
    assert forbidden_mgmt.status_code == 403

    # Student 2 (locked to advanced) gets the complete catalogue
    stu_l3_headers = {"Authorization": f"Bearer {create_access_token(stu_l3_id, '')}"}
    ov3 = await client.get("/api/netlab/overview", headers=stu_l3_headers)
    assert ov3.status_code == 200
    assert ov3.json()["tier_context"]["active_tier"] == "advanced"
    assert sum(len(ch["topics"]) for ch in ov3.json()["chapters"]) == 34


@pytest.mark.asyncio
async def test_netlab_invalid_topic_returns_404(admin_client: AsyncClient):
    res = await admin_client.post(
        "/api/netlab/progress",
        json={
            "chapter_key": "ch01",
            "topic_key": "ch99_99",
            "stars": 3,
            "score": 100,
            "metrics": {},
        },
    )
    assert res.status_code == 404
