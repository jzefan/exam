"""Service layer for the job-course graph workspace."""

import uuid
from collections import defaultdict
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased, selectinload

from app.job_models.graph_assessments import assessment_items
from app.job_models.graph_schemas import (
    GraphCourseCard,
    GraphCourseFocusResponse,
    GraphCourseKnowledgePoint,
    GraphJobCard,
    GraphJobFocusResponse,
    GraphKnowledgePointSkill,
    GraphLayoutPayload,
    GraphOverviewResponse,
    GraphLinkedSkill,
    GraphLayoutScope,
    GraphPointAssessment,
    GraphSkillCourseDetail,
    GraphSkillCourseMapping,
    GraphSkillCoursePoint,
    GraphSkillDetailResponse,
    GraphSkillKnowledgePoint,
    GraphSkillMappingWrite,
    GraphSkillPointLink,
    GraphSkillQuestion,
    GraphSkillSummary,
    SkillCourseMappingCreate,
)
from app.job_models.models import (
    CompetencyDimension,
    JobModel,
    JobModelGraphLayout,
    JobModelVersion,
    LearningResource,
    Skill,
    SkillCourseMapping,
    SkillKpMapping,
    SkillKnowledgePoint,
)
from app.learning.models import Direction, KnowledgePoint
from app.questions.models import Question, question_knowledge_points
from app.teacher_courses.access import (
    course_nodes,
    course_read_filter,
    material_read_filter,
    question_read_filter,
)


SKILL_QUESTION_PREVIEW_LIMIT = 3
CONFIRMED_MAPPING_STATUSES = ("confirmed", "active")


class GraphNotFoundError(Exception):
    """Requested graph object was not found in the current organization."""


class GraphConflictError(Exception):
    """Requested graph mutation conflicts with an existing active mapping."""


class GraphValidationError(Exception):
    """Requested graph mutation violates graph rules."""


class GraphPermissionError(Exception):
    """The user cannot manage the requested mapping target."""


def _descendant_ids(
    root_id: uuid.UUID,
    children_by_parent: dict[uuid.UUID | None, list[uuid.UUID]],
) -> set[uuid.UUID]:
    descendants: set[uuid.UUID] = set()
    stack = list(children_by_parent.get(root_id, []))
    while stack:
        node_id = stack.pop()
        if node_id in descendants:
            continue
        descendants.add(node_id)
        stack.extend(children_by_parent.get(node_id, []))
    return descendants


async def _get_skill_for_org(
    db: AsyncSession,
    *,
    skill_id: uuid.UUID,
    org_id: uuid.UUID,
    current_only: bool = False,
    lock: bool = False,
) -> Skill | None:
    query = (
        select(Skill)
        .join(CompetencyDimension, Skill.dimension_id == CompetencyDimension.id)
        .join(JobModelVersion, CompetencyDimension.model_version_id == JobModelVersion.id)
        .join(JobModel, JobModelVersion.job_model_id == JobModel.id)
        .where(
            Skill.id == skill_id,
            Skill.deleted_at.is_(None),
            CompetencyDimension.deleted_at.is_(None),
            JobModelVersion.deleted_at.is_(None),
            JobModel.deleted_at.is_(None),
            JobModel.org_id == org_id,
        )
    )
    if current_only:
        query = query.where(JobModel.current_version_id == JobModelVersion.id)
    if lock:
        query = query.with_for_update(of=Skill)
    return await db.scalar(query)


async def _get_course_subtree_ids(db: AsyncSession, course_root_id: uuid.UUID) -> set[uuid.UUID]:
    rows = await db.execute(
        select(KnowledgePoint.id, KnowledgePoint.parent_id).where(KnowledgePoint.deleted_at.is_(None))
    )
    children_by_parent: dict[uuid.UUID | None, list[uuid.UUID]] = defaultdict(list)
    for kp_id, parent_id in rows.all():
        children_by_parent[parent_id].append(kp_id)
    return {course_root_id} | _descendant_ids(course_root_id, children_by_parent)


