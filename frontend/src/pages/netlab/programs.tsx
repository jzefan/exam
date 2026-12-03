import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, Network, Pencil, Plus, Trash2, X } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { getApiErrorMessage } from "@/lib/api-error";
import {
  createLabProgram,
  deleteLabProgram,
  labProgramsPath,
  updateLabProgram,
  useLabTaskQuery,
  type LabProgram,
} from "./task-api";

interface TopicDraft {
  title: string;
  chapter_title: string;
  description: string;
}

function ProgramFormDialog({
  program,
  onClose,
  onSaved,
}: {
  program?: LabProgram;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isEdit = Boolean(program);
  const isBuiltin = program?.kind === "builtin_netlab";
  const [name, setName] = useState(program?.name ?? "");
  const [category, setCategory] = useState(program?.category ?? "通用实训");
  const [description, setDescription] = useState(program?.description ?? "");
  const [topics, setTopics] = useState<TopicDraft[]>(
    program?.topics.map((t) => ({
      title: t.title,
      chapter_title: t.chapter_title,
      description: t.description,
    })) ?? [{ title: "", chapter_title: "实训课题", description: "" }],
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    setError("");
    const validTopics = topics
      .filter((t) => t.title.trim())
      .map((t) => ({
        title: t.title.trim(),
        chapter_title: t.chapter_title.trim() || "实训课题",
        description: t.description.trim(),
      }));
    try {
      if (program) {
        await updateLabProgram(program.id, {
          name: name.trim(),
          category: category.trim() || "通用实训",
          description: description.trim(),
          ...(isBuiltin ? {} : { topics: validTopics }),
        });
      } else {
        await createLabProgram({
          name: name.trim(),
          category: category.trim() || "通用实训",
          description: description.trim(),
          topics: validTopics,
        });
      }
      onSaved();
    } catch (cause) {
      setError(getApiErrorMessage(cause, "保存失败，请重试"));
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
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? "编辑实训" : "新增实训"}</DialogTitle>
          <DialogDescription>
            {isBuiltin ? "修改内置实训展示信息。" : "配置实训项目及其包含的实训课题，关联课程后可发布实训任务。"}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="lab-program-name">实训名称</Label>
              <Input
                id="lab-program-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：操作系统实训"
                maxLength={120}
                required
                disabled={saving}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="lab-program-category">所属分类 / 学科</Label>
              <Input
                id="lab-program-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="例如：计算机类"
                maxLength={80}
                disabled={saving}
              />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="lab-program-desc">简介</Label>
            <Textarea
              id="lab-program-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="简要说明实训内容与目标"
              rows={2}
              maxLength={2000}
              disabled={saving}
            />
          </div>
          {!isBuiltin && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <Label>实训课题</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={saving}
                  onClick={() =>
                    setTopics((prev) => [...prev, { title: "", chapter_title: "实训课题", description: "" }])
                  }
                >
                  <Plus size={14} className="mr-1" />
                  添加课题
                </Button>
              </div>
              <div className="flex flex-col gap-2">
                {topics.map((topic, index) => (
                  <div key={index} className="flex items-start gap-2 rounded-md border border-border p-2.5">
                    <div className="grid flex-1 gap-2 sm:grid-cols-3">
                      <Input
                        value={topic.chapter_title}
                        onChange={(e) =>
                          setTopics((prev) =>
                            prev.map((item, i) => (i === index ? { ...item, chapter_title: e.target.value } : item)),
                          )
                        }
                        placeholder="模块/章节"
                        maxLength={120}
                        disabled={saving}
                      />
                      <Input
                        className="sm:col-span-2"
                        value={topic.title}
                        onChange={(e) =>
                          setTopics((prev) =>
                            prev.map((item, i) => (i === index ? { ...item, title: e.target.value } : item)),
                          )
                        }
                        placeholder="课题名称"
                        maxLength={180}
                        disabled={saving}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="shrink-0 text-muted-foreground hover:text-destructive"
                      aria-label="删除课题"
                      disabled={saving}
                      onClick={() => setTopics((prev) => prev.filter((_, i) => i !== index))}
                    >
                      <X size={15} />
                    </Button>
                  </div>
                ))}
                {topics.length === 0 && (
                  <p className="text-xs text-muted-foreground">暂无课题，可点击上方“添加课题”。</p>
                )}
              </div>
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              取消
            </Button>
            <Button type="submit" disabled={!name.trim() || saving}>
              {saving ? "保存中…" : "保存"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function LabProgramsPage() {
  const { data, error, reload } = useLabTaskQuery<LabProgram[]>(labProgramsPath);
  const [keyword, setKeyword] = useState("");
  const [editing, setEditing] = useState<LabProgram | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<LabProgram | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);
  const { toast } = useToast();

  const filtered = (data ?? []).filter((item) => {
    const q = keyword.trim().toLowerCase();
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q)
    );
  });

  async function confirmDelete() {
    if (!deleting || busyDelete) return;
    setBusyDelete(true);
    try {
      await deleteLabProgram(deleting.id);
      toast({ title: "实训已删除" });
      setDeleting(null);
      reload();
    } catch (cause) {
      toast({ title: getApiErrorMessage(cause, "删除失败"), variant: "destructive" });
    } finally {
      setBusyDelete(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">实训列表</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            管理各课程可用的实训项目；在课程内关联实训后即可发布实训任务。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="搜索实训名称或分类…"
            className="w-52"
          />
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus data-icon="inline-start" />
            新增实训
          </Button>
        </div>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}{" "}
          <Button variant="link" onClick={reload}>
            重试
          </Button>
        </p>
      ) : !data ? (
        <p role="status" className="text-sm text-muted-foreground">
          正在加载实训列表…
        </p>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          {keyword.trim() ? "没有匹配的实训项目。" : "暂无实训项目，点击右上角“新增实训”创建。"}
        </div>
      ) : (
        <div className="divide-y divide-border rounded-lg border border-border bg-card">
          {filtered.map((item) => (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Network size={16} className="shrink-0 text-muted-foreground" />
                  <h2 className="font-medium">{item.name}</h2>
                  <Badge variant="secondary">{item.category}</Badge>
                  {item.is_builtin && <Badge variant="outline">内置仿真</Badge>}
                </div>
                {item.description && (
                  <p className="mt-1 text-sm text-muted-foreground">{item.description}</p>
                )}
                <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                  <span>{item.topic_count} 个实训课题</span>
                  <span>已关联 {item.associated_course_count} 门课程</span>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {item.entry_path && (
                  <Button size="sm" variant="outline" asChild>
                    <Link to={item.entry_path}>
                      进入实训
                      <ExternalLink size={14} className="ml-1" />
                    </Link>
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={() => setEditing(item)}>
                  <Pencil size={14} className="mr-1" />
                  编辑
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive hover:text-destructive"
                  onClick={() => setDeleting(item)}
                >
                  <Trash2 size={14} className="mr-1" />
                  删除
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {(creating || editing) && (
        <ProgramFormDialog
          program={editing ?? undefined}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
          onSaved={() => {
            toast({ title: editing ? "实训已更新" : "实训已创建" });
            setCreating(false);
            setEditing(null);
            reload();
          }}
        />
      )}

      <AlertDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => {
          if (!open && !busyDelete) setDeleting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除实训“{deleting?.name}”？</AlertDialogTitle>
            <AlertDialogDescription>
              删除后将解除该实训与课程的关联，已发布的实训任务记录仍会保留。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busyDelete}>取消</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} disabled={busyDelete}>
              {busyDelete ? "删除中…" : "确认删除"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
