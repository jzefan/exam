import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageIntroHeader } from "@/components/ui/page-intro-header";
import {
  labPublicationStatus,
  labTasksPath,
  labTaskStatus,
  labTimeWindow,
  useLabClock,
  useLabTaskQuery,
  type StudentLabTask,
} from "./task-api";

export function StudentLabTasksPage() {
  const { data, error, reload } = useLabTaskQuery<StudentLabTask[]>(labTasksPath);
  const now = useLabClock(Boolean(data?.length));
  return (
    <>
      <PageIntroHeader
        title="网络实训"
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/netlab">自主练习</Link>
          </Button>
        }
      />
      <section aria-label="班级实训任务" className="mt-6 flex flex-col gap-3">
        <h2 className="font-semibold">班级实训任务</h2>
        {error && (
          <p role="alert">
            {error}{" "}
            <Button variant="link" onClick={reload}>
              重试
            </Button>
          </p>
        )}
        {!data && !error && (
          <p role="status" className="text-sm text-muted-foreground">
            正在加载实训任务…
          </p>
        )}
        {data?.length === 0 && (
          <p className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
            目前没有班级实训任务。
          </p>
        )}
        {!!data?.length && (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {data.map((task) => {
              const status = labPublicationStatus(task, now);
              const scored = !task.topic.key.startsWith("custom:");
              return (
                <li key={task.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="flex min-w-0 flex-col gap-1">
                    <h3 className="break-words font-medium">{task.title}</h3>
                    <p className="text-sm text-muted-foreground">
                      {task.course_name} · {task.semester_name} · {task.class_name}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span>{labTimeWindow(task)}</span>
                      <Badge variant="outline">{status}</Badge>
                      {task.submission && <span>{labTaskStatus(task.submission)}</span>}
                      {task.submission && scored && <span>最高 {task.submission.best_score} 分</span>}
                    </div>
                  </div>
                  <Button asChild variant="outline" size="sm">
                    <Link to={`/netlab/tasks/${task.id}`}>
                      {status === "进行中" ? "进入实训" : "查看任务"}
                    </Link>
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
