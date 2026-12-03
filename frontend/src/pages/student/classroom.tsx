import { useState } from "react";
import axios from "axios";
import { useOne } from "@refinedev/core";
import { Link, useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { CodeBlock } from "@/components/ui/code-block";
import { LatexText } from "@/components/ui/latex-text";
import { apiClient } from "@/lib/api";
import { clearDraft, getDraft, setDraft } from "@/lib/exam-draft";
import { useExamPrincipal } from "@/hooks/use-exam-principal";
import { hasAnswerContent } from "@/hooks/use-exam-taking";
import type { IExamQuestionForStudent } from "@/types";
import { QuestionRenderer } from "./components/question-renderer";
import { SubmittedAnswer } from "./components/submitted-answer";

interface ClassroomState {
  title: string;
  open: boolean;
  question: IExamQuestionForStudent | null;
  published_count: number;
  submitted_count: number;
  ai_grading_pending: boolean;
  question_feedback: ClassroomFeedback[];
}

interface ClassroomFeedback {
  question_id: string;
  order: number;
  title: string;
  answer_content?: Record<string, unknown>;
  grading_state: "waiting" | "pending" | "failed" | "graded";
  score_awarded: number | null;
  total_score: number | null;
  teacher_comment: string | null;
  strengths: string[];
  deductions: string[];
  suggestions: string[];
}

function ClassroomSubmittedAnswer({ answer }: { answer: Record<string, unknown> }) {
  const code = typeof answer.code === "string" ? answer.code : "";
  const language = typeof answer.language === "string" ? answer.language : undefined;

  return (
    <div className="flex min-w-0 flex-col gap-1 text-sm">
      <p className="font-medium">我的答案</p>
      <SubmittedAnswer answer={answer} className="whitespace-pre-wrap break-words text-muted-foreground" zoomableImages>
        {code.trim() ? (
          <div className="overflow-x-auto rounded-md bg-muted/40 p-2">
            <CodeBlock code={code} language={language} />
          </div>
        ) : undefined}
      </SubmittedAnswer>
    </div>
  );
}

function QuestionFeedback({ items }: { items: ClassroomFeedback[] }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="classroom-feedback" className="flex flex-col gap-3">
      <h2 id="classroom-feedback" className="text-base font-semibold">已提交题目的反馈</h2>
      <ul className="divide-y divide-border/70 rounded-lg bg-card">
        {items.map((item) => (
          <li key={item.question_id} className="flex flex-col gap-2 p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="text-sm font-medium">第 {item.order + 1} 题 · {item.title}</h3>
              <p className="text-sm text-muted-foreground">
                {item.grading_state === "pending" ? "AI 评分中"
                  : item.grading_state === "failed" || item.grading_state === "waiting" ? "待教师评分"
                    : item.score_awarded === null ? "已评分" : `${item.score_awarded} / ${item.total_score} 分`}
              </p>
            </div>
            {item.answer_content ? <ClassroomSubmittedAnswer answer={item.answer_content} /> : null}
            {item.teacher_comment ? (
              <div className="flex flex-col gap-1 text-sm">
                <p className="font-medium">教师评语</p>
                <p className="whitespace-pre-wrap break-words text-muted-foreground">{item.teacher_comment}</p>
              </div>
            ) : null}
            {(item.strengths.length || item.deductions.length || item.suggestions.length) ? (
              <div className="flex flex-col gap-1 text-sm">
                <p className="font-medium">AI 反馈</p>
                <ul className="list-disc pl-5 text-muted-foreground">
                  {[...new Set([...item.strengths, ...item.deductions, ...item.suggestions])].map((line) => (
                    <li key={line}><LatexText>{line}</LatexText></li>
                  ))}
                </ul>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function ClassroomAnswer({ examId, question, onSubmitted }: {
  examId: string;
  question: IExamQuestionForStudent;
  onSubmitted: () => void;
}) {
  const principal = useExamPrincipal();
  const principalId = principal?.id ?? "";
  const questionId = question.question_id;
  const [answer, setAnswer] = useState<Record<string, unknown>>(() => {
    const saved = principalId ? getDraft(principalId, examId)?.answers[questionId] : undefined;
    return (saved as Record<string, unknown> | undefined) ?? {};
  });
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiClient.post(`/api/student/exams/${examId}/submit`, {
        classroom_question_id: questionId,
        answers: [{ question_id: questionId, answer_content: answer }],
      });
      if (principalId) clearDraft(principalId, examId);
      onSubmitted();
    } catch (error) {
      const detail = axios.isAxiosError(error) ? error.response?.data?.detail : null;
      setError(typeof detail === "string" ? detail : "提交失败，请重试。");
      setSubmitting(false);
    }
  }

  return (
    <section className="flex flex-col gap-4 rounded-lg bg-card p-4 sm:p-6" aria-label={`第 ${question.order + 1} 题`}>
      <h2 className="text-sm font-medium text-muted-foreground">第 {question.order + 1} 题 · {question.score} 分</h2>
      <QuestionRenderer question={question} answer={answer} classroomAttachments={{ onPendingChange: setUploading }} onChange={(value) => {
        setAnswer(value);
        if (principalId) setDraft(principalId, examId, { [questionId]: value });
      }} />
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <div className="flex justify-end">
        <Button onClick={() => void submit()} disabled={submitting || uploading || !hasAnswerContent(answer)}>
          {submitting ? "提交中…" : "提交本题"}
        </Button>
      </div>
    </section>
  );
}

export function ClassroomStudentPage() {
  const { id } = useParams<{ id: string }>();
  const { result, query } = useOne<ClassroomState>({
    resource: "student/exams",
    id: `${id}/classroom`,
    queryOptions: {
      enabled: Boolean(id),
      refetchInterval: (query) => {
        const state = query.state.data?.data;
        return state?.open || state?.ai_grading_pending
          || state?.question_feedback?.some((item) => item.grading_state === "waiting") ? 3000 : false;
      },
    },
  });
  const [lastSubmittedId, setLastSubmittedId] = useState<string | null>(null);
  const question = result?.question;
  const justSubmitted = question?.question_id === lastSubmittedId;
  const submittedCount = (result?.submitted_count ?? 0) + Number(justSubmitted);

  return (
    <main className="mx-auto w-full max-w-3xl space-y-4 py-4 sm:py-6">
      <Button asChild variant="ghost" size="sm"><Link to="/my-exams">返回我的考试</Link></Button>
      <header className="space-y-1">
        <h1 className="text-xl font-semibold">{result?.title ?? "课堂逐题"}</h1>
        {result ? <p className="text-sm text-muted-foreground">已提交 {submittedCount}/{result.published_count} 题</p> : null}
      </header>
      {!result ? (
        <p role={query.isError ? "alert" : "status"} className="text-sm text-muted-foreground">
          {query.isError ? "无法加载课堂活动。" : "正在加载课堂活动…"}
        </p>
      ) : !result.open ? (
        <section className="flex flex-col items-start gap-3 rounded-lg bg-card p-4 sm:p-6">
          <p role="status" className="text-sm">课堂活动已结束。</p>
          {submittedCount > 0 ? <Button asChild variant="outline"><Link to={`/my-exams/${id}/result`}>查看结果</Link></Button> : null}
        </section>
      ) : question && id && !justSubmitted ? (
        <ClassroomAnswer key={question.question_id} examId={id} question={question} onSubmitted={() => {
          setLastSubmittedId(question.question_id);
          void query.refetch();
        }} />
      ) : (
        <p role="status" className="rounded-lg bg-card p-4 text-sm sm:p-6">已提交，等待老师发布下一题。</p>
      )}
      <QuestionFeedback items={result?.question_feedback ?? []} />
    </main>
  );
}
