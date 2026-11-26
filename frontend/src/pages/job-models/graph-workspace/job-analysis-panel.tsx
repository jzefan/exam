import { useEffect, useState } from "react"
import { BookOpen, ChartColumn, ClipboardCheck } from "lucide-react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { cn } from "@/lib/utils"
import { fetchGraphJobAnalysis } from "./graph-api"
import type { JobAnalysis, JobCard, JobCoverageMetrics } from "./types"

function formatRate(rate: number | null | undefined) {
  return rate == null ? "—" : `${rate.toFixed(1)}%`
}

function formatCoverage(covered: number | undefined, total: number) {
  return covered == null || total === 0 ? "—" : `${covered} / ${total}`
}

function courseSample(course: JobCoverageMetrics["course"]) {
  return `${course.course_count} 门关联课程${course.course_only_count ? ` · ${course.course_only_count} 门仅关联整门课` : ""}`
}

function assessmentSample(assessment: JobCoverageMetrics["assessment"]) {
  return assessment
    ? `${assessment.question_count} 道题 · ${assessment.exam_count} 场考试 · ${assessment.practice_count} 项练习`
    : "无考核查看权限"
}

function performanceSample(performance: JobCoverageMetrics["performance"]) {
  if (!performance) return "无成绩查看权限"
  if (performance.score_rate == null) return "暂无已批阅作答"
  return `${performance.student_count} 人 · ${performance.question_count} 道题 · ${performance.answer_count} 次作答`
}

function AnalysisSummary({ analysis }: { analysis: JobAnalysis }) {
  const { course, assessment, performance } = analysis
  const coverageRate = (covered: number | undefined) =>
    covered == null || course.total_points === 0 ? null : covered / course.total_points * 100
  const summary = [
    {
      label: "课程覆盖", icon: BookOpen, unit: "岗位知识点",
      value: formatCoverage(course.mapped_points, course.total_points),
      rate: coverageRate(course.mapped_points), sample: courseSample(course),
    },
    {
      label: "考核覆盖", icon: ClipboardCheck, unit: "岗位知识点",
      value: formatCoverage(assessment?.assessed_points, course.total_points),
      rate: coverageRate(assessment?.assessed_points), sample: assessmentSample(assessment),
    },
    {
      label: "学生表现", icon: ChartColumn, unit: "得分率",
      value: formatRate(performance?.score_rate), rate: performance?.score_rate, sample: performanceSample(performance),
    },
  ]
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {summary.map(({ label, icon: Icon, unit, value, rate, sample }) => (
        <Card key={label} className="shadow-none">
          <CardHeader className="px-4 pb-2 pt-3">
            <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <Icon aria-hidden="true" className="size-4" />
              {label}
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-3">
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-2xl font-semibold leading-none tabular-nums">{value}</span>
              <span className="text-xs text-muted-foreground">{unit}</span>
            </p>
            <div aria-hidden="true" className="mt-2 h-1 overflow-hidden rounded-full bg-muted">
              {rate != null && <div className="h-full rounded-full bg-primary/75" style={{ width: `${rate}%` }} />}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{sample}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

export function JobAnalysisPanel({ job, onSelectSkill }: { job: JobCard; onSelectSkill: (id: string) => void }) {
  const [analysis, setAnalysis] = useState<JobAnalysis | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    fetchGraphJobAnalysis(job.id, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setAnalysis(data) })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "岗位分析加载失败")
      })
    return () => controller.abort()
  }, [job.id, revision])

  return (
    <section className="min-w-0 flex-1 overflow-y-auto bg-background p-4 sm:p-6" aria-label="岗位分析">
      <div className="mx-auto flex max-w-6xl flex-col gap-5">
        <header className="flex min-w-0 flex-col gap-1">
          <h2 className="break-words text-xl font-semibold">{job.job_role}</h2>
          <p className="text-sm text-muted-foreground">{job.skill_count} 项技能{job.version != null && ` · v${job.version}`}</p>
        </header>
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>
              <p>{error}</p>
              <Button variant="outline" size="sm" className="mt-2" onClick={() => { setError(null); setRevision((value) => value + 1) }}>
                重试
              </Button>
            </AlertDescription>
          </Alert>
        ) : analysis ? (
          <>
            <AnalysisSummary analysis={analysis} />
            <section className="flex flex-col gap-2">
              <h3 className="text-base font-semibold">技能明细</h3>
              {analysis.skills.length > 0 ? (
                <div className="rounded-md border border-border">
                  <Table className="min-w-[640px]">
                    <TableHeader className="bg-muted/45">
                      <TableRow>
                        <TableHead>技能</TableHead>
                        <TableHead>课程覆盖</TableHead>
                        <TableHead>考核覆盖</TableHead>
                        <TableHead>学生表现</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {analysis.skills.map(({ skill_id, skill_name, dimension_name, course, assessment, performance }) => {
                        const rate = performance?.score_rate
                        return (
                          <TableRow key={skill_id}>
                            <TableCell className="px-3 py-3 align-top whitespace-normal">
                              <button type="button" className="text-left font-medium text-primary hover:underline" onClick={() => onSelectSkill(skill_id)}>
                                {skill_name}
                              </button>
                              <p className="mt-1 text-xs text-muted-foreground">{dimension_name}</p>
                            </TableCell>
                            <TableCell className="px-3 py-3 align-top">
                              <span className="font-medium tabular-nums">{formatCoverage(course.mapped_points, course.total_points)}</span>
                              <p className="mt-1 text-xs text-muted-foreground">{courseSample(course)}</p>
                              {course.total_points > 0 && course.mapped_points === 0 && (
                                <Badge variant="outline" className="mt-1">待关联知识点</Badge>
                              )}
                            </TableCell>
                            <TableCell className="px-3 py-3 align-top">
                              <span className="font-medium tabular-nums">{formatCoverage(assessment?.assessed_points, course.total_points)}</span>
                              <p className="mt-1 text-xs text-muted-foreground">{assessmentSample(assessment)}</p>
                              {course.mapped_points > 0 && assessment?.assessed_points === 0 && (
                                <Badge variant="outline" className="mt-1">待安排考核</Badge>
                              )}
                            </TableCell>
                            <TableCell className="px-3 py-3 align-top">
                              <span className={cn("font-medium tabular-nums", rate != null && rate < 60 && "text-destructive")}>
                                {formatRate(rate)}
                              </span>
                              <p className="mt-1 text-xs text-muted-foreground">{performanceSample(performance)}</p>
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">当前版本暂无技能</p>
              )}
              <p className="text-xs leading-relaxed text-muted-foreground">
                覆盖数以岗位知识点为基准，只计已确认的具体课程知识点映射。考核统计可见的已发布考试和练习。得分率取每场考核最新一次提交中已批阅作答的总得分除以总满分。
              </p>
            </section>
          </>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">正在加载岗位分析…</p>
        )}
      </div>
    </section>
  )
}
