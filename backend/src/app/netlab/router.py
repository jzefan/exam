"""FastAPI router for the tiered Computer Networks Virtual Lab (NetLab) module."""

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Annotated
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import CurrentUser, user_has_role
from app.auth.models import User
from app.database import get_db
from app.netlab.curriculum import (
    CHAPTER_MAP,
    TIER_META_MAP,
    TIER_OPTIONS,
    TOPIC_CHALLENGES,
    TOPIC_MAP,
    TierKey,
    compute_user_seed,
    get_chapter_quiz_questions,
    get_chapters_for_tier,
)
from app.netlab.models import (
    NetLabClassTierConfig,
    NetLabOrgTierConfig,
    NetLabQuizAttempt,
    NetLabTopicProgress,
)
from app.netlab.schemas import (
    ChapterQuizResponse,
    ClassTierItemOut,
    MicroChallengePublicOut,
    MicroChallengeSubmitRequest,
    MicroChallengeSubmitResponse,
    NetLabChapterOut,
    NetLabOverviewResponse,
    NetLabOverviewStats,
    NetLabQuizStatusOut,
    NetLabTierContextOut,
    NetLabTierLiteral,
    NetLabTierOptionOut,
    NetLabTopicOut,
    NetLabTopicProgressOut,
    QuizQuestionPublicOut,
    QuizQuestionResultOut,
    QuizSubmitRequest,
    QuizSubmitResponse,
    TierManagementOverviewOut,
    TopicProgressSubmitRequest,
    UpdateClassTierRequest,
    UpdateOrgTierRequest,
)
from app.rbac.models import Class, Organization, Role, UserOrganization
from app.rbac.service import (
    class_member_counts,
    get_user_primary_org,
    list_org_classes,
    list_teacher_classes,
)
from app.netlab.program_router import router as program_router
from app.netlab.task_router import router as task_router

router = APIRouter()
router.include_router(program_router)
router.include_router(task_router)

DBSession = Annotated[AsyncSession, Depends(get_db)]

STAFF_ROLES = (
    "platform_admin",
    "school_admin",
    "admin",
    "enterprise_admin",
    "teacher",
    "examiner",
)
ADMIN_ROLES = ("platform_admin", "school_admin", "admin", "enterprise_admin")


@dataclass
class ResolvedTierAccess:
    active_tier: TierKey
    locked: bool
    lock_source: str
    can_manage_tiers: bool
    user_seed: int


async def _resolve_user_org(db: AsyncSession, user: User) -> Organization | None:
    if user.class_id:
        cls = await db.get(Class, user.class_id)
        if cls is not None:
            org = await db.get(Organization, cls.org_id)
            if org is not None:
                return org
    if user.primary_org_id:
        org = await db.get(Organization, user.primary_org_id)
        if org is not None:
            return org
    primary_uo = await get_user_primary_org(db, user.id)
    if primary_uo is not None:
        return primary_uo.organization
    return None


