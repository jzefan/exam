import { useEffect, useRef, useState } from "react";
import axios from "axios";
import { FileText, Paperclip, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api";
import { getAnswerAttachments } from "../utils";

export interface ClassroomAttachments {
  onPendingChange: (pending: boolean) => void;
}

export function AnswerAttachments({ answer, onChange, classroom }: {
  answer: Record<string, unknown>;
  onChange: (answer: Record<string, unknown>) => void;
  classroom?: ClassroomAttachments;
}) {
  const latest = useRef({ answer, onChange });
  useEffect(() => { latest.current = { answer, onChange }; }, [answer, onChange]);
  const pending = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const attachments = getAnswerAttachments(answer.attachments);
  useEffect(() => () => pending.current?.abort(), []);

  async function upload(file: File) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setUploading(true);
    classroom?.onPendingChange(true);
    setError("");
    const data = new FormData();
    data.append("file", file);
    try {
      const response = await apiClient.post<{ url: string }>("/api/uploads/file", data, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const current = latest.current;
      current.onChange({
        ...current.answer,
        attachments: [...getAnswerAttachments(current.answer.attachments), { name: file.name, url: response.data.url }],
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      const detail = axios.isAxiosError(error) ? error.response?.data?.detail : null;
      setError(typeof detail === "string" ? detail : "附件上传失败，请重试。");
    } finally {
      pending.current = null;
      classroom?.onPendingChange(false);
      if (!controller.signal.aborted) setUploading(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <input ref={input} type="file" className="hidden" aria-label="作答附件"
        accept={classroom ? ".png,.jpg,.jpeg,.gif,.webp,.docx,.pdf" : ".png,.jpg,.jpeg,.gif,.webp,.docx"}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void upload(file);
        }} />
      <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={() => input.current?.click()}>
        <Paperclip data-icon="inline-start" />{uploading ? "上传中…" : "添加附件"}
      </Button>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {attachments.map((attachment) => (
        <div key={attachment.url} className="flex max-w-full items-center gap-2 rounded-md border px-2 text-sm">
          <FileText className="size-4 shrink-0" />
          <span className="truncate">{attachment.name}</span>
          <Button type="button" size="icon" variant="ghost" aria-label={`移除附件 ${attachment.name}`}
            onClick={() => onChange({ ...answer, attachments: attachments.filter((item) => item.url !== attachment.url) })}>
            <X />
          </Button>
        </div>
      ))}
    </div>
  );
}
