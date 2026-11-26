import { useEffect, useState } from "react"
import { Link, useLocation } from "react-router-dom"
import { ArrowLeft, Plus } from "lucide-react"

import { KnowledgePointSelector, type SelectedKnowledgePoint } from "@/components/questions/knowledge-point-selector"
import { QuestionPreviewCard } from "@/components/questions/question-preview-card"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { getStoredUser } from "@/lib/current-user"
import type { IQuestion } from "@/types"
import { TEACHER_ROLES } from "@/utils/role-routing"
import { fetchGraphQuestion, fetchGraphSkillDetail, fetchMappingKnowledge, saveSkillMapping } from "./graph-api"
import type { JobCard, SkillCard, SkillDetail } from "./types"

const COURSE_ONLY = "course"

function awaitingConfirmation(status: string | null) {
  return status != null && status !== "confirmed" && status !== "active"
}

function SkillMappingDialog({
  skillId,
  skillPoints,
  onClose,
  onSaved,
}: {
  skillId: string
  skillPoints: SkillDetail["skill_knowledge_points"]
  onClose: () => void
  onSaved: () => void
}) {
  const [sourceId, setSourceId] = useState(COURSE_ONLY)
  const [targets, setTargets] = useState<SelectedKnowledgePoint[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const courseOnly = sourceId === COURSE_ONLY

  async function handleSave() {
    const target = targets[0]
    if (!target || saving) return
    setSaving(true)
    setError(null)
    try {
      await saveSkillMapping(skillId, {
        knowledge_point_id: target.id,
        skill_knowledge_point_id: courseOnly ? null : sourceId,
      })
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : "映射保存失败")
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose() }}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>补录技能映射</DialogTitle>
        </DialogHeader>
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="skill-mapping-source">关联范围</Label>
            <Select
              value={sourceId}
              disabled={saving}
              onValueChange={(value) => {
                setSourceId(value)
                setTargets([])
                setError(null)
              }}
            >
              <SelectTrigger id="skill-mapping-source" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value={COURSE_ONLY}>整门课程</SelectItem>
                  {skillPoints.map((point) => (
                    <SelectItem key={point.id} value={point.id}>{point.name}</SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <fieldset disabled={saving} className="min-w-0">
            <KnowledgePointSelector
              key={courseOnly ? "root" : "child"}
              fetcher={fetchMappingKnowledge}
              selectedKnowledgePoints={targets}
              onSelectedKnowledgePointsChange={setTargets}
              label={courseOnly ? "课程" : "课程知识点"}
              triggerLabel={courseOnly ? "选择课程" : "选择课程知识点"}
              selectionMode="single"
              selectionTarget={courseOnly ? "root" : "child"}
              popoverSide="bottom"
              showUsageShortcuts={false}
            />
          </fieldset>
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>取消</Button>
          <Button onClick={handleSave} disabled={saving || targets.length === 0}>
            {saving ? "保存中…" : "保存映射"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function SkillQuestionPreview({ questionId, onClose }: { questionId: string; onClose: () => void }) {
  const [question, setQuestion] = useState<IQuestion | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    fetchGraphQuestion(questionId, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setQuestion(result) })
      .catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [questionId])

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent aria-describedby={undefined} className="max-h-[calc(100dvh-2rem)] overflow-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>题目预览</DialogTitle></DialogHeader>
        {question ? (
          <QuestionPreviewCard question={question} hideMeta hideSourceBadge />
        ) : error ? (
          <Alert variant="destructive"><AlertDescription>题目加载失败</AlertDescription></Alert>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">正在加载题目…</p>
        )}
      </DialogContent>
    </Dialog>
  )
}

export function SkillDetailPanel({
  skill,
  job,
  onBack,
  onMappingSaved,
}: {
  skill: SkillCard
  job: JobCard
  onBack: () => void
  onMappingSaved: () => void
}) {
  const location = useLocation()
  const canOpenCourses = location.pathname === "/courses/job-graph" ||
    TEACHER_ROLES.includes(getStoredUser()?.primary_org?.role_name ?? "")
  const [detail, setDetail] = useState<SkillDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const [mappingOpen, setMappingOpen] = useState(false)
  const [questionId, setQuestionId] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    fetchGraphSkillDetail(skill.id, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setDetail(result) })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "技能详情加载失败")
      })
    return () => controller.abort()
  }, [skill.id, revision])

  function reload() {
    setError(null)
    setDetail(null)
    setRevision((current) => current + 1)
  }

  const mappedSources = new Set(detail?.courses.flatMap((course) => course.knowledge_points.flatMap(
    (point) => point.links.map((link) => link.skill_knowledge_point_id),
  )))
  const unmappedSkillPoints = detail?.skill_knowledge_points.filter((point) => !mappedSources.has(point.id)) ?? []

  return (
    <>
      <Button variant="ghost" size="sm" className="-ml-2 self-start" onClick={onBack}>
        <ArrowLeft data-icon="inline-start" />
        返回岗位详情
      </Button>
      <header className="flex flex-col gap-1">
        <h2 className="text-xs font-medium text-muted-foreground">技能详情</h2>
        <p className="break-words text-base font-semibold leading-snug">{skill.name}</p>
        <p className="text-xs text-muted-foreground">
          {[job.job_role, skill.dimension_name, skill.level].filter(Boolean).join(" · ")}
        </p>
        {detail?.description && <p className="mt-1 whitespace-pre-line break-words text-sm">{detail.description}</p>}
      </header>

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>
            <p>{error}</p>
            <Button variant="outline" size="sm" className="mt-2" onClick={reload}>重试</Button>
          </AlertDescription>
        </Alert>
      ) : detail ? (
        <>
          <section className="flex flex-col gap-2" aria-label="关联课程">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">关联课程</h3>
              {detail.can_edit_mappings && (
                <Button variant="outline" size="sm" onClick={() => setMappingOpen(true)}>
                  <Plus data-icon="inline-start" />
                  补录映射
                </Button>
              )}
            </div>
            {detail.courses.length === 0 && <p className="text-sm text-muted-foreground">暂无可见的关联课程</p>}
            {detail.courses.map((course) => (
              <section key={course.id} className="overflow-hidden rounded-md border border-border">
                <header className="flex flex-wrap items-baseline gap-x-2 gap-y-1 bg-muted/40 px-3 py-2.5">
                  <h4 className="min-w-0 flex-1 break-words text-sm font-medium">{course.name}</h4>
                  {course.knowledge_points.length === 0 && <Badge variant="outline">仅关联课程</Badge>}
                  {awaitingConfirmation(course.mapping_status) && <Badge variant="outline">课程映射待确认</Badge>}
                </header>
                {course.knowledge_points.length === 0 ? (
                  <p className="px-3 py-2.5 text-xs text-muted-foreground">待关联具体课程知识点</p>
                ) : (
                  <ul className="divide-y divide-border">
                    {course.knowledge_points.map((point) => (
                      <li key={point.id} className="flex min-w-0 flex-col gap-1 px-3 py-2.5">
                        {point.parent_name && <p className="break-words text-xs text-muted-foreground">{point.parent_name}</p>}
                        {canOpenCourses ? (
                          <Link
                            to={`/courses/${course.id}?node_id=${point.id}`}
                            className="self-start break-words text-sm font-medium text-primary hover:underline"
                          >
                            {point.name}
                          </Link>
                        ) : (
                          <p className="break-words text-sm font-medium">{point.name}</p>
                        )}
                        <p className="break-words text-xs text-muted-foreground">
                          对应 {point.links.map((link) => (
                            link.skill_knowledge_point_name + (awaitingConfirmation(link.status) ? "（待确认）" : "")
                          )).join("、")}
                        </p>
                        {detail.can_read_questions && (
                          <div className="mt-1 flex flex-col gap-0.5">
                            <p className="text-xs text-muted-foreground">
                              {point.question_count > 0 ? `题库 · ${point.question_count} 道题` : "暂无可见关联题目"}
                            </p>
                            {point.questions.map((question) => (
                              <button
                                key={question.id}
                                type="button"
                                className="line-clamp-2 rounded-sm py-1 text-left text-sm leading-snug text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                                onClick={() => setQuestionId(question.id)}
                              >
                                {question.title}
                              </button>
                            ))}
                            {point.question_count > point.questions.length && (
                              <Link to={`/questions?knowledge_point_id=${point.id}`} className="self-start rounded-sm py-1 text-xs text-primary hover:underline">
                                打开知识点题库
                              </Link>
                            )}
                          </div>
                        )}
                        {canOpenCourses && point.assessments.length > 0 && (
                          <details className="mt-1 text-sm" open={point.assessments.length === 1}>
                            <summary className="cursor-pointer text-xs text-muted-foreground">
                              已发布考核 · {point.assessments.length} 项
                            </summary>
                            <ul className="mt-1 flex flex-col gap-1.5">
                              {point.assessments.map((assessment) => (
                                <li key={assessment.id}>
                                  <Link
                                    to={`/exams/${assessment.id}/view`}
                                    state={{ backTo: location.pathname + location.search, backLabel: "返回岗位图谱", courseId: course.id }}
                                    className="break-words text-primary hover:underline"
                                  >
                                    {assessment.title}
                                  </Link>
                                  <span className="ml-1.5 text-xs text-muted-foreground">
                                    {assessment.category === "practice" ? "练习" : "考试"} · {assessment.question_count} 道关联题
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </section>
          {unmappedSkillPoints.length > 0 && (
            <section className="flex flex-col gap-1 border-t border-border pt-3">
              <h3 className="text-sm font-semibold">未关联可见课程知识点</h3>
              <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
                {unmappedSkillPoints.map((point) => <li key={point.id} className="break-words">{point.name}</li>)}
              </ul>
            </section>
          )}
          {mappingOpen && (
            <SkillMappingDialog
              skillId={skill.id}
              skillPoints={detail.skill_knowledge_points}
              onClose={() => setMappingOpen(false)}
              onSaved={() => {
                setMappingOpen(false)
                reload()
                onMappingSaved()
              }}
            />
          )}
        </>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">正在加载技能详情…</p>
      )}
      {questionId && <SkillQuestionPreview key={questionId} questionId={questionId} onClose={() => setQuestionId(null)} />}
    </>
  )
}
