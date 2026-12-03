import { Fragment, useMemo, type ReactNode } from "react";

import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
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

function readAnswerHtml(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html;
  template.content.querySelectorAll("br, p, div, li, pre, h1, h2, h3, h4, h5, h6").forEach((element) => element.after("\n"));
  const images = Array.from(template.content.querySelectorAll("img")).flatMap((image) => {
    const src = uploadedFilePath(image.getAttribute("src") ?? "");
    return src && imageExtension.test(src) ? [{ src, alt: image.getAttribute("alt")?.trim() }] : [];
  });
  return { images, text: template.content.textContent?.trim() ?? "" };
}

export function SubmittedAnswer({ answer, className, children, zoomableImages = false }: {
  answer: Record<string, unknown>;
  className?: string;
  children?: ReactNode;
  zoomableImages?: boolean;
}) {
  const html = typeof answer.html === "string" ? answer.html : "";
  const media = useMemo(() => readAnswerHtml(html), [html]);
  const files = getAnswerAttachments(answer.attachments).flatMap((attachment) => {
    const path = uploadedFilePath(attachment.url);
    return path ? [{ name: attachment.name, path }] : [];
  });
  const images = [...media.images, ...files.flatMap(({ name, path }) =>
    imageExtension.test(path) && !media.images.some((image) => image.src === path) ? [{ src: path, alt: name }] : [],
  )];
  const hasCode = typeof answer.code === "string" && Boolean(answer.code.trim());
  const showText = (!images.length && !files.length) || Boolean(media.text) || hasCode;
  const english = getStudentLocale() === "en";
  const imageLabel = english ? "Answer image" : "作答图片";

  return (
    <>
      {showText ? children ?? (
        <p className={className}><LatexText>{!hasCode && media.text ? media.text : renderAnswerSummary(answer)}</LatexText></p>
      ) : null}
      {images.length > 0 ? (
        <div className="mt-2 flex flex-col items-start gap-2">
          {images.map(({ src, alt }, index) => {
            const key = `${src}-${index}`;
            const imageAlt = alt || imageLabel;
            const thumbnail = (
              <img src={src} alt={imageAlt} loading="lazy"
                className="max-h-96 max-w-full rounded-md border border-border/60 object-contain" />
            );
            if (!zoomableImages) return <Fragment key={key}>{thumbnail}</Fragment>;

            return (
              <Dialog key={key}>
                <DialogTrigger asChild>
                  <button type="button" aria-label={english ? `Enlarge image: ${imageAlt}` : `放大图片：${imageAlt}`}
                    className="block max-w-full cursor-zoom-in rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    {thumbnail}
                  </button>
                </DialogTrigger>
                <DialogContent aria-describedby={undefined}
                  className="w-[calc(100vw-1rem)] max-w-max gap-0 rounded-lg border-0 p-3 pt-10 sm:w-[calc(100vw-2rem)]">
                  <DialogTitle className="sr-only">{english ? "Image preview" : "图片预览"}</DialogTitle>
                  <img src={src} alt={imageAlt} className="mx-auto max-h-[calc(100dvh-5rem)] max-w-full rounded-md object-contain" />
                </DialogContent>
              </Dialog>
            );
          })}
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
