import {
  extractPaperImportPayload,
  recognizePaperPayload,
  type ImportDocumentPayload,
} from "@/pages/papers/recognize";

import type { ImportFiles } from "./components/document-import-workspace";
import type { QuestionImportDocumentRecognizeResponse } from "./import-types";
import {
  applyZipImageUrls,
  buildImportSummary,
  detectInlineExamFormat,
  detectQuestionImportFormat,
  exceedsBackendImportLimits,
  extractQuestionImportPayload,
  imageBasename,
  parseInlineExamQuestions,
  parseJsonQuestions,
  parseTemplateQuestions,
  structuredJsonText,
} from "./import-utils";

export type QuestionImportSource = ImportDocumentPayload & {
  answerFile: File | null;
  legacyJson?: string;
};

// JSON question-bank exports can carry rich content, files and scoring data.
// Standard papers use the common server parser. Rich and untitled exports keep their existing parser.
function isStandardPaperJson(rawText: string): boolean {
  const paper = JSON.parse(rawText);
  const questions: unknown = paper?.questions ?? paper?.["题目"];
  if (!Array.isArray(questions)) return false;
  const title = paper.title ?? paper.paper_title ?? paper["试卷名称"];
  return typeof title === "string" && questions.every((item: unknown) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return true;
    const question = item as Record<string, unknown>;
    const { content, answer, options } = question;
    const answerValue = question.answer_text ?? answer ?? question["答案"];
    if (!(question.type ?? question.question_type ?? question["题型"]) ||
      answerValue == null || (typeof answerValue === "string" && !answerValue.trim()) ||
      (Array.isArray(answerValue) && answerValue.length === 0)) return false;
    return ![
      "title", "score", "images", "tables", "content_html", "answer_html", "knowledge_point_names",
    ].some((key) => key in item) &&
      !(content && typeof content === "object" && ["html", "images", "tables"].some((key) => key in content)) &&
      !(answer && typeof answer === "object" && "html" in answer) &&
      !(Array.isArray(options) && options.some((option) => typeof option !== "string"));
  });
}

export async function prepareQuestionImport(files: ImportFiles): Promise<QuestionImportSource> {
  const { file, answerFile } = files;
  const format = detectQuestionImportFormat(file.name);
  if (!answerFile && (format === "json" || format === "zip")) {
    const payload = await extractQuestionImportPayload(file);
    const rawJson = structuredJsonText(payload.rawText);
    if (!rawJson) throw new Error("JSON 格式错误，请检查文件后重新上传。");
    return {
      ...payload,
      fileName: file.name,
      sourceFormat: "json",
      originalFile: file,
      answerFile,
      legacyJson: format === "zip" || !isStandardPaperJson(rawJson) ? rawJson : undefined,
    };
  }

  const payload = await extractPaperImportPayload(file);
  return {
    ...payload,
    answerFile,
    legacyJson: !answerFile && payload.sourceFormat === "md"
      ? structuredJsonText(payload.rawText) ?? undefined
      : undefined,
  };
}

export async function recognizeQuestionImport(
  source: QuestionImportSource,
  rootKnowledgePointId: string | null,
): Promise<{
  result: QuestionImportDocumentRecognizeResponse;
  parseLabel?: string;
  imageWarnings?: string[];
}> {
  if (source.legacyJson) {
    const parsed = parseJsonQuestions(source.legacyJson);
    const resolved = applyZipImageUrls(parsed.drafts, source.images);
    return {
      result: { mode: "template", drafts: resolved.drafts, summary: buildImportSummary(resolved.drafts) },
      parseLabel: "JSON 规则解析",
      imageWarnings: [
        ...parsed.unresolvedImages
          .filter((image) => !resolved.resolvedNames.has(imageBasename(image.filename).toLowerCase()))
          .map((image) => `图片 "${image.filename}" 未上传，建议使用 ZIP 打包上传（JSON + images 文件夹）`),
        ...resolved.missing.map((name) => `图片 "${name}" 未能从 ZIP 中取到，题干里会显示为破图`),
      ],
    };
  }

  if (!source.answerFile && source.sourceFormat === "md" && exceedsBackendImportLimits(source.rawText, source.images)) {
    const inlineDrafts = detectInlineExamFormat(source.rawText) ? parseInlineExamQuestions(source.rawText) : [];
    const drafts = inlineDrafts.length > 0 ? inlineDrafts : parseTemplateQuestions(source.rawText);
    if (drafts.length === 0) throw new Error("文件内容超过识别限制，请拆分文件后重试。");
    return {
      result: { mode: "template", drafts, summary: buildImportSummary(drafts) },
      parseLabel: inlineDrafts.length > 0 ? "内联题目规则解析" : "模板规则解析",
    };
  }

  const result = await recognizePaperPayload(source, {
    answerFile: source.answerFile,
    rootKnowledgePointId,
    createSession: false,
  });
  return { result };
}
