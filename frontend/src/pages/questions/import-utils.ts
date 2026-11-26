import type { QuestionType } from "@/types";
import { getDefaultScore } from "@/lib/question-defaults";
import type {
  EnhanceDraftMode,
  EnhanceScope,
  ImportConfidence,
  ImportRecognitionMode,
  ImportReviewStatus,
  QuestionImportImageInput,
  QuestionImportTableInput,
  QuestionImportDocumentSummary,
  QuestionImportDraft,
} from "./import-types";

export const emptyImportSummary: QuestionImportDocumentSummary = {
  total: 0,
  duplicates_removed: 0,
  high_confidence: 0,
  medium_confidence: 0,
  low_confidence: 0,
  issue_count: 0,
  pending_review: 0,
  approved: 0,
  skipped: 0,
  incomplete_choice_count: 0,
  visual_retry_recommended: false,
};

export function detectQuestionImportFormat(fileName: string): "pdf" | "docx" | "md" | "json" | "zip" {
  const extension = fileName.split(".").pop()?.toLowerCase();
  if (extension === "pdf" || extension === "docx" || extension === "md" || extension === "markdown" || extension === "json" || extension === "zip") {
    if (extension === "markdown") return "md";
    return extension as "pdf" | "docx" | "md" | "json" | "zip";
  }
  throw new Error("暂不支持该文件格式，请上传 PDF、Word(docx)、Markdown、JSON 或 ZIP 文件。");
}

export function buildStandardImportTemplate(): string {
  return `# 题目导入标准模板

请严格按照以下格式填写题目，题目之间保留一个空行。

难度映射：
- 容易 = 1
- 较易 = 2
- 中等 = 3
- 较难 = 4
- 很难 = 5

[题型] 选择题
题目内容：我国首都是哪里？
A. 北京
B. 上海
C. 广州
D. 深圳
[答案] A
[解析] 北京是中国首都。
[难度] 容易

[题型] 简答题
题目内容：请简述数据库事务的 ACID 特性。
[答案] 原子性、一致性、隔离性、持久性。
[解析] ACID 是数据库事务的四个核心特性。
[难度] 中等
`;
}

// 与后端 /api/uploads/image 允许的类型保持一致（png/jpeg/gif/webp），
// 其他格式上传只会拿到 400，不如直接当缺失处理。
const ZIP_IMAGE_EXTENSION = /\.(png|jpe?g|gif|webp)$/i;
/** ZIP 内图片并发上传数：太多会打爆连接，太少会让大章节等很久。 */
const ZIP_UPLOAD_CONCURRENCY = 4;

