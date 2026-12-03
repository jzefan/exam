import { useId, useState } from "react";
import axios from "axios";
import { useOne } from "@refinedev/core";
import { useLocation, useNavigate, useParams } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageIntroHeader } from "@/components/ui/page-intro-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { LatexText } from "@/components/ui/latex-text";
import { apiClient } from "@/lib/api";
import { useCourseWorkspace } from "@/lib/course-workspace";
import { cn } from "@/lib/utils";
import { SubmittedAnswer } from "@/pages/student/components/submitted-answer";
import type { IExamQuestion, IExamResultQuestionFeedback } from "@/types";
import { QuestionAIGradingForm } from "./question-ai-grading-form";

export interface SubmittedQuestionAnswer {
  student_id: string;
  student_name: string;
  answer_content: Record<string, unknown>;
  score_awarded: number;
  feedback: IExamResultQuestionFeedback & {
    manual_score?: object;
    grading_failure_reason?: string;
    grading_failed?: boolean;
    awaiting_manual_grade?: boolean;
    ai_score?: number;
  };
  ai_status: "pending" | "running" | "completed" | "failed" | "arbitration_required" | null;
}

interface QuestionAnswers {
  total_score: number;
  grading_prompt: string | null;
  default_grading_prompt: string;
  answers: SubmittedQuestionAnswer[];
}

interface GradeDraft {
  score?: string;
  comment?: string;
  saving?: boolean;
  saved?: boolean;
  error?: string;
}

function isAIGrading(answer: SubmittedQuestionAnswer): boolean {
  return answer.ai_status === "pending" || answer.ai_status === "running";
}

function currentScore(answer: SubmittedQuestionAnswer): number | null {
  const { feedback, ai_status } = answer;
  const hasScore = Boolean(feedback.manual_score || feedback.ai_score != null || feedback.dimensions?.length);
  const waitingForScore = !hasScore && (
    feedback.awaiting_manual_grade || feedback.grading_failed || (ai_status && ai_status !== "completed")
  );
  return waitingForScore ? null : answer.score_awarded;
}

function GradeAnswer({ answer, totalScore, draft = {}, onEdit, onSave }: {
  answer: SubmittedQuestionAnswer;
  totalScore: number;
  draft?: GradeDraft;
  onEdit: (change: GradeDraft) => void;
  onSave: (score: number, comment: string) => void;
}) {
  const id = useId();
  const aiPending = isAIGrading(answer);
  const aiFinished = answer.ai_status === "completed";
  const aiFailed = answer.ai_status === "failed" || answer.ai_status === "arbitration_required";
  const score = draft.score ?? String(currentScore(answer) ?? "");
  const comment = draft.comment ?? answer.feedback.teacher_comment ?? "";
  const feedback = [...new Set([
    ...(answer.feedback.strengths ?? []), ...(answer.feedback.deductions ?? []), ...(answer.feedback.suggestions ?? []),
  ])];

  return (
    <article aria-labelledby={`${id}-student`} className="@container flex min-w-0 flex-col gap-3 p-4 sm:px-5">
      <header className="flex min-w-0 flex-col gap-3 @2xl:flex-row @2xl:items-start @2xl:justify-between @2xl:gap-4">
        <h2 id={`${id}-student`} className="min-w-0 break-words text-sm font-semibold @2xl:py-1.5">{answer.student_name}</h2>
        <form className="grid min-w-0 grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 @lg:grid-cols-[auto_minmax(0,1fr)_auto] @lg:items-start @2xl:w-3/4 @2xl:max-w-2xl" onSubmit={(event) => {
          event.preventDefault();
          if (!draft.saving && score.trim()) onSave(Number(score), comment);
        }}>
          <div className="flex min-w-0 flex-col gap-1 @lg:flex-row @lg:items-start @lg:gap-2">
            <Label htmlFor={`${id}-score`} className="@lg:shrink-0 @lg:leading-8">得分（满分 {totalScore}）</Label>
            <Input id={`${id}-score`} type="number" min={0} max={totalScore} step="0.01" required className="h-8 @lg:w-20"
              value={score} disabled={draft.saving} onChange={(event) => onEdit({ score: event.target.value })} />
          </div>
          <div className="flex min-w-0 flex-col gap-1 @lg:flex-row @lg:items-start @lg:gap-2">
            <Label htmlFor={`${id}-comment`} className="@lg:shrink-0 @lg:leading-8">教师评语</Label>
            <Textarea id={`${id}-comment`} value={comment} maxLength={2000} disabled={draft.saving}
              rows={1} className="min-h-8 min-w-0 resize-y py-1"
              onChange={(event) => onEdit({ comment: event.target.value })} />
          </div>
          <Button type="submit" size="sm" disabled={draft.saving} className="col-span-full justify-self-end @lg:col-span-1">
            {draft.saving ? "保存中…" : "保存评分"}
          </Button>
          {draft.error ? <p role="alert" className="col-span-full text-right text-sm text-destructive">{draft.error}</p> : null}
          {draft.saved ? <p role="status" className="col-span-full text-right text-sm text-muted-foreground">已保存</p> : null}
        </form>
      </header>
      <div className="flex min-w-0 flex-col items-center rounded-md bg-muted/40 p-3 text-center break-words [&>*]:max-w-full [&>div]:items-center [&>ul]:items-center">
        <h3 className="mb-2 text-sm font-medium">学生答案</h3>
        {typeof answer.answer_content.code === "string" ? (
          <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-md bg-muted p-2 text-left text-sm">{answer.answer_content.code}</pre>
        ) : null}
        <SubmittedAnswer answer={answer.answer_content} className="whitespace-pre-wrap text-sm" zoomableImages />
      </div>
      {answer.ai_status ? (
        <section aria-label="AI 评分" className="flex flex-col gap-2 rounded-md bg-muted/40 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-medium">
              {aiPending ? "AI 评分中…" : aiFailed ? "AI 评分待处理" : "AI 反馈"}
            </h3>
            {aiFinished && answer.feedback.ai_score != null ? (
              <span className="text-sm text-muted-foreground">AI 建议 {answer.feedback.ai_score} / {totalScore} 分</span>
            ) : null}
          </div>
          {aiFailed ? <p className="break-words text-sm text-muted-foreground">
            {answer.feedback.grading_failure_reason || "请重试或手动批改。"}
          </p> : null}
          {feedback.length && (!aiFailed || answer.feedback.dimensions?.length) ? (
            <ul className="list-disc break-words pl-5 text-sm text-muted-foreground">
              {feedback.map((line) => <li key={line}><LatexText>{line}</LatexText></li>)}
            </ul>
          ) : null}
        </section>
      ) : null}
    </article>
  );
}

