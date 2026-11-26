export interface JobCard {
  id: string
  current_version_id: string | null
  job_role: string
  model_type: string
  status: string
  industry_name: string | null
  direction_name: string | null
  skill_count: number
  version: number
}

export interface SkillCard {
  id: string
  job_model_id: string
  dimension_name: string | null
  name: string
  level: string | null
  knowledge_point_count: number
  course_mapping_count: number
}

export interface CourseCard {
  id: string
  name: string
  major_name: string | null
  direction_name: string | null
  child_knowledge_point_count: number
  mapped_skill_count: number
  resource_count: number
}

export interface SkillCourseMapping {
  id: string
  skill_id: string
  course_root_knowledge_point_id: string
  relation_type: string
  match_type: string
  status: string
  source_type: string
  target_type: string
}

export interface SkillDetail {
  description: string | null
  skill_knowledge_points: { id: string; name: string }[]
  courses: SkillCourseDetail[]
  can_edit_mappings: boolean
  can_read_questions: boolean
}

export interface SkillCourseDetail {
  id: string
  name: string
  mapping_status: string | null
  knowledge_points: {
    id: string
    name: string
    parent_name: string | null
    links: SkillKnowledgeLink[]
    question_count: number
    questions: { id: string; title: string }[]
    assessments: PointAssessment[]
  }[]
}

interface SkillKnowledgeLink {
  skill_knowledge_point_id: string
  skill_knowledge_point_name: string
  status: string
}

export interface PointAssessment {
  id: string
  title: string
  category: "exam" | "practice"
  question_count: number
}

export interface KnowledgePointSkill {
  skill_id: string
  skill_name: string
  job_model_id: string
  job_role: string
  dimension_name: string
  links: SkillKnowledgeLink[]
}

export interface JobCoverageMetrics {
  course: {
    total_points: number
    mapped_points: number
    course_count: number
    course_only_count: number
  }
  assessment: {
    assessed_points: number
    question_count: number
    exam_count: number
    practice_count: number
  } | null
  performance: {
    score_rate: number | null
    student_count: number
    answer_count: number
    question_count: number
  } | null
}

export interface JobAnalysis extends JobCoverageMetrics {
  skills: (JobCoverageMetrics & {
    skill_id: string
    skill_name: string
    dimension_name: string
  })[]
}

export interface SaveSkillMappingInput {
  knowledge_point_id: string
  skill_knowledge_point_id: string | null
}

export interface GraphLayoutPoint {
  x: number
  y: number
}

export interface GraphLayoutSnapshot {
  nodes?: Record<string, GraphLayoutPoint>
  viewport?: {
    x: number
    y: number
    zoom: number
  }
  [key: string]: unknown
}

export interface GraphLayoutScope {
  scope_type: string
  scope_id: string
}

export interface JobModelGraphOverview {
  jobs: JobCard[]
  courses: CourseCard[]
  skills: SkillCard[]
  skill_course_mappings: SkillCourseMapping[]
  layout_scope?: GraphLayoutScope
  layout: GraphLayoutSnapshot | null
}

export interface CreateSkillCourseMappingInput {
  skill_id: string
  course_root_knowledge_point_id: string
  relation_type?: string
  match_type?: string
  status?: string
  source_type?: string
  target_type?: string
}

export interface SaveGraphLayoutInput {
  nodes: Record<string, GraphLayoutPoint>
  viewport?: {
    x: number
    y: number
    zoom: number
  }
}
