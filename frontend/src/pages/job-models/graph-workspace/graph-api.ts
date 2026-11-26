import type { IQuestion } from "@/types"
import type {
  CreateSkillCourseMappingInput,
  JobAnalysis,
  JobModelGraphOverview,
  KnowledgePointSkill,
  SaveGraphLayoutInput,
  SaveSkillMappingInput,
  SkillCourseMapping,
  SkillDetail,
} from "./types"

const JSON_HEADERS = { "Content-Type": "application/json" }

function authHeaders(): HeadersInit {
  const token = localStorage.getItem("access_token")
  return token ? { Authorization: `Bearer ${token}` } : {}
}

async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const problem = await response.json().catch(() => null)
    throw new Error(typeof problem?.detail === "string" ? problem.detail : `请求失败（${response.status}）`)
  }
  return (await response.json()) as T
}

export async function fetchGraphOverview(signal?: AbortSignal): Promise<JobModelGraphOverview> {
  const response = await fetch("/api/job-models/graph/overview", {
    headers: authHeaders(),
    signal,
  })
  return readJson<JobModelGraphOverview>(response)
}

export async function fetchGraphSkillDetail(skillId: string, signal: AbortSignal): Promise<SkillDetail> {
  const response = await fetch(`/api/job-models/graph/skills/${skillId}`, { headers: authHeaders(), signal })
  return readJson<SkillDetail>(response)
}

export async function fetchKnowledgePointSkills(knowledgePointId: string, signal: AbortSignal): Promise<KnowledgePointSkill[]> {
  const response = await fetch(`/api/job-models/graph/knowledge-points/${knowledgePointId}/skills`, {
    headers: authHeaders(), signal,
  })
  return readJson<KnowledgePointSkill[]>(response)
}

export async function fetchGraphJobAnalysis(jobId: string, signal: AbortSignal): Promise<JobAnalysis> {
  const response = await fetch(`/api/job-models/graph/jobs/${jobId}/analysis`, { headers: authHeaders(), signal })
  return readJson<JobAnalysis>(response)
}

export async function fetchGraphQuestion(questionId: string, signal: AbortSignal): Promise<IQuestion> {
  const response = await fetch(`/api/questions/${questionId}`, { headers: authHeaders(), signal })
  return readJson<IQuestion>(response)
}

export async function fetchMappingKnowledge<T>(path: string): Promise<T> {
  return readJson<T>(await fetch(`/api${path}`, { headers: authHeaders() }))
}

export async function saveSkillMapping(skillId: string, input: SaveSkillMappingInput): Promise<void> {
  const response = await fetch(`/api/job-models/graph/skills/${skillId}/mappings`, {
    method: "PUT",
    headers: { ...JSON_HEADERS, ...authHeaders() },
    body: JSON.stringify(input),
  })
  if (!response.ok) await readJson(response)
}

export async function createSkillCourseMapping(
  input: CreateSkillCourseMappingInput,
): Promise<SkillCourseMapping> {
  const response = await fetch("/api/job-models/graph/skill-course-mappings", {
    method: "POST",
    headers: { ...JSON_HEADERS, ...authHeaders() },
    body: JSON.stringify(input),
  })
  return readJson<SkillCourseMapping>(response)
}

export async function deleteSkillCourseMapping(mappingId: string): Promise<void> {
  const response = await fetch(`/api/job-models/graph/skill-course-mappings/${mappingId}`, {
    method: "DELETE",
    headers: authHeaders(),
  })
  if (!response.ok) throw new Error(`请求失败（${response.status}）`)
}

export async function saveGraphLayout(
  scopeType: string,
  scopeId: string,
  layout: SaveGraphLayoutInput,
): Promise<void> {
  const response = await fetch(`/api/job-models/graph/layouts/${scopeType}/${scopeId}`, {
    method: "PUT",
    headers: { ...JSON_HEADERS, ...authHeaders() },
    body: JSON.stringify({ layout_json: layout }),
  })
  if (!response.ok) throw new Error(`请求失败（${response.status}）`)
}
