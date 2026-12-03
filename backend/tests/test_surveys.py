import json

import pytest

from app.auth.schemas import UserCreate
from app.auth.security import create_access_token
from app.auth.service import create_user
from app.rbac.models import Organization, Role
from app.surveys import service

ROOT = "/api/teacher/surveys"
QUESTIONS = [
    {"id": "pace", "kind": "single", "prompt": "课程节奏如何？", "options": ["适中", "太快"]},
    {"id": "tools", "kind": "multiple", "prompt": "哪些环节有帮助？", "options": ["讲解", "练习"]},
    {"id": "rating", "kind": "rating", "prompt": "满意度？"},
    {"id": "comments", "kind": "text", "prompt": "其他建议？", "required": False},
]


@pytest.fixture
async def accounts(db_session):
    db_session.add_all(
        [
            Organization(name="测试学校", type="school", is_active=True),
            Role(name="teacher", display_name="Teacher"),
            Role(name="student", display_name="Student"),
        ]
    )
    await db_session.flush()
    headers = []
    for name, role in [("owner", "teacher"), ("other", "teacher"), ("student", "student")]:
        user = await create_user(
            db_session, UserCreate(username=name, full_name=name, password="local-test", role_name=role)
        )
        headers.append({"Authorization": f"Bearer {create_access_token(user.id, '')}"})
    await db_session.commit()
    return headers


async def test_publish_collect_analyze_and_close(client, accounts, monkeypatch):
    owner, other, student = accounts
    draft = {"title": "期中反馈", "goal": "改进教学", "questions": QUESTIONS}
    opening = "同学们好！\n请根据本学期的体验填写。"
    created = await client.post(ROOT, headers=owner, json={**draft, "opening_text": f"  {opening}  "})
    assert created.status_code == 201
    survey = created.json()
    assert survey["opening_text"] == opening
    url = f"{ROOT}/{survey['id']}"
    public = f"/api/public/surveys/{survey['share_code']}"
    assert (await client.get(public)).status_code == 404
    assert (await client.get(ROOT, headers=other)).json() == []
    assert (await client.get(f"{url}/results", headers=other)).status_code == 404
    assert (await client.get(ROOT, headers=student)).status_code == 403
    assert (await client.post(ROOT, headers=student, json=draft)).status_code == 403

    published = await client.put(url, headers=owner, json=dict(draft, revision=1, publish=True))
    assert published.json()["status"] == "open"
    assert (await client.put(url, headers=owner, json=dict(draft, revision=2))).status_code == 409
    public_form = (await client.get(public)).json()
    assert set(public_form) == {"title", "opening_text", "questions"}
    assert public_form["opening_text"] == opening
    assert [question["id"] for question in public_form["questions"]] == [question["id"] for question in QUESTIONS]
    assert (await client.post(f"{url}/analyze", headers=owner, json={"revision": 2})).status_code == 409

    answers = {"pace": "适中", "tools": ["讲解", "练习"], "rating": "4", "comments": "希望增加课堂练习"}
    body = {"submission_key": "attempt1", "answers": answers}
    for bad in [{"tools": []}, {"rating": "6"}, {"tools": ["练习", "练习"]}, {"pace": ["适中"]}, {"unknown": "x"}]:
        assert (await client.post(public, json=dict(body, answers=answers | bad))).status_code == 422
    for _ in range(2):
        assert (await client.post(public, json=body)).status_code == 204
    stats = (await client.get(f"{url}/results", headers=owner)).json()
    assert stats["response_count"] == 1
    assert set(stats["questions"]) == {question["id"] for question in QUESTIONS}
    assert stats["questions"]["tools"]["counts"] == {"讲解": 1, "练习": 1}
    assert stats["questions"]["comments"]["excerpts"] == ["希望增加课堂练习"]
    assert (await client.get(f"{url}/responses", headers=owner)).json()[0]["answers"] == answers
    assert (
        await client.put(f"{url}/notes", headers=owner, json={"revision": 2, "teacher_notes": "下次增加练习"})
    ).status_code == 200
    assert (
        await client.put(f"{url}/notes", headers=owner, json={"revision": 2, "teacher_notes": "旧版本"})
    ).status_code == 409

    prompts = []

    async def model(_db, _user, _system, data):
        prompts.append(data)
        return f"基于 {data['答卷数']} 份答卷生成"

    monkeypatch.setattr(service, "ask_model", model)
    result = await client.post(f"{url}/analyze", headers=owner, json={"revision": 3})
    assert result.json()["teacher_notes"] == "下次增加练习"
    assert prompts[0]["教师已保存的分析"] == "下次增加练习"
    assert (await client.post(public, json={"submission_key": "attempt2", "answers": answers})).status_code == 204
    result = await client.post(f"{url}/analyze", headers=owner, json={"revision": 4})
    assert result.json()["analyzed_count"] == 2
    assert prompts[1]["上次分析"] == "基于 1 份答卷生成"
    assert prompts[1]["上次分析答卷数"] == 1
    assert (await client.post(f"{url}/close", headers=owner, json={"revision": 5})).json()["status"] == "closed"
    assert (await client.get(public)).status_code == 410
    assert (await client.post(public, json=dict(body, submission_key="late"))).status_code == 410
    assert (await client.get(ROOT, headers=owner)).json()[0]["response_count"] == 2


async def test_one_suggestion_with_context_and_recoverable_model_errors(client, accounts, monkeypatch):
    owner = accounts[0]
    payload = {"goal": "了解课程节奏", "existing": ["上一题"], "skipped": ["不要这一题"]}
    suggestion = {"prompt": "哪个环节需要放慢？", "kind": "text", "rationale": "定位困难环节"}

    async def model(_db, _user, _system, data, *, json_object):
        assert json_object
        assert data == payload
        return json.dumps(suggestion)

    monkeypatch.setattr(service, "ask_model", model)
    result = await client.post(f"{ROOT}/suggest", json=payload, headers=owner)
    assert result.json()["prompt"] == suggestion["prompt"]
    assert (await client.get(ROOT, headers=owner)).json() == []
    suggestion.update(kind="rating", options=[1, 2, 3, 4, 5])
    result = await client.post(f"{ROOT}/suggest", json=payload, headers=owner)
    assert result.json()["options"] == []
    suggestion["prompt"] = "上一题"
    assert (await client.post(f"{ROOT}/suggest", json=payload, headers=owner)).status_code == 502
    suggestion["kind"] = "invalid"
    assert (await client.post(f"{ROOT}/suggest", json=payload, headers=owner)).status_code == 502


async def test_replacement_instruction_is_forwarded_with_the_survey_context(client, accounts, monkeypatch):
    payload = {
        "goal": "了解课程节奏",
        "existing": ["上一题"],
        "skipped": ["当前建议"],
        "instruction": "  改为评分题，了解练习节奏  ",
    }
    calls = []

    async def model(_db, _user, system, data, *, json_object):
        assert json_object
        assert "instruction" in system
        calls.append(data)
        return json.dumps({"prompt": "如何评价课堂练习的节奏？", "kind": "rating", "rationale": "了解练习节奏"})

    monkeypatch.setattr(service, "ask_model", model)
    result = await client.post(f"{ROOT}/suggest", json=payload, headers=accounts[0])
    assert result.status_code == 200
    assert result.json()["kind"] == "rating"
    assert calls == [{**payload, "instruction": "改为评分题，了解练习节奏"}]
    invalid = await client.post(f"{ROOT}/suggest", json={**payload, "instruction": " "}, headers=accounts[0])
    assert invalid.status_code == 422
    assert len(calls) == 1