async def get_graph_overview(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
    user_id: uuid.UUID,
    is_admin: bool,
) -> GraphOverviewResponse:
    """Build the default panorama payload for the graph workspace."""

    model_result = await db.execute(
        select(JobModel)
        .options(
            selectinload(JobModel.current_version)
            .selectinload(JobModelVersion.dimensions)
            .selectinload(CompetencyDimension.skills)
            .selectinload(Skill.knowledge_points)
        )
        .where(JobModel.org_id == org_id, JobModel.deleted_at.is_(None))
        .order_by(JobModel.updated_at.desc())
    )
    models = list(model_result.scalars().unique().all())

    course_query = (
        select(KnowledgePoint)
        .options(selectinload(KnowledgePoint.direction).selectinload(Direction.major))
        .where(KnowledgePoint.parent_id.is_(None), KnowledgePoint.deleted_at.is_(None))
        .order_by(KnowledgePoint.name)
    )
    if not is_admin:
        course_query = course_query.where(course_read_filter(user_id))
    root_courses = (await db.scalars(course_query)).all()

    mapping_result = await db.execute(
        select(SkillCourseMapping).where(
            SkillCourseMapping.course_root_knowledge_point_id.in_([course.id for course in root_courses]),
            SkillCourseMapping.deleted_at.is_(None),
            SkillCourseMapping.status != "rejected",
        )
    )
    mappings = list(mapping_result.scalars().all())
    mappings_by_skill: dict[uuid.UUID, list[SkillCourseMapping]] = defaultdict(list)
    mapped_skill_ids_by_course: dict[uuid.UUID, set[uuid.UUID]] = defaultdict(set)
    for mapping in mappings:
        mappings_by_skill[mapping.skill_id].append(mapping)
        mapped_skill_ids_by_course[mapping.course_root_knowledge_point_id].add(mapping.skill_id)

    jobs: list[GraphJobCard] = []
    skills: list[GraphSkillSummary] = []
    visible_skill_ids: set[uuid.UUID] = set()
    for model in models:
        version = model.current_version
        dimensions = version.dimensions if version is not None and version.deleted_at is None else []
        model_skill_count = 0
        for dimension in dimensions:
            if dimension.deleted_at is not None:
                continue
            for skill in dimension.skills:
                if skill.deleted_at is not None:
                    continue
                visible_skill_ids.add(skill.id)
                model_skill_count += 1
                skills.append(
                    GraphSkillSummary(
                        id=skill.id,
                        job_model_id=model.id,
                        dimension_name=dimension.name,
                        name=skill.name,
                        level=skill.level,
                        knowledge_point_count=sum(kp.deleted_at is None for kp in skill.knowledge_points),
                        course_mapping_count=len(mappings_by_skill.get(skill.id, [])),
                    )
                )

        jobs.append(
            GraphJobCard(
                id=model.id,
                current_version_id=model.current_version_id,
                job_role=model.job_role,
                model_type=model.model_type,
                status=model.status,
                industry_name=model.industry_name,
                direction_name=model.direction_name,
                skill_count=model_skill_count,
                version=version.version if version is not None else None,
            )
        )

    mapping_cards = [
        GraphSkillCourseMapping(
            id=mapping.id,
            skill_id=mapping.skill_id,
            course_root_knowledge_point_id=mapping.course_root_knowledge_point_id,
            relation_type=mapping.relation_type,
            match_type=mapping.match_type,
            status=mapping.status,
        )
        for mapping in mappings
        if mapping.skill_id in visible_skill_ids
    ]

    kp_rows = await db.execute(
        select(KnowledgePoint.id, KnowledgePoint.parent_id).where(KnowledgePoint.deleted_at.is_(None))
    )
    children_by_parent: dict[uuid.UUID | None, list[uuid.UUID]] = defaultdict(list)
    for kp_id, parent_id in kp_rows.all():
        children_by_parent[parent_id].append(kp_id)

    resource_query = (
        select(LearningResource.node_id, func.count(LearningResource.id))
        .where(LearningResource.node_type == "kp", LearningResource.deleted_at.is_(None))
        .group_by(LearningResource.node_id)
    )
    if not is_admin:
        resource_query = resource_query.where(material_read_filter(user_id))
    resource_rows = await db.execute(resource_query)
    resource_count_by_node = {node_id: count for node_id, count in resource_rows.all()}

    courses: list[GraphCourseCard] = []
    for course in root_courses:
        descendants = _descendant_ids(course.id, children_by_parent)
        subtree_ids = descendants | {course.id}
        courses.append(
            GraphCourseCard(
                id=course.id,
                name=course.name,
                major_name=course.direction.major.name if course.direction and course.direction.major else None,
                direction_name=course.direction.name if course.direction else None,
                child_knowledge_point_count=len(descendants),
                mapped_skill_count=len(mapped_skill_ids_by_course.get(course.id, set()) & visible_skill_ids),
                resource_count=sum(resource_count_by_node.get(node_id, 0) for node_id in subtree_ids),
            )
        )

    layout_result = await db.execute(
        select(JobModelGraphLayout).where(
            JobModelGraphLayout.scope_type == "org_overview",
            JobModelGraphLayout.scope_id == org_id,
            JobModelGraphLayout.deleted_at.is_(None),
        )
    )
    layout = layout_result.scalar_one_or_none()

    return GraphOverviewResponse(
        jobs=jobs,
        courses=courses,
        skills=skills,
        skill_course_mappings=mapping_cards,
        layout_scope=GraphLayoutScope(scope_type="org_overview", scope_id=org_id),
        layout=(
            GraphLayoutPayload(
                id=layout.id,
                scope_type=layout.scope_type,
                scope_id=layout.scope_id,
                layout_json=layout.layout_json,
            )
            if layout is not None
            else None
        ),
    )