async def resolve_netlab_access(
    db: AsyncSession,
    user: User,
    requested_tier: NetLabTierLiteral | None = None,
) -> ResolvedTierAccess:
    """Resolve effective training tier.

    Plan B Enforcement:
    - Students are strictly locked to their Class tier (or Organization default tier)
      and cannot switch or submit to any other tier (raises 403 if attempted).
    - Teachers and Admins can preview any tier via `requested_tier` and manage class/org tiers.
    """
    is_staff = await user_has_role(db, user.id, *STAFF_ROLES)
    user_seed = compute_user_seed(user.id)

    # Determine underlying configured tier from class or org
    configured_tier: TierKey = "standard"
    source_desc = "系统默认轨道（标准本科级）"

    if user.class_id:
        cls = await db.get(Class, user.class_id)
        if cls is not None and cls.deleted_at is None:
            class_cfg = (
                await db.execute(
                    select(NetLabClassTierConfig).where(
                        NetLabClassTierConfig.class_id == cls.id,
                        NetLabClassTierConfig.deleted_at.is_(None),
                    )
                )
            ).scalar_one_or_none()
            if class_cfg is not None and class_cfg.tier in TIER_META_MAP:
                configured_tier = class_cfg.tier  # type: ignore[assignment]
                source_desc = f"班级强制锁定 · {cls.name}"
            else:
                org_cfg = (
                    await db.execute(
                        select(NetLabOrgTierConfig).where(
                            NetLabOrgTierConfig.org_id == cls.org_id,
                            NetLabOrgTierConfig.deleted_at.is_(None),
                        )
                    )
                ).scalar_one_or_none()
                if org_cfg is not None and org_cfg.default_tier in TIER_META_MAP:
                    configured_tier = org_cfg.default_tier  # type: ignore[assignment]
                    org = await db.get(Organization, cls.org_id)
                    org_label = org.name if org else "所属院校"
                    source_desc = f"院校统一锁定 · {org_label}（{cls.name}）"
                else:
                    source_desc = f"班级默认轨道 · {cls.name}"
    else:
        org = await _resolve_user_org(db, user)
        if org is not None:
            org_cfg = (
                await db.execute(
                    select(NetLabOrgTierConfig).where(
                        NetLabOrgTierConfig.org_id == org.id,
                        NetLabOrgTierConfig.deleted_at.is_(None),
                    )
                )
            ).scalar_one_or_none()
            if org_cfg is not None and org_cfg.default_tier in TIER_META_MAP:
                configured_tier = org_cfg.default_tier  # type: ignore[assignment]
                source_desc = f"院校统一锁定 · {org.name}"

    if not is_staff:
        if requested_tier is not None and requested_tier != configured_tier:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="当前账号实训等级已由教师按班级/院校强制锁定，不可跨档访问或提交",
            )
        return ResolvedTierAccess(
            active_tier=configured_tier,
            locked=True,
            lock_source=source_desc,
            can_manage_tiers=False,
            user_seed=user_seed,
        )

    effective_tier: TierKey = requested_tier if requested_tier is not None else configured_tier
    return ResolvedTierAccess(
        active_tier=effective_tier,
        locked=False,
        lock_source="教师/管理员预览与定级视图",
        can_manage_tiers=True,
        user_seed=user_seed,
    )


@router.get("/overview", response_model=NetLabOverviewResponse)
async def get_netlab_overview(
    user: CurrentUser,
    db: DBSession,
    tier: Annotated[NetLabTierLiteral | None, Query()] = None,
) -> NetLabOverviewResponse:
    """Return tiered curriculum, user topic progress, mastery stats, and quiz status."""
    access = await resolve_netlab_access(db, user, tier)
    active_tier = access.active_tier
    tier_meta = TIER_META_MAP[active_tier]

    tier_chapters = get_chapters_for_tier(active_tier)
    allowed_topic_keys = {t["key"] for ch in tier_chapters for t in ch["topics"]}

    progress_rows = (
        await db.execute(
            select(NetLabTopicProgress).where(
                NetLabTopicProgress.user_id == user.id,
                NetLabTopicProgress.tier == active_tier,
                NetLabTopicProgress.deleted_at.is_(None),
            )
        )
    ).scalars().all()

    quiz_rows = (
        await db.execute(
            select(NetLabQuizAttempt)
            .where(
                NetLabQuizAttempt.user_id == user.id,
                NetLabQuizAttempt.tier == active_tier,
                NetLabQuizAttempt.deleted_at.is_(None),
            )
            .order_by(NetLabQuizAttempt.submitted_at.asc())
        )
    ).scalars().all()

    progress_map: dict[str, NetLabTopicProgressOut] = {}
    for row in progress_rows:
        if row.topic_key not in allowed_topic_keys:
            continue
        progress_map[row.topic_key] = NetLabTopicProgressOut(
            tier=active_tier,
            chapter_key=row.chapter_key,
            topic_key=row.topic_key,
            stars=row.stars,
            score=row.score,
            attempt_count=row.attempt_count,
            hint_level_used=row.hint_level_used,
            challenge_passed=row.challenge_passed,
            best_metrics=row.best_metrics or {},
            completed_at=row.completed_at,
        )

    quiz_map: dict[str, NetLabQuizStatusOut] = {}
    for row in quiz_rows:
        existing = quiz_map.get(row.chapter_key)
        if existing is None:
            quiz_map[row.chapter_key] = NetLabQuizStatusOut(
                chapter_key=row.chapter_key,
                best_score=row.score,
                passed=row.passed,
                attempt_count=1,
                last_submitted_at=row.submitted_at,
            )
        else:
            existing.best_score = max(existing.best_score, row.score)
            existing.passed = existing.passed or row.passed
            existing.attempt_count += 1
            existing.last_submitted_at = row.submitted_at

    chapters_out = [
        NetLabChapterOut(
            key=c["key"],
            order=c["order"],
            title=c["title"],
            en_title=c["en_title"],
            description=c["description"],
            topics=[
                NetLabTopicOut(
                    key=t["key"],
                    order=t["order"],
                    title=t["title"],
                    en_title=t["en_title"],
                    summary=t["summary"],
                    sim_mode=t["sim_mode"],
                    is_sandbox=t["is_sandbox"],
                    takeaway_title=t["takeaway_title"],
                    takeaway_rule=t["takeaway_rule"],
                )
                for t in c["topics"]
            ],
        )
        for c in tier_chapters
    ]

    non_sandbox_topics = [
        t for c in tier_chapters for t in c["topics"] if not t["is_sandbox"]
    ]
    total_topics = len(non_sandbox_topics)
    completed_topics = sum(
        1
        for t in non_sandbox_topics
        if t["key"] in progress_map and progress_map[t["key"]].stars >= 1
    )
    mastered_challenges = sum(
        1
        for t in non_sandbox_topics
        if t["key"] in progress_map and progress_map[t["key"]].challenge_passed
    )
    total_stars = sum(
        progress_map[t["key"]].stars
        for t in non_sandbox_topics
        if t["key"] in progress_map
    )
    passed_quizzes = sum(1 for status_item in quiz_map.values() if status_item.passed)

    available_tiers = (
        [NetLabTierOptionOut(**opt) for opt in TIER_OPTIONS]
        if not access.locked
        else [NetLabTierOptionOut(**tier_meta)]
    )

    return NetLabOverviewResponse(
        tier_context=NetLabTierContextOut(
            active_tier=active_tier,
            tier_label=tier_meta["label"],
            tier_badge=tier_meta["badge"],
            tier_subtitle=tier_meta["subtitle"],
            locked=access.locked,
            lock_source=access.lock_source,
            can_manage_tiers=access.can_manage_tiers,
            user_seed=access.user_seed,
            available_tiers=available_tiers,
        ),
        chapters=chapters_out,
        progress_map=progress_map,
        quiz_map=quiz_map,
        stats=NetLabOverviewStats(
            total_topics=total_topics,
            completed_topics=completed_topics,
            mastered_challenges=mastered_challenges,
            total_stars=total_stars,
            max_stars=total_topics * 3,
            passed_quizzes=passed_quizzes,
            total_quizzes=len(tier_chapters),
        ),
    )