/** 取路径里的文件名（去掉目录、查询串与锚点）。 */
export function imageBasename(value: string | null | undefined): string {
  if (!value) return "";
  const withoutQuery = value.split(/[?#]/)[0];
  const segments = withoutQuery.split(/[\\/]/);
  return (segments[segments.length - 1] ?? "").trim();
}

function imageMimeType(fileName: string): string {
  const ext = imageBasename(fileName).split(".").pop()?.toLowerCase() ?? "";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "gif") return "image/gif";
  if (ext === "webp") return "image/webp";
  return "image/png";
}

export interface ZipImageResolution {
  drafts: QuestionImportDraft[];
  /** 草稿里引用了、但 ZIP 里找不到的图片文件名。 */
  missing: string[];
  /** ZIP 里已上传的图片文件名（小写，便于比对是否已解析）。 */
  resolvedNames: Set<string>;
}

/**
 * 把草稿里指向 ZIP 内图片的地址（`images/x.png`、`/api/uploads/files/x.png` 等）
 * 替换成上传后拿到的可访问地址。
 *
 * 预览与入库都走 `content_html`，所以 html 里的 `<img src>` 必须一起替换，
 * 否则题干文字正常、图片仍然是破图。
 */
export function applyZipImageUrls(
  drafts: QuestionImportDraft[],
  uploaded: QuestionImportImageInput[],
): ZipImageResolution {
  const urlByBasename = new Map<string, string>();
  const resolvedNames = new Set<string>();
  for (const image of uploaded) {
    const name = imageBasename(image.alt || image.url).toLowerCase();
    if (name) {
      urlByBasename.set(name, image.url);
      resolvedNames.add(name);
    }
    const urlName = imageBasename(image.url).toLowerCase();
    if (urlName && !urlByBasename.has(urlName)) {
      urlByBasename.set(urlName, image.url);
      resolvedNames.add(urlName);
    }
  }

  const missing = new Set<string>();
  // 没有从 ZIP 上传到任何图片时保持原样，避免把服务器上本来就有的图片误报成缺失。
  if (uploaded.length === 0) {
    return { drafts, missing: [], resolvedNames };
  }
  const resolve = (value: string | null | undefined): string | undefined =>
    urlByBasename.get(imageBasename(value).toLowerCase());
  const isExternal = (value: string) => /^(https?:|data:|blob:)/i.test(value);

  const rewriteHtml = (html: string): string =>
    html.replace(/(<img\b[^>]*?\bsrc\s*=\s*)(["'])([^"']+)\2/gi, (match, prefix: string, quote: string, src: string) => {
      const url = resolve(src);
      return url ? `${prefix}${quote}${url}${quote}` : match;
    });

  const nextDrafts = drafts.map((draft) => {
    const images = (draft.images ?? []).map((image) => {
      const url = resolve(image.url) ?? resolve(image.alt);
      if (url) return { ...image, url };
      if (image.url && !isExternal(image.url)) {
        missing.add(imageBasename(image.url) || imageBasename(image.alt) || image.url);
      }
      return image;
    });
    return {
      ...draft,
      images,
      ...(draft.content_html ? { content_html: rewriteHtml(draft.content_html) } : {}),
      ...(draft.answer_html ? { answer_html: rewriteHtml(draft.answer_html) } : {}),
    };
  });

  return { drafts: nextDrafts, missing: Array.from(missing), resolvedNames };
}

export async function extractQuestionImportPayload(file: File): Promise<{
  rawText: string;
  sourceFormat: "pdf" | "docx" | "md" | "json" | "zip";
  images: QuestionImportImageInput[];
  tables: QuestionImportTableInput[];
}> {
  const format = detectQuestionImportFormat(file.name);

  if (format === "zip") {
    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(file);
    // Find JSON files in the zip
    const jsonFiles = Object.keys(zip.files).filter(
      (name) => name.endsWith(".json") && !name.startsWith("__MACOSX") && !zip.files[name].dir,
    );
    if (jsonFiles.length === 0) {
      throw new Error("ZIP 文件中未找到 JSON 题目文件");
    }
    // Use the first JSON file found
    const jsonFile = zip.files[jsonFiles[0]];
    const jsonText = await jsonFile.async("text");

    // 找出 JSON 引用到的图片（content.images / images 声明 + html 内联 <img>），
    // 按文件名到 ZIP 里取文件上传，后续由 applyZipImageUrls 回填到草稿。
    const images: QuestionImportImageInput[] = [];
    try {
      const parsed = JSON.parse(jsonText);
      const items: unknown[] = Array.isArray(parsed)
        ? parsed
        : Array.isArray((parsed as Record<string, unknown>)?.questions)
          ? ((parsed as Record<string, unknown>).questions as unknown[])
          : [parsed];

      // ZIP 内的图片文件：按文件名（小写）索引，允许放在任意目录下
      const zipImageFiles = new Map<string, string>();
      for (const entryName of Object.keys(zip.files)) {
        const entry = zip.files[entryName];
        if (!entry || entry.dir || entryName.startsWith("__MACOSX")) continue;
        if (!ZIP_IMAGE_EXTENSION.test(entryName)) continue;
        const key = imageBasename(entryName).toLowerCase();
        if (key && !zipImageFiles.has(key)) zipImageFiles.set(key, entryName);
      }

      const references = new Set<string>();
      const addReference = (raw: unknown) => {
        if (typeof raw !== "string") return;
        const key = imageBasename(raw).toLowerCase();
        if (key) references.add(key);
      };

      for (const item of items) {
        if (!item || typeof item !== "object") continue;
        const q = item as Record<string, unknown>;
        const content = isJsonRecord(q.content) ? q.content : null;
        const declared: unknown[] = [
          ...(Array.isArray(q.images) ? q.images : []),
          ...(content && Array.isArray(content.images) ? content.images : []),
        ];
        for (const img of declared) {
          if (!isJsonRecord(img)) continue;
          addReference(img.filename);
          addReference(img.url);
          addReference(img.path);
        }
        for (const html of [q.content_html, content?.html, q.answer_html]) {
          if (typeof html !== "string") continue;
          for (const match of html.matchAll(/<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi)) {
            addReference(match[1]);
          }
        }
      }

      const pendingNames = Array.from(references).filter((key) => zipImageFiles.has(key));
      // 一个章节可能有上百张图，串行上传太慢；单张失败也不能拖垮整批。
      for (let start = 0; start < pendingNames.length; start += ZIP_UPLOAD_CONCURRENCY) {
        const chunk = pendingNames.slice(start, start + ZIP_UPLOAD_CONCURRENCY);
        const uploaded = await Promise.all(
          chunk.map(async (key) => {
            const zipPath = zipImageFiles.get(key);
            if (!zipPath) return null;
            try {
              const imageData = await zip.files[zipPath].async("base64");
              const url = await uploadImportedImage(imageData, imageMimeType(zipPath));
              return { key, name: imageBasename(zipPath), url };
            } catch {
              return null;
            }
          }),
        );
        for (const item of uploaded) {
          if (!item) continue;
          images.push({
            image_id: `zip-img-${item.key.replace(/[^a-z0-9]/gi, "-")}`,
            url: item.url,
            order: images.length + 1,
            alt: item.name,
          });
        }
      }
    } catch {
      // If JSON parsing or image upload fails, still proceed with the raw JSON text
    }

    return { rawText: jsonText, sourceFormat: "json", images, tables: [] };
  }

  if (format === "json") {
    const rawText = await readFileAsText(file);
    return { rawText, sourceFormat: "json", images: [], tables: [] };
  }

  if (format === "md") {
    const markdown = await readFileAsText(file);
    if (structuredJsonText(markdown)) {
      return { rawText: markdown, sourceFormat: format, images: [], tables: [] };
    }
    const normalized = normalizeMarkdownImages(markdown);
    return {
      rawText: normalized.html,
      sourceFormat: format,
      images: normalized.images,
      tables: [],
    };
  }

  if (format === "docx") {
    const mammoth = await import("mammoth");
    const images: QuestionImportImageInput[] = [];
    const result = await mammoth.convertToHtml(
      { arrayBuffer: await file.arrayBuffer() },
      {
        convertImage: mammoth.images.imgElement(async (image) => {
          const base64 = await image.readAsBase64String();
          const url = await uploadImportedImage(base64, image.contentType);
          const imageId = `image-${images.length + 1}`;
          images.push({ image_id: imageId, url, order: images.length + 1, alt: "" });
          return { src: url, "data-image-id": imageId };
        }),
      },
    );
    return {
      rawText: htmlToImportText(result.value, images),
      sourceFormat: format,
      images,
      tables: extractHtmlTables(result.value),
    };
  }

  const [{ getDocument, GlobalWorkerOptions, OPS }, { default: pdfWorker }] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  GlobalWorkerOptions.workerSrc = pdfWorker;
  const pdf = await getDocument({ data: await file.arrayBuffer() }).promise;
  const chunks: string[] = [];
  const images: QuestionImportImageInput[] = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const text = await page.getTextContent();
    const operatorList = await page.getOperatorList();
    const hasImage = operatorList.fnArray.some(
      (fn) => fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject,
    );
    const pageText = text.items.map((item) => ("str" in item ? item.str : "")).join(" ");
    if (hasImage) {
      const imageId = `image-${images.length + 1}`;
      images.push({
        image_id: imageId,
        url: `pdf-page-image://${pageNumber}`,
        order: images.length + 1,
        page: pageNumber,
        alt: `第 ${pageNumber} 页图片`,
      });
      chunks.push(`${pageText}\n[IMAGE:${imageId}]`);
    } else {
      chunks.push(pageText);
    }
  }
  return {
    rawText: chunks.join("\n"),
    sourceFormat: format,
    images,
    tables: [],
  };
}

export async function extractQuestionImportText(file: File): Promise<string> {
  const payload = await extractQuestionImportPayload(file);
  return payload.rawText;
}

async function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return file.text();
  }
  if (typeof file.arrayBuffer === "function") {
    const buffer = await file.arrayBuffer();
    return new TextDecoder().decode(buffer);
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(new Error("文件读取失败"));
    reader.readAsText(file);
  });
}

async function uploadImportedImage(base64: string, contentType: string): Promise<string> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  const extension = contentType.split("/")[1] || "png";
  const file = new File([bytes], `question-import-image.${extension}`, { type: contentType });
  const formData = new FormData();
  formData.append("file", file);

  const response = await fetch("/api/uploads/image", {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    throw new Error("图片上传失败，请检查文件后重试。");
  }

  const data = (await response.json()) as { url?: string };
  if (!data.url) {
    throw new Error("图片上传失败，请检查文件后重试。");
  }
  return data.url;
}

function normalizeMarkdownImages(markdown: string): { html: string; images: QuestionImportImageInput[] } {
  const images: QuestionImportImageInput[] = [];
  const html = markdown.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_match, alt: string, src: string) => {
    const imageId = `image-${images.length + 1}`;
    images.push({
      image_id: imageId,
      url: src.trim(),
      order: images.length + 1,
      alt: alt.trim(),
    });
    return `<img src="${src.trim()}" alt="${alt.trim()}" data-image-id="${imageId}" />`;
  });
  return { html, images };
}

type ImportTextBlock = {
  text: string;
  separate?: boolean;
};

function collectInlineParts(
  node: ChildNode,
  imageIndex: Map<string, QuestionImportImageInput>,
): ImportTextBlock[] {
  if (node instanceof Text) {
    const text = node.textContent?.replace(/\s+/g, " ").trim() ?? "";
    return text ? [{ text }] : [];
  }

  if (node instanceof HTMLImageElement) {
    const imageId = node.getAttribute("data-image-id") ?? `image-${imageIndex.size + 1}`;
    if (!imageIndex.has(imageId)) {
      imageIndex.set(imageId, {
        image_id: imageId,
        url: node.getAttribute("src") ?? node.src,
        order: imageIndex.size + 1,
        alt: node.getAttribute("alt") ?? "",
      });
    }
    return [
      {
        text: `<img src="${node.getAttribute("src") ?? node.src}" alt="${node.getAttribute("alt") ?? ""}" data-image-id="${imageId}" />`,
        separate: true,
      },
    ];
  }

  if (node instanceof HTMLElement) {
    return Array.from(node.childNodes).flatMap((child) => collectInlineParts(child, imageIndex));
  }

  return [];
}

