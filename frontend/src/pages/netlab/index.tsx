import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  ClipboardCheck,
  ListTree,
  Lock,
  Moon,
  RotateCcw,
  SlidersHorizontal,
  SquareTerminal,
  Sun,
} from "lucide-react";
import { AUTH_CHANGED_EVENT, getActiveUserId } from "@/lib/active-user";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { getApiErrorMessage } from "@/lib/api-error";
import { fetchNetLabOverview, resetNetLabProgress, submitNetLabProgress } from "./api";
import { ChapterQuizModal } from "./components/ChapterQuizModal";
import { ClassTierManagerModal } from "./components/ClassTierManagerModal";
import {
  CollapseButton,
  GuideSectionCard,
  OperationAndSubmitSection,
  PrincipleSectionCard,
  StarRating,
} from "./components/LabPrimitives";
import { ProtocolAnimationStage } from "./components/ProtocolAnimationStage";
import { getTopicMissionTicket } from "./topic-guides";
import {
  LabCh0101,
  LabCh0102,
  LabCh0103,
  LabCh0201,
  LabCh0202,
  LabCh0203,
  LabCh0301,
  LabCh0302,
  LabCh0303,
} from "./labs/Chapter1To3Labs";
import {
  LabCh0401,
  LabCh0404,
  LabCh0501,
  LabCh0502,
  LabCh0503,
  LabCh0504,
} from "./labs/Chapter4To5Labs";
import {
  LabCh0602,
  LabCh0701,
  LabCh0702,
  LabCh0704,
} from "./labs/Chapter6To7Labs";
import {
  LabCh0304,
  LabCh0305,
  LabCh0402,
  LabCh0403,
  LabCh0405,
  LabCh0406,
} from "./labs/SimulatorAndWiresharkLabs";
import {
  LabCh0505,
  LabCh0506,
  LabCh0601,
  LabCh0603,
  LabCh0604,
  LabCh0703,
} from "./labs/TransportAppSecuritySimLabs";
import type { LabEvaluation, NetLabOverview, NetLabTier } from "./types";
import { VmWorkspace } from "./vm/VmWorkspace";
import { isVmLesson } from "./vm/lessons";
import { fetchStudentLabTask, labPublicationStatus, labTaskStatus, labTimeWindow, submitLabTask, useLabClock, type StudentLabTaskDetail } from "./task-api";
import { StudentTaskWorkspace } from "./student-task-workspace";

const EMPTY_EVAL: LabEvaluation = {
  passed: false,
  stars: 0,
  score: 0,
  statusText: "请在实验台中完成诊断、配置与探测验证后提交工单",
  metrics: {},
};

const SECTION_TOC = [
  { id: "netlab-sec-principle", num: "01", label: "原理说明与解析" },
  { id: "netlab-sec-uml", num: "02", label: "协议动效演示" },
  { id: "netlab-sec-guide", num: "03", label: "分级工单与线索" },
  { id: "netlab-sec-operation", num: "04", label: "虚拟仿真与记忆闭环" },
];

type NetLabStyleMode = "standard" | "dark";

function readStoredStyleMode(): NetLabStyleMode {
  try {
    const raw = localStorage.getItem(`netlab-style:${getActiveUserId()}`);
    if (raw === "dark" || raw === "standard") return raw;
  } catch {
    // Ignore storage errors and fall back to standard platform style
  }
  return "standard";
}

export function NetLabPage() {
  const { taskId } = useParams<{ taskId: string }>();
  const [userId, setUserId] = useState(getActiveUserId);
  useEffect(() => {
    const syncUser = () => setUserId(getActiveUserId());
    window.addEventListener(AUTH_CHANGED_EVENT, syncUser);
    window.addEventListener("storage", syncUser);
    return () => {
      window.removeEventListener(AUTH_CHANGED_EVENT, syncUser);
      window.removeEventListener("storage", syncUser);
    };
  }, []);
  return <NetLabCourse key={`${userId}:${taskId ?? "practice"}`} taskId={taskId} />;
}

