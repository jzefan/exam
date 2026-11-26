import { useId, useState } from "react";
import axios from "axios";
import { useOne } from "@refinedev/core";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { LatexText } from "@/components/ui/latex-text";
import { apiClient } from "@/lib/api";
import { SubmittedAnswer } from "@/pages/student/components/submitted-answer";
import type { IExamQuestion, IExamResultQuestionFeedback } from "@/types";
import { QuestionAIGradingForm } from "./question-ai-grading-form";

interface SubmittedQuestionAnswer {
  student_id: string;
  student_name: string;
  answer_content: Record<string, unknown>;
  score_awarded: number;
  feedback: IExamResultQuestionFeedback & {
    manual_score?: object;
    grading_failure_reason?: string;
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

function isAIGrading(answer: SubmittedQuestionAnswer): boolean {
  return answer.ai_status === "pending" || answer.ai_status === "running";
}

function GradeAnswer({ answer, examId, questionId, totalScore, refresh }: {
  answer: SubmittedQuestionAnswer;
  examId: string;
  questionId: string;
  totalScore: number;
  refresh: () => Promise<unknown>;
}) {
  const id = useId();
  const [draftScore, setDraftScore] = useState<string | null>(null);
  const [draftComment, setDraftComment] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const aiPending = isAIGrading(answer);
  const aiFinished = answer.ai_status === "completed";
  const aiFailed = answer.ai_status === "failed" || answer.ai_status === "arbitration_required";
  const waitingForScore = !answer.feedback.manual_score && (
    answer.feedback.awaiting_manual_grade || (answer.ai_status && !aiFinished && !answer.feedback.dimensions?.length)
  );
  const score = draftScore ?? (waitingForScore ? "" : String(answer.score_awarded));
  const comment = draftComment ?? answer.feedback.teacher_comment ?? "";
  const feedback = [...new Set([
    ...(answer.feedback.strengths ?? []), ...(answer.feedback.deductions ?? []), ...(answer.feedback.suggestions ?? []),
  ])];

  async function saveGrade() {
    if (busy || !score.trim()) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      await apiClient.patch(`/api/exams/${examId}/students/${answer.student_id}/questions/${questionId}/score`, {
        score_awarded: Number(score),
        feedback_comment: comment,
      });
      await refresh();
      setDraftScore(null);
      setDraftComment(null);
      setSaved(true);
    } catch (error) {
      const detail = axios.isAxiosError(error) ? error.response?.data?.detail : null;
      setError(typeof detail === "string" ? detail : "保存失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="min-w-0 rounded-md border p-3">
        <h3 className="mb-2 text-sm font-medium">学生答案</h3>
        {typeof answer.answer_content.code === "string" ? (
          <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-md bg-muted p-2 text-sm">{answer.answer_content.code}</pre>
        ) : null}
        <SubmittedAnswer answer={answer.answer_content} className="whitespace-pre-wrap break-words text-sm" />
      </div>
      {answer.ai_status ? (
        <section aria-label="AI 评分" className="flex flex-col gap-2 rounded-md border p-3">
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
            <ul className="list-disc pl-5 text-sm text-muted-foreground">
              {feedback.map((line) => <li key={line}><LatexText>{line}</LatexText></li>)}
            </ul>
          ) : null}
        </section>
      ) : null}
      <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void saveGrade(); }}>
        <div className="flex w-36 flex-col gap-2">
          <Label htmlFor={`${id}-score`}>得分（满分 {totalScore}）</Label>
          <Input id={`${id}-score`} type="number" min={0} max={totalScore} step="0.01" required
            value={score} onChange={(event) => { setDraftScore(event.target.value); setSaved(false); }} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-comment`}>教师评语</Label>
          <Textarea id={`${id}-comment`} value={comment} maxLength={2000}
            onChange={(event) => { setDraftComment(event.target.value); setSaved(false); }} />
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          {saved ? <p role="status" className="text-sm text-muted-foreground">已保存</p> : null}
          <Button type="submit" disabled={busy}>保存评分</Button>
        </div>
      </form>
    </div>
  );
}

export function ClassroomGradingDialog({ examId, question, onClose }: {
  examId: string;
  question: IExamQuestion;
  onClose: () => void;
}) {
  const { result, query } = useOne<QuestionAnswers>({
    resource: "exams",
    id: `${examId}/classroom/questions/${question.question_id}/answers`,
    queryOptions: { refetchInterval: 3000 },
  });
  const [studentId, setStudentId] = useState<string>();
  const current = result?.answers.find((answer) => answer.student_id === studentId) ?? result?.answers[0];

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>批改第 {question.order + 1} 题</DialogTitle>
          <DialogDescription>{question.question_title}</DialogDescription>
        </DialogHeader>
        {result ? (
          <QuestionAIGradingForm examId={examId} questionId={question.question_id}
            initialPrompt={result.grading_prompt ?? result.default_grading_prompt}
            actionLabel={result.answers.length ? "按提示词评分本题" : "保存本题提示词"}
            disabled={result.answers.some(isAIGrading)} onQueued={() => void query.refetch()} />
        ) : null}
        {result && current ? (
          <div className="flex min-w-0 flex-col gap-4">
            <Select value={current.student_id} onValueChange={setStudentId}>
              <SelectTrigger aria-label="选择已提交的学生"><SelectValue /></SelectTrigger>
              <SelectContent>
                {result.answers.map((answer) => (
                  <SelectItem key={answer.student_id} value={answer.student_id}>{answer.student_name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <GradeAnswer key={current.student_id} answer={current} examId={examId}
              questionId={question.question_id} totalScore={result.total_score} refresh={query.refetch} />
          </div>
        ) : (
          <p role={query.isError ? "alert" : "status"} className="text-sm text-muted-foreground">
            {query.isError ? "无法加载学生提交。" : result ? "暂无学生提交。" : "正在加载学生提交…"}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
