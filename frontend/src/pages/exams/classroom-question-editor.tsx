import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { streamGenerateSingleQuestion } from "@/components/questions/question-replacement-utils";
import { getDefaultScore } from "@/lib/question-defaults";
import { QuestionEditFormContent, type QuestionEditSubmitValues } from "@/pages/questions/edit";
import type { IQuestion, QuestionDisplayType, QuestionType } from "@/types";
import { QuestionSelector } from "./components/QuestionSelector";
import { getErrorMessage } from "./components/exam-form-utils";

export type ClassroomQuestion =
  | { source: "bank"; question_id: string }
  | { source: "manual" | "ai"; question: QuestionEditSubmitValues };

const questionTypes: Record<QuestionDisplayType, string> = {
  single_choice: "单选题",
  multi_choice: "多选题",
  true_false: "判断题",
  fill_in: "填空题",
  short_answer: "简答题",
  essay: "论述题",
  code: "编程题",
};

const manualDraft: IQuestion = {
  id: "classroom-manual",
  type: "true_false",
  title: "",
  content: { text: "" },
  options: null,
  answer: { correct: true },
  analysis: null,
  difficulty: 3,
  score: getDefaultScore("true_false"),
  usage_count: 0,
  question_bank_id: null,
  question_bank_name: null,
  tags: [],
  knowledge_points: [],
  created_by: "",
  created_by_name: "",
  created_at: "",
  updated_at: "",
};

export function ClassroomQuestionEditor({
  heading, description, bankName, courseId, courseName, title, publishing, publishLabel, onPublish, onCancel,
}: {
  heading?: ReactNode;
  description?: ReactNode;
  bankName?: string;
  courseId?: string | null;
  courseName?: string;
  title: string;
  publishing: boolean;
  publishLabel: string;
  onPublish: (question: ClassroomQuestion) => void;
  onCancel: () => void;
}) {
  const [bankQuestionIds, setBankQuestionIds] = useState<string[]>([]);
  const [aiType, setAiType] = useState<QuestionDisplayType>("single_choice");
  const [aiPrompt, setAiPrompt] = useState("");
  const [generatedQuestion, setGeneratedQuestion] = useState<IQuestion | null>(null);
  const [generating, setGenerating] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function generateQuestion() {
    const controller = new AbortController();
    request.current = controller;
    setGenerating(true);
    setGenerationError(null);
    try {
      const question = await streamGenerateSingleQuestion({
        type: aiType,
        difficulty: 3,
        knowledgePointIds: courseId ? [courseId] : [],
        courseName,
        examTitle: title,
        prompt: aiPrompt.trim(),
        signal: controller.signal,
      });
      const type = question.type as QuestionType;
      const content = question.content as IQuestion["content"];
      const answer = (question.answer ?? {}) as IQuestion["answer"];
      setGeneratedQuestion({
        ...manualDraft,
        id: "classroom-ai",
        type,
        title: String(question.title ?? content?.text ?? ""),
        content: content ?? { text: String(question.title ?? "") },
        options: (question.options ?? null) as IQuestion["options"],
        answer,
        analysis: typeof question.analysis === "string" ? question.analysis : null,
        difficulty: Number(question.difficulty) || 3,
        score: getDefaultScore(type, Array.isArray(answer.correct)),
      });
    } catch (error) {
      if (!controller.signal.aborted) setGenerationError(getErrorMessage(error, "AI 出题失败，请重试。"));
    } finally {
      if (!controller.signal.aborted) setGenerating(false);
    }
  }

  const renderEditor = (question: IQuestion, source: "manual" | "ai") => (
    <QuestionEditFormContent
      key={question.id}
      question={question}
      banks={[]}
      allTags={[]}
      knowledgePoints={[]}
      showHeader={false}
      showQuestionBankAndTags={false}
      isNewQuestion={source === "manual"}
      variant="dialog"
      submitLabel={publishLabel}
      onSubmit={(values) => onPublish({ source, question: values })}
      onCancel={onCancel}
      isSubmitting={publishing}
    />
  );

  return (
    <Tabs defaultValue="manual" className="@container">
      <div className="flex flex-wrap items-center gap-2 @sm:grid @sm:grid-cols-[minmax(max-content,1fr)_auto_minmax(0,1fr)]">
        {heading}
        <TabsList aria-label="出题方式" className="mx-auto @sm:col-start-2">
          <TabsTrigger className="px-2 @sm:px-3" value="manual">手动出题</TabsTrigger>
          <TabsTrigger className="px-2 @sm:px-3" value="bank">题库选题</TabsTrigger>
          <TabsTrigger className="px-2 @sm:px-3" value="ai">AI 出题</TabsTrigger>
        </TabsList>
      </div>
      {description}
      <TabsContent value="manual" forceMount className="data-[state=inactive]:hidden">
        {renderEditor(manualDraft, "manual")}
      </TabsContent>
      <TabsContent value="bank" className="space-y-3">
        <QuestionSelector
          selectedIds={bankQuestionIds}
          onChange={(ids) => setBankQuestionIds(ids.slice(-1))}
          initialBankName={bankName}
          showSummary={false}
        />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCancel} disabled={publishing}>取消</Button>
          <Button type="button" disabled={publishing || !bankQuestionIds[0]}
            onClick={() => onPublish({ source: "bank", question_id: bankQuestionIds[0] })}>
            {publishing ? "发布中…" : publishLabel}
          </Button>
        </div>
      </TabsContent>
      <TabsContent value="ai" forceMount className="space-y-3 data-[state=inactive]:hidden">
        {generatedQuestion ? (
          <>
            <Button type="button" variant="ghost" disabled={publishing} onClick={() => setGeneratedQuestion(null)}>重新出题</Button>
            {renderEditor(generatedQuestion, "ai")}
          </>
        ) : (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="classroom-ai-type">题型</Label>
              <Select value={aiType} onValueChange={(value) => setAiType(value as QuestionDisplayType)}>
                <SelectTrigger id="classroom-ai-type" className="w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(questionTypes).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="classroom-ai-prompt">知识点或出题要求</Label>
              <Textarea id="classroom-ai-prompt" value={aiPrompt} maxLength={2000}
                onChange={(event) => setAiPrompt(event.target.value)} />
            </div>
            {generationError ? <p role="alert" className="text-sm text-destructive">{generationError}</p> : null}
            <Button type="button" disabled={generating || (!aiPrompt.trim() && !courseId)} onClick={() => void generateQuestion()}>
              {generating ? "出题中…" : "生成一道题"}
            </Button>
          </>
        )}
      </TabsContent>
    </Tabs>
  );
}
