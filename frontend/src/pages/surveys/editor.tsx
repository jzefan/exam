import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, ChevronLeft, ChevronRight, Eye, Plus, Sparkles, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageIntroHeader } from "@/components/ui/page-intro-header";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { getApiErrorMessage } from "@/lib/api-error";
import { createRandomId } from "@/lib/random-id";
import { cn } from "@/lib/utils";
import { kinds, surveysPath, writeSurvey, type Question, type Suggestion, type Survey } from "./api";
import { SurveyResponseForm } from "./response-form";

const MAX_QUESTIONS = 50;
const MAX_OPTIONS = 15;
const MAX_SUGGESTION_INSTRUCTION_LENGTH = 1000;
const isChoice = (kind: Question["kind"]) => kind === "single" || kind === "multiple";

function normalizeQuestion(question: Question): Question {
  return {
    ...question,
    prompt: question.prompt.trim(),
    options: question.options.map((option) => option.trim()).filter(Boolean),
  };
}

function validateQuestion({ prompt, kind, options }: Question) {
  if (!prompt) return "请输入题干";
  if (
    isChoice(kind) &&
    (options.length < 2 ||
      options.length > MAX_OPTIONS ||
      new Set(options).size !== options.length ||
      options.some((option) => option.length > 120))
  ) {
    return "请填写 2 至 15 个不同选项，每个选项最多 120 字";
  }
}

