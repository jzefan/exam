import { useEffect, useState } from "react";
import { getApiErrorMessage } from "@/lib/api-error";
import { apiRequest } from "@/pages/grading/api";
import type { NetLabTier, NetLabTopic } from "./types";

export interface LabProgramTopic {
  id: string;
  title: string;
  chapter_title: string;
  description: string;
  sort_order: number;
}

export interface LabProgram {
  id: string;
  name: string;
  description: string;
  category: string;
  kind: string;
  entry_path: string | null;
  is_builtin: boolean;
  topic_count: number;
  associated_course_count: number;
  topics: LabProgramTopic[];
  created_at: string;
}

export interface CourseLabPrograms {
  associated_programs: LabProgram[];
  available_programs: LabProgram[];
}

export interface LabTaskTopic {
  key: string;
  title: string;
  chapter_title: string;
  is_vm: boolean;
}

export interface LabTask {
  id: string;
  class_id: string;
  title: string;
  topic: LabTaskTopic;
  tier: NetLabTier;
  starts_at: string | null;
  due_at: string | null;
  published_at: string;
  closed: boolean;
}

export interface LabTaskClass {
  id: string;
  name: string;
  tier: NetLabTier;
  can_publish: boolean;
}

export interface CourseLabTasks {
  associated_programs: LabProgram[];
  catalog_topics: LabTaskTopic[];
  classes: LabTaskClass[];
  topics_by_tier: Partial<Record<NetLabTier, LabTaskTopic[]>>;
  tasks: LabTask[];
}

export interface LabTaskSubmission {
  best_score: number;
  attempt_count: number;
  submitted_at: string;
  completed_at: string | null;
  report: string | null;
}

export interface StudentLabTask extends LabTask {
  course_name: string;
  semester_name: string;
  class_name: string;
  submission: LabTaskSubmission | null;
}

export interface StudentLabTaskDetail extends StudentLabTask {
  chapter_key: string;
  lab_topic: NetLabTopic | null;
  instructions: string | null;
  user_seed: number;
}

export interface LabTaskResults {
  task: LabTask;
  students: {
    student_id: string;
    student_name: string;
    student_number: string | null;
    former_member: boolean;
    submission: LabTaskSubmission | null;
  }[];
}

export const labTasksPath = "/netlab/tasks";
export const labProgramsPath = "/netlab/programs";

export function fetchLabPrograms() {
  return apiRequest<LabProgram[]>(labProgramsPath);
}

export function createLabProgram(payload: {
  name: string;
  description: string;
  category: string;
  topics: { title: string; chapter_title: string; description: string }[];
}) {
  return apiRequest<LabProgram>(labProgramsPath, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateLabProgram(
  programId: string,
  payload: {
    name?: string;
    description?: string;
    category?: string;
    topics?: { title: string; chapter_title: string; description: string }[];
  },
) {
  return apiRequest<LabProgram>(`${labProgramsPath}/${programId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteLabProgram(programId: string) {
  return apiRequest<void>(`${labProgramsPath}/${programId}`, {
    method: "DELETE",
  });
}

export function fetchCourseLabPrograms(courseId: string) {
  return apiRequest<CourseLabPrograms>(`/netlab/courses/${courseId}/programs`);
}

export function updateCourseLabPrograms(courseId: string, programIds: string[]) {
  return apiRequest<CourseLabPrograms>(`/netlab/courses/${courseId}/programs`, {
    method: "PUT",
    body: JSON.stringify({ program_ids: programIds }),
  });
}

export function courseLabTasksPath(courseId: string, semesterId: string | null) {
  return `/netlab/course-tasks/${courseId}${semesterId ? `/${semesterId}` : ""}`;
}

export function fetchStudentLabTask(taskId: string) {
  return apiRequest<StudentLabTaskDetail>(`${labTasksPath}/${taskId}`);
}

export function publishLabTask(
  path: string,
  payload: {
    class_id: string;
    topic_key: string;
    title: string;
    starts_at: string | null;
    due_at: string;
  },
) {
  return apiRequest<LabTask>(path, { method: "POST", body: JSON.stringify(payload) });
}

export function submitLabTask(
  taskId: string,
  payload: { score: number; passed: boolean; checks?: unknown; report?: string },
) {
  return apiRequest<LabTaskSubmission>(`${labTasksPath}/${taskId}/submissions`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function useLabTaskQuery<T>(path: string) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ path: string; data?: T; error?: string }>();
  useEffect(() => {
    let active = true;
    void apiRequest<T>(path).then(
      (data) => {
        if (active) setResult({ path, data });
      },
      (error) => {
        if (active) setResult({ path, error: getApiErrorMessage(error, "实训数据加载失败") });
      },
    );
    return () => {
      active = false;
    };
  }, [path, revision]);
  return {
    data: result?.path === path ? result.data : undefined,
    error: result?.path === path ? result.error : undefined,
    reload: () => {
      setResult(undefined);
      setRevision((value) => value + 1);
    },
  };
}

const labDateFormat = new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "short" });

export function formatLabDate(value: string) {
  return labDateFormat.format(new Date(value));
}

export function labTaskStatus(submission: LabTaskSubmission | null) {
  if (submission?.completed_at) return "已完成";
  if (submission) return "未通过";
  return "待完成";
}

export function labPublicationStatus(task: LabTask, now: number) {
  if (task.closed || (task.due_at && Date.parse(task.due_at) <= now)) return "已截止";
  if (task.starts_at && now < Date.parse(task.starts_at)) return "未开始";
  return "进行中";
}

export function labTimeWindow(task: LabTask) {
  const start = formatLabDate(task.starts_at ?? task.published_at);
  return task.due_at ? `${start} 至 ${formatLabDate(task.due_at)}` : `${start} 起 · 无截止时间`;
}

export function useLabClock(enabled = true) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return;
    const sync = () => setNow(Date.now());
    sync();
    const timer = window.setInterval(sync, 1000);
    return () => window.clearInterval(timer);
  }, [enabled]);
  return now;
}
