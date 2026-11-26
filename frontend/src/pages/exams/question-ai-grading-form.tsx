import { useId, useState } from "react";
import axios from "axios";
import { Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api";

export function QuestionAIGradingForm({ examId, questionId, initialPrompt = "", actionLabel, disabled, onQueued }: {
  examId: string;
  questionId: string;
  initialPrompt?: string;
  actionLabel: string;
  disabled?: boolean;
  onQueued?: (count: number) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function grade() {
    setWorking(true);
    setError("");
    setNotice("");
    try {
      const { data } = await apiClient.post<{ queued: number }>(`/api/exams/${examId}/questions/${questionId}/ai-grade`, {
        prompt: (draft ?? initialPrompt).trim(),
      });
      setNotice(data.queued ? `已安排 ${data.queued} 份答案进行 AI 评分。` : "已保存本题评分提示词。");
      onQueued?.(data.queued);
    } catch (error) {
      const detail = axios.isAxiosError(error) ? error.response?.data?.detail : null;
      setError(typeof detail === "string" ? detail : "无法开始 AI 评分，请重试。");
    } finally {
      setWorking(false);
    }
  }

  return (
    <form className="flex flex-col gap-2" onSubmit={(event) => { event.preventDefault(); void grade(); }}>
      <Label htmlFor={id}>本题评分提示词</Label>
      <Textarea id={id} maxLength={4000} value={draft ?? initialPrompt}
        placeholder="例如：步骤正确但结果算错时，保留过程分"
        onChange={(event) => { setDraft(event.target.value); setNotice(""); }} />
      <div className="flex flex-wrap items-center justify-end gap-2">
        {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
        {notice ? <p className="text-sm text-muted-foreground" role="status">{notice}</p> : null}
        <Button type="submit" size="sm" variant="outline" disabled={working || disabled}>
          <Sparkles data-icon="inline-start" />{working ? "正在提交…" : actionLabel}
        </Button>
      </div>
    </form>
  );
}