async def get_job_focus(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
    job_model_id: uuid.UUID,
) -> GraphJobFocusResponse:
    model_result = await db.execute(
        select(JobModel)
        .options(
            selectinload(JobModel.current_version)
            .selectinload(JobModelVersion.dimensions)
            .selectinload(CompetencyDimension.skills)
            .selectinload(Skill.knowledge_points)
        )
        .where(
            JobModel.id == job_model_id,
            JobModel.org_id == org_id,
            JobModel.deleted_at.is_(None),
        )
    )
    model = model_result.scalars().unique().one_or_none()
    if model is None:
        raise GraphNotFoundError("Job model not found")

    version = model.current_version
    dimensions = version.dimensions if version is not None else []
    skill_ids = [skill.id for dimension in dimensions for skill in dimension.skills]

    mappings_by_skill: dict[uuid.UUID, list[SkillCourseMapping]] = defaultdict(list)
    if skill_ids:
        mapping_result = await db.execute(
            select(SkillCourseMapping).where(
                SkillCourseMapping.skill_id.in_(skill_ids),
                SkillCourseMapping.deleted_at.is_(None),
                SkillCourseMapping.status != "rejected",
            )
        )
        for mapping in mapping_result.scalars().all():
            mappings_by_skill[mapping.skill_id].append(mapping)

    skills: list[GraphSkillSummary] = []
    skill_kps: list[GraphSkillKnowledgePoint] = []
    for dimension in dimensions:
        for skill in dimension.skills:
            skills.append(
                GraphSkillSummary(
                    id=skill.id,
                    job_model_id=model.id,
                    dimension_name=dimension.name,
                    name=skill.name,
                    level=skill.level,
                    knowledge_point_count=len(skill.knowledge_points),
                    course_mapping_count=len(mappings_by_skill.get(skill.id, [])),
                )
            )
            for kp in skill.knowledge_points:
                skill_kps.append(
                    GraphSkillKnowledgePoint(
                        id=kp.id,
                        skill_id=skill.id,
                        name=kp.name,
                        difficulty=kp.difficulty,
                    )
                )

    mapping_cards = [
        GraphSkillCourseMapping(
            id=mapping.id,
            skill_id=mapping.skill_id,
            course_root_knowledge_point_id=mapping.course_root_knowledge_point_id,
            relation_type=mapping.relation_type,
            match_type=mapping.match_type,
            status=mapping.status,
        )
        for skill_mappings in mappings_by_skill.values()
        for mapping in skill_mappings
    ]

    return GraphJobFocusResponse(
        job=GraphJobCard(
            id=model.id,
            current_version_id=model.current_version_id,
            job_role=model.job_role,
            model_type=model.model_type,
            status=model.status,
            industry_name=model.industry_name,
            direction_name=model.direction_name,
            skill_count=len(skill_ids),
            version=version.version if version is not None else None,
        ),
        skills=skills,
        skill_knowledge_points=skill_kps,
        skill_course_mappings=mapping_cards,
    )


