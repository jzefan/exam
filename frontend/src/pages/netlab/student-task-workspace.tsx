import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { getApiErrorMessage } from "@/lib/api-error";
import {
  labTaskStatus,
  labTimeWindow,
  submitLabTask,
  type labPublicationStatus,
  type StudentLabTaskDetail,
} from "./task-api";

export function StudentTaskWorkspace({
  task,
  status,
}: {
  task: StudentLabTaskDetail;
  status: ReturnType<typeof labPublicationStatus>;
}) {
  const [submission, setSubmission] = useState(task.submission);
  const [report, setReport] = useState(task.submission?.report ?? "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const open = status === "进行中";
  const reportTask = !task.lab_topic;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = report.trim();
    if (!open || !text || saving) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      setSubmission(await submitLabTask(task.id, { score: 0, passed: false, report: text }));
      setMessage("实训记录已提交");
    } catch (cause) {
      setError(getApiErrorMessage(cause, "实训记录提交失败"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col items-start gap-4 p-5 sm:p-8">
      <Button asChild size="sm" variant="outline">
        <Link to="/student/netlab">
          <ArrowLeft data-icon="inline-start" />
          返回实训任务
        </Link>
      </Button>
      <section className="flex w-full flex-col gap-4 rounded-lg border border-border bg-card p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-semibold">{task.title}</h1>
          <Badge role="status" variant="outline">
            {status}
          </Badge>
        </div>
        <div className="text-sm text-muted-foreground">
          <p>
            {task.course_name} · {task.semester_name} · {task.class_name}
          </p>
          <p>{labTimeWindow(task)}</p>
        </div>
        {submission && (
          <p className="text-sm">
            {labTaskStatus(submission)}
            {!reportTask && ` · 最高 ${submission.best_score} 分`}
          </p>
        )}
        {reportTask && open && (
          <form className="flex flex-col items-start gap-3" onSubmit={submit}>
            {task.instructions && (
              <p className="whitespace-pre-wrap break-words text-sm">{task.instructions}</p>
            )}
            <Label htmlFor="lab-task-report">实训记录</Label>
            <Textarea
              id="lab-task-report"
              rows={6}
              maxLength={5000}
              value={report}
              onChange={(event) => setReport(event.target.value)}
              disabled={saving}
              required
            />
            <Button type="submit" size="sm" disabled={!report.trim() || saving}>
              {saving ? "正在提交…" : "提交实训记录"}
            </Button>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            {message && (
              <p role="status" className="text-sm text-muted-foreground">
                {message}
              </p>
            )}
          </form>
        )}
        {!open && submission?.report && (
          <p className="whitespace-pre-wrap break-words text-sm">{submission.report}</p>
        )}
      </section>
    </main>
  );
}
