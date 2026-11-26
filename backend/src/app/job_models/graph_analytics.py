"""Aggregate course, assessment and reviewed-answer coverage for a job model."""

import uuid
from collections import defaultdict
from dataclasses import dataclass, field
from math import isfinite

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.job_models.graph_assessments import assessment_items, reviewed_assessment_answers
from app.job_models.graph_schemas import (
    GraphAssessmentCoverage,
    GraphCourseCoverage,
    GraphJobAnalysis,
    GraphSkillAnalysis,
    GraphStudentPerformance,
)
from app.job_models.graph_service import CONFIRMED_MAPPING_STATUSES, GraphNotFoundError
from app.job_models.models import (
    CompetencyDimension,
    JobModel,
    JobModelVersion,
    Skill,
    SkillCourseMapping,
    SkillKnowledgePoint,
    SkillKpMapping,
)
from app.teacher_courses.access import course_nodes


@dataclass
class _Coverage:
    total_points: int
    courses: set[uuid.UUID] = field(default_factory=set)
    courses_with_points: set[uuid.UUID] = field(default_factory=set)
    taught_points: set[uuid.UUID] = field(default_factory=set)
    assessed_points: set[uuid.UUID] = field(default_factory=set)
    assessment_questions: set[uuid.UUID] = field(default_factory=set)
    exams: set[uuid.UUID] = field(default_factory=set)
    practices: set[uuid.UUID] = field(default_factory=set)
    students: set[uuid.UUID] = field(default_factory=set)
    scored_questions: set[uuid.UUID] = field(default_factory=set)
    answer_count: int = 0
    earned: float = 0.0
    possible: float = 0.0

    def snapshot(self, can_read_assessments: bool):
        return {
            "course": GraphCourseCoverage(
                total_points=self.total_points,
                mapped_points=len(self.taught_points),
                course_count=len(self.courses),
                course_only_count=len(self.courses - self.courses_with_points),
            ),
            "assessment": GraphAssessmentCoverage(
                assessed_points=len(self.assessed_points),
                question_count=len(self.assessment_questions),
                exam_count=len(self.exams),
                practice_count=len(self.practices),
            ) if can_read_assessments else None,
            "performance": GraphStudentPerformance(
                score_rate=round(self.earned / self.possible * 100, 2) if self.possible > 0 else None,
                student_count=len(self.students),
                answer_count=self.answer_count,
                question_count=len(self.scored_questions),
            ) if can_read_assessments else None,
        }