function ClassroomQuestionAnswers({ examId, questionId }: { examId: string; questionId: string }) {
  const { result, query } = useOne<QuestionAnswers>({
    resource: "exams",
    id: `${examId}/classroom/questions/${questionId}/answers`,
    queryOptions: { refetchInterval: 3000 },
  });
  const [studentId, setStudentId] = useState<string>();
  const [drafts, setDrafts] = useState<Record<string, GradeDraft>>({});

  function updateDraft(id: string, change: GradeDraft) {
    setDrafts((drafts) => ({ ...drafts, [id]: { ...drafts[id], ...change } }));
  }

  async function saveGrade(id: string, score: number, comment: string) {
    updateDraft(id, { saving: true, saved: false, error: "" });
    try {
      await apiClient.patch(`/api/exams/${examId}/students/${id}/questions/${questionId}/score`, {
        score_awarded: score,
        feedback_comment: comment,
      });
      await query.refetch();
      updateDraft(id, { score: undefined, comment: undefined, saved: true });
    } catch (error) {
      const detail = axios.isAxiosError(error) ? error.response?.data?.detail : null;
      updateDraft(id, { error: typeof detail === "string" ? detail : "保存失败，请重试。" });
    } finally {
      updateDraft(id, { saving: false });
    }
  }

  if (!result) {
    return (
      <div className="flex items-center gap-2">
        <p role={query.isError ? "alert" : "status"} className="text-sm text-muted-foreground">
          {query.isError ? "无法加载学生提交。" : "正在加载学生提交…"}
        </p>
        {query.isError ? <Button size="sm" variant="ghost" onClick={() => void query.refetch()}>重试</Button> : null}
      </div>
    );
  }

  const { answers, total_score: totalScore } = result;
  const current = answers.find((answer) => answer.student_id === studentId) ?? answers[0];
  function renderAnswer(answer: SubmittedQuestionAnswer) {
    const id = answer.student_id;
    return (
      <GradeAnswer key={id} answer={answer} totalScore={totalScore} draft={drafts[id]}
        onEdit={(change) => updateDraft(id, { ...change, saved: false, error: "" })}
        onSave={(score, comment) => void saveGrade(id, score, comment)} />
    );
  }

  return (
    <Tabs defaultValue="all" className="flex min-w-0 flex-col gap-3 pb-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabsList aria-label="答案展示方式">
          <TabsTrigger value="all">全部答案</TabsTrigger>
          <TabsTrigger value="student">按学生查看</TabsTrigger>
        </TabsList>
        <p className="text-sm tabular-nums text-muted-foreground">已提交 {answers.length} 份 · 满分 {totalScore} 分</p>
      </div>
      <details className="rounded-lg bg-card px-4 py-2.5">
        <summary className="w-fit cursor-pointer text-sm text-muted-foreground hover:text-foreground">本题 AI 评分</summary>
        <div className="mt-3">
          <QuestionAIGradingForm examId={examId} questionId={questionId}
            initialPrompt={result.grading_prompt ?? result.default_grading_prompt}
            actionLabel={answers.length ? "按提示词评分本题" : "保存本题提示词"}
            disabled={answers.some(isAIGrading)} onQueued={() => void query.refetch()} />
        </div>
      </details>
      {query.isRefetchError ? <p role="status" className="text-sm text-muted-foreground">暂时无法刷新答案。</p> : null}
      <TabsContent value="all" className="mt-0">
        {answers.length ? (
          <div className="divide-y divide-border/70 rounded-lg bg-card">{answers.map(renderAnswer)}</div>
        ) : <p role="status" className="text-sm text-muted-foreground">暂无学生提交。</p>}
      </TabsContent>
      <TabsContent value="student" className="mt-0">
        {current ? (
          <div className="grid min-w-0 items-start gap-3 md:grid-cols-[14rem_minmax(0,1fr)] md:gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
            <nav aria-label="学生导航" className="min-w-0 rounded-lg bg-card p-2">
              <ul className="max-h-44 overflow-y-auto p-1 md:max-h-[55dvh]">
                {answers.map((answer) => {
                  const selected = answer.student_id === current.student_id;
                  const score = currentScore(answer);
                  const status = score === null ? (isAIGrading(answer) ? "AI 评分中" : "待评分") : `${score} 分`;
                  return (
                    <li key={answer.student_id}>
                      <Button type="button" variant="ghost" aria-current={selected ? "true" : undefined}
                        className={cn("h-auto min-h-9 w-full justify-between gap-2 px-2.5 py-2 text-left", selected && "bg-accent text-accent-foreground")}
                        onClick={() => setStudentId(answer.student_id)}>
                        <span className="min-w-0 whitespace-normal break-words">{answer.student_name}</span>
                        <span className={cn("shrink-0 text-xs font-normal tabular-nums", !selected && "text-muted-foreground")}>{status}</span>
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </nav>
            <div className="min-w-0 rounded-lg bg-card">{renderAnswer(current)}</div>
          </div>
        ) : <p role="status" className="text-sm text-muted-foreground">暂无学生提交。</p>}
      </TabsContent>
    </Tabs>
  );
}

export function ClassroomQuestionAnswersPage() {
  const { id: examId, questionId } = useParams<{ id: string; questionId: string }>();
  const navigate = useNavigate();
  const { state } = useLocation();
  const workspace = useCourseWorkspace();
  const { result } = useOne<{ exam: { questions: IExamQuestion[] } }>({
    resource: "exams",
    id: `${examId}/classroom`,
    queryOptions: { enabled: Boolean(examId) },
  });
  const question = result?.exam.questions.find((question) => question.question_id === questionId);

  function goBack() {
    if (state?.fromClassroom === true) navigate(-1);
    else navigate(`/exams/${examId}/classroom`, { replace: true });
  }

  return (
    <div className={cn("min-w-0", workspace && "max-h-[calc(100dvh-5.5rem)] overflow-y-auto sm:max-h-[calc(100dvh-6.5rem)]")}>
      <PageIntroHeader embedded
        className={cn("sticky top-0 z-20 mb-4 [&_p]:break-words", !workspace && "-mt-6 ml-[calc(50%-50vw)] w-screen")}
        title={question ? `第 ${question.order + 1} 题 · 学生答案` : "学生答案"}
        description={question?.question_title ?? undefined}
        backLabel="返回课堂逐题" onBack={goBack} />
      {examId && questionId ? (
        <ClassroomQuestionAnswers key={`${examId}:${questionId}`} examId={examId} questionId={questionId} />
      ) : null}
    </div>
  );
}