@router.post("/progress", response_model=NetLabTopicProgressOut)
async def submit_topic_progress(
    payload: TopicProgressSubmitRequest,
    user: CurrentUser,
    db: DBSession,
) -> NetLabTopicProgressOut:
    """Record or upgrade a user's star rating and best metrics within their active tier."""
    access = await resolve_netlab_access(db, user, payload.tier)
    active_tier = access.active_tier

    topic_entry = TOPIC_MAP.get(payload.topic_key)
    if topic_entry is None or topic_entry[0] != payload.chapter_key:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="指定的实训课题不存在",
        )
    if active_tier not in topic_entry[1]["tiers"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="该课题不属于当前绑定的实训等级轨道",
        )

    # Server-side progressive hint star cap: revealing full solution hint caps stars at 2
    effective_stars = min(payload.stars, 2) if payload.hint_level_used >= 3 else payload.stars
    effective_score = min(payload.score, 88) if payload.hint_level_used >= 3 else payload.score

    now = datetime.now(UTC)
    existing = (
        await db.execute(
            select(NetLabTopicProgress).where(
                NetLabTopicProgress.user_id == user.id,
                NetLabTopicProgress.tier == active_tier,
                NetLabTopicProgress.topic_key == payload.topic_key,
                NetLabTopicProgress.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()

    if existing is None:
        record = NetLabTopicProgress(
            user_id=user.id,
            tier=active_tier,
            chapter_key=payload.chapter_key,
            topic_key=payload.topic_key,
            stars=effective_stars,
            score=effective_score,
            attempt_count=1,
            hint_level_used=payload.hint_level_used,
            challenge_passed=False,
            best_metrics=payload.metrics,
            completed_at=now,
        )
        db.add(record)
        await db.flush()
        row = record
    else:
        existing.attempt_count += 1
        existing.hint_level_used = max(existing.hint_level_used, payload.hint_level_used)
        if effective_stars > existing.stars or effective_score >= existing.score:
            existing.stars = max(existing.stars, effective_stars)
            existing.score = max(existing.score, effective_score)
            if payload.metrics:
                existing.best_metrics = payload.metrics
        if existing.completed_at is None:
            existing.completed_at = now
        await db.flush()
        row = existing

    return NetLabTopicProgressOut(
        tier=active_tier,
        chapter_key=row.chapter_key,
        topic_key=row.topic_key,
        stars=row.stars,
        score=row.score,
        attempt_count=row.attempt_count,
        hint_level_used=row.hint_level_used,
        challenge_passed=row.challenge_passed,
        best_metrics=row.best_metrics or {},
        completed_at=row.completed_at,
    )


@router.get("/topics/{topic_key}/challenge", response_model=MicroChallengePublicOut)
async def get_topic_micro_challenge(
    topic_key: str,
    user: CurrentUser,
    db: DBSession,
    tier: Annotated[NetLabTierLiteral | None, Query()] = None,
) -> MicroChallengePublicOut:
    """Fetch the counterfactual retrieval challenge for memory consolidation after completing a lab."""
    access = await resolve_netlab_access(db, user, tier)
    active_tier = access.active_tier

    topic_entry = TOPIC_MAP.get(topic_key)
    challenge = TOPIC_CHALLENGES.get(topic_key)
    if topic_entry is None or challenge is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="未找到该课题的巩固追问题")
    if active_tier not in topic_entry[1]["tiers"]:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="该课题不属于当前实训等级")

    existing = (
        await db.execute(
            select(NetLabTopicProgress).where(
                NetLabTopicProgress.user_id == user.id,
                NetLabTopicProgress.tier == active_tier,
                NetLabTopicProgress.topic_key == topic_key,
                NetLabTopicProgress.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()

    return MicroChallengePublicOut(
        topic_key=topic_key,
        tier=active_tier,
        prompt=challenge["prompt"],
        options=challenge["options"],
        already_passed=bool(existing and existing.challenge_passed),
    )


@router.post("/topics/{topic_key}/challenge", response_model=MicroChallengeSubmitResponse)
async def submit_topic_micro_challenge(
    topic_key: str,
    payload: MicroChallengeSubmitRequest,
    user: CurrentUser,
    db: DBSession,
) -> MicroChallengeSubmitResponse:
    """Grade the post-lab retrieval challenge and unlock the topic's memory flashcard."""
    access = await resolve_netlab_access(db, user, payload.tier)
    active_tier = access.active_tier

    topic_entry = TOPIC_MAP.get(topic_key)
    challenge = TOPIC_CHALLENGES.get(topic_key)
    if topic_entry is None or challenge is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="未找到该课题的巩固追问题")
    chapter_key, topic_meta = topic_entry
    if active_tier not in topic_meta["tiers"]:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="该课题不属于当前实训等级")

    is_correct = payload.selected_index == challenge["answer_index"]
    existing = (
        await db.execute(
            select(NetLabTopicProgress).where(
                NetLabTopicProgress.user_id == user.id,
                NetLabTopicProgress.tier == active_tier,
                NetLabTopicProgress.topic_key == topic_key,
                NetLabTopicProgress.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()

    if is_correct:
        if existing is None:
            existing = NetLabTopicProgress(
                user_id=user.id,
                tier=active_tier,
                chapter_key=chapter_key,
                topic_key=topic_key,
                stars=1,
                score=75,
                attempt_count=1,
                challenge_passed=True,
                best_metrics={},
                completed_at=datetime.now(UTC),
            )
            db.add(existing)
        else:
            existing.challenge_passed = True
        await db.flush()

    return MicroChallengeSubmitResponse(
        topic_key=topic_key,
        tier=active_tier,
        is_correct=is_correct,
        correct_index=challenge["answer_index"],
        explanation=challenge["explanation"],
        takeaway_title=topic_meta["takeaway_title"],
        takeaway_rule=topic_meta["takeaway_rule"],
        challenge_passed=bool(is_correct or (existing and existing.challenge_passed)),
    )


@router.get("/chapters/{chapter_key}/quiz", response_model=ChapterQuizResponse)
async def get_chapter_quiz(
    chapter_key: str,
    user: CurrentUser,
    db: DBSession,
    tier: Annotated[NetLabTierLiteral | None, Query()] = None,
) -> ChapterQuizResponse:
    """Fetch tier-specific end-of-chapter quiz questions without exposing answer keys."""
    access = await resolve_netlab_access(db, user, tier)
    active_tier = access.active_tier
    chapter = CHAPTER_MAP.get(chapter_key)
    questions = get_chapter_quiz_questions(chapter_key, active_tier)
    if chapter is None or questions is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="未找到该章节随堂检测")

    return ChapterQuizResponse(
        chapter_key=chapter_key,
        chapter_title=f"{chapter['order']} {chapter['title']}",
        tier=active_tier,
        tier_label=TIER_META_MAP[active_tier]["label"],
        questions=[
            QuizQuestionPublicOut(id=q["id"], prompt=q["prompt"], options=q["options"])
            for q in questions
        ],
    )


@router.post("/chapters/{chapter_key}/quiz/submit", response_model=QuizSubmitResponse)
async def submit_chapter_quiz(
    chapter_key: str,
    payload: QuizSubmitRequest,
    user: CurrentUser,
    db: DBSession,
) -> QuizSubmitResponse:
    """Grade a tier-specific end-of-chapter quiz and persist the attempt."""
    access = await resolve_netlab_access(db, user, payload.tier)
    active_tier = access.active_tier
    questions = get_chapter_quiz_questions(chapter_key, active_tier)
    if questions is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="未找到该章节随堂检测")

    results: list[QuizQuestionResultOut] = []
    correct_count = 0
    for q in questions:
        selected = payload.answers.get(q["id"])
        is_correct = selected == q["answer_index"]
        if is_correct:
            correct_count += 1
        results.append(
            QuizQuestionResultOut(
                id=q["id"],
                selected_index=selected,
                correct_index=q["answer_index"],
                is_correct=is_correct,
                explanation=q["explanation"],
            )
        )

    total_count = len(questions)
    score = round(correct_count * 100 / total_count) if total_count > 0 else 0
    pass_line = 75 if active_tier == "advanced" else 60
    passed = score >= pass_line

    attempt = NetLabQuizAttempt(
        user_id=user.id,
        tier=active_tier,
        chapter_key=chapter_key,
        score=score,
        correct_count=correct_count,
        total_count=total_count,
        passed=passed,
        answers=payload.answers,
        submitted_at=datetime.now(UTC),
    )
    db.add(attempt)
    await db.flush()

    return QuizSubmitResponse(
        chapter_key=chapter_key,
        tier=active_tier,
        score=score,
        correct_count=correct_count,
        total_count=total_count,
        passed=passed,
        results=results,
    )


@router.post("/reset", status_code=status.HTTP_204_NO_CONTENT)
async def reset_netlab_progress(
    user: CurrentUser,
    db: DBSession,
    tier: Annotated[NetLabTierLiteral | None, Query()] = None,
) -> None:
    """Reset NetLab progress and quiz attempts for the active tier."""
    access = await resolve_netlab_access(db, user, tier)
    await db.execute(
        delete(NetLabTopicProgress).where(
            NetLabTopicProgress.user_id == user.id,
            NetLabTopicProgress.tier == access.active_tier,
        )
    )
    await db.execute(
        delete(NetLabQuizAttempt).where(
            NetLabQuizAttempt.user_id == user.id,
            NetLabQuizAttempt.tier == access.active_tier,
        )
    )
    await db.flush()


# ---------------------------------------------------------------------------
# Teacher / Admin Class & Organization Tier Locking Endpoints (Plan B)
# ---------------------------------------------------------------------------
async def _require_staff_org(db: AsyncSession, user: User) -> tuple[Organization, bool]:
    is_staff = await user_has_role(db, user.id, *STAFF_ROLES)
    if not is_staff:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="仅教师与管理员可配置班级或院校实训等级",
        )
    org = await _resolve_user_org(db, user)
    if org is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="当前账号未关联所属学校或组织",
        )
    is_admin = await user_has_role(db, user.id, *ADMIN_ROLES)
    return org, is_admin


@router.get("/tier-management", response_model=TierManagementOverviewOut)
async def get_tier_management_overview(
    user: CurrentUser,
    db: DBSession,
) -> TierManagementOverviewOut:
    """List organization default tier and per-class locked tiers + student NetLab stats."""
    org, is_admin = await _require_staff_org(db, user)

    org_cfg = (
        await db.execute(
            select(NetLabOrgTierConfig).where(
                NetLabOrgTierConfig.org_id == org.id,
                NetLabOrgTierConfig.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    org_default: NetLabTierLiteral = (
        org_cfg.default_tier  # type: ignore[assignment]
        if org_cfg and org_cfg.default_tier in TIER_META_MAP
        else "standard"
    )

    classes = (
        await list_org_classes(db, org.id)
        if is_admin
        else await list_teacher_classes(db, org.id, user.id)
    )
    class_ids = [c.id for c in classes]
    counts = await class_member_counts(db, class_ids) if class_ids else {}

    cfg_map: dict[uuid.UUID, NetLabTierLiteral] = {}
    if class_ids:
        cfg_rows = (
            await db.execute(
                select(NetLabClassTierConfig).where(
                    NetLabClassTierConfig.class_id.in_(class_ids),
                    NetLabClassTierConfig.deleted_at.is_(None),
                )
            )
        ).scalars().all()
        for cfg in cfg_rows:
            if cfg.tier in TIER_META_MAP:
                cfg_map[cfg.class_id] = cfg.tier  # type: ignore[assignment]

    # Aggregate completion stats per class on its effective tier
    class_items: list[ClassTierItemOut] = []
    for cls in classes:
        assigned = cfg_map.get(cls.id)
        effective: NetLabTierLiteral = assigned or org_default

        stats_row = (
            await db.execute(
                select(
                    func.count(func.distinct(NetLabTopicProgress.user_id)),
                    func.avg(NetLabTopicProgress.stars),
                )
                .join(User, User.id == NetLabTopicProgress.user_id)
                .join(UserOrganization, UserOrganization.user_id == User.id)
                .join(Role, Role.id == UserOrganization.role_id)
                .where(
                    User.class_id == cls.id,
                    User.deleted_at.is_(None),
                    Role.name == "student",
                    NetLabTopicProgress.tier == effective,
                    NetLabTopicProgress.stars >= 1,
                    NetLabTopicProgress.deleted_at.is_(None),
                )
            )
        ).one()

        completed_students = int(stats_row[0] or 0)
        avg_stars = round(float(stats_row[1] or 0.0), 1)

        class_items.append(
            ClassTierItemOut(
                class_id=str(cls.id),
                class_name=cls.name,
                student_count=counts.get(cls.id, 0),
                assigned_tier=assigned,
                effective_tier=effective,
                completed_students=completed_students,
                avg_stars=avg_stars,
            )
        )

    return TierManagementOverviewOut(
        org_id=str(org.id),
        org_name=org.name,
        org_default_tier=org_default,
        can_edit_org_default=True,
        available_tiers=[NetLabTierOptionOut(**opt) for opt in TIER_OPTIONS],
        classes=class_items,
    )


@router.put("/tier-management/org", response_model=TierManagementOverviewOut)
async def update_org_default_tier(
    payload: UpdateOrgTierRequest,
    user: CurrentUser,
    db: DBSession,
) -> TierManagementOverviewOut:
    """Update the school/organization default training tier."""
    org, _ = await _require_staff_org(db, user)

    org_cfg = (
        await db.execute(
            select(NetLabOrgTierConfig).where(
                NetLabOrgTierConfig.org_id == org.id,
                NetLabOrgTierConfig.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if org_cfg is None:
        org_cfg = NetLabOrgTierConfig(
            org_id=org.id,
            default_tier=payload.default_tier,
            updated_by=user.id,
        )
        db.add(org_cfg)
    else:
        org_cfg.default_tier = payload.default_tier
        org_cfg.updated_by = user.id
    await db.flush()
    return await get_tier_management_overview(user, db)


@router.put("/tier-management/classes/{class_id}", response_model=TierManagementOverviewOut)
async def update_class_locked_tier(
    class_id: uuid.UUID,
    payload: UpdateClassTierRequest,
    user: CurrentUser,
    db: DBSession,
) -> TierManagementOverviewOut:
    """Lock a class to a specific NetLab tier (or clear to inherit organization default)."""
    org, is_admin = await _require_staff_org(db, user)

    allowed_classes = (
        await list_org_classes(db, org.id)
        if is_admin
        else await list_teacher_classes(db, org.id, user.id)
    )
    if not any(c.id == class_id for c in allowed_classes):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="未找到该班级或无权修改该班级的实训等级",
        )

    existing = (
        await db.execute(
            select(NetLabClassTierConfig).where(
                NetLabClassTierConfig.class_id == class_id,
                NetLabClassTierConfig.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()

    if payload.tier is None:
        if existing is not None:
            await db.delete(existing)
    elif existing is None:
        db.add(
            NetLabClassTierConfig(
                class_id=class_id,
                tier=payload.tier,
                updated_by=user.id,
            )
        )
    else:
        existing.tier = payload.tier
        existing.updated_by = user.id

    await db.flush()
    return await get_tier_management_overview(user, db)