async def get_course_focus(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
    course_root_id: uuid.UUID,
) -> GraphCourseFocusResponse:
    course_result = await db.execute(
        select(KnowledgePoint)
        .options(selectinload(KnowledgePoint.direction).selectinload(Direction.major))
        .where(KnowledgePoint.id == course_root_id, KnowledgePoint.deleted_at.is_(None))
    )
    course = course_result.scalars().unique().one_or_none()
    if course is None or course.parent_id is not None:
        raise GraphNotFoundError("Course not found")

    subtree_ids = await _get_course_subtree_ids(db, course_root_id)
    child_rows = await db.execute(
        select(KnowledgePoint)
        .where(
            KnowledgePoint.parent_id == course_root_id,
            KnowledgePoint.deleted_at.is_(None),
        )
        .order_by(KnowledgePoint.name)
    )
    children = list(child_rows.scalars().all())

    kp_mapping_rows = await db.execute(
        select(SkillKpMapping.knowledge_point_id, func.count(SkillKpMapping.skill_kp_id))
        .where(
            SkillKpMapping.knowledge_point_id.in_(subtree_ids),
            SkillKpMapping.deleted_at.is_(None),
            SkillKpMapping.status != "rejected",
        )
        .group_by(SkillKpMapping.knowledge_point_id)
    )
    mapped_kp_counts = {kp_id: count for kp_id, count in kp_mapping_rows.all()}

    mapping_rows = await db.execute(
        select(SkillCourseMapping)
        .where(
            SkillCourseMapping.course_root_knowledge_point_id == course_root_id,
            SkillCourseMapping.deleted_at.is_(None),
            SkillCourseMapping.status != "rejected",
        )
    )
    mappings = list(mapping_rows.scalars().all())
    mapping_cards = [
        GraphSkillCourseMapping(
            id=mapping.id,
            skill_id=mapping.skill_id,
            course_root_knowledge_point_id=mapping.course_root_knowledge_point_id,
            relation_type=mapping.relation_type,
            match_type=mapping.match_type,
            status=mapping.status,
        )
        for mapping in mappings
    ]

    linked_skills: list[GraphLinkedSkill] = []
    mapped_skill_ids = [mapping.skill_id for mapping in mappings]
    if mapped_skill_ids:
        linked_rows = await db.execute(
            select(Skill, CompetencyDimension, JobModel)
            .join(CompetencyDimension, Skill.dimension_id == CompetencyDimension.id)
            .join(JobModelVersion, CompetencyDimension.model_version_id == JobModelVersion.id)
            .join(JobModel, JobModelVersion.job_model_id == JobModel.id)
            .where(
                Skill.id.in_(mapped_skill_ids),
                Skill.deleted_at.is_(None),
                CompetencyDimension.deleted_at.is_(None),
                JobModelVersion.deleted_at.is_(None),
                JobModel.deleted_at.is_(None),
                JobModel.org_id == org_id,
            )
            .order_by(JobModel.job_role, Skill.name)
        )
        for skill, dimension, model in linked_rows.all():
            linked_skills.append(
                GraphLinkedSkill(
                    skill_id=skill.id,
                    skill_name=skill.name,
                    job_model_id=model.id,
                    job_role=model.job_role,
                    dimension_name=dimension.name,
                )
            )

    resource_rows = await db.execute(
        select(LearningResource.node_id, func.count(LearningResource.id))
        .where(
            LearningResource.node_type == "kp",
            LearningResource.node_id.in_(subtree_ids),
            LearningResource.deleted_at.is_(None),
        )
        .group_by(LearningResource.node_id)
    )
    resource_count = sum(count for _node_id, count in resource_rows.all())

    return GraphCourseFocusResponse(
        course=GraphCourseCard(
            id=course.id,
            name=course.name,
            major_name=course.direction.major.name if course.direction and course.direction.major else None,
            direction_name=course.direction.name if course.direction else None,
            child_knowledge_point_count=len(subtree_ids - {course_root_id}),
            mapped_skill_count=len({mapping.skill_id for mapping in mappings}),
            resource_count=resource_count,
        ),
        child_knowledge_points=[
            GraphCourseKnowledgePoint(
                id=child.id,
                course_root_id=course_root_id,
                parent_id=child.parent_id,
                name=child.name,
                mapped_skill_knowledge_point_count=mapped_kp_counts.get(child.id, 0),
            )
            for child in children
        ],
        linked_skills=linked_skills,
        skill_course_mappings=mapping_cards,
    )