function appendMergedInlineText(
  target: string[],
  parts: ImportTextBlock[],
) {
  const textParts = parts.filter((part) => !part.separate).map((part) => part.text.trim()).filter(Boolean);
  if (textParts.length > 0) {
    target.push(textParts.join(" "));
  }
  for (const imagePart of parts.filter((part) => part.separate)) {
    target.push(imagePart.text);
  }
}

function appendListItems(
  target: string[],
  list: HTMLOListElement | HTMLUListElement,
  marker: "[OL]" | "[UL]",
  imageIndex: Map<string, QuestionImportImageInput>,
) {
  Array.from(list.children).forEach((child) => {
    if (child instanceof HTMLLIElement) {
      const lineParts: string[] = [];
      appendMergedInlineText(lineParts, collectInlineParts(child, imageIndex));
      if (lineParts[0]) {
        target.push(`${marker} ${lineParts[0]}`);
      }
      for (const extra of lineParts.slice(1)) {
        target.push(extra);
      }
    }
  });
  target.push("");
}

export function htmlToImportText(html: string, images: QuestionImportImageInput[] = []): string {
  const document = new DOMParser().parseFromString(html, "text/html");
  const parts: string[] = [];
  const imageIndex = new Map(images.map((image) => [image.image_id, image]));
  let tableCount = 0;

  const visitNode = (node: ChildNode) => {
    if (node instanceof HTMLTableElement) {
      tableCount += 1;
      parts.push(`[TABLE:${tableCount}]`);
      parts.push("");
      return;
    }

    if (node instanceof HTMLParagraphElement || /^H[1-6]$/.test(node.nodeName)) {
      appendMergedInlineText(parts, collectInlineParts(node, imageIndex));
      parts.push("");
      return;
    }

    if (node instanceof HTMLOListElement) {
      appendListItems(parts, node, "[OL]", imageIndex);
      return;
    }

    if (node instanceof HTMLUListElement) {
      appendListItems(parts, node, "[UL]", imageIndex);
      return;
    }

    if (node instanceof HTMLImageElement) {
      appendMergedInlineText(parts, collectInlineParts(node, imageIndex));
      parts.push("");
      return;
    }

    if (node instanceof HTMLElement) {
      Array.from(node.childNodes).forEach(visitNode);
      if (node instanceof HTMLDivElement) {
        parts.push("");
      }
      return;
    }
  };

  Array.from(document.body.childNodes).forEach(visitNode);

  return parts
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function extractHtmlTables(html: string): QuestionImportTableInput[] {
  const document = new DOMParser().parseFromString(html, "text/html");
  return Array.from(document.querySelectorAll("table"))
    .map((table, index) => {
      const rows = Array.from(table.querySelectorAll("tr"))
        .map((row) =>
          Array.from(row.querySelectorAll("th,td"))
            .map((cell) => (cell.textContent ?? "").replace(/\s+/g, " ").trim()),
        )
        .filter((row) => row.some(Boolean));
      return { order: index + 1, rows };
    })
    .filter((table) => table.rows.length > 0);
}

const CHOICE_ANSWER_SEPARATOR_RE = /[\s,，;；、/|]+/;

/**
 * 选择题答案中的选项字母。
 *
 * 同时兼容「BD」这种连写和「B、D」这种分隔写法；答案里出现成句文字时返回空数组，
 * 避免把解析里提到的选项字母误判成答案。
 */
export function getChoiceAnswerLetters(answerText: string | null | undefined): string[] {
  const text = (answerText ?? "").trim();
  if (!text) return [];
  const compact = text.replace(CHOICE_ANSWER_SEPARATOR_RE, "");
  if (/^[A-Ha-h]{1,8}$/.test(compact)) {
    return [...new Set(compact.toUpperCase().split(""))].sort();
  }
  const tokens = text.split(CHOICE_ANSWER_SEPARATOR_RE).filter(Boolean);
  if (tokens.length > 1 && tokens.every((token) => /^[A-Ha-h]$/.test(token))) {
    return [...new Set(tokens.map((token) => token.toUpperCase()))].sort();
  }
  return [];
}

/** 选择题草稿是否为多选题（答案包含两个及以上选项字母）。 */
export function isMultiChoiceDraft(draft: QuestionImportDraft): boolean {
  return draft.type === "choice" && getChoiceAnswerLetters(draft.answer_text).length > 1;
}

/** 题型筛选键：选择题进一步拆分为单选/多选。 */
export type DraftTypeFilter = QuestionType | "single_choice" | "multi_choice";

export function getDraftTypeFilter(draft: QuestionImportDraft): DraftTypeFilter {
  if (draft.type !== "choice") return draft.type;
  return isMultiChoiceDraft(draft) ? "multi_choice" : "single_choice";
}

export function getDraftTypeLabel(draft: QuestionImportDraft): string {
  if (draft.type === "choice") return isMultiChoiceDraft(draft) ? "多选题" : "单选题";
  return getQuestionTypeLabel(draft.type);
}

const FILL_IN_BLANK_PLACEHOLDER_RE = /_{3,}|（\s*）|\(\s*\)|【\s*】/g;

/** 与后端 `_count_fill_in_placeholders` 一致的空数统计。 */
export function countFillInBlanks(contentText: string | null | undefined): number {
  if (!contentText) return 0;
  return (contentText.match(FILL_IN_BLANK_PLACEHOLDER_RE) ?? []).length;
}

export function buildAnswerPayload(
  type: QuestionType,
  answerText: string | null,
  contentText?: string | null,
) {
  const text = answerText ?? "";
  if (type === "choice") {
    const letters = getChoiceAnswerLetters(text);
    if (letters.length > 1) return { correct: letters };
    const parts = text.split(/[,，;；、\n]/).map((item) => item.trim()).filter(Boolean);
    return { correct: parts.length > 1 ? parts : (parts[0] ?? text) };
  }
  if (type === "true_false") return { correct: /^(正确|对|true|t|√)$/i.test(text.trim()) };
  if (type === "fill_in") {
    // 单空题：永远不按逗号拆，答案里可能就有逗号（如 1,024）；同一空有多个
    // 可接受说法时用 | 分隔，判分时由后端按 | 拆分。
    if (countFillInBlanks(contentText) === 1) {
      const single = text.trim();
      return { correct: single ? [single] : [] };
    }
    return { correct: text.split(/[;,；\n]/).map((item) => item.trim()).filter(Boolean) };
  }
  if (type === "code") return { code: text };
  return { points: text.split(/\n+/).map((item) => item.trim()).filter(Boolean) };
}

export function isMissingAnswerIssue(issue: string): boolean {
  return /未识别到答案|缺少答案|缺答案/.test(issue);
}

export function getBlockingImportIssues(draft: QuestionImportDraft): string[] {
  const issues = draft.issues.filter((issue) => !isMissingAnswerIssue(issue));
  if (draft.segment_source === "ai_paired" && draft.type === "code" && !draft.answer_text?.trim()) {
    issues.push("编程题需要参考代码");
  }
  return issues;
}

export function hasBlockingImportIssues(draft: QuestionImportDraft): boolean {
  return getBlockingImportIssues(draft).length > 0;
}

export function buildImportDraftAnswer(draft: QuestionImportDraft) {
  const images = draft.answer_images ?? [];
  const html = draft.answer_html || (
    images.length > 0 ? buildImportContentHtml(draft.answer_text ?? "", images) : undefined
  );
  return {
    ...buildAnswerPayload(draft.type, draft.answer_text, draft.content_text),
    ...(html ? { html } : {}),
    ...(images.length > 0 ? { images } : {}),
  };
}

export function buildImportableQuestions(drafts: QuestionImportDraft[], questionBankId: string | null) {
  return drafts
    .filter((draft) => draft.review_status === "approved" && !hasBlockingImportIssues(draft))
    .map((draft) => {
      const rawTitle = (draft.title || generateImportQuestionTitle(draft.content_text)).trim();
      const title = (rawTitle || "未命名题目").slice(0, 500);
      const clampedDifficulty = Math.min(5, Math.max(1, Math.round(draft.difficulty || 3)));
      const contentHtml =
        draft.content_html ?? buildImportContentHtml(draft.content_text, draft.images ?? []);
      const answer = buildImportDraftAnswer(draft);
      return {
        type: draft.type,
        title,
        content: {
          text: stripHtmlForTitle(draft.content_text),
          html: contentHtml,
          ...(draft.type === "choice" ? { multi: Array.isArray(answer.correct) } : {}),
        },
        options: draft.type === "choice" ? draft.options : null,
        answer,
        analysis: draft.analysis || null,
        difficulty: clampedDifficulty,
        score: draft.score && draft.score > 0
          ? draft.score
          : getDefaultScore(draft.type, Array.isArray(answer.correct)),
        source: "imported" as const,
        tag_ids: [],
        knowledge_point_ids: draft.suggested_knowledge_points?.map((kp) => kp.id) ?? [],
        // 题干原文标注的知识点名称：后端入库后按名称匹配课程知识点树。
        recognized_knowledge_points: draft.recognized_knowledge_points ?? [],
        question_bank_id: questionBankId,
      };
    });
}

export function buildImportContentHtml(
  contentText: string,
  images: QuestionImportImageInput[] = [],
): string {
  const baseHtml = importTextToHtml(contentText);
  if (images.length === 0) {
    return baseHtml;
  }

  const imageHtml = images
    .map((image) => {
      const alt = escapeHtml(image.alt?.trim() || "题目图片");
      const src = escapeHtml(image.url);
      return `<img src="${src}" alt="${alt}" data-image-id="${escapeHtml(image.image_id)}" />`;
    })
    .join("");

  return `${baseHtml}${imageHtml}`;
}

export function generateImportQuestionTitle(contentText: string): string {
  const normalized = stripHtmlForTitle(contentText).replace(/\s+/g, " ").trim();
  return normalized.slice(0, 120) || "未命名题目";
}

const TABLE_LINE_REGEX = /^\|.*\|$/;

function isTableSeparatorRow(cells: string[]): boolean {
  return cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell.trim()));
}

