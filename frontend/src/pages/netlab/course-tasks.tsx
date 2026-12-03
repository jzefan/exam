import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, Link2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { getApiErrorMessage } from "@/lib/api-error";
import {
  courseLabTasksPath,
  fetchCourseLabPrograms,
  formatLabDate,
  labPublicationStatus,
  labTaskStatus,
  labTimeWindow,
  publishLabTask,
  updateCourseLabPrograms,
  useLabClock,
  useLabTaskQuery,
  type CourseLabPrograms,
  type CourseLabTasks,
  type LabTask,
  type LabTaskClass,
  type LabTaskResults,
  type LabTaskTopic,
} from "./task-api";

type Publication = { topic: LabTaskTopic; previous?: LabTask };

function PublishTaskDialog({
  path,
  target,
  publication,
  onClose,
  onPublished,
}: {
  path: string;
  target: LabTaskClass;
  publication: Publication;
  onClose: () => void;
  onPublished: (task: LabTask) => void;
}) {
  const { topic, previous } = publication;
  const [title, setTitle] = useState(previous?.title ?? "");
  const [startsAt, setStartsAt] = useState("");
  const [deadline, setDeadline] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const dialogTitle = previous ? (previous.due_at ? "再次发布实训任务" : "发布限时实训任务") : "发布实训任务";
  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!deadline || saving) return;
    if (Date.parse(deadline) <= Math.max(Date.now(), startsAt ? Date.parse(startsAt) : 0)) {
      setError("截止时间须晚于开始时间和当前时间");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const task = await publishLabTask(path, {
        class_id: target.id,
        topic_key: topic.key,
        title,
        starts_at: startsAt ? new Date(startsAt).toISOString() : null,
        due_at: new Date(deadline).toISOString(),
      });
      onPublished(task);
    } catch (cause) {
      setError(getApiErrorMessage(cause, "发布失败，请重试"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{dialogTitle}</DialogTitle>
          <DialogDescription>
            {topic.title} · {target.name}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={publish} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="lab-task-title">任务名称</Label>
            <Input
              id="lab-task-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={topic.title}
              maxLength={180}
              disabled={saving}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="lab-task-start">开始时间（留空立即开放）</Label>
            <Input
              id="lab-task-start"
              type="datetime-local"
              value={startsAt}
              onChange={(event) => setStartsAt(event.target.value)}
              disabled={saving}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="lab-task-deadline">截止时间</Label>
            <Input
              id="lab-task-deadline"
              type="datetime-local"
              value={deadline}
              onChange={(event) => setDeadline(event.target.value)}
              required
              disabled={saving}
            />
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              取消
            </Button>
            <Button type="submit" disabled={!deadline || saving}>
              {saving ? "发布中…" : "发布"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function TaskResults({ path }: { path: string }) {
  const { data, error, reload } = useLabTaskQuery<LabTaskResults>(path);
  if (error)
    return (
      <p role="alert">
        {error}{" "}
        <Button variant="link" onClick={reload}>
          重试
        </Button>
      </p>
    );
  if (!data)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        正在加载实训结果…
      </p>
    );
  const members = data.students.filter((student) => !student.former_member);
  const completed = members.filter((student) => student.submission?.completed_at).length;
  const attempted = members.filter((student) => student.submission).length;
  const reportTask = data.task.topic.key.startsWith("custom:");
  return (
    <section
      aria-label="任务结果"
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{data.task.title}</h3>
        <Button size="sm" variant="outline" onClick={reload}>
          刷新结果
        </Button>
      </div>
      <div className="text-sm text-muted-foreground">
        <p>{labTimeWindow(data.task)}</p>
        <p>
          班级 {members.length} 人 · 已提交 {attempted} 人 · 已完成 {completed} 人
        </p>
      </div>
      {data.students.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>学生</TableHead>
              <TableHead>学号</TableHead>
              <TableHead>状态</TableHead>
              <TableHead>{reportTask ? "实训记录" : "最高分"}</TableHead>
              <TableHead>提交次数</TableHead>
              <TableHead>最近提交</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.students.map((student) => (
              <TableRow key={student.student_id}>
                <TableCell>
                  {student.student_name}
                  {student.former_member && (
                    <span className="ml-2 text-xs text-muted-foreground">历史记录</span>
                  )}
                </TableCell>
                <TableCell>{student.student_number ?? "—"}</TableCell>
                <TableCell>{student.submission ? labTaskStatus(student.submission) : "未提交"}</TableCell>
                <TableCell>
                  {reportTask ? (
                    student.submission?.report ? (
                      <details className="max-w-sm">
                        <summary className="cursor-pointer">查看记录</summary>
                        <p className="mt-1 whitespace-pre-wrap break-words">{student.submission.report}</p>
                      </details>
                    ) : (
                      "—"
                    )
                  ) : (
                    student.submission?.best_score ?? "—"
                  )}
                </TableCell>
                <TableCell>{student.submission?.attempt_count ?? 0}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {student.submission ? formatLabDate(student.submission.submitted_at) : "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <p className="text-sm text-muted-foreground">本班暂无学生。</p>
      )}
    </section>
  );
}

function TaskTopicRow({
  topic,
  history,
  now,
  canPublish,
  onPublish,
  onResults,
}: {
  topic: LabTaskTopic;
  history: LabTask[];
  now: number;
  canPublish: boolean;
  onPublish: (publication: Publication) => void;
  onResults: (taskId: string) => void;
}) {
  const latest = history.find(task => task.due_at && labPublicationStatus(task, now) !== "已截止") ?? history[0];
  const previous = history.filter(task => task.id !== latest?.id);
  const status = latest ? labPublicationStatus(latest, now) : "未发布";
  return (
    <TableRow>
      <TableCell>
        <div className="min-w-40 font-medium">{topic.title}</div>
        <div className="text-xs text-muted-foreground">
          {topic.chapter_title}
          {topic.is_vm ? " · Linux 虚拟机" : ""}
        </div>
        {latest && latest.title !== topic.title && (
          <div className="text-xs text-muted-foreground">{latest.title}</div>
        )}
      </TableCell>
      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
        {latest ? labTimeWindow(latest) : "—"}
        {previous.length > 0 && (
          <details className="mt-1">
            <summary className="cursor-pointer text-xs">历史发布（{previous.length}）</summary>
            <ul className="flex flex-col gap-1 py-1">
              {previous.map((task) => (
                <li key={task.id} className="flex items-center gap-2">
                  <span>
                    {labTimeWindow(task)} · {labPublicationStatus(task, now)}
                  </span>
                  <Button variant="link" size="sm" className="h-auto p-0" onClick={() => onResults(task.id)}>
                    查看结果
                  </Button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </TableCell>
      <TableCell>
        <Badge variant="outline" className="whitespace-nowrap">
          {status}
        </Badge>
      </TableCell>
      <TableCell>
        <div className="flex flex-wrap gap-2">
          {canPublish && (!latest || status === "已截止" || !latest.due_at) && (
            <Button variant="outline" size="sm" onClick={() => onPublish({ topic, previous: latest })}>
              {status === "已截止" ? "再次发布" : latest ? "发布限时任务" : "发布"}
            </Button>
          )}
          {latest && (
            <Button variant="ghost" size="sm" onClick={() => onResults(latest.id)}>
              查看结果
            </Button>
          )}
          {!canPublish && !latest && (
            <span className="whitespace-nowrap text-xs text-muted-foreground">暂不可发布</span>
          )}
        </div>
      </TableCell>
    </TableRow>
  );
}

function AssociateProgramsDialog({
  courseId,
  onClose,
  onSaved,
}: {
  courseId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [data, setData] = useState<CourseLabPrograms | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchCourseLabPrograms(courseId).then(
      (res) => {
        if (!active) return;
        setData(res);
        setSelected(new Set(res.associated_programs.map((p) => p.id)));
      },
      (cause) => {
        if (active) setError(getApiErrorMessage(cause, "加载实训列表失败"));
      },
    );
    return () => {
      active = false;
    };
  }, [courseId]);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleSave() {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await updateCourseLabPrograms(courseId, Array.from(selected));
      onSaved();
    } catch (cause) {
      setError(getApiErrorMessage(cause, "保存关联失败"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>关联实训项目</DialogTitle>
          <DialogDescription>选择要加入本课程的实训项目。</DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : !data ? (
          <p role="status" className="text-sm text-muted-foreground">
            正在加载实训项目…
          </p>
        ) : data.available_programs.length === 0 ? (
          <p className="text-sm text-muted-foreground">暂无可用实训项目，请先前往顶部“实训列表”新建实训。</p>
        ) : (
          <div className="flex max-h-72 flex-col gap-2 overflow-y-auto pr-1">
            {data.available_programs.map((program) => {
              const checked = selected.has(program.id);
              return (
                <label
                  key={program.id}
                  className="flex cursor-pointer items-start gap-3 rounded-md border border-border p-3 hover:bg-accent/30"
                >
                  <Checkbox
                    checked={checked}
                    onCheckedChange={() => toggle(program.id)}
                    disabled={saving}
                    className="mt-0.5"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{program.name}</span>
                      <Badge variant="secondary">{program.category}</Badge>
                      <span className="text-xs text-muted-foreground">{program.topic_count} 个课题</span>
                    </div>
                    {program.description && (
                      <p className="mt-1 text-xs text-muted-foreground">{program.description}</p>
                    )}
                  </div>
                </label>
              );
            })}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button type="button" onClick={handleSave} disabled={!data || saving}>
            {saving ? "保存中…" : "保存关联"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CourseLabTasksPanel({
  courseId,
  semesterId,
}: {
  courseId: string;
  semesterId: string | null;
}) {
  return (
    <SemesterLabTasks key={`${courseId}/${semesterId ?? ""}`} courseId={courseId} semesterId={semesterId} />
  );
}

function SemesterLabTasks({ courseId, semesterId }: { courseId: string; semesterId: string | null }) {
  const path = courseLabTasksPath(courseId, semesterId);
  const { data, error, reload } = useLabTaskQuery<CourseLabTasks>(path);
  const [classId, setClassId] = useState("");
  const [resultTask, setResultTask] = useState<string>();
  const [publication, setPublication] = useState<Publication>();
  const now = useLabClock();
  const [associating, setAssociating] = useState(false);
  const { toast } = useToast();
  if (error)
    return (
      <p role="alert">
        {error}{" "}
        <Button variant="link" onClick={reload}>
          重试
        </Button>
      </p>
    );
  if (!data)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        正在加载班级实训…
      </p>
    );

  const associatedPrograms = data.associated_programs ?? [];
  const target = data.classes.find((item) => item.id === classId) ?? data.classes[0];

  const tasks = target ? data.tasks.filter((task) => task.class_id === target.id) : [];
  const openedTask = tasks.find((task) => task.id === resultTask);
  const allowed = new Set(target ? (data.topics_by_tier[target.tier] ?? []).map((topic) => topic.key) : []);
  const topics = new Map(data.catalog_topics.map((topic) => [topic.key, topic]));
  const releases = new Map<string, LabTask[]>();
  for (const task of tasks) {
    if (!topics.has(task.topic.key)) topics.set(task.topic.key, task.topic);
    const history = releases.get(task.topic.key) ?? [];
    history.push(task);
    releases.set(task.topic.key, history);
  }

  return (
    <section aria-label="班级实训" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">已关联实训</span>
          {associatedPrograms.length ? (
            associatedPrograms.map((prog) => (
              <span key={prog.id} className="inline-flex items-center gap-1.5">
                <Badge variant="secondary">{prog.name}</Badge>
                {prog.entry_path && (
                  <Link
                    to={prog.entry_path}
                    className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                  >
                    进入
                    <ExternalLink size={12} />
                  </Link>
                )}
              </span>
            ))
          ) : (
            <span className="text-muted-foreground">未关联</span>
          )}
        </div>
        <Button size="sm" variant="outline" onClick={() => setAssociating(true)}>
          <Link2 size={14} className="mr-1.5" />
          关联实训
        </Button>
      </div>

      {target ? (
        <div className="flex items-center gap-2">
          <Label htmlFor="lab-task-class">班级</Label>
          <Select
            value={target.id}
            onValueChange={(value) => {
              setClassId(value);
              setResultTask(undefined);
            }}
          >
            <SelectTrigger id="lab-task-class" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {data.classes.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      ) : (
        topics.size > 0 && (
          <p className="text-sm text-muted-foreground">
            {semesterId ? "关联班级后即可发布实训任务。" : "选择学期和班级后即可发布实训任务。"}
          </p>
        )
      )}
      {openedTask ? (
        <>
          <Button variant="ghost" size="sm" className="self-start" onClick={() => setResultTask(undefined)}>
            返回任务列表
          </Button>
          <TaskResults path={`${path}/${openedTask.id}/results`} />
        </>
      ) : topics.size > 0 ? (
        <div className="rounded-lg border border-border bg-card">
          <Table aria-label="实训任务列表">
            <TableHeader>
              <TableRow>
                <TableHead>实训任务</TableHead>
                <TableHead>开放时间</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...topics.values()].map((topic) => (
                <TaskTopicRow
                  key={topic.key}
                  topic={topic}
                  history={releases.get(topic.key) ?? []}
                  now={now}
                  canPublish={Boolean(target?.can_publish && allowed.has(topic.key))}
                  onPublish={setPublication}
                  onResults={setResultTask}
                />
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <p className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">
          {associatedPrograms.length ? "已关联项目暂无实训任务。" : "关联实训项目后即可查看任务列表。"}
        </p>
      )}

      {associating && (
        <AssociateProgramsDialog
          courseId={courseId}
          onClose={() => setAssociating(false)}
          onSaved={() => {
            setAssociating(false);
            toast({ title: "课程实训关联已更新" });
            reload();
          }}
        />
      )}

      {publication && target && (
        <PublishTaskDialog
          path={path}
          target={target}
          publication={publication}
          onClose={() => setPublication(undefined)}
          onPublished={(task) => {
            setPublication(undefined);
            setClassId(task.class_id);
            setResultTask(undefined);
            toast({ title: "实训任务已发布" });
            reload();
          }}
        />
      )}
    </section>
  );
}
