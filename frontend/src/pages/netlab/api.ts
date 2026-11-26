import { apiClient } from "@/lib/api";
import type {
  ChapterQuizData,
  MicroChallengePublic,
  MicroChallengeSubmitResult,
  NetLabOverview,
  NetLabTier,
  NetLabTopicProgress,
  QuizSubmitResult,
  TierManagementOverview,
} from "./types";

export async function fetchNetLabOverview(
  tier?: NetLabTier,
): Promise<NetLabOverview> {
  const { data } = await apiClient.get<NetLabOverview>("/api/netlab/overview", {
    params: tier ? { tier } : undefined,
  });
  return data;
}

export async function submitNetLabProgress(payload: {
  chapter_key: string;
  topic_key: string;
  tier?: NetLabTier;
  stars: number;
  score: number;
  hint_level_used?: number;
  metrics: Record<string, unknown>;
}): Promise<NetLabTopicProgress> {
  const { data } = await apiClient.post<NetLabTopicProgress>(
    "/api/netlab/progress",
    payload,
  );
  return data;
}

export async function fetchTopicMicroChallenge(
  topicKey: string,
  tier?: NetLabTier,
): Promise<MicroChallengePublic> {
  const { data } = await apiClient.get<MicroChallengePublic>(
    `/api/netlab/topics/${topicKey}/challenge`,
    { params: tier ? { tier } : undefined },
  );
  return data;
}

export async function submitTopicMicroChallenge(
  topicKey: string,
  selectedIndex: number,
  tier?: NetLabTier,
): Promise<MicroChallengeSubmitResult> {
  const { data } = await apiClient.post<MicroChallengeSubmitResult>(
    `/api/netlab/topics/${topicKey}/challenge`,
    { selected_index: selectedIndex, tier },
  );
  return data;
}

export async function fetchChapterQuiz(
  chapterKey: string,
  tier?: NetLabTier,
): Promise<ChapterQuizData> {
  const { data } = await apiClient.get<ChapterQuizData>(
    `/api/netlab/chapters/${chapterKey}/quiz`,
    { params: tier ? { tier } : undefined },
  );
  return data;
}

export async function submitChapterQuiz(
  chapterKey: string,
  answers: Record<string, number>,
  tier?: NetLabTier,
): Promise<QuizSubmitResult> {
  const { data } = await apiClient.post<QuizSubmitResult>(
    `/api/netlab/chapters/${chapterKey}/quiz/submit`,
    { answers, tier },
  );
  return data;
}

export async function resetNetLabProgress(tier?: NetLabTier): Promise<void> {
  await apiClient.post("/api/netlab/reset", null, {
    params: tier ? { tier } : undefined,
  });
}

export async function fetchTierManagement(): Promise<TierManagementOverview> {
  const { data } = await apiClient.get<TierManagementOverview>(
    "/api/netlab/tier-management",
  );
  return data;
}

export async function updateOrgDefaultTier(
  defaultTier: NetLabTier,
): Promise<TierManagementOverview> {
  const { data } = await apiClient.put<TierManagementOverview>(
    "/api/netlab/tier-management/org",
    { default_tier: defaultTier },
  );
  return data;
}

export async function updateClassLockedTier(
  classId: string,
  tier: NetLabTier | null,
): Promise<TierManagementOverview> {
  const { data } = await apiClient.put<TierManagementOverview>(
    `/api/netlab/tier-management/classes/${classId}`,
    { tier },
  );
  return data;
}