function parseMarkdownTableRow(line: string): string[] {
  return line
    .slice(1, -1)
    .split("|")
    .map((cell) => cell.trim());
}

function renderMarkdownTable(rowLines: string[]): string {
  const rows = rowLines.map(parseMarkdownTableRow);
  const separatorIndex = rows.findIndex(isTableSeparatorRow);

  const headerRows = separatorIndex > 0 ? rows.slice(0, separatorIndex) : [];
  const bodyRows = separatorIndex >= 0 ? rows.slice(separatorIndex + 1) : rows;

  const renderRow = (cells: string[], tag: "th" | "td") =>
    `<tr>${cells.map((cell) => `<${tag}>${escapeHtml(cell)}</${tag}>`).join("")}</tr>`;

  const thead = headerRows.length
    ? `<thead>${headerRows.map((cells) => renderRow(cells, "th")).join("")}</thead>`
    : "";
  const tbody = bodyRows.length
    ? `<tbody>${bodyRows.map((cells) => renderRow(cells, "td")).join("")}</tbody>`
    : "";

  return `<table>${thead}${tbody}</table>`;
}

function importProseToHtml(contentText: string): string {
  const lines = contentText
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const parts: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (TABLE_LINE_REGEX.test(line)) {
      const tableLines: string[] = [];
      while (index < lines.length && TABLE_LINE_REGEX.test(lines[index])) {
        tableLines.push(lines[index]);
        index += 1;
      }
      parts.push(renderMarkdownTable(tableLines));
      continue;
    }
    if (/^<img\s/i.test(line)) {
      parts.push(line);
    } else {
      let html = "";
      let cursor = 0;
      for (const match of line.matchAll(/(?<!`)(`+)(?!`)(.+?)(?<!`)\1(?!`)/g)) {
        html += escapeHtml(line.slice(cursor, match.index));
        html += `<code class="question-inline-code">${escapeHtml(match[2])}</code>`;
        cursor = match.index + match[0].length;
      }
      parts.push(`<p>${html}${escapeHtml(line.slice(cursor))}</p>`);
    }
    index += 1;
  }
  return parts.join("");
}

export function importTextToHtml(contentText: string): string {
  const text = contentText.replace(/\r\n?/g, "\n");
  const parts: string[] = [];
  let cursor = 0;
  let opening: RegExpMatchArray | undefined;
  for (const marker of text.matchAll(/^[ \t]*(`{3,}|~{3,})([^\n]*)$/gm)) {
    if (!opening) {
      opening = marker;
    } else if (marker[1].startsWith(opening[1]) && !marker[2].trim()) {
      parts.push(importProseToHtml(text.slice(cursor, opening.index)));
      const language = opening[2].trim().split(/\s+/, 1)[0].toLowerCase();
      const languageClass = /^[\w+.-]+$/.test(language) ? ` class="language-${language}"` : "";
      const codeStart = (opening.index ?? 0) + opening[0].length + 1;
      const code = text.slice(codeStart, marker.index).replace(/\n$/, "");
      parts.push(`<pre><code${languageClass}>${escapeHtml(code)}</code></pre>`);
      opening = undefined;
      cursor = marker.index + marker[0].length;
    }
  }
  parts.push(importProseToHtml(text.slice(cursor)));
  return parts.join("");
}

function stripHtmlForTitle(value: string): string {
  return value
    .replace(/<img\b[^>]*>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .trim();
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function buildImportSummary(drafts: QuestionImportDraft[]): QuestionImportDocumentSummary {
  const incomplete_choice_count = drafts.filter(
    (draft) => draft.type === "choice" && draft.issues.includes("选择题选项不完整"),
  ).length;
  return {
    total: drafts.length,
    duplicates_removed: 0,
    high_confidence: drafts.filter(
      (draft) => draft.type_confidence === "high" && draft.boundary_confidence === "high",
    ).length,
    medium_confidence: drafts.filter(
      (draft) => draft.type_confidence === "medium" || draft.boundary_confidence === "medium",
    ).length,
    low_confidence: drafts.filter(
      (draft) => draft.type_confidence === "low" || draft.boundary_confidence === "low",
    ).length,
    issue_count: drafts.filter((draft) => draft.issues.length > 0).length,
    pending_review: drafts.filter((draft) => draft.review_status === "pending").length,
    approved: drafts.filter((draft) => draft.review_status === "approved").length,
    skipped: drafts.filter((draft) => draft.review_status === "skipped").length,
    incomplete_choice_count,
    visual_retry_recommended: false,
  };
}

export function getNextDraftIdAfterRemoval(
  drafts: QuestionImportDraft[],
  removedDraftId: string,
  selectedDraftId: string | null,
): string | null {
  if (selectedDraftId !== removedDraftId) return selectedDraftId;

  const removedIndex = drafts.findIndex((draft) => draft.draft_id === removedDraftId);
  const remainingDrafts = drafts.filter((draft) => draft.draft_id !== removedDraftId);
  if (remainingDrafts.length === 0) return null;

  return remainingDrafts[Math.min(removedIndex, remainingDrafts.length - 1)]?.draft_id ?? null;
}

export function getDraftPreviewText(draft: QuestionImportDraft): string {
  return draft.content_text?.trim() || draft.title?.trim() || "未命名题目";
}

export function isEligibleForBulkApprove(draft: QuestionImportDraft): boolean {
  return (
    draft.review_status === "pending" &&
    !hasBlockingImportIssues(draft)
  );
}

export function canApproveAllDrafts(drafts: QuestionImportDraft[]): boolean {
  return drafts.some(isEligibleForBulkApprove);
}

export function isEligibleForFastImport(draft: QuestionImportDraft): boolean {
  return !hasBlockingImportIssues(draft) && draft.review_status !== "skipped";
}

export function countFastImportEligibleDrafts(drafts: QuestionImportDraft[]): number {
  return drafts.filter(isEligibleForFastImport).length;
}

export function approveAllPendingDrafts(drafts: QuestionImportDraft[]): QuestionImportDraft[] {
  return drafts.map((draft) => {
    if (!isEligibleForBulkApprove(draft)) return draft;
    return {
      ...draft,
      title: generateImportQuestionTitle(draft.content_text),
      review_status: "approved",
      review_required: false,
    };
  });
}

export function applySourceDraftEdits(
  drafts: QuestionImportDraft[],
  edits: Record<string, string>,
): QuestionImportDraft[] {
  return drafts.map((draft) => {
    const nextRawText = edits[draft.draft_id];
    if (nextRawText == null || nextRawText === draft.raw_text) return draft;

    return {
      ...draft,
      raw_text: nextRawText,
      content_text: nextRawText,
      review_status: "pending",
      review_required: true,
    };
  });
}

export function getConfidenceLabel(confidence: ImportConfidence): string {
  if (confidence === "high") return "高";
  if (confidence === "medium") return "中";
  return "低";
}

export function getQuestionTypeLabel(type: QuestionType): string {
  const labels: Record<QuestionType, string> = {
    choice: "选择题",
    true_false: "判断题",
    fill_in: "填空题",
    short_answer: "简答题",
    essay: "论述题",
    code: "编程题",
  };
  return labels[type] ?? type;
}

export function getImportModeLabel(mode: ImportRecognitionMode | null): string {
  if (mode === "template") return "模板导入";
  if (mode === "smart") return "智能识别";
  if (mode === "visual") return "页面视觉识别";
  return "未识别";
}

export function getReviewStatusLabel(status: ImportReviewStatus): string {
  if (status === "approved") return "已确认";
  if (status === "skipped") return "已跳过";
  return "待审核";
}

// ============================================================
// Client-side template parsing — for large documents that
// exceed the backend's raw_text / images limits.
// ============================================================

export const RAW_TEXT_MAX_CHARS = 1_000_000;
export const IMAGES_MAX_COUNT = 500;

const DIFFICULTY_MAP: Record<string, number> = {
  "容易": 1, "较易": 2, "中等": 3, "较难": 4, "很难": 5,
  "很容易": 1, "一般": 3, "困难": 4,
  "1": 1, "2": 2, "3": 3, "4": 4, "5": 5,
};

const TYPE_MAP: Record<string, QuestionType> = {
  "选择题": "choice",
  "单选题": "choice",
  "多选题": "choice",
  "单项选择": "choice",
  "多项选择": "choice",
  "单选": "choice",
  "多选": "choice",
  "判断题": "true_false",
  "填空题": "fill_in",
  "简答题": "short_answer",
  "论述题": "essay",
  "编程题": "code",
};

function normalizeChineseLabel(line: string, label: string): string | null {
  // Match "[标签] value" or "标签：value" or "标签: value"
  const bracket = new RegExp(`^\\[${label}\\]\\s*(.*)`, "i");
  const colon = new RegExp(`^${label}[：:]\\s*(.*)`);
  const match = line.match(bracket) ?? line.match(colon);
  return match ? match[1].trim() : null;
}

function parseDifficulty(text: string): number {
  return DIFFICULTY_MAP[text] ?? 3; // default 中等
}

function parseType(text: string): QuestionType {
  for (const [key, value] of Object.entries(TYPE_MAP)) {
    if (text.includes(key)) return value;
  }
  return "short_answer";
}

export function parseTemplateQuestions(rawText: string): QuestionImportDraft[] {
  // Split into question blocks by blank-line-separated groups
  // or by "[题型]" / "题型：" markers.
  const blocks = rawText
    .split(/(?:\n\s*\n)+/)
    .map((b) => b.trim())
    .filter(Boolean);

  // Re-join blocks that don't start with a type marker — they belong
  // to the previous block (e.g. continuation lines).
  const merged: string[] = [];
  for (const block of blocks) {
    const startsWithType =
      /^\[题型\]|^题型[：:]/.test(block);
    if (startsWithType || merged.length === 0) {
      merged.push(block);
    } else {
      merged[merged.length - 1] += "\n" + block;
    }
  }

  const drafts: QuestionImportDraft[] = [];
  let draftIndex = 0;

  for (const block of merged) {
    const lines = block.split(/\n/);
    let type: QuestionType = "short_answer";
    let contentText = "";
    const options: Record<string, string> = {};
    let answerText: string | null = null;
    let analysis: string | null = null;
    let difficulty = 3;
    const contentLines: string[] = [];
    let inContent = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      // Type
      const typeVal =
        normalizeChineseLabel(line, "题型");
      if (typeVal !== null) {
        type = parseType(typeVal);
        inContent = false;
        continue;
      }

      // Difficulty
      const diffVal = normalizeChineseLabel(line, "难度");
      if (diffVal !== null) {
        difficulty = parseDifficulty(diffVal);
        inContent = false;
        continue;
      }

      // Answer
      const answerVal = normalizeChineseLabel(line, "答案");
      if (answerVal !== null) {
        answerText = answerVal;
        inContent = false;
        continue;
      }

      // Analysis
      const analysisVal = normalizeChineseLabel(line, "解析");
      if (analysisVal !== null) {
        analysis = analysisVal;
        inContent = false;
        continue;
      }

      // Content
      const contentVal = normalizeChineseLabel(line, "题目内容");
      if (contentVal !== null) {
        contentText = contentVal;
        inContent = true;
        continue;
      }

      // Choice options: A. text / B. text / etc.
      const optionMatch = line.match(/^([A-H])[.、．]\s*(.+)/);
      if (optionMatch && type === "choice") {
        options[optionMatch[1]] = optionMatch[2];
        inContent = false;
        continue;
      }

      // Accumulate multi-line content
      if (inContent) {
        contentLines.push(line);
      }
    }

    // Build content_text from parsed content
    const fullContent = contentText
      ? [contentText, ...contentLines].join("\n").trim()
      : contentLines.join("\n").trim();
    if (!fullContent && !answerText) continue; // skip empty blocks

    const draftId = `client-parse-${draftIndex + 1}`;
    draftIndex += 1;

    const resultContentText = fullContent || contentText || "未命名题目";
    const resultOptions =
      type === "choice" && Object.keys(options).length > 0 ? { ...options } : null;

    const issues: string[] = [];
    if (!answerText) {
      issues.push("未识别到答案");
    }
    if (type === "choice" && Object.keys(options).length < 2) {
      issues.push("选择题选项不足");
    }

    drafts.push({
      draft_id: draftId,
      raw_text: block,
      title: generateImportQuestionTitle(resultContentText),
      type,
      content_text: resultContentText,
      options: resultOptions,
      answer_text: answerText,
      analysis,
      difficulty,
      segment_source: "client-template",
      type_confidence: "high",
      boundary_confidence: "high",
      issues,
      review_status: "pending",
      review_required: issues.length > 0,
    });
  }

  return drafts;
}

// ============================================================
// Inline exam question parser — handles "学习通练习" style
// where questions, options, and analysis are all inline:
//   第 X 题 ：... A. opt B. opt ... 解析 ：...
// ============================================================

const INLINE_QUESTION_RE = /第\s*(\d+)\s*题\s*[：:.]?/g;
// Option markers: letter followed by . or 、or ． — may be run-on without spaces
// in multi-select formats like "A. textB. textC. text"
const OPTION_MARKER_RE = /([A-H])[.、．]\s*/g;

function parseInlineBlock(text: string): QuestionImportDraft | null {
  const cleaned = text.trim();
  if (!cleaned) return null;

  let bodyText = cleaned;

  // --- Extract ✅ 正确答案：X ---
  let answerText: string | null = null;
  const answerMatch = bodyText.match(/✅\s*正确答案[：:]\s*([A-H]+)/i);
  if (answerMatch) {
    answerText = answerMatch[1];
    bodyText = bodyText.replace(answerMatch[0], "");
  }

  // --- Extract 答案：X ---
  if (!answerText) {
    const m = bodyText.match(/答案[：:]\s*([A-H]+)/i);
    if (m) {
      answerText = m[1];
      bodyText = bodyText.replace(m[0], "");
    }
  }

  // --- Split at 解析 marker ---
  let analysis: string | null = null;
  const analysisIdx = bodyText.search(/解析\s*[：:]/);
  if (analysisIdx !== -1) {
    const after = bodyText.slice(analysisIdx);
    const rest = after.replace(/^解析\s*[：:]\s*/, "");
    // Analysis ends at next 第X题 marker, answer marker, or end
    const endIdx = rest.search(/第\s*\d+\s*题|✅|答案[：:]/);
    analysis = (endIdx === -1 ? rest : rest.slice(0, endIdx)).trim();
    bodyText = bodyText.slice(0, analysisIdx).trim();
  }

  // --- Detect options by finding all [A-H]. markers ---
  // Use a scan approach: find positions of all option markers
  const markers: Array<{ letter: string; start: number; end: number }> = [];
  let m: RegExpExecArray | null;
  const markerRe = new RegExp(OPTION_MARKER_RE.source, "g");
  while ((m = markerRe.exec(bodyText)) !== null) {
    markers.push({ letter: m[1], start: m.index, end: m.index + m[0].length });
  }

  // Only treat as choice if there are enough sequential option markers (A, B, C, ...)
  // and the first marker is A or the letters form a consecutive sequence
  const hasOptions =
    markers.length >= 2 &&
    (markers[0].letter === "A" ||
      markers.every(
        (mk, i) =>
          i === 0 ||
          mk.letter.charCodeAt(0) === markers[i - 1].letter.charCodeAt(0) + 1,
      ));

  const questionType: QuestionType = hasOptions ? "choice" : "short_answer";

  // --- Extract question content ---
  let contentText: string;
  const optionValues: Record<string, string> = {};

  if (hasOptions) {
    // Content is everything before the first option marker
    contentText = bodyText.slice(0, markers[0].start).trim();
    // Clean trailing colon
    contentText = contentText.replace(/[：:]\s*$/, "").trim();

    // Extract option values: text between consecutive markers
    for (let i = 0; i < markers.length; i++) {
      const valStart = markers[i].end;
      const valEnd = i < markers.length - 1 ? markers[i + 1].start : bodyText.length;
      const raw = bodyText.slice(valStart, valEnd).trim();
      optionValues[markers[i].letter] = raw;
    }
  } else {
    contentText = bodyText;
  }

  // Clean up content
  contentText = contentText.replace(/——.+$/, "").trim();
  if (!contentText && !hasOptions) return null;

  // --- Try to extract answer from analysis text (heuristic) ---
  // Don't auto-remove the "未识别到答案" issue — the heuristic may be wrong;
  // instead just set answer_text for teacher review convenience.
  if (!answerText && analysis) {
    const hints: Array<RegExp> = [
      // Strong signals: explicit answer markers
      /[故应则均]+[应]?[选]择?\s*([A-H])/,
      /答案[为是]\s*([A-H])/,
      /正确选项[为是]?\s*([A-H])/,
      /正确答案[为是]?\s*([A-H])/,
      /应?选择\s*([A-H])[项]?\s*[，。]/,
      // （X）only when preceded by "正确"/"首选" indicators
      /(?:正确|首选)[^。]*(?:[（(]\s*([A-H])\s*[）)])/,
      // "选X。" at sentence end
      /选\s*([A-H])\s*[。，]/,
    ];
    for (const hint of hints) {
      const m = analysis.match(hint);
      if (m) {
        answerText = m[1];
        break;
      }
    }
  }

  const draftId = `inline-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const issues: string[] = [];
  if (!answerText) issues.push("未识别到答案");
  if (hasOptions && markers.length < 2) issues.push("选择题选项不足");

  return {
    draft_id: draftId,
    raw_text: cleaned,
    title: generateImportQuestionTitle(contentText),
    type: questionType,
    content_text: contentText,
    options: hasOptions ? { ...optionValues } : null,
    answer_text: answerText,
    analysis,
    difficulty: 3,
    segment_source: "client-inline",
    type_confidence: "high",
    boundary_confidence: "high",
    issues,
    review_status: "pending",
    review_required: issues.length > 0,
  };
}

export function parseInlineExamQuestions(rawText: string): QuestionImportDraft[] {
  // Split text into question blocks using 第 X 题 markers
  const blocks: string[] = [];
  let match: RegExpExecArray | null;
  let lastEnd = 0;

  const re = new RegExp(INLINE_QUESTION_RE.source, "g");
  while ((match = re.exec(rawText)) !== null) {
    if (blocks.length > 0) {
      blocks[blocks.length - 1] += rawText.slice(lastEnd, match.index);
    }
    blocks.push(match[0]);
    lastEnd = match.index + match[0].length;
  }
  if (blocks.length > 0) {
    blocks[blocks.length - 1] += rawText.slice(lastEnd);
  }

  const drafts: QuestionImportDraft[] = [];
  for (const block of blocks) {
    const body = block.replace(/^第\s*\d+\s*题\s*[：:.]?\s*/, "").trim();
    if (!body) continue;
    const draft = parseInlineBlock(body);
    if (draft) drafts.push(draft);
  }

  return drafts;
}

export function detectInlineExamFormat(rawText: string): boolean {
  let count = 0;
  const re = new RegExp(INLINE_QUESTION_RE.source, "g");
  while (re.exec(rawText) !== null) count += 1;
  if (count < 2) return false;
  const sample = rawText.slice(0, 5000);
  return /[A-E][.、．]\s*\S/.test(sample) && /解析\s*[：:]/.test(sample);
}

export function exceedsBackendImportLimits(
  _rawText: string,
  _images: unknown[] = [],
): boolean {
  return false;
}

// ============================================================
// JSON question import parser
// ============================================================

interface JsonQuestionImage {
  page?: number;
  source?: string;
  filename?: string;
  url?: string;
  position?: string;
  description?: string;
}

interface JsonQuestion {
  id?: string | number;
  type?: string;
  question_type?: string;
  content?: string | {
    text?: string;
    html?: string;
    description?: string;
    images?: JsonQuestionImage[];
    tables?: unknown;
  };
  content_text?: string;
  content_html?: string;
  title?: string;
  options?: Record<string, unknown> | unknown[];
  answer?: unknown;
  answer_text?: string;
  answer_html?: string;
  analysis?: string;
  difficulty?: number | string;
  score?: number;
  // 题干原文标注的知识点名称（尚未匹配到题库知识点）。
  knowledge_point_names?: unknown;
  images?: JsonQuestionImage[];
  tables?: unknown;
}

const JSON_TYPE_MAP: Record<string, QuestionType> = {
  single_choice: "choice",
  multiple_choice: "choice",
  choice: "choice",
  true_false: "true_false",
  fill_in: "fill_in",
  short_answer: "short_answer",
  essay: "essay",
  code: "code",
};

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function jsonAnswerValue(value: unknown, separator: string): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "boolean" || typeof value === "number") return String(value);
  if (Array.isArray(value)) {
    const parts = value.map((part) => jsonAnswerValue(part, separator));
    return parts.every((part): part is string => part !== null)
      ? parts.join(separator)
      : null;
  }
  return null;
}

function buildJsonAnswerPayload(
  type: QuestionType,
  answer: JsonQuestion["answer"],
): string | null {
  const separator = type === "fill_in" ? "；" : "、";
  if (!isJsonRecord(answer)) return jsonAnswerValue(answer, separator);
  if (answer.correct !== undefined) return jsonAnswerValue(answer.correct, separator);
  if (answer.points !== undefined) return jsonAnswerValue(answer.points, "\n");
  if (answer.code !== undefined) return jsonAnswerValue(answer.code, "\n");
  if (answer.text !== undefined) return jsonAnswerValue(answer.text, "\n");
  if (answer.value !== undefined) return jsonAnswerValue(answer.value, separator);
  if (typeof answer.html === "string") return htmlToImportText(answer.html).trim();
  return null;
}

function mapJsonImages(images: JsonQuestionImage[]): QuestionImportImageInput[] {
  return images.map((img, i) => ({
    image_id: `json-img-${(img.filename || img.url || String(i)).replace(/[^a-zA-Z0-9]/g, "-")}-${i}`,
    url: img.url || img.filename || "", // filename is a placeholder until ZIP images are uploaded
    order: i + 1,
    page: img.page,
    alt: img.description || img.filename || "题目图片",
  }));
}

/** JSON 题目的知识点名称上限：与题库导出的标注保持一致（后端匹配时最多挂 3 个）。 */
const MAX_JSON_KNOWLEDGE_POINT_NAMES = 6;

/**
 * 解析 JSON 题目里的知识点名称。
 *
 * 支持数组，也支持用 、，；/| 等分隔的字符串；去重后最多保留 6 个。
 * 这些名称是「原文标注」，入库时由后端按名称匹配知识点树。
 */
export function parseJsonKnowledgePointNames(value: unknown): string[] {
  const rawItems: unknown[] = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[、,，;；/|｜\n]/)
      : [];
  const names: string[] = [];
  for (const raw of rawItems) {
    if (raw === null || raw === undefined) continue;
    if (typeof raw !== "string" && typeof raw !== "number") continue;
    const name = String(raw).trim();
    if (!name || names.includes(name)) continue;
    names.push(name);
    if (names.length >= MAX_JSON_KNOWLEDGE_POINT_NAMES) break;
  }
  return names;
}

export function structuredJsonText(rawText: string): string | null {
  const trimmed = rawText.replace(/^\uFEFF/, "").trim();
  const fenced = trimmed.match(/^```json\s*\n([\s\S]*?)\n```$/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  if (!candidate.startsWith("{") && !candidate.startsWith("[")) return null;
  try {
    const parsed = JSON.parse(candidate);
    return parsed && typeof parsed === "object" ? candidate : null;
  } catch {
    return null;
  }
}

/** 把 JSON 里的表格（二维数组 / {rows: [...]}）渲染成 HTML 表格。 */
function normalizeJsonTableRows(table: unknown): string[][] {
  const toRow = (row: unknown): string[] =>
    Array.isArray(row) ? row.map((cell) => String(cell ?? "").trim()) : [];
  if (Array.isArray(table)) {
    return table.map(toRow).filter((row) => row.length > 0);
  }
  if (isJsonRecord(table) && Array.isArray(table.rows)) {
    return (table.rows as unknown[]).map(toRow).filter((row) => row.length > 0);
  }
  return [];
}

export function buildJsonTablesHtml(tables: unknown): string {
  if (!Array.isArray(tables) || tables.length === 0) return "";
  const rendered: string[] = [];
  for (const table of tables) {
    const rows = normalizeJsonTableRows(table);
    if (rows.length === 0) continue;
    const hasHeader = rows.length > 1;
    const head = hasHeader
      ? `<thead><tr>${rows[0].map((cell) => `<th>${escapeHtml(cell)}</th>`).join("")}</tr></thead>`
      : "";
    const bodyRows = hasHeader ? rows.slice(1) : rows;
    const body = bodyRows.length
      ? `<tbody>${bodyRows
          .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`)
          .join("")}</tbody>`
      : "";
    rendered.push(`<table class="question-table">${head}${body}</table>`);
  }
  return rendered.join("");
}

export function parseJsonQuestions(
  jsonText: string,
): { drafts: QuestionImportDraft[]; unresolvedImages: JsonQuestionImage[] } {
  const parsed = JSON.parse(jsonText);
  // Support bare arrays, one question, and { questions: [...] } wrappers.
  const rawItems: unknown[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.questions)
      ? parsed.questions
      : [parsed];

  const drafts: QuestionImportDraft[] = [];
  const unresolvedImages: JsonQuestionImage[] = [];

  for (let i = 0; i < rawItems.length; i++) {
    if (!isJsonRecord(rawItems[i])) {
      throw new Error(`第 ${i + 1} 道题不是 JSON 对象`);
    }
    const item = rawItems[i] as JsonQuestion;
    const content = isJsonRecord(item.content) ? item.content : null;
    const contentHtml = typeof item.content_html === "string"
      ? item.content_html
      : typeof content?.html === "string" ? content.html : undefined;
    // 表格：既支持题干 html 里自带的 <table>，也支持 JSON 把表格单独放在
    // tables / content.tables 里（二维数组或 {rows: [...]}）。
    const tablesHtml = contentHtml && /<table/i.test(contentHtml)
      ? ""
      : buildJsonTablesHtml(item.tables ?? content?.tables);
    const contentText = [
      item.content_text,
      typeof item.content === "string" ? item.content : undefined,
      content?.text,
      content?.description,
      contentHtml ? htmlToImportText(contentHtml) : undefined,
      item.title,
    ].find((value): value is string => typeof value === "string" && Boolean(value.trim()))?.trim() ?? "";
    if (!contentText) throw new Error(`第 ${i + 1} 道题缺少题干`);

    const rawType = (typeof item.type === "string" ? item.type :
      typeof item.question_type === "string" ? item.question_type : "").trim().toLowerCase();
    const questionType = rawType
      ? JSON_TYPE_MAP[rawType.replace(/[\s-]+/g, "_")] ??
        Object.entries(TYPE_MAP).find(([label]) => rawType.includes(label))?.[1]
      : undefined;
    if (rawType && !questionType) throw new Error(`第 ${i + 1} 道题题型不受支持`);

    const rawOptions = item.options;
    const options: Record<string, string> = {};
    if (Array.isArray(rawOptions)) {
      rawOptions.forEach((value, optionIndex) => {
        const option = isJsonRecord(value) ? value : null;
        const key = typeof option?.key === "string" ? option.key : String.fromCharCode(65 + optionIndex);
        const text = option ? option.text ?? option.content ?? option.value : value;
        if (typeof text === "string" || typeof text === "number") options[key] = String(text);
      });
    } else if (isJsonRecord(rawOptions)) {
      for (const [key, value] of Object.entries(rawOptions)) {
        const option = isJsonRecord(value) ? value : null;
        const text = option ? option.text ?? option.content ?? option.value : value;
        if (typeof text === "string" || typeof text === "number") options[key] = String(text);
      }
    }
    const resolvedType: QuestionType = questionType ??
      (Object.keys(options).length >= 2 ? "choice" : "short_answer");
    const answerText = typeof item.answer_text === "string"
      ? item.answer_text
      : buildJsonAnswerPayload(resolvedType, item.answer) ??
        (typeof item.answer_html === "string" ? htmlToImportText(item.answer_html).trim() : null);

    // 图片可能写在顶层 images，也可能按 QuestionCreate 形状写在 content.images 里。
    const declaredImages = [
      ...(Array.isArray(item.images) ? item.images : []),
      ...(content && Array.isArray(content.images) ? (content.images as unknown[]) : []),
    ].filter((image): image is JsonQuestionImage =>
      isJsonRecord(image) && (typeof image.filename === "string" || typeof image.url === "string"),
    );
    const images = declaredImages.filter(
      (image, index) =>
        declaredImages.findIndex(
          (other) => (other.filename || other.url) === (image.filename || image.url),
        ) === index,
    );
    unresolvedImages.push(...images.filter((image) => image.filename && !image.url));

    const issues: string[] = [];
    if (!answerText?.trim()) issues.push("未识别到答案");
    if (resolvedType === "choice" && Object.keys(options).length < 2) {
      issues.push("选择题选项不足");
    }

    const rawDifficulty = typeof item.difficulty === "number"
      ? item.difficulty
      : typeof item.difficulty === "string"
        ? (DIFFICULTY_MAP[item.difficulty] ?? Number(item.difficulty))
        : 3;
    const difficulty = Number.isFinite(rawDifficulty) ? Math.min(5, Math.max(1, Math.round(rawDifficulty))) : 3;

    drafts.push({
      draft_id: `json-${i + 1}`,
      raw_text: JSON.stringify(item, null, 2),
      title: typeof item.title === "string" && item.title.trim()
        ? item.title.trim().slice(0, 120)
        : generateImportQuestionTitle(contentText),
      type: resolvedType,
      content_text: contentText,
      ...(contentHtml || tablesHtml
        ? {
            content_html: contentHtml
              ? `${contentHtml}${tablesHtml}`
              : `${buildImportContentHtml(contentText, mapJsonImages(images))}${tablesHtml}`,
          }
        : {}),
      options: Object.keys(options).length >= 2 ? options : null,
      answer_text: answerText,
      ...(typeof item.answer_html === "string" ? { answer_html: item.answer_html } :
        isJsonRecord(item.answer) && typeof item.answer.html === "string"
          ? { answer_html: item.answer.html } : {}),
      analysis: typeof item.analysis === "string" ? item.analysis : null,
      difficulty,
      recognized_knowledge_points: parseJsonKnowledgePointNames(
        item.knowledge_point_names,
      ),
      ...(typeof item.score === "number" && item.score > 0 ? { score: item.score } : {}),
      images: mapJsonImages(images),
      segment_source: "client-json",
      type_confidence: "high",
      boundary_confidence: "high",
      issues,
      review_status: "pending",
      review_required: issues.length > 0 || images.length > 0,
    });
  }

  return { drafts, unresolvedImages };
}


/** 草稿是否缺少答案。 */
export function draftNeedsAnswer(draft: QuestionImportDraft): boolean {
  return !draft.answer_text?.trim();
}

/** 草稿是否缺少解析。 */
export function draftNeedsAnalysis(draft: QuestionImportDraft): boolean {
  return !draft.analysis?.trim();
}

/**
 * 草稿是否缺少知识点。
 *
 * JSON 题库导入（segment_source = "client-json"）带的 knowledge_point_names 是权威标注，
 * 入库时按名称匹配知识点树，不算缺失——否则「仅补齐缺失」会把整批题目都当成缺知识点
 * 而重复调模型。文档识别出的名称只是线索，仍然算缺失、仍要完善。
 */
export function draftNeedsKnowledge(draft: QuestionImportDraft): boolean {
  if ((draft.suggested_knowledge_points?.length ?? 0) > 0) return false;
  const hasRecognizedNames = (draft.recognized_knowledge_points?.length ?? 0) > 0;
  if (draft.segment_source === "client-json" && hasRecognizedNames) return false;
  return true;
}

/**
 * 待导入题目是否都已经关联好知识点。
 *
 * 都关联了（suggested_knowledge_points 非空）时，入库就不必再排后台 AI 匹配：
 * 既省一次模型调用，也避免 AI 按内容"猜"出与用户已确认不一致的知识点。
 * 只要有一道没关联（走名称匹配/AI 补），就必须照常排匹配任务。
 */
export function allImportableDraftsHaveKnowledge(drafts: QuestionImportDraft[]): boolean {
  const importable = drafts.filter(
    (draft) =>
      draft.review_status === "approved" && getBlockingImportIssues(draft).length === 0,
  );
  return (
    importable.length > 0 &&
    importable.every((draft) => (draft.suggested_knowledge_points?.length ?? 0) > 0)
  );
}

/**
 * 按完善方式与范围挑出需要处理的草稿。
 *
 * scope 为 "missing" 时只返回缺失答案/解析/知识点的题目，避免对已完善的题目
 * 重复调用模型；scope 为 "all" 时返回全部草稿（保持原有行为）。
 */
export function selectEnhanceTargets(
  drafts: QuestionImportDraft[],
  mode: EnhanceDraftMode,
  scope: EnhanceScope,
): QuestionImportDraft[] {
  if (scope === "all") return drafts;
  return drafts.filter((draft) => {
    if (mode === "answers") return draftNeedsAnswer(draft);
    if (mode === "analysis") return draftNeedsAnalysis(draft);
    if (mode === "knowledge") return draftNeedsKnowledge(draft);
    return draftNeedsAnswer(draft) || draftNeedsKnowledge(draft);
  });
}
