import { useEffect, useState } from "react";
import { getApiErrorMessage } from "@/lib/api-error";
import { apiRequest } from "@/pages/grading/api";

export const surveysPath = "/teacher/surveys";
export const kinds = { text: "文本题", single: "单选题", multiple: "多选题", rating: "评分题" } as const;
export const statuses = { draft: "草稿", open: "收集中", closed: "已结束" } as const;
export const ratingValues = ["1", "2", "3", "4", "5"];

export interface Question {
  id: string;
  prompt: string;
  kind: keyof typeof kinds;
  required: boolean;
  options: string[];
}

export interface SurveyListItem {
  id: string;
  title: string;
  status: keyof typeof statuses;
  updated_at: string;
  response_count: number;
}

export interface PublicSurvey {
  title: string;
  opening_text: string;
  questions: Question[];
}

export interface Survey extends PublicSurvey {
  id: string;
  goal: string;
  revision: number;
  status: keyof typeof statuses;
  share_code: string;
  teacher_notes: string;
  ai_analysis: string;
  analyzed_count: number;
}

export type Suggestion = Omit<Question, "id"> & { rationale: string };
export type Answers = Record<string, string | string[]>;
export interface Results {
  response_count: number;
  questions: Record<string, { answered: number; counts: Record<string, number>; excerpts: string[] }>;
}
export interface AnswerSheet {
  created_at: string;
  answers: Answers;
}

function surveyRequest<T>(path: string, init?: RequestInit): Promise<T> {
  if (!path.startsWith("/public/surveys/")) return apiRequest<T>(path, init);
  return fetch(`/api${path}`, {
    ...init,
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
  }).then(async (response) => {
    if (!response.ok) throw new Error(await response.text());
    return response.status === 204 ? undefined : response.json();
  });
}

export function writeSurvey<T>(path: string, body: unknown, method = "POST") {
  return surveyRequest<T>(path, { method, body: JSON.stringify(body) });
}

export function useSurveyResource<T>(path: string) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ path: string; attempt: number; data?: T; error?: string }>();
  useEffect(() => {
    const controller = new AbortController();
    surveyRequest<T>(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ path, attempt, data });
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setResult({ path, attempt, error: getApiErrorMessage(reason, "加载失败") });
      });
    return () => controller.abort();
  }, [path, attempt]);
  const current = result?.path === path && result.attempt === attempt ? result : undefined;
  return {
    data: current?.data,
    error: current?.error,
    setData: (data: T) => setResult({ path, attempt, data }),
    reload: () => setAttempt((n) => n + 1),
  };
}