async def get_job_analysis(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
    user_id: uuid.UUID,
    job_model_id: uuid.UUID,
    is_admin: bool,
    can_read_assessments: bool,
) -> GraphJobAnalysis:
    model = await db.scalar(
        select(JobModel)
        .options(
            selectinload(JobModel.current_version)
            .selectinload(JobModelVersion.dimensions)
            .selectinload(CompetencyDimension.skills)
            .selectinload(Skill.knowledge_points)
        )
        .where(JobModel.id == job_model_id, JobModel.org_id == org_id, JobModel.deleted_at.is_(None))
    )
    if model is None:
        raise GraphNotFoundError("岗位模型不存在")

    version = model.current_version
    dimensions = version.dimensions if version and version.deleted_at is None else []
    skills = [
        (dimension.name, skill)
        for dimension in dimensions if dimension.deleted_at is None
        for skill in dimension.skills if skill.deleted_at is None
    ]
    by_skill = {
        skill.id: _Coverage(sum(point.deleted_at is None for point in skill.knowledge_points))
        for _, skill in skills
    }
    overall = _Coverage(sum(coverage.total_points for coverage in by_skill.values()))

    if by_skill:
        nodes = course_nodes(user_id, include_all=is_admin)
        coarse = await db.execute(
            select(SkillCourseMapping.skill_id, nodes.c.course_id)
            .join(nodes, nodes.c.id == SkillCourseMapping.course_root_knowledge_point_id)
            .where(
                SkillCourseMapping.skill_id.in_(by_skill),
                nodes.c.id == nodes.c.course_id,
                SkillCourseMapping.deleted_at.is_(None),
                SkillCourseMapping.status.in_(CONFIRMED_MAPPING_STATUSES),
            )
        )
        for skill_id, course_id in coarse:
            by_skill[skill_id].courses.add(course_id)
            overall.courses.add(course_id)

        fine = await db.execute(
            select(SkillKnowledgePoint.skill_id, SkillKnowledgePoint.id, nodes.c.id, nodes.c.course_id)
            .select_from(SkillKpMapping)
            .join(SkillKnowledgePoint, SkillKnowledgePoint.id == SkillKpMapping.skill_kp_id)
            .join(nodes, nodes.c.id == SkillKpMapping.knowledge_point_id)
            .where(
                SkillKnowledgePoint.skill_id.in_(by_skill),
                SkillKnowledgePoint.deleted_at.is_(None),
                SkillKpMapping.deleted_at.is_(None),
                SkillKpMapping.status.in_(CONFIRMED_MAPPING_STATUSES),
            )
        )
        sources_by_point: dict[uuid.UUID, set[tuple[uuid.UUID, uuid.UUID]]] = defaultdict(set)
        for skill_id, source_id, point_id, course_id in fine:
            for coverage in (by_skill[skill_id], overall):
                coverage.courses.add(course_id)
                if point_id != course_id:
                    coverage.courses_with_points.add(course_id)
                    coverage.taught_points.add(source_id)
            if point_id != course_id:
                sources_by_point[point_id].add((skill_id, source_id))

        if can_read_assessments and sources_by_point:
            await _add_assessment_results(db, sources_by_point, by_skill, overall, user_id, org_id, is_admin)

    return GraphJobAnalysis(
        **overall.snapshot(can_read_assessments),
        skills=[
            GraphSkillAnalysis(
                skill_id=skill.id,
                skill_name=skill.name,
                dimension_name=dimension_name,
                **by_skill[skill.id].snapshot(can_read_assessments),
            )
            for dimension_name, skill in skills
        ],
    )


async def _add_assessment_results(
    db: AsyncSession,
    sources_by_point: dict[uuid.UUID, set[tuple[uuid.UUID, uuid.UUID]]],
    by_skill: dict[uuid.UUID, _Coverage],
    overall: _Coverage,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    is_admin: bool,
) -> None:
    items = assessment_items(sources_by_point.keys(), user_id=user_id, org_id=org_id, is_admin=is_admin).cte()
    skills_by_item: dict[tuple[uuid.UUID, uuid.UUID], set[uuid.UUID]] = defaultdict(set)
    for point_id, exam_id, question_id, category in await db.execute(
        select(items.c.point_id, items.c.exam_id, items.c.question_id, items.c.category)
    ):
        for skill_id, source_id in sources_by_point[point_id]:
            skills_by_item[(exam_id, question_id)].add(skill_id)
            for coverage in (by_skill[skill_id], overall):
                coverage.assessed_points.add(source_id)
                coverage.assessment_questions.add(question_id)
                (coverage.practices if category == "practice" else coverage.exams).add(exam_id)

    if not skills_by_item:
        return
    answers = await db.stream(reviewed_assessment_answers(items))
    async for exam_id, question_id, student_id, score, maximum in answers:
        skill_ids = skills_by_item.get((exam_id, question_id))
        if not skill_ids or not isfinite(score) or not isfinite(maximum):
            continue
        earned = min(max(score, 0.0), maximum)
        # A single answer may tag multiple points or skills. Count it once per skill and once for the job.
        for coverage in (overall, *(by_skill[skill_id] for skill_id in skill_ids)):
            coverage.students.add(student_id)
            coverage.scored_questions.add(question_id)
            coverage.answer_count += 1
            coverage.earned += earned
            coverage.possible += maximum
