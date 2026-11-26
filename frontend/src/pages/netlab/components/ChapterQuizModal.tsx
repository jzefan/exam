import { useEffect, useId, useRef, useState } from "react";
import { CheckCircle2, X, XCircle } from "lucide-react";
import { fetchChapterQuiz, submitChapterQuiz } from "../api";
import type { ChapterQuizData, NetLabTier, QuizSubmitResult } from "../types";

export function ChapterQuizModal({
  chapterKey,
  tier,
  styleMode = "standard",
  open,
  onClose,
  onSubmitted,
}: {
  chapterKey: string;
  tier: NetLabTier;
  styleMode?: "standard" | "dark";
  open: boolean;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [quiz, setQuiz] = useState<ChapterQuizData | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<QuizSubmitResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
      setLoading(true);
      setResult(null);
      setAnswers({});
      fetchChapterQuiz(chapterKey, tier)
        .then(setQuiz)
        .finally(() => setLoading(false));
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, chapterKey, tier]);

  const handleSubmit = async () => {
    if (!quiz) return;
    setSubmitting(true);
    try {
      const res = await submitChapterQuiz(chapterKey, answers, tier);
      setResult(res);
      onSubmitted();
    } finally {
      setSubmitting(false);
    }
  };

  const passLine = tier === "advanced" ? 75 : 60;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.returnValue = "";
        }
        onClose();
      }}
      className={`netlab-dialog ${styleMode === "standard" ? "netlab-theme-standard" : ""} m-auto max-h-[88vh] w-full max-w-2xl overflow-hidden rounded-2xl border border-zinc-800 bg-[#121318] p-0 text-zinc-100 shadow-2xl open:flex open:flex-col`}
    >
      <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
        <div>
          <div className="text-xs font-mono text-amber-400">
            CHAPTER QUIZ · {quiz?.tier_label ?? ""}
          </div>
          <h1 id={titleId} className="text-lg font-semibold">
            {quiz?.chapter_title ?? "随堂检测"}
          </h1>
        </div>
        <button
          type="button"
          aria-label="关闭随堂检测弹窗"
          onClick={() => dialogRef.current?.close()}
          className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
          <X size={18} />
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-5">
        {loading ? (
          <div className="py-12 text-center text-sm text-zinc-400">正在加载当前等级随堂检测题...</div>
        ) : (
          quiz?.questions.map((q, qIdx) => {
            const qResult = result?.results.find((r) => r.id === q.id);
            return (
              <div key={q.id} className="space-y-3 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4">
                <div className="text-[0.9375rem] font-medium leading-7 text-zinc-100">
                  {qIdx + 1}. {q.prompt}
                </div>
                <div className="space-y-2">
                  {q.options.map((opt, idx) => {
                    const selected = answers[q.id] === idx;
                    const isCorrectOpt = qResult && qResult.correct_index === idx;
                    const isWrongSelected = qResult && selected && !qResult.is_correct;
                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={!!result}
                        onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: idx }))}
                        className={`flex w-full items-center justify-between rounded-lg border px-3.5 py-2.5 text-left text-sm leading-relaxed transition-colors ${
                          isCorrectOpt
                            ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-200"
                            : isWrongSelected
                              ? "border-rose-500/60 bg-rose-500/15 text-rose-200"
                              : selected
                                ? "border-amber-400/60 bg-amber-400/15 text-amber-200"
                                : "border-zinc-800 bg-zinc-950/60 text-zinc-300 hover:border-zinc-700"
                        }`}
                      >
                        <span>
                          {String.fromCharCode(65 + idx)}. {opt}
                        </span>
                        {isCorrectOpt ? <CheckCircle2 size={15} className="shrink-0 text-emerald-400" /> : null}
                        {isWrongSelected ? <XCircle size={15} className="shrink-0 text-rose-400" /> : null}
                      </button>
                    );
                  })}
                </div>
                {qResult ? (
                  <div className="rounded-lg bg-zinc-950/80 px-3.5 py-2.5 text-sm leading-relaxed text-zinc-300">
                    <span className="font-semibold text-amber-300">解析：</span>
                    {qResult.explanation}
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>

      <div className="flex items-center justify-between border-t border-zinc-800 px-5 py-3.5">
        {result ? (
          <div className="text-sm">
            得分：<span className="font-mono font-bold text-amber-300">{result.score}</span> 分（
            {result.correct_count}/{result.total_count} 题正确）·{" "}
            <span className={result.passed ? "text-emerald-400" : "text-rose-400"}>
              {result.passed ? "已通过" : `未达 ${passLine} 分及格线，可重试`}
            </span>
          </div>
        ) : (
          <div className="text-sm text-zinc-400">
            已作答 {Object.keys(answers).length} / {quiz?.questions.length ?? 0} 题（及格线 {passLine} 分）
          </div>
        )}
        <div className="flex items-center gap-2">
          {result ? (
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-amber-300"
            >
              返回实验台
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting || !quiz || Object.keys(answers).length < quiz.questions.length}
              onClick={handleSubmit}
              className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-zinc-950 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {submitting ? "判分中..." : "提交测验"}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