async def get_skill_detail(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
    user_id: uuid.UUID,
    skill_id: uuid.UUID,
    is_admin: bool,
    can_edit_mappings: bool,
    can_read_questions: bool,
    can_read_assessments: bool,
) -> GraphSkillDetailResponse:
    skill = await _get_skill_for_org(db, skill_id=skill_id, org_id=org_id, current_only=True)
    if skill is None:
        raise GraphNotFoundError("技能不存在或已更换版本")

    skill_points_query = (
        select(SkillKnowledgePoint)
        .where(SkillKnowledgePoint.skill_id == skill_id, SkillKnowledgePoint.deleted_at.is_(None))
        .order_by(SkillKnowledgePoint.sort_order, SkillKnowledgePoint.id)
    )
    skill_points = (await db.scalars(skill_points_query)).all()
    names_by_id = {point.id: point.name for point in skill_points}

    course_query = (
        select(KnowledgePoint.id, KnowledgePoint.name, SkillCourseMapping.status)
        .join(SkillCourseMapping, SkillCourseMapping.course_root_knowledge_point_id == KnowledgePoint.id)
        .where(
            KnowledgePoint.parent_id.is_(None),
            KnowledgePoint.deleted_at.is_(None),
            SkillCourseMapping.skill_id == skill_id,
            SkillCourseMapping.deleted_at.is_(None),
            SkillCourseMapping.status != "rejected",
        )
    )
    if not is_admin:
        course_query = course_query.where(course_read_filter(user_id))
    courses = {
        course_id: GraphSkillCourseDetail(id=course_id, name=name, mapping_status=mapping_status)
        for course_id, name, mapping_status in (await db.execute(course_query)).all()
    }

    points: dict[uuid.UUID, GraphSkillCoursePoint] = {}
    if names_by_id:
        nodes = course_nodes(user_id, include_all=is_admin)
        parent = aliased(KnowledgePoint)
        links = await db.execute(
            select(
                SkillKpMapping.skill_kp_id,
                SkillKpMapping.status,
                nodes.c.course_id,
                nodes.c.course_name,
                KnowledgePoint.id,
                KnowledgePoint.name,
                KnowledgePoint.parent_id,
                parent.name,
            )
            .select_from(SkillKpMapping)
            .join(nodes, nodes.c.id == SkillKpMapping.knowledge_point_id)
            .join(KnowledgePoint, KnowledgePoint.id == nodes.c.id)
            .outerjoin(parent, parent.id == KnowledgePoint.parent_id)
            .join(SkillKnowledgePoint, SkillKnowledgePoint.id == SkillKpMapping.skill_kp_id)
            .where(
                SkillKpMapping.skill_kp_id.in_(names_by_id),
                SkillKpMapping.deleted_at.is_(None),
                SkillKpMapping.status != "rejected",
            )
            .order_by(parent.name, KnowledgePoint.sort_order, KnowledgePoint.name, SkillKnowledgePoint.sort_order)
        )
        for source_id, mapping_status, course_id, course_name, point_id, point_name, parent_id, parent_name in links:
            course = courses.setdefault(course_id, GraphSkillCourseDetail(id=course_id, name=course_name))
            if point_id == course_id:
                # Some older knowledge mappings pointed directly at the course root.
                course.mapping_status = course.mapping_status or mapping_status
                continue
            if point_id not in points:
                points[point_id] = GraphSkillCoursePoint(
                    id=point_id,
                    name=point_name,
                    parent_name=parent_name if parent_id != course_id else None,
                )
                course.knowledge_points.append(points[point_id])
            points[point_id].links.append(GraphSkillPointLink(
                skill_knowledge_point_id=source_id,
                skill_knowledge_point_name=names_by_id[source_id],
                status=mapping_status,
            ))

    if can_read_questions and points:
        knowledge_point_id = question_knowledge_points.c.knowledge_point_id
        questions = (
            select(
                knowledge_point_id,
                Question.id,
                Question.title,
                func.count().over(partition_by=knowledge_point_id).label("question_count"),
                func.row_number().over(
                    partition_by=knowledge_point_id,
                    order_by=(Question.updated_at.desc(), Question.id),
                ).label("position"),
            )
            .join(Question, Question.id == question_knowledge_points.c.question_id)
            .where(knowledge_point_id.in_(points), Question.deleted_at.is_(None))
        )
        if not is_admin:
            questions = questions.where(question_read_filter(user_id))
        ranked = questions.subquery()
        rows = await db.execute(
            select(ranked.c.knowledge_point_id, ranked.c.id, ranked.c.title, ranked.c.question_count)
            .where(ranked.c.position <= SKILL_QUESTION_PREVIEW_LIMIT)
            .order_by(ranked.c.knowledge_point_id, ranked.c.position)
        )
        for point_id, question_id, title, count in rows:
            points[point_id].question_count = count
            points[point_id].questions.append(GraphSkillQuestion(id=question_id, title=title))

    if can_read_assessments and points:
        items = assessment_items(points.keys(), user_id=user_id, org_id=org_id, is_admin=is_admin).subquery()
        rows = await db.execute(
            select(items.c.point_id, items.c.exam_id, items.c.title, items.c.category, func.count())
            .group_by(items.c.point_id, items.c.exam_id, items.c.title, items.c.category, items.c.created_at)
            .order_by(items.c.created_at.desc(), items.c.exam_id)
        )
        for point_id, exam_id, title, category, question_count in rows:
            points[point_id].assessments.append(
                GraphPointAssessment(id=exam_id, title=title, category=category, question_count=question_count)
            )

    return GraphSkillDetailResponse(
        description=skill.description,
        skill_knowledge_points=[
            GraphSkillKnowledgePoint(id=point.id, skill_id=skill_id, name=point.name, difficulty=point.difficulty)
            for point in skill_points
        ],
        courses=sorted(courses.values(), key=lambda course: (course.name, course.id)),
        can_edit_mappings=can_edit_mappings,
        can_read_questions=can_read_questions,
    )


