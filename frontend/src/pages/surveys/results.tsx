import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Copy, RefreshCw, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageIntroHeader } from "@/components/ui/page-intro-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { getApiErrorMessage } from "@/lib/api-error";
import {
  ratingValues,
  statuses,
  surveysPath,
  useSurveyResource,
  writeSurvey,
  type AnswerSheet,
  type Results,
  type Survey,
} from "./api";

function ResponseList({ survey, count }: { survey: Survey; count: number }) {
  const [offset, setOffset] = useState(0);
  const page = useSurveyResource<AnswerSheet[]>(`${surveysPath}/${survey.id}/responses?offset=${offset}`);
  return (
    <div className="grid gap-3">
      {page.error && (
        <p role="alert">
          {page.error}{" "}
          <Button variant="link" onClick={page.reload}>
            重试
          </Button>
        </p>
      )}
      {!page.error && !page.data && <p role="status">正在读取答卷…</p>}
      {page.data?.map((sheet, index) => (
        <details key={`${offset}-${index}`} className="rounded-lg bg-card p-4">
          <summary className="cursor-pointer text-sm font-medium">
            匿名答卷 · {new Date(sheet.created_at).toLocaleString()}
          </summary>
          <dl className="mt-4 grid gap-3 text-sm">
            {survey.questions.map((q) => {
              const answer = sheet.answers[q.id];
              return (
                <div key={q.id}>
                  <dt className="break-words font-medium">{q.prompt}</dt>
                  <dd className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">
                    {Array.isArray(answer) ? answer.join("、") : answer || "未作答"}
                  </dd>
                </div>
              );
            })}
          </dl>
        </details>
      ))}
      {count > 10 && (
        <div className="flex items-center justify-end gap-2 text-sm">
          <Button variant="outline" size="sm" disabled={!offset} onClick={() => setOffset(offset - 10)}>
            上一页
          </Button>
          <span>第 {offset / 10 + 1} 页</span>
          <Button
            variant="outline"
            size="sm"
            disabled={offset + 10 >= count}
            onClick={() => setOffset(offset + 10)}
          >
            下一页
          </Button>
        </div>
      )}
    </div>
  );
}