function NetLabCourse({ taskId }: { taskId?: string }) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [styleMode, setStyleMode] = useState<NetLabStyleMode>(() => readStoredStyleMode());
  const [overview, setOverview] = useState<NetLabOverview | null>(null);
  const [task, setTask] = useState<StudentLabTaskDetail | null>(null);
  const [taskError, setTaskError] = useState("");
  const [taskSubmitting, setTaskSubmitting] = useState(false);
  const previewTier = useRef<NetLabTier | undefined>(undefined);
  const overviewRequest = useRef(0);
  const [loading, setLoading] = useState(true);
  const [activeChapterKey, setActiveChapterKey] = useState("ch01");
  const [activeTopicKey, setActiveTopicKey] = useState("");
  const [evaluation, setEvaluation] = useState<LabEvaluation>(EMPTY_EVAL);
  const [submittedResult, setSubmittedResult] = useState<LabEvaluation | null>(null);
  const [hintLevelUsed, setHintLevelUsed] = useState(0);
  const [umlCollapsed, setUmlCollapsed] = useState(false);
  const [quizOpen, setQuizOpen] = useState(false);
  const [tierModalOpen, setTierModalOpen] = useState(false);
  const main = useRef<HTMLElement>(null);
  const selectionVersion = useRef(0);

  const handleChangeStyleMode = useCallback((nextMode: NetLabStyleMode) => {
    setStyleMode(nextMode);
    try {
      const key = `netlab-style:${getActiveUserId()}`;
      if (nextMode === "standard") {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, nextMode);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    const syncStyle = () => setStyleMode(readStoredStyleMode());
    window.addEventListener(AUTH_CHANGED_EVENT, syncStyle);
    window.addEventListener("storage", syncStyle);
    return () => {
      window.removeEventListener(AUTH_CHANGED_EVENT, syncStyle);
      window.removeEventListener("storage", syncStyle);
    };
  }, []);

  const handleEvaluate = useCallback((ev: LabEvaluation) => {
    setEvaluation(ev);
  }, []);

  const loadOverview = useCallback(
    async () => {
      const request = ++overviewRequest.current;
      try {
        if (taskId) {
          setTaskError("");
          const data = await fetchStudentLabTask(taskId);
          if (request === overviewRequest.current) setTask(data);
        } else {
          const data = await fetchNetLabOverview(previewTier.current);
          if (request === overviewRequest.current) setOverview(data);
        }
      } catch (cause) {
        if (request !== overviewRequest.current) return;
        if (taskId) {
          setTaskError(getApiErrorMessage(cause, "实训任务加载失败"));
          return;
        }
        toast({
          title: "加载实训数据失败",
          description: "请检查网络或重新登录后重试",
          variant: "destructive",
        });
      } finally {
        if (request === overviewRequest.current) setLoading(false);
      }
    },
    [taskId, toast],
  );

  useEffect(() => {
    void loadOverview();
    return () => { overviewRequest.current++; };
  }, [loadOverview]);

  const activeTier: NetLabTier = task?.tier ?? overview?.tier_context.active_tier ?? "standard";
  const userSeed = task?.user_seed ?? overview?.tier_context.user_seed ?? 2026;
  const taskClock = useLabClock(Boolean(task));
  const taskStatus = task ? labPublicationStatus(task, taskClock) : null;
  const taskUnavailable = taskStatus !== null && taskStatus !== "进行中";

  const activeChapter = useMemo(
    () => task
      ? { key: task.chapter_key, title: task.topic.chapter_title, topics: task.lab_topic ? [task.lab_topic] : [] }
      : overview?.chapters.find((c) => c.key === activeChapterKey) ?? overview?.chapters[0] ?? null,
    [task, overview, activeChapterKey],
  );

  const activeTopic = useMemo(
    () => activeChapter?.topics.find((t) => t.key === activeTopicKey) ?? activeChapter?.topics[0] ?? null,
    [activeChapter, activeTopicKey],
  );
  const vmTopic = activeTopic?.sim_mode === "linux_vm" && isVmLesson(activeTopic.key) ? activeTopic.key : null;
  const vmChapter = activeChapter?.topics.some(t => t.sim_mode === "linux_vm")
    ? activeChapter : overview?.chapters.find(ch => ch.topics.some(t => t.sim_mode === "linux_vm"));
  const vmEntry = vmChapter?.topics.find(t => t.sim_mode === "linux_vm");
  useEffect(() => {
    if (main.current) main.current.scrollTop = 0;
  }, [activeTopic?.key]);

  // Keep activeTopicKey synchronized when tier filtering changes available topics
  useEffect(() => {
    if (activeChapter && activeTopic && activeTopic.key !== activeTopicKey) {
      setActiveTopicKey(activeTopic.key);
      setEvaluation(EMPTY_EVAL);
      setSubmittedResult(null);
      setHintLevelUsed(0);
    }
  }, [activeChapter, activeTopic, activeTopicKey]);

  const nextTarget = useMemo(() => {
    if (!overview || !activeChapter || !activeTopic) return null;
    const topicIdx = activeChapter.topics.findIndex((t) => t.key === activeTopic.key);
    if (topicIdx >= 0 && topicIdx + 1 < activeChapter.topics.length) {
      return { chapterKey: activeChapter.key, topicKey: activeChapter.topics[topicIdx + 1].key };
    }
    const chIdx = overview.chapters.findIndex((c) => c.key === activeChapter.key);
    if (chIdx >= 0 && chIdx + 1 < overview.chapters.length) {
      const nextCh = overview.chapters[chIdx + 1];
      if (nextCh.topics.length > 0) {
        return { chapterKey: nextCh.key, topicKey: nextCh.topics[0].key };
      }
    }
    return null;
  }, [overview, activeChapter, activeTopic]);

  const selectTopic = (chapterKey: string, topicKey: string) => {
    selectionVersion.current++;
    setActiveChapterKey(chapterKey);
    setActiveTopicKey(topicKey);
    setEvaluation(EMPTY_EVAL);
    setSubmittedResult(null);
    setHintLevelUsed(0);
  };

  const handleGoNextTopic = () => {
    if (!nextTarget) return;
    selectTopic(nextTarget.chapterKey, nextTarget.topicKey);
  };

  const handleSelectChapter = (chapterKey: string) => {
    const ch = overview?.chapters.find((c) => c.key === chapterKey);
    if (ch && ch.topics.length > 0) {
      selectTopic(chapterKey, ch.topics[0].key);
    }
  };

  const handleTeacherSwitchPreviewTier = (tier: NetLabTier) => {
    if (overview?.tier_context.locked) return;
    selectionVersion.current++;
    previewTier.current = tier;
    void loadOverview();
    setSubmittedResult(null);
    setHintLevelUsed(0);
  };

  const handleSaveProgress = async (result: LabEvaluation) => {
    if (!activeChapter || !activeTopic) return false;
    if (task) {
      if (taskUnavailable || taskSubmitting || result === EMPTY_EVAL) return false;
      setTaskSubmitting(true);
      try {
        const submission = await submitLabTask(task.id, {
          score: result.score,
          passed: result.passed,
          ...(vmTopic ? { checks: result.metrics.checks } : {}),
        });
        setTask({ ...task, submission });
        setSubmittedResult(result);
        if (!vmTopic) toast({ title: result.passed ? "实训任务已完成" : "已记录本次结果" });
        return true;
      } catch (cause) {
        const message = getApiErrorMessage(cause, "实训结果提交失败");
        if (vmTopic) throw new Error(message);
        toast({ title: message, variant: "destructive" });
        return false;
      } finally {
        setTaskSubmitting(false);
      }
    }
    const version = selectionVersion.current;
    if (!vmTopic || !result.passed) setSubmittedResult(result);
    if (!result.passed) {
      if (!vmTopic) toast({
        title: "工单尚未达标",
        description: "请对照下方因果对比表或解锁线索排查未达标项",
        variant: "destructive",
      });
      return false;
    }
    try {
      const saved = await submitNetLabProgress({
        chapter_key: activeChapter.key,
        topic_key: activeTopic.key,
        tier: overview?.tier_context.locked ? undefined : activeTier,
        stars: Math.max(1, result.stars),
        score: result.score,
        hint_level_used: hintLevelUsed,
        metrics: result.metrics,
      });
      if (vmTopic && version === selectionVersion.current) setSubmittedResult(result);
      await loadOverview();
      if (!vmTopic) toast({
        title: `工单验收通过 · 已点亮 ${saved.stars} 星`,
        description: "请继续完成下方 1 题变式追问以点亮记忆闭环闪卡",
      });
      return true;
    } catch {
      toast({
        title: "保存进度失败",
        variant: "destructive",
      });
      return false;
    }
  };

  const handleReset = async () => {
    selectionVersion.current++;
    try {
      await resetNetLabProgress(overview?.tier_context.locked ? undefined : activeTier);
      await loadOverview();
      setSubmittedResult(null);
      setHintLevelUsed(0);
      toast({ title: "当前轨道实训进度已重置" });
    } catch {
      toast({ title: "重置进度失败，请重试", variant: "destructive" });
    }
  };

  const scrollToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const missionTicket = useMemo(
    () =>
      activeTopic
        ? getTopicMissionTicket(activeTopic.key, activeTier, userSeed)
        : null,
    [activeTopic, activeTier, userSeed],
  );

  const renderLabCanvas = () => {
    const runtimeProps = {
      tier: activeTier,
      seed: userSeed,
      onEvaluate: handleEvaluate,
    };
    switch (activeTopic?.key) {
      case "ch01_01":
        return <LabCh0101 {...runtimeProps} />;
      case "ch01_02":
        return <LabCh0102 {...runtimeProps} />;
      case "ch01_03":
        return <LabCh0103 {...runtimeProps} />;
      case "ch02_01":
        return <LabCh0201 {...runtimeProps} />;
      case "ch02_02":
        return <LabCh0202 {...runtimeProps} />;
      case "ch02_03":
        return <LabCh0203 {...runtimeProps} />;
      case "ch03_01":
        return <LabCh0301 {...runtimeProps} />;
      case "ch03_02":
        return <LabCh0302 {...runtimeProps} />;
      case "ch03_03":
        return <LabCh0303 {...runtimeProps} />;
      case "ch03_04":
        return <LabCh0304 {...runtimeProps} />;
      case "ch03_05":
        return <LabCh0305 {...runtimeProps} />;
      case "ch04_01":
        return <LabCh0401 {...runtimeProps} />;
      case "ch04_02":
        return <LabCh0402 {...runtimeProps} />;
      case "ch04_03":
        return <LabCh0403 {...runtimeProps} />;
      case "ch04_04":
        return <LabCh0404 {...runtimeProps} />;
      case "ch04_05":
        return <LabCh0405 {...runtimeProps} />;
      case "ch04_06":
        return <LabCh0406 {...runtimeProps} />;
      case "ch05_01":
        return <LabCh0501 {...runtimeProps} />;
      case "ch05_02":
        return <LabCh0502 {...runtimeProps} />;
      case "ch05_03":
        return <LabCh0503 {...runtimeProps} />;
      case "ch05_04":
        return <LabCh0504 {...runtimeProps} />;
      case "ch05_05":
        return <LabCh0505 {...runtimeProps} />;
      case "ch05_06":
        return <LabCh0506 {...runtimeProps} />;
      case "ch06_01":
        return <LabCh0601 {...runtimeProps} />;
      case "ch06_02":
        return <LabCh0602 {...runtimeProps} />;
      case "ch06_03":
        return <LabCh0603 {...runtimeProps} />;
      case "ch06_04":
        return <LabCh0604 {...runtimeProps} />;
      case "ch07_01":
        return <LabCh0701 {...runtimeProps} />;
      case "ch07_02":
        return <LabCh0702 {...runtimeProps} />;
      case "ch07_03":
        return <LabCh0703 {...runtimeProps} />;
      case "ch07_04":
        return <LabCh0704 {...runtimeProps} />;
      default:
        return null;
    }
  };

  if (loading) {
    return (
      <div
        className={cn(
          "flex h-dvh items-center justify-center bg-[#0f1014] text-sm text-zinc-400",
          styleMode === "standard" && "netlab-theme-standard",
        )}
      >
        正在初始化计算机网络虚拟仿真实验台...
      </div>
    );
  }

  if (taskId && !task) {
    return (
      <div className="mx-auto flex max-w-lg flex-col items-start gap-3 p-6">
        <p role="alert">{taskError}</p>
        <button type="button" className="text-sm text-primary underline" onClick={() => navigate("/student/netlab")}>返回实训任务</button>
      </div>
    );
  }
  if (task && taskStatus && (taskUnavailable || !task.lab_topic)) {
    return <StudentTaskWorkspace key={task.id} task={task} status={taskStatus} />;
  }

  const tierCtx = overview?.tier_context;

  return (
    <div
      className={cn(
        "flex h-dvh flex-col overflow-hidden bg-[#0f1014] text-zinc-100",
        styleMode === "standard" && "netlab-theme-standard",
      )}
    >
      {/* Top Header */}
      <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 bg-[#121318] px-4 py-1.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => task ? navigate("/student/netlab") : navigate(-1)}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <ArrowLeft size={15} />
            返回
          </button>
          <span className="hidden truncate text-base font-semibold tracking-tight text-zinc-100 lg:inline">
            计算机网络实训
          </span>

          {/* Plan B Tier Indicator: Locked badge for Students vs Preview + Class Lock Manager for Teachers */}
          {tierCtx ? (
            tierCtx.locked ? (
              <div
                title={tierCtx.lock_source}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/90 px-3 py-1 text-xs text-zinc-200"
              >
                <Lock size={13} className="text-amber-400" />
                <span className="font-medium">{tierCtx.tier_label}</span>
                <span className="rounded bg-amber-400/15 px-1.5 py-0.5 text-xs text-amber-300">
                  {tierCtx.tier_badge}
                </span>
              </div>
            ) : (
              <div className="flex shrink-0 items-center gap-2">
                <div
                  role="group"
                  aria-label="教师预览等级切换"
                  className="inline-flex items-center rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-xs"
                >
                  {tierCtx.available_tiers.map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => handleTeacherSwitchPreviewTier(opt.key)}
                      className={cn(
                        "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                        activeTier === opt.key
                          ? "bg-amber-400/15 text-amber-300 ring-1 ring-amber-400/35"
                          : "text-zinc-400 hover:text-zinc-200",
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {tierCtx.can_manage_tiers ? (
                  <button
                    type="button"
                    onClick={() => setTierModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-amber-400/50 hover:text-amber-300"
                  >
                    <SlidersHorizontal size={13} />
                    <span>班级等级锁定</span>
                  </button>
                ) : null}
              </div>
            )
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {overview ? (
            <div className="hidden items-center gap-2.5 rounded-full border border-zinc-800 bg-zinc-950/70 px-3.5 py-1 font-mono text-xs xl:flex">
              <span className="text-zinc-300">
                课题 <strong className="text-amber-300">{overview.stats.completed_topics}</strong>/{overview.stats.total_topics}
              </span>
              <span className="text-zinc-700">·</span>
              <span className="text-zinc-300">
                <strong className="text-amber-300">{overview.stats.total_stars}</strong>/{overview.stats.max_stars}★
              </span>
              <span className="text-zinc-700">·</span>
              <span className="text-zinc-300">
                闭环 <strong className="text-sky-300">{overview.stats.mastered_challenges}</strong>/{overview.stats.total_topics}
              </span>
              <span className="text-zinc-700">·</span>
              <span className="text-zinc-300">
                测验 <strong className="text-emerald-400">{overview.stats.passed_quizzes}</strong>/{overview.stats.total_quizzes}
              </span>
            </div>
          ) : null}

          {/* Restrained Style Switcher: Standard Platform Style vs Dark Lab Style */}
          <div
            role="group"
            aria-label="界面样式切换"
            className="inline-flex items-center rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-xs"
          >
            <button
              type="button"
              aria-pressed={styleMode === "standard"}
              onClick={() => handleChangeStyleMode("standard")}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors",
                styleMode === "standard"
                  ? "bg-amber-400/15 text-amber-300 ring-1 ring-amber-400/35"
                  : "text-zinc-400 hover:text-zinc-200",
              )}
            >
              <Sun size={13} />
              <span>常规样式</span>
            </button>
            <button
              type="button"
              aria-pressed={styleMode === "dark"}
              onClick={() => handleChangeStyleMode("dark")}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors",
                styleMode === "dark"
                  ? "bg-amber-400/15 text-amber-300 ring-1 ring-amber-400/35"
                  : "text-zinc-400 hover:text-zinc-200",
              )}
            >
              <Moon size={13} />
              <span>深色实验台</span>
            </button>
          </div>

          {!task && <AlertDialog>
            <AlertDialogTrigger asChild>
              <button type="button" aria-label="重置实训进度" title="重置当前轨道进度"
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200">
                <RotateCcw size={13} /><span className="hidden sm:inline">重置进度</span>
              </button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>重置实训进度？</AlertDialogTitle>
                <AlertDialogDescription>当前轨道的实训成绩和章节测验记录将被清除。</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>取消</AlertDialogCancel>
                <AlertDialogAction onClick={() => void handleReset()}>重置进度</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>}
        </div>
      </header>

      {/* Chapter Strip */}
      {!task && <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-zinc-800/80 bg-[#101116] px-4 py-2">
        {overview?.chapters.map((ch) => {
          const isSelected = ch.key === activeChapter?.key;
          const quizPassed = overview.quiz_map[ch.key]?.passed;
          return (
            <button
              key={ch.key}
              type="button"
              onClick={() => handleSelectChapter(ch.key)}
              className={cn(
                "flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm transition-colors",
                isSelected
                  ? "bg-amber-400/15 text-amber-300 ring-1 ring-amber-400/35"
                  : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200",
              )}
            >
              <span className="font-serif italic text-amber-400/80">{ch.order}</span>
              <span className="font-medium">{ch.title}</span>
              {quizPassed ? <CheckCircle2 size={13} className="text-emerald-400" /> : null}
            </button>
          );
        })}
      </div>}

      {/* Main Workspace */}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Left Topic Sidebar */}
        {!task && <aside className="flex w-full shrink-0 flex-row items-center gap-2 border-b border-zinc-800/80 bg-[#111216] px-3 py-1.5 md:w-72 md:flex-col md:items-stretch md:gap-0 md:border-r md:border-b-0 md:p-0">
          <select aria-label="选择实训课题" value={activeTopic?.key ?? ""} onChange={event => activeChapter && selectTopic(activeChapter.key, event.target.value)}
            className="min-w-0 flex-1 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-sm text-zinc-200 md:hidden">
            {activeChapter?.topics.map(topic => <option key={topic.key} value={topic.key}>{topic.order} · {topic.title}</option>)}
          </select>
          <div className="hidden items-center justify-between border-b border-zinc-800/60 px-5 py-3 text-xs font-medium tracking-wider text-zinc-400 md:flex">
            <span>实训课题 · {activeChapter?.title}</span>
            <span className="font-mono text-xs text-zinc-500">
              {tierCtx?.tier_badge}
            </span>
          </div>
          <div className="hidden flex-1 divide-y divide-zinc-800/40 overflow-y-auto md:block">
            {activeChapter?.topics.map((topic) => {
              const isSelected = topic.key === activeTopic?.key;
              const prog = overview?.progress_map[topic.key];
              return (
                <button
                  key={topic.key}
                  type="button"
                  onClick={() => selectTopic(activeChapter.key, topic.key)}
                  className={cn(
                    "flex w-full items-start gap-3 px-4 py-3 text-left transition-colors",
                    isSelected
                      ? "border-l-2 border-amber-400 bg-zinc-900/90"
                      : "border-l-2 border-transparent hover:bg-zinc-900/50",
                  )}
                >
                  <span
                    className={cn(
                      "mt-0.5 font-serif text-base italic leading-none",
                      isSelected ? "text-amber-400" : "text-zinc-600",
                    )}
                  >
                    {topic.order}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className={cn(
                          "truncate text-sm font-medium",
                          isSelected ? "text-zinc-100" : "text-zinc-300",
                        )}
                      >
                        {topic.title}
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        {prog?.challenge_passed ? (
                          <span title="已完成记忆闭环追问" className="inline-flex">
                            <Award size={12} className="text-sky-400" />
                          </span>
                        ) : null}
                        {prog && !topic.is_sandbox ? (
                          <StarRating stars={prog.stars} size={12} />
                        ) : null}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5">
                      {topic.sim_mode === "linux_vm" && <SquareTerminal size={13} aria-label="虚拟机实操" className="shrink-0 text-zinc-400" />}
                      {topic.sim_mode === "topology_sim" ? (
                        <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[0.6875rem] text-emerald-300 ring-1 ring-emerald-500/25">
                          虚拟拓扑+抓包
                        </span>
                      ) : null}
                      <span className="truncate font-serif text-xs italic text-zinc-500">
                        {topic.en_title}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Chapter Quiz Trigger */}
          {activeChapter ? (
            <div className="shrink-0 md:border-t md:border-zinc-800/80 md:p-3">
              <button
                type="button"
                onClick={() => setQuizOpen(true)}
                className="flex w-full items-center justify-between rounded-lg border border-amber-400/30 bg-amber-400/10 px-2 py-1.5 text-sm font-medium text-amber-200 transition-colors hover:bg-amber-400/20 md:px-3 md:py-2"
              >
                <span className="flex items-center gap-2">
                  <ClipboardCheck size={16} />
                  <span className="md:hidden">章节检测</span><span className="hidden md:inline">本章分级检测</span>
                </span>
                <span className="hidden font-mono text-xs md:inline">
                  {overview?.quiz_map[activeChapter.key]?.passed
                    ? `${overview.quiz_map[activeChapter.key].best_score}分 ✓`
                    : "待完成 →"}
                </span>
              </button>
            </div>
          ) : null}
        </aside>}

        {/* Right Interactive Laboratory Stage */}
        <main ref={main} className="min-w-0 flex-1 overflow-y-auto p-4 sm:p-6">
          {activeTopic && missionTicket ? (
            <div className="mx-auto max-w-5xl space-y-5">
              {/* Topic Title Header */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-baseline gap-2.5">
                  {!task && <span className="font-serif text-2xl italic text-amber-400">
                    {activeTopic.order}
                  </span>}
                  <h1 className="text-xl font-semibold text-zinc-100">
                    {task?.title ?? activeTopic.title}
                  </h1>
                  {!task && <span className="font-serif text-sm italic text-zinc-500">
                    {activeTopic.en_title}
                  </span>}
                </div>
                {task && (
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-zinc-400">
                    <span>{task.course_name} · {task.semester_name} · {task.class_name}</span>
                    <span>{labTimeWindow(task)}</span>
                    <span role="status">{labTaskStatus(task.submission)}{task.submission && ` · 最高 ${task.submission.best_score} 分`}</span>
                  </div>
                )}
                <p className="text-sm leading-relaxed text-zinc-400">{activeTopic.summary}</p>
              </div>

              <VmWorkspace topic={vmTopic} tier={activeTier} onSubmit={handleSaveProgress}
                onReset={() => { selectionVersion.current++; setSubmittedResult(null); }} />
              {!vmTopic && (
                <>
                  {/* Sticky Section TOC Jump Bar */}
                  <nav
                    aria-label="本课题内容目录"
                    className="sticky top-0 z-30 flex flex-wrap items-center gap-2 rounded-xl border border-zinc-800/90 bg-[#121318]/95 px-4 py-2.5 shadow-sm backdrop-blur-md"
                  >
                    <span className="inline-flex items-center gap-1.5 pr-1 text-sm font-medium text-zinc-400">
                      <ListTree size={15} className="text-amber-400" />
                      模块目录：
                    </span>
                    {SECTION_TOC.map((sec) => (
                      <button
                        key={sec.id}
                        type="button"
                        onClick={() => scrollToSection(sec.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/80 px-3 py-1.5 text-sm text-zinc-200 transition-colors hover:border-amber-400/40 hover:bg-amber-400/10 hover:text-amber-300"
                      >
                        <span className="font-serif italic text-amber-400">{sec.num}</span>
                        <span>{sec.label}</span>
                      </button>
                    ))}
                    {!task && vmChapter && vmEntry && (
                      <button type="button" onClick={() => selectTopic(vmChapter.key, vmEntry.key)}
                        className="inline-flex items-center gap-1.5 px-2 py-1.5 text-sm text-zinc-300 hover:text-zinc-100">
                        <SquareTerminal size={15} /> Linux 虚拟机
                      </button>
                    )}
                  </nav>

                  {/* 块 01：原理说明与解析 */}
                  <PrincipleSectionCard
                    explanation={missionTicket.explanation}
                    formulas={missionTicket.formulas}
                  />

                  {/* 块 02：协议原理动效演示 */}
                  <section
                    id="netlab-sec-uml"
                    className="scroll-mt-20 space-y-4 rounded-xl border border-zinc-800/85 bg-zinc-900/55 p-5 sm:p-6"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-zinc-800/70 pb-3">
                      <div className="flex items-center gap-2.5">
                        <span className="font-serif text-lg italic text-amber-400">02</span>
                        <h2 className="text-base font-semibold text-zinc-100">
                          协议原理动效演示（双动画切换）
                        </h2>
                      </div>
                      <CollapseButton
                        collapsed={umlCollapsed}
                        onToggle={() => setUmlCollapsed((c) => !c)}
                      />
                    </div>
                    {!umlCollapsed ? (
                      <ProtocolAnimationStage
                        topicKey={activeTopic.key}
                        passed={evaluation.passed}
                      />
                    ) : null}
                  </section>

                  {/* 块 03：分级故障工单、实时检查点与渐进线索 */}
                  <GuideSectionCard
                    tier={activeTier}
                    ticketCode={missionTicket.ticketCode}
                    missionBrief={missionTicket.missionBrief}
                    slaTargets={missionTicket.slaTargets}
                    hints={missionTicket.hints}
                    hintLevelUsed={hintLevelUsed}
                    onUnlockHint={setHintLevelUsed}
                    checks={evaluation.checks}
                  />
                </>
              )}

              {/* 块 04：虚拟仿真操作台 + 因果对比复盘 + 变式追问 + 记忆闪卡 */}
              {!(task && vmTopic) && <OperationAndSubmitSection
                key={`${activeTopic.key}-${activeTier}`}
                topicKey={activeTopic.key}
                tier={activeTier}
                takeawayTitle={activeTopic.takeaway_title}
                takeawayRule={activeTopic.takeaway_rule}
                challengeAlreadyPassed={Boolean(
                  overview?.progress_map[activeTopic.key]?.challenge_passed,
                )}
                submittedResult={submittedResult}
                hintLevelUsed={hintLevelUsed}
                isSandbox={activeTopic.is_sandbox}
                reviewOnly={!!vmTopic}
                includeChallenge={!task}
                submitDisabled={Boolean(task && (taskSubmitting || evaluation === EMPTY_EVAL))}
                savedStars={overview?.progress_map[activeTopic.key]?.stars ?? 0}
                hasNextTopic={!!nextTarget}
                onSubmit={() => void handleSaveProgress(evaluation)}
                onChallengeMastered={() => void loadOverview()}
                onNextTopic={handleGoNextTopic}
              >
                {renderLabCanvas()}
              </OperationAndSubmitSection>}
            </div>
          ) : null}
        </main>
      </div>

      {!task && activeChapter ? (
        <ChapterQuizModal
          chapterKey={activeChapter.key}
          tier={activeTier}
          styleMode={styleMode}
          open={quizOpen}
          onClose={() => setQuizOpen(false)}
          onSubmitted={() => void loadOverview()}
        />
      ) : null}

      <ClassTierManagerModal
        open={tierModalOpen}
        styleMode={styleMode}
        onClose={() => setTierModalOpen(false)}
        onUpdated={() => void loadOverview()}
      />
    </div>
  );
}
