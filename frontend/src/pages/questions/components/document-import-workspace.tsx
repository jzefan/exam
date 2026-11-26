import { useId, useRef, useState, type ComponentProps } from "react";
import { LoaderCircle, Upload, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PAPER_IMPORT_MAX_FILE_SIZE_BYTES } from "@/pages/papers/recognize";

import { buildStandardImportTemplate } from "../import-utils";
import { ImportReviewWorkspace } from "./import-review-workspace";

export type ImportFiles = { file: File; answerFile: File | null };

type DocumentImportWorkspaceProps = ComponentProps<typeof ImportReviewWorkspace> & {
  destination: "paper" | "questions";
  loading: boolean;
  onError: (message: string | null) => void;
  onSubmit: (files: ImportFiles) => Promise<void>;
};

function downloadMarkdownTemplate() {
  const blob = new Blob([buildStandardImportTemplate()], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "question-import-template.md";
  link.click();
  URL.revokeObjectURL(url);
}

function DocumentImportUpload({
  destination, loading, onError, onSubmit,
}: Pick<DocumentImportWorkspaceProps, "destination" | "loading" | "onError" | "onSubmit">) {
  const inputId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const answerInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [answerFile, setAnswerFile] = useState<File | null>(null);
  const allowZip = destination === "questions";
  const inlineAnswers = /\.(json|zip)$/i.test(file?.name ?? "");

  const clearAnswer = () => {
    if (answerInput.current) answerInput.current.value = "";
    setAnswerFile(null);
    onError(null);
  };

  const selectFile = (next: File | null) => {
    setFile(next);
    onError(null);
    if (next && /\.(json|zip)$/i.test(next.name)) clearAnswer();
  };

  return (
    <div className="flex min-h-0 flex-1 overflow-y-auto p-4 sm:p-8">
      <form
        className="m-auto w-full max-w-xl rounded-2xl border border-border bg-card p-6 sm:p-8"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          if (event.target instanceof HTMLInputElement) return;
          event.preventDefault();
          if (!loading && fileInput.current && event.dataTransfer.files.length > 0) {
            fileInput.current.files = event.dataTransfer.files;
            selectFile(event.dataTransfer.files[0]);
          }
        }}
        onSubmit={(event) => {
          event.preventDefault();
          if (!file || loading) return;
          const oversized = [file, answerFile].find(
            (item) => item && item.size > PAPER_IMPORT_MAX_FILE_SIZE_BYTES,
          );
          if (oversized) {
            onError(`文件过大，「${oversized.name}」超过 40 MB。`);
            return;
          }
          void onSubmit({ file, answerFile });
        }}
      >
        <div className="mb-6 flex items-start gap-3">
          <Upload className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-semibold">选择导入文件</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              PDF、Word（docx）、Markdown、JSON{allowZip ? "、ZIP" : ""}，单文件不超过 40 MB。
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor={inputId}>试卷或题目文件</Label>
            <Input
              ref={fileInput}
              id={inputId}
              type="file"
              data-testid="question-import-file-input"
              accept={allowZip ? ".pdf,.docx,.md,.markdown,.json,.zip" : ".pdf,.docx,.md,.markdown,.json"}
              disabled={loading}
              onChange={(event) => selectFile(event.target.files?.[0] ?? null)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${inputId}-answer`}>参考答案或评分标准（可选）</Label>
            <div className="flex items-center gap-2">
              <Input
                ref={answerInput}
                id={`${inputId}-answer`}
                type="file"
                accept=".pdf,.docx,.md,.markdown"
                disabled={loading || inlineAnswers}
                aria-describedby={`${inputId}-hint`}
                className="min-w-0"
                onChange={(event) => {
                  setAnswerFile(event.target.files?.[0] ?? null);
                  onError(null);
                }}
              />
              {answerFile ? (
                <Button type="button" variant="ghost" size="icon" disabled={loading} onClick={clearAnswer} aria-label="移除答案文件">
                  <X />
                </Button>
              ) : null}
            </div>
            <p id={`${inputId}-hint`} className="text-xs text-muted-foreground">
              {inlineAnswers ? "答案随题目文件一同读取。" : "上传两份文件时，DeepSeek 会识别题目并匹配参考答案。"}
            </p>
          </div>
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button type="submit" disabled={!file || loading}>
            {loading ? <LoaderCircle data-icon="inline-start" className="animate-spin" /> : null}
            {loading ? "正在识别…" : "开始识别"}
          </Button>
          <a
            href="/templates/paper-import.json"
            download="试卷导入模板.json"
            className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            下载 JSON 模板
          </a>
          <Button type="button" variant="link" className="px-0 text-muted-foreground" onClick={downloadMarkdownTemplate}>
            下载 Markdown 模板
          </Button>
        </div>
      </form>
    </div>
  );
}

export function DocumentImportWorkspace({
  drafts, onChangeDraft, onDeleteDraft, ...uploadProps
}: DocumentImportWorkspaceProps) {
  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {drafts.length ? (
        <ImportReviewWorkspace drafts={drafts} onChangeDraft={onChangeDraft} onDeleteDraft={onDeleteDraft} />
      ) : (
        <DocumentImportUpload {...uploadProps} />
      )}
    </main>
  );
}