export function SurveyResults({ survey, onChange }: { survey: Survey; onChange: (survey: Survey) => void }) {
  const navigate = useNavigate();
  const path = `${surveysPath}/${survey.id}`;
  const results = useSurveyResource<Results>(`${path}/results`);
  const [notes, setNotes] = useState(survey.teacher_notes);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const link = new URL(`/s/${survey.share_code}`, window.location.origin).href;
  const total = results.data?.response_count ?? 0;

  async function run(action: "analyze" | "notes" | "close") {
    if (action === "close" && !window.confirm("停止收集后，填写链接将关闭。确认停止收集？")) return;
    setBusy(action);
    setError("");
    setMessage("");
    try {
      const next = await writeSurvey<Survey>(
        `${path}/${action}`,
        {
          revision: survey.revision,
          ...(action === "notes" && { teacher_notes: notes }),
        },
        action === "notes" ? "PUT" : "POST"
      );
      onChange(next);
      if (action === "notes") setMessage("教师分析已保存");
      if (action !== "notes") results.reload();
    } catch (reason) {
      setError(getApiErrorMessage(reason));
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      <PageIntroHeader title="问卷结果" onBack={() => navigate("/surveys")} backLabel="返回我的问卷" />
      <div className="mx-auto mt-6 grid max-w-3xl gap-5 pb-6">
        <header className="flex flex-wrap items-center gap-3">
          <h2 className="min-w-0 break-words text-xl font-semibold">{survey.title}</h2>
          <Badge variant="outline">{statuses[survey.status]}</Badge>
        </header>
        {survey.status === "open" && (
          <div className="grid gap-2">
            <Label htmlFor="survey-link">匿名填写链接</Label>
            <div className="flex flex-wrap gap-2">
              <Input
                readOnly
                id="survey-link"
                className="min-w-32 flex-1"
                value={link}
                onFocus={(e) => e.target.select()}
              />
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(link);
                    setMessage("填写链接已复制");
                  } catch {
                    document.querySelector<HTMLInputElement>("#survey-link")?.select();
                    setMessage("请手动复制填写链接");
                  }
                }}
              >
                <Copy />
                复制链接
              </Button>
              <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void run("close")}>
                停止收集
              </Button>
            </div>
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="text-sm text-muted-foreground">
            {message}
          </p>
        )}
        <Tabs defaultValue="summary">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <TabsList aria-label="问卷结果">
              <TabsTrigger value="summary">逐题统计</TabsTrigger>
              <TabsTrigger value="analysis">问卷分析</TabsTrigger>
              <TabsTrigger value="sheets">原始答卷</TabsTrigger>
            </TabsList>
            <Button size="sm" variant="ghost" onClick={results.reload}>
              <RefreshCw />
              刷新答卷
            </Button>
          </div>
          {results.error && (
            <p role="alert" className="mt-3">
              {results.error}
            </p>
          )}
          {!results.error && !results.data && (
            <p role="status" className="mt-3">
              正在加载统计…
            </p>
          )}
          {results.data && (
            <p className="my-4 text-sm font-medium">{total ? `已收到 ${total} 份答卷` : "尚未收到答卷"}</p>
          )}
          <TabsContent value="sheets">
            {results.data && total > 0 && <ResponseList survey={survey} count={total} />}
          </TabsContent>
          <TabsContent value="summary" className="grid gap-4">
            {!!total && (
              <Card className="border-0 shadow-none">
                <CardContent className="grid gap-5 pt-6">
                  {survey.questions.map((q, i) => {
                    const stats = results.data!.questions[q.id];
                    const options = q.kind === "rating" ? ratingValues : q.options;
                    return (
                      <section key={q.id} className="grid gap-2 text-sm">
                        <h3 className="break-words font-medium">
                          {i + 1}. {q.prompt}
                        </h3>
                        <p className="text-xs text-muted-foreground">
                          {stats.answered} 人作答{q.kind === "multiple" && " · 可多选"}
                        </p>
                        {options.map((option) => {
                          const count = stats.counts[option];
                          const percent = stats.answered === 0 ? 0 : Math.round((count * 100) / stats.answered);
                          return (
                            <div key={option} className="grid gap-1">
                              <div className="flex justify-between gap-3">
                                <span className="break-words">{option}</span>
                                <span className="shrink-0 tabular-nums text-muted-foreground">
                                  {count} 人 · {percent}%
                                </span>
                              </div>
                              <div aria-hidden="true" className="h-1 overflow-hidden rounded bg-muted">
                                <div className="h-full bg-primary/60" style={{ width: percent + "%" }} />
                              </div>
                            </div>
                          );
                        })}
                        {stats.excerpts.length > 0 && (
                          <details>
                            <summary className="cursor-pointer text-muted-foreground">查看近期回答节选</summary>
                            <ul className="mt-2 grid list-disc gap-1 break-words pl-5">
                              {stats.excerpts.map((s, j) => (
                                <li key={j}>{s}</li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </section>
                    );
                  })}
                </CardContent>
              </Card>
            )}
          </TabsContent>
          <TabsContent value="analysis" className="grid gap-4">
            <Card className="border-0 shadow-none">
              <CardHeader>
                <CardTitle className="text-base">AI 分析</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3">
                {survey.ai_analysis && (
                  <>
                    <p className="text-xs text-muted-foreground">基于 {survey.analyzed_count} 份答卷</p>
                    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{survey.ai_analysis}</p>
                  </>
                )}
                <p className="text-xs text-muted-foreground">
                  模型将参考逐题统计、近期文本回答节选、上次分析及已保存的教师分析。
                </p>
                <Button
                  className="w-fit"
                  size="sm"
                  variant="outline"
                  disabled={!!busy || !total}
                  onClick={() => void run("analyze")}
                >
                  <Sparkles />
                  {busy === "analyze" ? "正在分析…" : survey.ai_analysis ? "重新分析" : "生成 AI 分析"}
                </Button>
              </CardContent>
            </Card>
            <Card className="border-0 shadow-none">
              <CardHeader>
                <CardTitle className="text-base">
                  <Label htmlFor="survey-notes">教师分析</Label>
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3">
                <Textarea
                  id="survey-notes"
                  value={notes}
                  onChange={(e) => {
                    setNotes(e.target.value);
                    setMessage("");
                  }}
                  maxLength={12000}
                  rows={5}
                  placeholder="记录你的观察和教学调整"
                />
                <Button
                  size="sm"
                  className="w-fit"
                  disabled={!!busy || notes === survey.teacher_notes}
                  onClick={() => void run("notes")}
                >
                  保存教师分析
                </Button>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </>
  );
}
