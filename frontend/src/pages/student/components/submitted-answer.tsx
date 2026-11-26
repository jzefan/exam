import { useMemo, type ReactNode } from "react";

import { LatexText } from "@/components/ui/latex-text";

import { getStudentLocale } from "../i18n";
import { getAnswerAttachments, renderAnswerSummary } from "../utils";

const imageExtension = /\.(?:png|jpe?g|gif|webp)$/i;

function uploadedFilePath(source: string): string | null {
  try {
    const url = new URL(source, window.location.origin);
    if (url.origin === window.location.origin && /^\/api\/uploads\/files\/[\w-]+\.(?:png|jpe?g|gif|webp|docx|pdf)$/i.test(url.pathname)) {
      return url.pathname;
    }
  } catch {
    return null;
  }
  return null;
}

function readAnswerImages(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const images = Array.from(template.content.querySelectorAll("img")).flatMap((image) => {
    const src = uploadedFilePath(image.getAttribute("src") ?? "");
    return src && imageExtension.test(src) ? [{ src, alt: image.getAttribute("alt")?.trim() }] : [];
  });
  return { images, hasText: Boolean(template.content.textContent?.trim()) };
}

export function SubmittedAnswer({ answer, className, children }: {
  answer: Record<string, unknown>;
  className?: string;
  children?: ReactNode;
}) {
  const html = typeof answer.html === "string" ? answer.html : "";
  const media = useMemo(() => readAnswerImages(html), [html]);
  const files = getAnswerAttachments(answer.attachments).flatMap((attachment) => {
    const path = uploadedFilePath(attachment.url);
    return path ? [{ name: attachment.name, path }] : [];
  });
  const images = [...media.images, ...files.flatMap(({ name, path }) =>
    imageExtension.test(path) && !media.images.some((image) => image.src === path) ? [{ src: path, alt: name }] : [],
  )];
  const hasCode = typeof answer.code === "string" && Boolean(answer.code.trim());
  const showText = (!images.length && !files.length) || media.hasText || hasCode;
  const imageLabel = getStudentLocale() === "en" ? "Answer image" : "作答图片";

  return (
    <>
      {showText ? children ?? <p className={className}><LatexText>{renderAnswerSummary(answer)}</LatexText></p> : null}
      {images.length > 0 ? (
        <div className="mt-2 flex flex-col items-start gap-2">
          {images.map(({ src, alt }, index) => (
            <img key={`${src}-${index}`} src={src} alt={alt || imageLabel}
              loading="lazy" className="max-h-96 max-w-full rounded-md border border-border/60 object-contain" />
          ))}
        </div>
      ) : null}
      {files.length ? (
        <ul className="mt-2 flex flex-col items-start gap-2">
          {files.map(({ name, path }) => (
            <li key={path}><a href={path} target="_blank" rel="noreferrer" className="text-sm text-primary underline">{name}</a></li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
