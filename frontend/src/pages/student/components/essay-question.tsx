import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { renderLatexInHtml } from "@/components/ui/latex-text";
import type { IExamQuestionForStudent } from "@/types";

import { ExamClipboardLock } from "./exam-clipboard-lock";

import { AnswerAttachments, type ClassroomAttachments } from "./answer-attachments";

interface Props {
  question: IExamQuestionForStudent;
  answer: Record<string, unknown>;
  onChange: (answer: Record<string, unknown>) => void;
  classroomAttachments?: ClassroomAttachments;
}

export function EssayQuestion({ question, answer, onChange, classroomAttachments }: Props) {
  const html = (answer.html as string) ?? "";

  return (
    <ExamClipboardLock className="space-y-5" allowImagePaste hideHint>
      <div
        className="prose prose-sm dark:prose-invert max-w-none leading-relaxed"
        dangerouslySetInnerHTML={{
          __html: renderLatexInHtml(
            (question.content as { html?: string; text?: string }).html ??
            (question.content as { text?: string }).text ??
            question.title,
          ),
        }}
      />

      <RichTextEditor
        value={html}
        onChange={(content) => onChange({ ...answer, html: content })}
        placeholder="请输入论述内容..."
        className="[&_.tiptap]:min-h-[200px]"
      />

      <AnswerAttachments answer={answer} onChange={onChange} classroom={classroomAttachments} />
    </ExamClipboardLock>
  );
}