async def get_knowledge_point_skills(
    db: AsyncSession,
    *,
    knowledge_point_id: uuid.UUID,
    org_id: uuid.UUID,
    user_id: uuid.UUID,
    is_admin: bool,
) -> list[GraphKnowledgePointSkill]:
    nodes = course_nodes(user_id, include_all=is_admin)
    if not await db.scalar(select(nodes.c.id).where(nodes.c.id == knowledge_point_id)):
        raise GraphNotFoundError("课程知识点不存在")

    rows = await db.execute(
        select(Skill, CompetencyDimension.name, JobModel.id, JobModel.job_role, SkillKnowledgePoint, SkillKpMapping.status)
        .select_from(SkillKpMapping)
        .join(SkillKnowledgePoint, SkillKnowledgePoint.id == SkillKpMapping.skill_kp_id)
        .join(Skill, Skill.id == SkillKnowledgePoint.skill_id)
        .join(CompetencyDimension, CompetencyDimension.id == Skill.dimension_id)
        .join(JobModelVersion, JobModelVersion.id == CompetencyDimension.model_version_id)
        .join(JobModel, JobModel.current_version_id == JobModelVersion.id)
        .where(
            SkillKpMapping.knowledge_point_id == knowledge_point_id,
            SkillKpMapping.status != "rejected",
            SkillKpMapping.deleted_at.is_(None),
            SkillKnowledgePoint.deleted_at.is_(None),
            Skill.deleted_at.is_(None),
            CompetencyDimension.deleted_at.is_(None),
            JobModelVersion.deleted_at.is_(None),
            JobModel.deleted_at.is_(None),
            JobModel.org_id == org_id,
        )
        .order_by(JobModel.job_role, CompetencyDimension.sort_order, Skill.sort_order, SkillKnowledgePoint.sort_order)
    )
    by_skill: dict[uuid.UUID, GraphKnowledgePointSkill] = {}
    for skill, dimension_name, job_id, job_role, point, mapping_status in rows:
        if skill.id not in by_skill:
            by_skill[skill.id] = GraphKnowledgePointSkill(
                skill_id=skill.id,
                skill_name=skill.name,
                job_model_id=job_id,
                job_role=job_role,
                dimension_name=dimension_name,
            )
        by_skill[skill.id].links.append(GraphSkillPointLink(
            skill_knowledge_point_id=point.id,
            skill_knowledge_point_name=point.name,
            status=mapping_status,
        ))
    return list(by_skill.values())


