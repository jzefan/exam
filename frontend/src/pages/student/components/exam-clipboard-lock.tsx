import type { FormEvent, KeyboardEvent, ReactNode } from "react";

function blockClipboard(event: { preventDefault: () => void; stopPropagation: () => void }) {
  event.preventDefault();
  event.stopPropagation();
}

function blockClipboardShortcut(event: KeyboardEvent, allowPaste: boolean) {
  const key = event.key.toLowerCase();
  const shortcut = event.metaKey || event.ctrlKey;
  const isPaste = (shortcut && key === "v") || (event.shiftKey && key === "insert");
  if ((shortcut && (key === "c" || key === "x")) || (isPaste && !allowPaste)) {
    blockClipboard(event);
  }
}

function blockInsertedClipboard(event: FormEvent) {
  const inputType = (event.nativeEvent as InputEvent).inputType;
  if (inputType === "insertFromPaste" || inputType === "insertFromDrop") {
    blockClipboard(event);
  }
}

export function ExamClipboardLock({
  children,
  className,
  allowImagePaste = false,
  hideHint = false,
}: {
  children: ReactNode;
  className?: string;
  allowImagePaste?: boolean;
  hideHint?: boolean;
}) {
  function isImageEditor(target: EventTarget) {
    return allowImagePaste && target instanceof Element && Boolean(target.closest('.tiptap[contenteditable="true"]'));
  }

  return (
    <div
      className={className}
      onCopyCapture={blockClipboard}
      onCutCapture={blockClipboard}
      onPasteCapture={(event) => {
        const hasImage = isImageEditor(event.target) && Array.from(event.clipboardData?.items ?? [])
          .some((item) => item.kind === "file" && item.type.startsWith("image/"));
        if (!hasImage) blockClipboard(event);
      }}
      onDropCapture={blockClipboard}
      onDragStartCapture={blockClipboard}
      onContextMenuCapture={(event) => { if (!isImageEditor(event.target)) blockClipboard(event); }}
      onKeyDownCapture={(event) => blockClipboardShortcut(event, isImageEditor(event.target))}
      onBeforeInputCapture={blockInsertedClipboard}
    >
      {children}
      {!hideHint && (
        <p className="text-xs text-muted-foreground">{allowImagePaste ? "仅支持粘贴图片" : "不可复制、粘贴"}</p>
      )}
    </div>
  );
}