function QuestionEditor({
  question,
  index,
  change,
  remove,
}: {
  question: Question;
  index?: number;
  change: (question: Question) => void;
  remove?: () => void;
}) {
  function pasteOptions(event: ClipboardEvent<HTMLInputElement>, index: number) {
    const lines = event.clipboardData
      .getData("text")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length <= 1) return;
    event.preventDefault();
    const options = question.options.slice();
    options.splice(index, 1, ...lines);
    change({ ...question, options });
  }

  return (
    <>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 px-4 pb-4 pt-5 sm:px-6">
        {index !== undefined ? (
          <h2 className="text-base font-semibold">第 {index + 1} 题</h2>
        ) : (
          <span className="text-sm font-medium">题型</span>
        )}
        <div className="flex items-center gap-1.5">
          <Select
            value={question.kind}
            onValueChange={(kind: Question["kind"]) => {
              const options = isChoice(kind) ? (isChoice(question.kind) ? question.options : ["", ""]) : [];
              change({ ...question, kind, options });
            }}
          >
            <SelectTrigger
              className="h-8 w-24"
              aria-label={index === undefined ? "建议题型" : `第 ${index + 1} 题题型`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {Object.entries(kinds).map(([key, name]) => (
                  <SelectItem key={key} value={key}>
                    {name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          {index !== undefined && remove && (
            <Button
              size="icon"
              type="button"
              variant="ghost"
              aria-label={`删除第 ${index + 1} 题`}
              onClick={remove}
            >
              <Trash2 />
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="grid gap-5 px-4 pb-5 sm:px-6 sm:pb-6">
        <div className="grid gap-2">
          <Label htmlFor={`prompt-${question.id}`}>题干</Label>
          <Textarea
            id={`prompt-${question.id}`}
            value={question.prompt}
            placeholder="输入要问的问题"
            className="min-h-20 bg-background text-base shadow-none sm:text-sm"
            rows={2}
            maxLength={500}
            onChange={(event) => change({ ...question, prompt: event.target.value })}
          />
        </div>
        {isChoice(question.kind) && (
          <div role="group" aria-label="选项" className="grid gap-2">
            <span className="text-sm font-medium">选项</span>
            {question.options.map((option, optionIndex) => (
              <div className="flex items-center gap-2" key={optionIndex}>
                <span aria-hidden="true" className="w-5 shrink-0 text-center text-sm text-muted-foreground">
                  {String.fromCharCode(65 + optionIndex)}
                </span>
                <Input
                  aria-label={`选项 ${optionIndex + 1}`}
                  value={option}
                  maxLength={120}
                  placeholder={`填写选项 ${optionIndex + 1}`}
                  className="bg-background shadow-none"
                  onPaste={(event) => pasteOptions(event, optionIndex)}
                  onChange={(event) =>
                    change({
                      ...question,
                      options: question.options.map((item, i) => (i === optionIndex ? event.target.value : item)),
                    })
                  }
                />
                <Button
                  size="icon"
                  type="button"
                  variant="ghost"
                  className="shrink-0 text-muted-foreground"
                  aria-label={`删除选项 ${optionIndex + 1}`}
                  disabled={question.options.length <= 2}
                  onClick={() =>
                    change({ ...question, options: question.options.filter((_, i) => i !== optionIndex) })
                  }
                >
                  <X />
                </Button>
              </div>
            ))}
            <Button
              size="sm"
              type="button"
              variant="ghost"
              className="w-fit"
              disabled={question.options.length >= MAX_OPTIONS}
              onClick={() => change({ ...question, options: [...question.options, ""] })}
            >
              <Plus /> 添加选项
            </Button>
          </div>
        )}
        {question.kind === "rating" && <p className="text-sm text-muted-foreground">评分范围为 1 至 5 分</p>}
        <div className="flex w-fit items-center gap-2.5">
          <Switch
            id={`required-${question.id}`}
            checked={question.required}
            onCheckedChange={(required) => change({ ...question, required })}
          />
          <Label htmlFor={`required-${question.id}`}>必答</Label>
        </div>
      </CardContent>
    </>
  );
}

function SuggestionEditor({
  suggestion,
  disabled,
  onAdopt,
}: {
  suggestion: Suggestion;
  disabled: boolean;
  onAdopt: (question: Omit<Question, "id">) => void;
}) {
  const [draft, setDraft] = useState<Question>();
  const [error, setError] = useState("");

  function changeOpen(open: boolean) {
    const { kind, prompt, options, required } = suggestion;
    setDraft(open ? { id: createRandomId(), kind, prompt, options, required } : undefined);
    setError("");
  }

  function adopt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || disabled) return;
    const question = normalizeQuestion(draft);
    const problem = validateQuestion(question);
    if (problem) {
      setError(problem);
      return;
    }
    onAdopt(question);
  }

  return (
    <Dialog open={!!draft} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="outline" disabled={disabled}>
          编辑建议
        </Button>
      </DialogTrigger>
      {draft && (
        <DialogContent
          aria-describedby={undefined}
          className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-xl p-0"
        >
          <form onSubmit={adopt}>
            <div className="border-b border-border px-4 py-4 pr-10 sm:px-6">
              <DialogTitle className="text-base">编辑 AI 建议</DialogTitle>
            </div>
            <QuestionEditor
              question={draft}
              change={(question) => {
                setDraft(question);
                setError("");
              }}
            />
            {error && (
              <p role="alert" className="px-4 pb-3 text-sm text-destructive sm:px-6">
                {error}
              </p>
            )}
            <DialogFooter className="flex-row justify-end gap-2 border-t border-border px-4 py-3 sm:px-6">
              <DialogClose asChild>
                <Button type="button" variant="outline" size="sm">
                  取消
                </Button>
              </DialogClose>
              <Button type="submit" size="sm" disabled={disabled}>
                采用修改后的题目
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      )}
    </Dialog>
  );
}

function QuestionNavigation({
  questions,
  activeIndex,
  onSelect,
}: {
  questions: Question[];
  activeIndex: number;
  onSelect: (index: number) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const current = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const container = list.current;
    const button = current.current;
    if (!container || !button) return;
    if (button.offsetTop < container.scrollTop) {
      container.scrollTop = button.offsetTop;
    } else if (button.offsetTop + button.offsetHeight > container.scrollTop + container.clientHeight) {
      container.scrollTop = button.offsetTop + button.offsetHeight - container.clientHeight;
    }
  }, [activeIndex, questions.length]);

  return (
    <nav aria-label="题目导航" className="grid gap-3 rounded-lg bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">题目导航</h2>
        <span className="text-xs tabular-nums text-muted-foreground">共 {questions.length} 题</span>
      </div>
      {questions.length > 0 && (
        <div ref={list} className="relative flex max-h-24 flex-wrap gap-2 overflow-y-auto p-1 md:max-h-[42vh]">
          {questions.map((question, index) => {
            const active = index === activeIndex;
            const hasPrompt = !!question.prompt.trim();
            return (
              <Button
                key={question.id}
                ref={active ? current : undefined}
                size="icon"
                type="button"
                aria-label={`第 ${index + 1} 题${hasPrompt ? "" : "（题干未填写）"}`}
                aria-current={active ? "step" : undefined}
                title={question.prompt.trim() || "题干未填写"}
                variant={active ? "default" : hasPrompt ? "secondary" : "outline"}
                className={cn(
                  "size-9 shrink-0 shadow-none tabular-nums",
                  !active && !hasPrompt && "border-dashed"
                )}
                onClick={() => onSelect(index)}
              >
                {index + 1}
              </Button>
            );
          })}
        </div>
      )}
    </nav>
  );
}

export function SurveyEditor({ survey, onSave }: { survey?: Survey; onSave: (survey: Survey) => void }) {
  const navigate = useNavigate();
  const [title, setTitle] = useState(survey?.title ?? "");
  const [goal, setGoal] = useState(survey?.goal ?? "");
  const [openingText, setOpeningText] = useState(survey?.opening_text ?? "");
  const [questions, setQuestions] = useState<Question[]>(survey?.questions ?? []);
  const [step, setStep] = useState({ index: 0, direction: "forward" });
  const [suggestion, setSuggestion] = useState<Suggestion>();
  const [instruction, setInstruction] = useState<string>();
  const [skipped, setSkipped] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const revealOnChange = useRef(false);
  const replaceTrigger = useRef<HTMLButtonElement>(null);
  const openingInstruction = useRef(false);

  const activeQuestion = questions[step.index];
  const full = questions.length >= MAX_QUESTIONS;
  const canSuggest = !!goal.trim() && !full && !busy;

  useEffect(() => {
    if (revealOnChange.current) {
      panel.current?.scrollIntoView?.({ block: "nearest" });
      revealOnChange.current = false;
    }
  }, [activeQuestion?.id]);

  function selectQuestion(index: number) {
    if (index === step.index) return;
    revealOnChange.current = true;
    setStep({ index, direction: index < step.index ? "backward" : "forward" });
  }

  function addQuestion(contents: Omit<Question, "id">) {
    if (full) return;
    setError("");
    setFeedback("");
    revealOnChange.current = questions.length > 0;
    setStep({ index: questions.length, direction: "forward" });
    setQuestions((items) => [...items, { id: createRandomId(), ...contents }]);
  }

  function adoptSuggestion({ kind, prompt, options, required }: Omit<Question, "id">) {
    addQuestion({ kind, prompt, options, required });
    setSuggestion(undefined);
  }

  function removeQuestion() {
    const next = questions.filter((item) => item.id !== activeQuestion?.id);
    const index = Math.max(0, Math.min(step.index, next.length - 1));
    setQuestions(next);
    setStep({ index, direction: index < step.index ? "backward" : "forward" });
    setError("");
    setFeedback("");
  }

  async function suggest(replacementInstruction?: string) {
    if (!canSuggest) return;
    setBusy("suggest");
    setError("");
    setFeedback("");
    const history = (suggestion ? [...skipped, suggestion.prompt] : skipped).slice(-8);
    try {
      const next = await writeSurvey<Suggestion>(`${surveysPath}/suggest`, {
        goal,
        existing: questions.map((question) => question.prompt.trim()).filter(Boolean),
        skipped: history,
        ...(replacementInstruction && { instruction: replacementInstruction }),
      });
      setSkipped(history);
      setSuggestion(next);
      setInstruction(undefined);
    } catch (reason) {
      setError(getApiErrorMessage(reason));
    } finally {
      setBusy("");
    }
  }

  async function save(publish: boolean) {
    setError("");
    setFeedback("");
    if (!title.trim()) {
      setError("请输入问卷标题");
      document.getElementById("survey-title")?.focus();
      return;
    }
    if (publish && !questions.length) {
      setError("请至少添加一道题目后再发布");
      return;
    }
    const normalized = questions.map(normalizeQuestion);
    for (const [index, question] of normalized.entries()) {
      const problem = validateQuestion(question);
      if (problem) {
        selectQuestion(index);
        setError(`第 ${index + 1} 题 · ${problem}`);
        return;
      }
    }
    setBusy(publish ? "publish" : "save");
    try {
      const saved = await writeSurvey<Survey>(
        survey ? `${surveysPath}/${survey.id}` : surveysPath,
        {
          title,
          goal,
          opening_text: openingText.trim(),
          questions: normalized,
          publish,
          revision: survey?.revision,
        },
        survey ? "PUT" : "POST"
      );
      setFeedback("草稿已保存");
      onSave(saved);
    } catch (reason) {
      setError(getApiErrorMessage(reason));
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      <PageIntroHeader
        embedded
        className="sticky top-0 z-20 -mt-6 ml-[calc(50%-50vw)] w-screen"
        title={survey ? "编辑问卷" : "新建问卷"}
        onBack={() => navigate("/surveys")}
        backLabel="返回我的问卷"
        actions={
          <Dialog>
            <DialogTrigger asChild>
              <Button size="sm" variant="outline" disabled={!!busy}>
                <Eye /> 预览问卷
              </Button>
            </DialogTrigger>
            <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-xl p-0">
              <div className="grid gap-1 border-b border-border px-4 py-4 pr-10 sm:px-6">
                <DialogTitle>问卷预览</DialogTitle>
                <DialogDescription>试填答案仅保留在预览中。</DialogDescription>
              </div>
              <div className="min-w-0 px-4 pb-5 sm:px-6 sm:pb-6">
                <SurveyResponseForm
                  survey={{ title, opening_text: openingText.trim(), questions: questions.map(normalizeQuestion) }}
                />
              </div>
            </DialogContent>
          </Dialog>
        }
      />
      <fieldset disabled={!!busy} className="mx-auto mt-5 grid min-w-0 max-w-5xl gap-4 pb-4 sm:gap-5">
        <div className="grid gap-4 rounded-lg bg-card p-4 sm:grid-cols-2 sm:px-6">
          <div className="grid content-start gap-2">
            <Label htmlFor="survey-title">问卷标题</Label>
            <Input
              id="survey-title"
              value={title}
              maxLength={180}
              placeholder="例如：期中课程反馈"
              className="shadow-none"
              onChange={(event) => {
                setTitle(event.target.value);
                setError("");
                setFeedback("");
              }}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="survey-goal">
              问卷目标 <span className="font-normal text-muted-foreground">（选填）</span>
            </Label>
            <Textarea
              id="survey-goal"
              aria-describedby="survey-goal-hint"
              value={goal}
              maxLength={2000}
              rows={2}
              placeholder="想通过这份问卷了解什么？"
              className="shadow-none"
              onChange={(event) => {
                setGoal(event.target.value);
                setSuggestion(undefined);
                setSkipped([]);
                setError("");
                setFeedback("");
              }}
            />
            <p id="survey-goal-hint" className="text-xs text-muted-foreground">
              如需 AI 推荐题目，请填写目标，让建议更贴合你想了解的内容。
            </p>
          </div>
          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="survey-opening">
              开场白 <span className="font-normal text-muted-foreground">（选填）</span>
            </Label>
            <Textarea
              id="survey-opening"
              value={openingText}
              maxLength={3000}
              rows={3}
              placeholder="写给填写者的欢迎语或填写说明"
              className="shadow-none"
              onChange={(event) => {
                setOpeningText(event.target.value);
                setError("");
                setFeedback("");
              }}
            />
          </div>
        </div>

        <div className="grid min-w-0 items-start gap-4 md:grid-cols-[minmax(0,1fr)_minmax(12rem,16rem)] md:gap-5">
          <div className="min-w-0 md:sticky md:top-16 md:col-start-2 md:row-start-1">
            <QuestionNavigation questions={questions} activeIndex={step.index} onSelect={selectQuestion} />
          </div>
          <div className="grid min-w-0 gap-3 md:col-start-1 md:row-start-1">
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={full}
                onClick={() => addQuestion({ kind: "text", prompt: "", required: true, options: [] })}
              >
                <Plus /> 手动添加题目
              </Button>
              {suggestion ? (
                <Dialog
                  open={instruction !== undefined}
                  onOpenChange={(open) => {
                    if (!open && busy !== "suggest") {
                      setInstruction(undefined);
                      setError("");
                    }
                  }}
                >
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                      <Button ref={replaceTrigger} size="sm" variant="outline" disabled={!canSuggest}>
                        <Sparkles />
                        {busy === "suggest" ? "正在生成建议…" : "换一题试试"}
                        <ChevronDown />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="start"
                      onCloseAutoFocus={(event) => {
                        if (openingInstruction.current) {
                          event.preventDefault();
                          openingInstruction.current = false;
                        }
                      }}
                    >
                      <DropdownMenuGroup>
                        <DropdownMenuItem onSelect={() => void suggest()}>换一题</DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() => {
                            openingInstruction.current = true;
                            setError("");
                            setInstruction("");
                          }}
                        >
                          输入提示词换一题
                        </DropdownMenuItem>
                      </DropdownMenuGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <DialogContent
                    aria-describedby={undefined}
                    className="w-[calc(100%-2rem)] rounded-xl"
                    onCloseAutoFocus={(event) => {
                      event.preventDefault();
                      replaceTrigger.current?.focus();
                    }}
                  >
                    <DialogTitle>输入提示词换一题</DialogTitle>
                    <form
                      className="grid gap-4"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const trimmedInstruction = instruction?.trim();
                        if (trimmedInstruction) void suggest(trimmedInstruction);
                      }}
                    >
                      <div className="grid gap-2">
                        <Label htmlFor="replacement-instruction">提示词</Label>
                        <Textarea
                          id="replacement-instruction"
                          value={instruction ?? ""}
                          onChange={(event) => {
                            setInstruction(event.target.value);
                            setError("");
                          }}
                          maxLength={MAX_SUGGESTION_INSTRUCTION_LENGTH}
                          rows={3}
                          placeholder="例如：改成多选题，询问学生遇到的困难"
                          disabled={busy === "suggest"}
                        />
                      </div>
                      {error && (
                        <p role="alert" className="text-sm text-destructive">
                          {error}
                        </p>
                      )}
                      <DialogFooter>
                        <DialogClose asChild>
                          <Button type="button" variant="outline" size="sm" disabled={busy === "suggest"}>
                            取消
                          </Button>
                        </DialogClose>
                        <Button type="submit" size="sm" disabled={!canSuggest || !instruction?.trim()}>
                          {busy === "suggest" ? "正在生成建议…" : "生成新题"}
                        </Button>
                      </DialogFooter>
                    </form>
                  </DialogContent>
                </Dialog>
              ) : (
                <Button size="sm" variant="outline" disabled={!canSuggest} onClick={() => void suggest()}>
                  <Sparkles />
                  {busy === "suggest" ? "正在生成建议…" : "AI 建议下一题"}
                </Button>
              )}
            </div>
            {suggestion && (
              <div className="grid gap-3 rounded-lg bg-primary/5 p-4">
                <h2 className="text-sm font-medium text-primary">AI 建议 · {kinds[suggestion.kind]}</h2>
                <p className="break-words text-sm font-medium">{suggestion.prompt}</p>
                {!!suggestion.options.length && (
                  <ul className="list-disc pl-5 text-sm">
                    {suggestion.options.map((option) => (
                      <li key={option} className="break-words">
                        {option}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="break-words text-sm text-muted-foreground">{suggestion.rationale}</p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={full} onClick={() => adoptSuggestion(suggestion)}>
                    采用此题
                  </Button>
                  <SuggestionEditor suggestion={suggestion} disabled={full || !!busy} onAdopt={adoptSuggestion} />
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSkipped([...skipped, suggestion.prompt].slice(-8));
                      setSuggestion(undefined);
                    }}
                  >
                    忽略建议
                  </Button>
                </div>
              </div>
            )}
            {activeQuestion ? (
              <Card ref={panel} className="min-w-0 scroll-mt-16 overflow-hidden border-0 shadow-none">
                <div
                  key={activeQuestion.id}
                  className="survey-question-transition"
                  data-direction={step.direction}
                >
                  <QuestionEditor
                    question={activeQuestion}
                    index={step.index}
                    change={(next) => {
                      setQuestions((items) => items.map((item) => (item.id === next.id ? next : item)));
                      setError("");
                      setFeedback("");
                    }}
                    remove={removeQuestion}
                  />
                </div>
                {questions.length > 1 && (
                  <div className="flex justify-between gap-2 border-t border-border px-3 py-2.5 sm:px-5">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={step.index === 0}
                      onClick={() => selectQuestion(step.index - 1)}
                    >
                      <ChevronLeft /> 上一题
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={step.index === questions.length - 1}
                      onClick={() => selectQuestion(step.index + 1)}
                    >
                      下一题 <ChevronRight />
                    </Button>
                  </div>
                )}
              </Card>
            ) : (
              <div className="rounded-lg bg-card px-4 py-8 text-center text-sm text-muted-foreground">
                添加题目后即可编辑
              </div>
            )}
            {error && instruction === undefined && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <Button onClick={() => void save(true)}>{busy === "publish" ? "正在发布…" : "发布问卷"}</Button>
              <Button variant="outline" onClick={() => void save(false)}>
                {busy === "save" ? "正在保存…" : "保存草稿"}
              </Button>
              {feedback && (
                <span role="status" className="text-sm text-muted-foreground">
                  {feedback}
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">发布后题目将锁定，可通过链接匿名填写。</p>
          </div>
        </div>
      </fieldset>
    </>
  );
}