async def save_skill_mapping(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
    user_id: uuid.UUID,
    skill_id: uuid.UUID,
    is_admin: bool,
    can_edit_job_model: bool,
    data: GraphSkillMappingWrite,
) -> None:
    skill = await _get_skill_for_org(db, skill_id=skill_id, org_id=org_id, current_only=True, lock=True)
    if skill is None:
        raise GraphNotFoundError("技能不存在或已更换版本")

    nodes = course_nodes(user_id, include_all=is_admin)
    target_query = (
        select(nodes.c.course_id, nodes.c.course_owner_id).where(nodes.c.id == data.knowledge_point_id)
    )
    target = (await db.execute(target_query)).one_or_none()
    if target is None:
        raise GraphNotFoundError("课程或知识点不存在")
    course_id, course_owner_id = target
    if not can_edit_job_model and course_owner_id != user_id:
        raise GraphPermissionError("只能为自己的课程补录岗位技能映射")

    source_id = data.skill_knowledge_point_id
    if data.knowledge_point_id == course_id:
        if source_id is not None:
            raise GraphValidationError("请选择具体课程知识点")
    else:
        source = await db.get(SkillKnowledgePoint, source_id) if source_id is not None else None
        if source is None or source.skill_id != skill_id or source.deleted_at is not None:
            raise GraphValidationError("请选择该技能下有效的岗位知识点")
        mapping = await db.get(SkillKpMapping, (source_id, data.knowledge_point_id))
        if mapping is None:
            db.add(SkillKpMapping(
                skill_kp_id=source.id,
                knowledge_point_id=data.knowledge_point_id,
                created_by=user_id,
            ))
        elif mapping.deleted_at is not None or mapping.status not in CONFIRMED_MAPPING_STATUSES:
            mapping.deleted_at = None
            mapping.status = "confirmed"
            mapping.match_type = "manual"
            mapping.confidence = 1.0
            mapping.created_by = user_id

    await create_skill_course_mapping(
        db,
        org_id=org_id,
        user_id=user_id,
        data=SkillCourseMappingCreate(skill_id=skill_id, course_root_knowledge_point_id=course_id),
        allow_existing=True,
    )


