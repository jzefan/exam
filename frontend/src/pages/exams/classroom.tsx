import { useState } from "react";
import axios from "axios";
import { useOne } from "@refinedev/core";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageIntroHeader } from "@/components/ui/page-intro-header";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api";
import type { IExam, IExamQuestion } from "@/types";
import { ClassroomQuestionEditor, type ClassroomQuestion } from "./classroom-question-editor";
import { ClassroomGradingDialog } from "./classroom-grading-dialog";
import { ClassStudentSelector, type StudentSemesterOption } from "./components/ClassStudentSelector";

export interface ClassroomNavigationState {
  backTo?: string;
  backLabel?: string;
  courseKpId?: string;
  courseName?: string;
  courseSemesterId?: string;
  defaultClassIds?: string[];
  courseSemesters?: StudentSemesterOption[];
  defaultBankName?: string;
  category?: "exam" | "practice";
}

type ClassroomExam = IExam & { questions: IExamQuestion[] };
interface ClassroomGradingSettings {
  enabled: boolean;
  prompt: string;
}
interface ClassroomTeacherState {
  exam: ClassroomExam;
  submissions_by_question: Record<string, number>;
  ai_grading: ClassroomGradingSettings;
}

function classroomErrorMessage(error: unknown, fallback: string) {
  const detail = axios.isAxiosError(error) ? error.response?.data?.detail : null;
  return typeof detail === "string" ? detail : fallback;
}

function ClassroomAIGradingSettings({ examId, settings, refresh }: {
  examId: string;
  settings: ClassroomGradingSettings;
  refresh: () => Promise<unknown>;
}) {
  const [draft, setDraft] = useState<ClassroomGradingSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const current = draft ?? settings;
  const changed = current.enabled !== settings.enabled || current.prompt.trim() !== settings.prompt;

  async function save() {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const { data } = await apiClient.patch<{ queued: number }>(`/api/exams/${examId}/classroom/ai-grading`, current);
      await refresh();
      setDraft(null);
      setNotice(data.queued ? `已安排 ${data.queued} 份答案进行 AI 评分。` : "已保存评分设置。");
    } catch (error) {
      setError(classroomErrorMessage(error, "无法保存评分设置，请重试。"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form aria-label="AI 自动评分设置" className="flex flex-col gap-3 rounded-lg border bg-card p-4"
      onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor="classroom-ai-grading" className="font-semibold">AI 自动评分</Label>
          <p className="text-sm text-muted-foreground">
            {settings.enabled ? "已开启 · 后续提交会自动评分" : "已关闭 · 学生提交后等待教师评分"}
          </p>
        </div>
        <Switch id="classroom-ai-grading" checked={current.enabled} disabled={saving}
          onCheckedChange={(enabled) => { setDraft({ ...current, enabled }); setNotice(""); }} />
      </div>
      {current.enabled ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor="classroom-grading-prompt">练习评分提示词（选填）</Label>
          <Textarea id="classroom-grading-prompt" rows={3} maxLength={4000} value={current.prompt} disabled={saving}
            placeholder="填写本次练习通用的评分要求"
            onChange={(event) => { setDraft({ ...current, prompt: event.target.value }); setNotice(""); }} />
        </div>
      ) : null}
      {changed || notice || error ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          {notice ? <p role="status" className="text-sm text-muted-foreground">{notice}</p> : null}
          {changed ? <Button type="submit" size="sm" disabled={saving}>
            {saving ? "正在保存…" : current.enabled === settings.enabled ? "保存提示词" : current.enabled ? "开启 AI 评分" : "关闭 AI 评分"}
          </Button> : null}
        </div>
      ) : null}
    </form>
  );
}

