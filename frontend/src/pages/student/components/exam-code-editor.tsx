import { useEffect, useState } from "react";
import Editor, { type EditorProps } from "@monaco-editor/react";

type Props = Omit<EditorProps, "onChange"> & { onChange: (value: string) => void };
type EditorStatus = "loading" | "ready" | "fallback";

const LOAD_TIMEOUT_MS = 5_000;
let runtime: Promise<void> | undefined;
let initialStatus: EditorStatus = "loading";

function loadMonaco() {
  return (runtime ??= import("./monaco-runtime").then(
    () => {
      initialStatus = "ready";
    },
    (error: unknown) => {
      initialStatus = "fallback";
      console.error("Failed to load Monaco for the exam editor", error);
      throw error;
    },
  ));
}

export default function ExamCodeEditor({ onChange, ...props }: Props) {
  const [status, setStatus] = useState<EditorStatus>(() => initialStatus);

  useEffect(() => {
    if (status !== "loading") return;

    let pending = true;
    const finish = (next: EditorStatus) => {
      if (!pending) return;
      pending = false;
      clearTimeout(timeout);
      setStatus(next);
    };
    const timeout = setTimeout(() => {
      initialStatus = "fallback";
      finish("fallback");
    }, LOAD_TIMEOUT_MS);
    void loadMonaco().then(() => finish("ready"), () => finish("fallback"));

    return () => {
      pending = false;
      clearTimeout(timeout);
    };
  }, [status]);

  const loading = <span role="status" className="text-sm text-muted-foreground">正在加载代码编辑器…</span>;
  if (status === "ready") {
    return <Editor {...props} loading={loading} onChange={(value) => onChange(value ?? "")} />;
  }

  const size = { height: props.height ?? "100%", width: props.width ?? "100%" };
  if (status === "loading") {
    return <div className="grid place-items-center" style={size}>{loading}</div>;
  }

  return (
    <div className="flex min-h-0 flex-col bg-background" style={size}>
      <p role="status" className="border-b px-3 py-2 text-xs text-muted-foreground">已切换到纯文本编辑器</p>
      <textarea
        aria-label={props.options?.ariaLabel ?? "代码编辑器"}
        className="min-h-0 flex-1 resize-none bg-transparent px-3 py-2 font-mono text-sm leading-relaxed outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
        value={props.value ?? ""}
        placeholder={props.options?.placeholder}
        readOnly={props.options?.readOnly}
        style={{ tabSize: props.options?.tabSize }}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") event.stopPropagation();
        }}
      />
    </div>
  );
}