async def create_skill_course_mapping(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
    user_id: uuid.UUID,
    data: SkillCourseMappingCreate,
    allow_existing: bool = False,
) -> GraphSkillCourseMapping:
    skill = await _get_skill_for_org(db, skill_id=data.skill_id, org_id=org_id, lock=True)
    if skill is None:
        raise GraphNotFoundError("Skill not found")

    course = await db.get(KnowledgePoint, data.course_root_knowledge_point_id)
    if course is None or course.deleted_at is not None:
        raise GraphNotFoundError("Course not found")
    if course.parent_id is not None:
        raise GraphValidationError("Course mapping target must be a root knowledge point")

    duplicate_result = await db.execute(
        select(SkillCourseMapping).where(
            SkillCourseMapping.skill_id == data.skill_id,
            SkillCourseMapping.course_root_knowledge_point_id == data.course_root_knowledge_point_id,
            SkillCourseMapping.deleted_at.is_(None),
            SkillCourseMapping.status != "rejected",
        )
    )
    mapping = duplicate_result.scalar_one_or_none()
    if mapping is not None:
        if not allow_existing:
            raise GraphConflictError("Skill is already mapped to this course")
        if mapping.status not in CONFIRMED_MAPPING_STATUSES:
            mapping.status = data.status
            mapping.match_type = data.match_type
            mapping.created_by = user_id
    else:
        mapping = SkillCourseMapping(
            skill_id=data.skill_id,
            course_root_knowledge_point_id=data.course_root_knowledge_point_id,
            relation_type=data.relation_type,
            match_type=data.match_type,
            status=data.status,
            created_by=user_id,
        )
        db.add(mapping)
    await db.flush()
    return GraphSkillCourseMapping(
        id=mapping.id,
        skill_id=mapping.skill_id,
        course_root_knowledge_point_id=mapping.course_root_knowledge_point_id,
        relation_type=mapping.relation_type,
        match_type=mapping.match_type,
        status=mapping.status,
    )


async def delete_skill_course_mapping(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
    mapping_id: uuid.UUID,
) -> None:
    mapping = await db.get(SkillCourseMapping, mapping_id)
    if mapping is None or mapping.deleted_at is not None:
        raise GraphNotFoundError("Mapping not found")

    skill = await _get_skill_for_org(db, skill_id=mapping.skill_id, org_id=org_id, lock=True)
    if skill is None:
        raise GraphNotFoundError("Mapping not found")

    now = datetime.now(UTC)
    mapping.deleted_at = now

    subtree_ids = await _get_course_subtree_ids(db, mapping.course_root_knowledge_point_id)
    kp_mapping_result = await db.execute(
        select(SkillKpMapping)
        .join(SkillKnowledgePoint, SkillKpMapping.skill_kp_id == SkillKnowledgePoint.id)
        .where(
            SkillKnowledgePoint.skill_id == mapping.skill_id,
            SkillKpMapping.knowledge_point_id.in_(subtree_ids),
            SkillKpMapping.deleted_at.is_(None),
        )
    )
    for kp_mapping in kp_mapping_result.scalars().all():
        kp_mapping.deleted_at = now
    await db.flush()


async def save_graph_layout(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
    user_id: uuid.UUID,
    scope_type: str,
    scope_id: uuid.UUID,
    layout_json: dict[str, Any],
) -> GraphLayoutPayload:
    if scope_type not in {"org_overview", "job_model_version"}:
        raise GraphValidationError("Unsupported graph layout scope")
    if scope_type == "org_overview" and scope_id != org_id:
        raise GraphValidationError("Org overview layout scope must match current organization")

    layout_result = await db.execute(
        select(JobModelGraphLayout).where(
            JobModelGraphLayout.scope_type == scope_type,
            JobModelGraphLayout.scope_id == scope_id,
            JobModelGraphLayout.deleted_at.is_(None),
        )
    )
    layout = layout_result.scalar_one_or_none()
    if layout is None:
        layout = JobModelGraphLayout(
            scope_type=scope_type,
            scope_id=scope_id,
            layout_json=layout_json,
            updated_by=user_id,
        )
        db.add(layout)
    else:
        layout.layout_json = layout_json
        layout.updated_by = user_id
    await db.flush()
    return GraphLayoutPayload(
        id=layout.id,
        scope_type=layout.scope_type,
        scope_id=layout.scope_id,
        layout_json=layout.layout_json,
    )
