export type NetLabTier = "foundation" | "standard" | "advanced";
export type NetLabSimMode = "topology_sim" | "protocol_bench" | "sandbox" | "linux_vm";

export interface NetLabTierOption {
  key: NetLabTier;
  label: string;
  badge: string;
  subtitle: string;
}

export interface NetLabTierContext {
  active_tier: NetLabTier;
  tier_label: string;
  tier_badge: string;
  tier_subtitle: string;
  locked: boolean;
  lock_source: string;
  can_manage_tiers: boolean;
  user_seed: number;
  available_tiers: NetLabTierOption[];
}

export interface NetLabTopic {
  key: string;
  order: string;
  title: string;
  en_title: string;
  summary: string;
  sim_mode: NetLabSimMode;
  is_sandbox: boolean;
  takeaway_title: string;
  takeaway_rule: string;
}

export interface NetLabChapter {
  key: string;
  order: string;
  title: string;
  en_title: string;
  description: string;
  topics: NetLabTopic[];
}

export interface NetLabTopicProgress {
  tier: NetLabTier;
  chapter_key: string;
  topic_key: string;
  stars: number;
  score: number;
  attempt_count: number;
  hint_level_used: number;
  challenge_passed: boolean;
  best_metrics: Record<string, unknown>;
  completed_at: string | null;
}

export interface NetLabQuizStatus {
  chapter_key: string;
  best_score: number;
  passed: boolean;
  attempt_count: number;
  last_submitted_at: string | null;
}

export interface NetLabOverviewStats {
  total_topics: number;
  completed_topics: number;
  mastered_challenges: number;
  total_stars: number;
  max_stars: number;
  passed_quizzes: number;
  total_quizzes: number;
}

export interface NetLabOverview {
  tier_context: NetLabTierContext;
  chapters: NetLabChapter[];
  progress_map: Record<string, NetLabTopicProgress>;
  quiz_map: Record<string, NetLabQuizStatus>;
  stats: NetLabOverviewStats;
}

export interface MicroChallengePublic {
  topic_key: string;
  tier: NetLabTier;
  prompt: string;
  options: string[];
  already_passed: boolean;
}

export interface MicroChallengeSubmitResult {
  topic_key: string;
  tier: NetLabTier;
  is_correct: boolean;
  correct_index: number;
  explanation: string;
  takeaway_title: string;
  takeaway_rule: string;
  challenge_passed: boolean;
}

export interface QuizQuestionPublic {
  id: string;
  prompt: string;
  options: string[];
}

export interface ChapterQuizData {
  chapter_key: string;
  chapter_title: string;
  tier: NetLabTier;
  tier_label: string;
  questions: QuizQuestionPublic[];
}

export interface QuizQuestionResult {
  id: string;
  selected_index: number | null;
  correct_index: number;
  is_correct: boolean;
  explanation: string;
}

export interface QuizSubmitResult {
  chapter_key: string;
  tier: NetLabTier;
  score: number;
  correct_count: number;
  total_count: number;
  passed: boolean;
  results: QuizQuestionResult[];
}

export interface ClassTierItem {
  class_id: string;
  class_name: string;
  student_count: number;
  assigned_tier: NetLabTier | null;
  effective_tier: NetLabTier;
  completed_students: number;
  avg_stars: number;
}

export interface TierManagementOverview {
  org_id: string;
  org_name: string;
  org_default_tier: NetLabTier;
  can_edit_org_default: boolean;
  available_tiers: NetLabTierOption[];
  classes: ClassTierItem[];
}

export interface StateDiffItem {
  label: string;
  before: string;
  after: string;
  ok: boolean;
}

export interface LabCheckItem {
  label: string;
  done: boolean;
  detail?: string;
}

export interface LabEvaluation {
  passed: boolean;
  stars: 0 | 1 | 2 | 3;
  score: number;
  statusText: string;
  metrics: Record<string, unknown>;
  checks?: LabCheckItem[];
  stateDiffs?: StateDiffItem[];
  debriefSummary?: string;
}

export interface LabRuntimeProps {
  tier: NetLabTier;
  seed: number;
  onEvaluate: (evaluation: LabEvaluation) => void;
}
