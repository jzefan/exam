import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { getApiErrorMessage } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import { kinds, ratingValues, type Answers, type PublicSurvey, type Question } from "./api";

function hasAnswer(value: Answers[string] | undefined) {
  return typeof value === "string" ? !!value.trim() : !!value?.length;
}

function AnswerInput({
  question,
  labelledBy,
  value,
  onChange,
}: {
  question: Question;
  labelledBy: string;
  value?: Answers[string];
  onChange: (value: Answers[string]) => void;
}) {
  const name = useId();
  if (question.kind === "text") {
    return (
      <Textarea
        aria-labelledby={labelledBy}
        aria-required={question.required}
        maxLength={3000}
        rows={4}
        placeholder="请输入你的回答"
        className="min-h-28 bg-background shadow-none"
        value={typeof value === "string" ? value : ""}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }

  const multiple = question.kind === "multiple";
  const rating = question.kind === "rating";
  const selections = Array.isArray(value) ? value : [];
  const options = rating ? ratingValues : question.options;

  return (
    <div className="grid gap-2">
      {options.length === 0 && <p className="text-sm text-muted-foreground">暂无可选项</p>}
      <div className={rating ? "grid grid-cols-5 gap-2" : "grid gap-2"}>
        {options.map((option, index) => {
          const checked = multiple ? selections.includes(option) : value === option;
          return (
            <label
              key={index}
              className={cn(
                "relative flex min-h-11 min-w-0 cursor-pointer items-center gap-3 rounded-md px-3 py-2.5 text-sm motion-safe:transition-colors",
                "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring",
                checked ? "bg-accent font-medium text-accent-foreground" : "bg-muted/50 hover:bg-muted",
                rating && "justify-center px-0 tabular-nums"
              )}
            >
              <input
                className={rating ? "sr-only" : "size-4 shrink-0 accent-primary"}
                type={multiple ? "checkbox" : "radio"}
                name={name}
                checked={checked}
                onChange={(event) => {
                  if (!multiple) {
                    onChange(option);
                  } else {
                    onChange(
                      event.target.checked ? [...selections, option] : selections.filter((item) => item !== option)
                    );
                  }
                }}
              />
              <span className="min-w-0 break-words">{option}</span>
            </label>
          );
        })}
      </div>
      {!question.required && !multiple && value && (
        <Button className="w-fit" variant="ghost" size="sm" type="button" onClick={() => onChange("")}>
          清除选择
        </Button>
      )}
    </div>
  );
}

export function SurveyResponseForm({
  survey,
  onSubmit,
}: {
  survey: PublicSurvey;
  onSubmit?: (answers: Answers) => Promise<void>;
}) {
  const [step, setStep] = useState({ index: 0, direction: "forward" });
  const [answers, setAnswers] = useState<Answers>({});
  const [missingId, setMissingId] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const questionFields = useRef<HTMLFieldSetElement>(null);
  const focusOnStep = useRef(false);
  const labelId = useId();
  const preview = !onSubmit;
  const { index } = step;
  const question = survey.questions[index];

  useEffect(() => {
    if (done) return;
    if (missingId === question?.id) {
      questionFields.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea")?.focus();
    } else if (focusOnStep.current) {
      heading.current?.focus();
    }
    focusOnStep.current = false;
  }, [done, index, missingId, question?.id]);

  function navigate(next: number) {
    focusOnStep.current = true;
    setStep({ index: next, direction: next < index ? "backward" : "forward" });
    setMissingId("");
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (index < survey.questions.length - 1) {
      navigate(index + 1);
      return;
    }
    if (!onSubmit) {
      setDone(true);
      return;
    }
    const missing = survey.questions.findIndex((item) => item.required && !hasAnswer(answers[item.id]));
    if (missing !== -1) {
      const missingQuestion = survey.questions[missing];
      if (missing !== index) navigate(missing);
      setMissingId(missingQuestion.id);
      if (missing === index && missingId === missingQuestion.id) {
        questionFields.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea")?.focus();
      }
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onSubmit(answers);
      setDone(true);
    } catch (reason) {
      setError(getApiErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <Card className="border-0 shadow-none">
        <CardContent className="grid justify-items-center gap-3 py-8 text-center" role="status">
          <CheckCircle2 aria-hidden="true" className="size-7 text-primary" />
          <h2 className="font-semibold">{preview ? "预览完成" : "答卷已提交"}</h2>
          {preview ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setAnswers({});
                setStep({ index: 0, direction: "forward" });
                setDone(false);
                focusOnStep.current = true;
              }}
            >
              重新预览
            </Button>
          ) : (
            <p className="text-sm text-muted-foreground">感谢你的反馈。</p>
          )}
        </CardContent>
      </Card>
    );
  }

  const surveyTitle = survey.title.trim() || "未命名问卷";
  return (
    <div className="grid min-w-0 gap-4">
      <header className="grid gap-1">
        {preview ? (
          <h3 className="break-words text-xl font-semibold">{surveyTitle}</h3>
        ) : (
          <h1 className="break-words text-2xl font-semibold tracking-tight">{surveyTitle}</h1>
        )}
        <p className="text-sm text-muted-foreground">
          {preview ? `共 ${survey.questions.length} 题` : "匿名填写"}
        </p>
      </header>
      {index === 0 && survey.opening_text && (
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
          {survey.opening_text}
        </p>
      )}
      {question ? (
        <form onSubmit={submit} className="grid min-w-0 gap-4">
          <Card className="min-w-0 overflow-hidden border-0 shadow-none">
            <div
              role="progressbar"
              aria-label="答题进度"
              aria-valuemin={0}
              aria-valuemax={survey.questions.length}
              aria-valuenow={index + 1}
              className="h-1 bg-muted"
            >
              <div
                className="h-full origin-left bg-primary motion-safe:transition-transform motion-safe:duration-200"
                style={{ transform: `scaleX(${(index + 1) / survey.questions.length})` }}
              />
            </div>
            <div key={question.id} className="survey-question-transition" data-direction={step.direction}>
              <CardHeader className="gap-2.5 px-4 py-4 sm:px-6 sm:py-5">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
                  <span className="font-medium tabular-nums text-primary">
                    第 {index + 1} / {survey.questions.length} 题
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{kinds[question.kind]}</span>
                  <span aria-hidden="true">·</span>
                  <span>{question.required ? "必答" : "选答"}</span>
                </div>
                <h2
                  id={labelId}
                  ref={heading}
                  tabIndex={-1}
                  className="whitespace-pre-wrap break-words text-lg font-semibold leading-snug outline-none sm:text-xl"
                >
                  {question.prompt.trim() || "未填写题干"}
                </h2>
              </CardHeader>
              <CardContent className="px-4 pb-5 sm:px-6 sm:pb-6">
                <fieldset
                  ref={questionFields}
                  disabled={busy}
                  aria-labelledby={labelId}
                  className="grid min-w-0 gap-3"
                >
                  <AnswerInput
                    question={question}
                    labelledBy={labelId}
                    value={answers[question.id]}
                    onChange={(value) => {
                      setAnswers((previous) => ({ ...previous, [question.id]: value }));
                      setMissingId("");
                      setError("");
                    }}
                  />
                  {missingId === question.id && (
                    <p role="alert" className="text-sm text-destructive">
                      请回答第 {index + 1} 题
                    </p>
                  )}
                </fieldset>
              </CardContent>
            </div>
          </Card>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy || index === 0}
              onClick={() => navigate(index - 1)}
            >
              <ArrowLeft /> 上一题
            </Button>
            {index < survey.questions.length - 1 ? (
              <Button type="submit">
                下一题 <ArrowRight />
              </Button>
            ) : (
              <Button type="submit" disabled={busy}>
                {preview ? "完成预览" : busy ? "正在提交…" : "提交答卷"}
              </Button>
            )}
          </div>
        </form>
      ) : (
        <p className="rounded-lg bg-card px-4 py-6 text-sm text-muted-foreground">暂无题目</p>
      )}
    </div>
  );
}