export function ClassroomCreatePage() {
  const navigate = useNavigate();
  const state = (useLocation().state ?? {}) as ClassroomNavigationState;
  const backTo = state.backTo ?? "/courses";
  const category = state.category ?? "practice";
  const label = category === "exam" ? "考试" : "练习";
  const [title, setTitle] = useState(() => state.courseName ? `${state.courseName}课堂${label}` : "");
  const [studentIds, setStudentIds] = useState<string[]>([]);
  const [semesterId, setSemesterId] = useState(state.courseSemesterId);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function publish(question: ClassroomQuestion) {
    if (publishing) return;
    if (!title.trim() || !studentIds.length) {
      setError(!title.trim() ? `请输入${label}名称。` : "请至少选择一名学生。");
      return;
    }
    setPublishing(true);
    setError(null);
    try {
      const { data } = await apiClient.post<ClassroomExam>("/api/exams/classroom", {
        category,
        title: title.trim(),
        course_kp_id: state.courseKpId,
        course_semester_id: semesterId,
        student_ids: studentIds,
        first_question: question,
      });
      navigate(`/exams/${data.id}/classroom`, { replace: true, state });
    } catch (error) {
      setError(classroomErrorMessage(error, "发布失败，请稍后重试。"));
    } finally {
      setPublishing(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageIntroHeader title={`逐题发布${label}`} backLabel={state.backLabel ?? "返回课程"} onBack={() => navigate(backTo)} />
      {state.courseKpId ? (
        <>
          <div className="space-y-2">
            <Label htmlFor="classroom-title">{label}名称</Label>
            <Input id="classroom-title" className="max-w-lg" value={title} maxLength={200}
              onChange={(event) => setTitle(event.target.value)} />
          </div>
          <section className="space-y-2" aria-label="学生">
            <h2 className="text-sm font-medium">学生</h2>
            <ClassStudentSelector selectedIds={studentIds} onChange={setStudentIds}
              defaultClassIds={state.defaultClassIds} semesterOptions={state.courseSemesters}
              onSemesterChange={(id) => setSemesterId(id ?? state.courseSemesterId)} defaultSupplementCollapsed />
          </section>
          <section className="space-y-2 border-t pt-4" aria-label="第一题">
            <h2 className="text-sm font-medium">第一题</h2>
            <ClassroomQuestionEditor bankName={state.defaultBankName} courseId={state.courseKpId}
              courseName={state.courseName} title={title} publishing={publishing} publishLabel="发布第一题"
              onPublish={(question) => void publish(question)} onCancel={() => navigate(backTo)} />
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          </section>
        </>
      ) : <p className="text-sm text-muted-foreground">请从课程的练习或考试页面进入逐题发布。</p>}
    </div>
  );
}

export function ClassroomTeacherPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const state = (useLocation().state ?? {}) as ClassroomNavigationState;
  const { result, query } = useOne<ClassroomTeacherState>({
    resource: "exams",
    id: `${id}/classroom`,
    queryOptions: {
      enabled: Boolean(id),
      refetchInterval: (query) => query.state.data?.data.exam.status === "ongoing" ? 4000 : false,
    },
  });
  const [editorOpen, setEditorOpen] = useState(false);
  const [gradingQuestion, setGradingQuestion] = useState<IExamQuestion | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const exam = result?.exam;
  const ongoing = exam?.status === "ongoing";
  const backTo = state.backTo ?? (exam?.course_kp_id
    ? `/courses/${exam.course_kp_id}?tab=${exam.category === "exam" ? "exams" : "assignments"}`
    : "/exams");

  async function publish(question: ClassroomQuestion) {
    if (publishing) return;
    setPublishing(true);
    setError(null);
    try {
      await apiClient.post(`/api/exams/${id}/classroom/questions`, { question });
      setEditorOpen(false);
      await query.refetch();
    } catch (error) {
      setError(classroomErrorMessage(error, "发布失败，请稍后重试。"));
    } finally {
      setPublishing(false);
    }
  }

  async function closeClassroom() {
    if (closing || !window.confirm("结束课堂活动后，学生将无法继续提交。确认结束吗？")) return;
    setClosing(true);
    setError(null);
    try {
      await apiClient.patch(`/api/exams/${id}/status`, { status: "closed" });
      await query.refetch();
    } catch (error) {
      setError(classroomErrorMessage(error, "结束活动失败，请稍后重试。"));
    } finally {
      setClosing(false);
    }
  }

  return (
    <div className="space-y-4">
      <PageIntroHeader title={exam?.title ?? "课堂逐题"} backLabel={state.backLabel ?? "返回课程"} onBack={() => navigate(backTo)}
        actions={ongoing ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={closing} onClick={() => void closeClassroom()}>结束活动</Button>
            <Button disabled={closing} onClick={() => { setError(null); setEditorOpen(true); }}><Plus />发布下一题</Button>
          </div>
        ) : null} />
      {exam ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              {ongoing ? "进行中" : "已结束"} · {exam.questions.length} 道题 · 共 {exam.total_score} 分
            </p>
            <div className="flex flex-wrap gap-2">
              {exam.has_gradable_questions && exam.submitted_count > 0 && (exam.category !== "practice" || result?.ai_grading?.enabled) ? (
                <Button size="sm" variant="outline" onClick={() => navigate(`/grading?examId=${id}&mode=candidate`)}>按学生批改</Button>
              ) : null}
              <Button size="sm" variant="outline" onClick={() => navigate(`/exams/${id}/analysis`, {
                state: { backTo: `/exams/${id}/classroom`, backLabel: "返回课堂逐题" },
              })}>成绩分析</Button>
            </div>
          </div>
          {id && exam.category === "practice" && result?.ai_grading ? (
            <ClassroomAIGradingSettings key={id} examId={id} settings={result.ai_grading} refresh={query.refetch} />
          ) : null}
          <ol className="divide-y rounded-lg border">
            {exam.questions.map((question) => (
              <li key={question.question_id}>
                <Button type="button" variant="ghost"
                  className="h-auto w-full flex-wrap justify-between gap-x-4 gap-y-2 whitespace-normal px-4 py-3 text-left"
                  onClick={() => setGradingQuestion(question)}>
                  <span className="min-w-0 break-words">第 {question.order + 1} 题 · {question.question_title}</span>
                  <span className="ml-auto inline-flex items-center gap-2 font-normal text-muted-foreground">
                    {question.score_override ?? question.question_score} 分 · 已交 {result?.submissions_by_question[question.question_id] ?? 0}/{exam.total_students}
                    <ChevronRight data-icon="inline-end" aria-hidden="true" />
                  </span>
                </Button>
              </li>
            ))}
          </ol>
        </>
      ) : <p role={query.isError ? "alert" : "status"} className="text-sm text-muted-foreground">
        {query.isError ? "无法加载课堂活动。" : "正在加载课堂活动…"}
      </p>}
      {!editorOpen && error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {id && gradingQuestion ? (
        <ClassroomGradingDialog key={gradingQuestion.question_id} examId={id} question={gradingQuestion}
          onClose={() => setGradingQuestion(null)} />
      ) : null}
      <Dialog open={editorOpen} onOpenChange={(open) => { if (!publishing) setEditorOpen(open); }}>
        <DialogContent className="max-h-[90dvh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>发布第 {(exam?.questions.length ?? 0) + 1} 题</DialogTitle>
            <DialogDescription>发布后，学生可以在当前活动中作答。</DialogDescription>
          </DialogHeader>
          <ClassroomQuestionEditor bankName={state.defaultBankName} courseId={exam?.course_kp_id}
            courseName={state.courseName} title={exam?.title ?? ""} publishing={publishing} publishLabel="发布这道题"
            onPublish={(question) => void publish(question)} onCancel={() => setEditorOpen(false)} />
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
