import { useEffect, useState, type ReactNode } from "react";
import {
  Award,
  BookMarked,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Lightbulb,
  Sparkles,
  Star,
  XCircle,
} from "lucide-react";
import { LatexText } from "@/components/ui/latex-text";
import { cn } from "@/lib/utils";
import { fetchTopicMicroChallenge, submitTopicMicroChallenge } from "../api";
import type {
  LabCheckItem,
  LabEvaluation,
  MicroChallengePublic,
  MicroChallengeSubmitResult,
  NetLabTier,
} from "../types";

/**
 * Renders text containing LaTeX ($...$), inline code (`...`), **bold**, and “...”.
 */
export function NetLabRichText({
  children,
  className,
}: {
  children: string | null | undefined;
  className?: string;
}) {
  const normalized = (children ?? "").replace(/「([^」]+)」/g, "“$1”");
  const parts = normalized.split(/(\*\*[^*]+\*\*|`[^`]+`|“[^”]+”)/g);
  return (
    <span className={className}>
      {parts.map((part, idx) => {
        if (!part) return null;
        if (part.startsWith("**") && part.endsWith("**")) {
          return (
            <strong key={idx} className="font-semibold text-zinc-100">
              <LatexText>{part.slice(2, -2)}</LatexText>
            </strong>
          );
        }
        if (part.startsWith("`") && part.endsWith("`")) {
          return (
            <code
              key={idx}
              className="rounded border border-zinc-800 bg-zinc-900/90 px-1.5 py-0.5 font-mono text-[0.875em] text-amber-200"
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        if (part.startsWith("“") && part.endsWith("”")) {
          return (
            <strong key={idx} className="font-semibold text-zinc-100">
              <LatexText>{part}</LatexText>
            </strong>
          );
        }
        return <LatexText key={idx}>{part}</LatexText>;
      })}
    </span>
  );
}

export function StarRating({
  stars,
  size = 13,
}: {
  stars: number;
  size?: number;
}) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${stars} 星`}>
      {[1, 2, 3].map((idx) => (
        <Star
          key={idx}
          size={size}
          className={cn(
            idx <= stars
              ? "fill-amber-400 text-amber-400"
              : "fill-transparent text-zinc-700",
          )}
        />
      ))}
    </span>
  );
}

export function LabSlider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = "",
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (val: number) => void;
}) {
  return (
    <label className="block space-y-2">
      <div className="flex items-center justify-between text-sm">
        <span className="text-zinc-300">{label}</span>
        <span className="font-mono font-medium tabular-nums text-amber-300">
          {value}
          {unit ? ` ${unit}` : ""}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-2 w-full cursor-pointer appearance-none rounded-full bg-zinc-800 accent-amber-400"
      />
    </label>
  );
}

export function LabToggleGroup<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label?: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="space-y-2">
      {label ? <div className="text-sm text-zinc-300">{label}</div> : null}
      <div className="inline-flex flex-wrap gap-1 rounded-lg border border-zinc-800 bg-zinc-950/80 p-1">
        {options.map((opt) => (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              value === opt.value
                ? "bg-amber-400/15 text-amber-300 ring-1 ring-amber-400/35"
                : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200",
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function CollapseButton({
  collapsed,
  onToggle,
}: {
  collapsed: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950/80 px-3 py-1 text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200"
    >
      {collapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
      <span>{collapsed ? "展开" : "收起"}</span>
    </button>
  );
}

/** 独立块 1：原理说明与解析（含 LaTeX 公式、默认精炼展示） */
export function PrincipleSectionCard({
  explanation,
  formulas = [],
}: {
  explanation: string;
  formulas?: string[];
}) {
  const [collapsed, setCollapsed] = useState(false);
  const paragraphs = explanation.split(/\n+/).filter(Boolean);
  return (
    <section
      id="netlab-sec-principle"
      className="scroll-mt-20 space-y-4 rounded-xl border border-zinc-800/85 bg-zinc-900/55 p-5 sm:p-6"
    >
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800/70 pb-3">
        <div className="flex items-center gap-2.5">
          <span className="font-serif text-lg italic text-amber-400">01</span>
          <h2 className="text-base font-semibold text-zinc-100">原理说明与解析</h2>
        </div>
        <CollapseButton
          collapsed={collapsed}
          onToggle={() => setCollapsed((c) => !c)}
        />
      </div>

      {!collapsed ? (
        <>
          <div className="space-y-3.5 text-[0.9375rem] leading-7 text-zinc-300">
            {paragraphs.map((para, idx) => (
              <p key={idx}>
                <NetLabRichText>{para}</NetLabRichText>
              </p>
            ))}
          </div>
          {formulas.length > 0 ? (
            <div className="space-y-3 rounded-xl border border-zinc-800/90 bg-zinc-950/85 p-4">
              <div className="text-sm font-semibold tracking-wider text-amber-400/90">
                核心计算公式
              </div>
              <div className="space-y-3">
                {formulas.map((f, idx) => (
                  <div
                    key={idx}
                    className="netlab-formula-box overflow-x-auto rounded-lg border border-zinc-800/60 bg-zinc-900/50 px-4 py-3 text-base leading-relaxed text-amber-200/95 [&_.katex]:text-amber-200"
                  >
                    <LatexText>{f}</LatexText>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

/** 独立块 3：分级实验工单与渐进式提示（无剧透，L1 展示检查点，L2/L3 采用渐进式线索解锁） */
export function GuideSectionCard({
  tier,
  ticketCode,
  missionBrief,
  slaTargets,
  hints,
  hintLevelUsed,
  onUnlockHint,
  checks = [],
}: {
  tier: NetLabTier;
  ticketCode: string;
  missionBrief: string;
  slaTargets: string[];
  hints: [string, string, string];
  hintLevelUsed: number;
  onUnlockHint: (nextLevel: number) => void;
  checks?: LabCheckItem[];
}) {
  const tierBadge =
    tier === "foundation"
      ? { text: "L1 基础实操工单", cls: "border-emerald-500/35 bg-emerald-500/10 text-emerald-300" }
      : tier === "advanced"
        ? { text: "L3 拔尖黑盒挑战工单", cls: "border-rose-500/35 bg-rose-500/10 text-rose-300" }
        : { text: "L2 标准工程排障工单", cls: "border-sky-500/35 bg-sky-500/10 text-sky-300" };

  return (
    <section
      id="netlab-sec-guide"
      className="scroll-mt-20 space-y-4 rounded-xl border border-zinc-800/85 bg-zinc-900/55 p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/70 pb-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="font-serif text-lg italic text-sky-400">03</span>
          <h2 className="text-base font-semibold text-zinc-100">实训任务工单与验收指标</h2>
          <span className={cn("rounded-md border px-2.5 py-0.5 text-xs font-medium", tierBadge.cls)}>
            {tierBadge.text}
          </span>
          <span className="font-mono text-xs text-zinc-500">工单 #{ticketCode}</span>
        </div>

        {/* Progressive Hint Controls */}
        <div className="flex items-center gap-1.5">
          {hintLevelUsed < 3 ? (
            <button
              type="button"
              onClick={() => onUnlockHint(hintLevelUsed + 1)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-amber-400/50 hover:text-amber-300"
            >
              <Lightbulb size={13} className="text-amber-400" />
              <span>
                {hintLevelUsed === 0
                  ? "解锁排查线索 (1/3)"
                  : hintLevelUsed === 1
                    ? "解锁命令/公式提示 (2/3)"
                    : "解锁参考指引 (3/3 · 最高2星)"}
              </span>
            </button>
          ) : (
            <span className="text-xs text-amber-300/85">已展开全部 3 级线索（最高 2 星）</span>
          )}
        </div>
      </div>

      {/* Mission Brief */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-950/75 px-4 py-3.5 text-[0.9375rem] leading-7 text-zinc-200">
        <span className="font-semibold text-amber-300">现场故障/任务描述：</span>
        <NetLabRichText>{missionBrief}</NetLabRichText>
      </div>

      {/* SLA Acceptance Targets + Real-time Checkpoints */}
      <div className="grid gap-3.5 md:grid-cols-2">
        <div className="space-y-2 rounded-lg border border-zinc-800/80 bg-zinc-950/55 p-3.5">
          <div className="text-xs font-semibold text-zinc-400">验收通过条件（SLA 指标）</div>
          <ul className="space-y-2 text-sm leading-6 text-zinc-300">
            {slaTargets.map((item, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="mt-0.5 font-mono text-xs font-semibold text-amber-400">[{idx + 1}]</span>
                <span>
                  <NetLabRichText>{item}</NetLabRichText>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-2 rounded-lg border border-zinc-800/80 bg-zinc-950/55 p-3.5">
          <div className="flex items-center justify-between text-xs font-semibold text-zinc-400">
            <span>实时检查点达成度</span>
            {checks.length > 0 ? (
              <span className="font-mono text-zinc-300">
                {checks.filter((c) => c.done).length}/{checks.length}
              </span>
            ) : null}
          </div>
          {checks.length > 0 ? (
            <div className="space-y-1.5">
              {checks.map((chk, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between gap-2 rounded border border-zinc-800/70 bg-zinc-900/60 px-3 py-2 text-sm"
                >
                  <span className={cn("flex items-center gap-2", chk.done ? "text-emerald-300" : "text-zinc-400")}>
                    <CheckCircle2
                      size={15}
                      className={chk.done ? "shrink-0 text-emerald-400" : "shrink-0 text-zinc-500"}
                    />
                    <span>{chk.label}</span>
                  </span>
                  {chk.detail ? (
                    <span className="shrink-0 font-mono text-xs text-zinc-500">{chk.detail}</span>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <div className="py-3 text-sm text-zinc-500">
              在下方虚拟实验台执行诊断与配置后，系统将实时更新检查项状态。
            </div>
          )}
        </div>
      </div>

      {/* Unlocked Progressive Hints */}
      {hintLevelUsed > 0 ? (
        <div className="space-y-2 rounded-lg border border-amber-400/25 bg-amber-400/5 p-3.5">
          <div className="text-xs font-semibold text-amber-300">已解锁渐进式线索</div>
          {hints.slice(0, hintLevelUsed).map((h, idx) => (
            <div key={idx} className="flex gap-2 text-sm leading-relaxed text-zinc-200">
              <span className="shrink-0 font-mono font-semibold text-amber-400">线索 {idx + 1}:</span>
              <span>
                <NetLabRichText>{h}</NetLabRichText>
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

/** 独立块 4：实验操作、因果对比复盘卡与黄金 30 秒变式追问（四阶记忆闭环） */
export function OperationAndSubmitSection({
  children,
  topicKey,
  tier,
  takeawayTitle,
  takeawayRule,
  challengeAlreadyPassed = false,
  submittedResult,
  hintLevelUsed = 0,
  isSandbox = false,
  reviewOnly = false,
  includeChallenge = true,
  submitDisabled = false,
  savedStars = 0,
  hasNextTopic = false,
  onSubmit,
  onChallengeMastered,
  onNextTopic,
}: {
  children?: ReactNode;
  topicKey: string;
  tier: NetLabTier;
  takeawayTitle: string;
  takeawayRule: string;
  challengeAlreadyPassed?: boolean;
  submittedResult: LabEvaluation | null;
  hintLevelUsed?: number;
  isSandbox?: boolean;
  reviewOnly?: boolean;
  includeChallenge?: boolean;
  submitDisabled?: boolean;
  savedStars?: number;
  hasNextTopic?: boolean;
  onSubmit: () => void;
  onChallengeMastered?: () => void;
  onNextTopic?: () => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [challenge, setChallenge] = useState<MicroChallengePublic | null>(null);
  const [selectedOpt, setSelectedOpt] = useState<number | null>(null);
  const [challengeResult, setChallengeResult] = useState<MicroChallengeSubmitResult | null>(null);
  const [submittingChallenge, setSubmittingChallenge] = useState(false);

  // Reset local challenge state when switching topic or tier
  useEffect(() => {
    setChallenge(null);
    setSelectedOpt(null);
    setChallengeResult(null);
  }, [topicKey, tier]);

  const canReview = includeChallenge && Boolean(submittedResult?.passed || (reviewOnly && savedStars > 0));
  // A recorded VM result also unlocks the challenge after the temporary guest is closed.
  useEffect(() => {
    if (!canReview || isSandbox) return;
    let cancelled = false;
    fetchTopicMicroChallenge(topicKey, tier)
      .then((data) => {
        if (!cancelled) setChallenge(data);
      })
      .catch(() => {
        // Ignore if topic has no challenge
      });
    return () => {
      cancelled = true;
    };
  }, [canReview, isSandbox, topicKey, tier]);

  const handleAnswerChallenge = async () => {
    if (selectedOpt === null) return;
    setSubmittingChallenge(true);
    try {
      const res = await submitTopicMicroChallenge(topicKey, selectedOpt, tier);
      setChallengeResult(res);
      if (res.is_correct) {
        onChallengeMastered?.();
      }
    } finally {
      setSubmittingChallenge(false);
    }
  };

  const effectiveStars =
    submittedResult && hintLevelUsed >= 3
      ? Math.min(2, submittedResult.stars)
      : (submittedResult?.stars ?? 0);

  const showTakeaway =
    isSandbox || challengeAlreadyPassed || Boolean(challengeResult?.challenge_passed);

  if (reviewOnly && !canReview && !challengeAlreadyPassed) return null;
  return (
    <section
      id="netlab-sec-operation"
      className="scroll-mt-20 space-y-4 rounded-xl border border-zinc-800/90 bg-zinc-900/60 p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/70 pb-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {!reviewOnly && <span className="font-serif text-lg italic text-emerald-400">04</span>}
          <h2 className="text-base font-semibold text-zinc-100">
            {reviewOnly ? "课后巩固" : includeChallenge ? "虚拟仿真实验台与闭环验证" : "虚拟仿真实验台"}
          </h2>
          {savedStars > 0 && !isSandbox ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs text-emerald-300 ring-1 ring-emerald-500/25">
              最佳 <StarRating stars={savedStars} size={12} />
            </span>
          ) : null}
          {challengeAlreadyPassed && !isSandbox ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/10 px-2.5 py-0.5 text-xs text-amber-300 ring-1 ring-amber-400/25">
              <Award size={12} /> 记忆闭环已达成
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-3">
          <CollapseButton
            collapsed={collapsed}
            onToggle={() => setCollapsed((c) => !c)}
          />
        </div>
      </div>

      {!collapsed ? (
        <>
          {/* 虚拟实验主画布 */}
          {children && <div>{children}</div>}

          {/* 提交按钮栏 */}
          <div className={cn("space-y-4", !reviewOnly && "border-t border-zinc-800/80 pt-4")}>
            {!reviewOnly && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/80 px-4 py-3.5">
                <div className="min-w-0 flex-1">
                  {submittedResult ? (
                    <div
                      className={cn(
                        "rounded-lg border px-4 py-3 text-sm",
                        submittedResult.passed
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                          : "border-rose-500/40 bg-rose-500/10 text-rose-300",
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-semibold">
                          <span>
                            {submittedResult.passed ? "✓ 工单验收通过" : "✗ 工单尚未达标"}
                          </span>
                          {!isSandbox ? (
                            <span className="inline-flex items-center gap-1.5 font-mono text-xs">
                              <StarRating stars={effectiveStars} size={13} />
                              <span>({submittedResult.score} 分)</span>
                            </span>
                          ) : null}
                        </div>
                        {hasNextTopic && onNextTopic && (showTakeaway || !submittedResult.passed) ? (
                          <button
                            type="button"
                            onClick={onNextTopic}
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900/90 px-3 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:border-amber-400/50 hover:text-amber-300"
                          >
                            进入下一课题 →
                          </button>
                        ) : null}
                      </div>
                      <p className="mt-1.5 font-mono text-[0.8125rem] leading-relaxed opacity-95">
                        {submittedResult.passed
                          ? `验收结论：${submittedResult.statusText}`
                          : `阻塞原因：${submittedResult.statusText}`}
                      </p>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-sm text-zinc-400">
                      <Sparkles size={15} className="shrink-0 text-amber-400" />
                      <span>
                        完成拓扑配置、终端命令或参数调优后，点击右侧{" "}
                        <strong className="font-semibold text-zinc-200">“提交工单验证”</strong> 生成因果对比复盘报告。
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={onSubmit}
                    disabled={submitDisabled}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-4 py-2.5 text-sm font-semibold text-zinc-950 shadow-sm transition-colors hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <CheckCircle2 size={15} />
                    {isSandbox ? "保存实验快照" : "提交工单验证"}
                  </button>
                </div>
              </div>
            )}

            {/* 阶段 3：前后状态对比因果复盘卡 (Diagnostic State Diff) */}
            {submittedResult &&
            (submittedResult.stateDiffs?.length || submittedResult.debriefSummary) ? (
              <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950/85 p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-zinc-100">
                    实验因果复盘对比（修复前初始故障态 vs 当前运行态）
                  </span>
                  <span className="font-mono text-xs text-zinc-500">STATE DIFF</span>
                </div>

                {submittedResult.stateDiffs && submittedResult.stateDiffs.length > 0 ? (
                  <div
                    tabIndex={0}
                    role="region"
                    aria-label="实验前后状态对比表"
                    className="overflow-x-auto rounded-lg border border-zinc-800/90"
                  >
                    <table className="w-full text-left text-sm">
                      <thead className="bg-zinc-900/90 text-xs text-zinc-400">
                        <tr>
                          <th className="px-3.5 py-2.5 font-medium">观测维度</th>
                          <th className="px-3.5 py-2.5 font-medium">初始故障基线</th>
                          <th className="px-3.5 py-2.5 font-medium">当前实验结果</th>
                          <th className="px-3.5 py-2.5 font-medium">状态</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/70 font-mono text-[0.8125rem]">
                        {submittedResult.stateDiffs.map((row, idx) => (
                          <tr key={idx} className="bg-zinc-950/60">
                            <td className="px-3.5 py-2.5 font-sans text-zinc-200">{row.label}</td>
                            <td className="px-3.5 py-2.5 text-zinc-500">{row.before}</td>
                            <td className={cn("px-3.5 py-2.5", row.ok ? "text-emerald-300" : "text-rose-300")}>
                              {row.after}
                            </td>
                            <td className="px-3.5 py-2.5">
                              {row.ok ? (
                                <span className="text-emerald-400">达标 ✓</span>
                              ) : (
                                <span className="text-rose-400">待修正</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}

                {submittedResult.debriefSummary ? (
                  <p className="text-sm leading-7 text-zinc-300">
                    <strong className="text-amber-300">机理解析：</strong>
                    <NetLabRichText>{submittedResult.debriefSummary}</NetLabRichText>
                  </p>
                ) : null}
              </div>
            ) : null}

            {/* 阶段 4：黄金 30 秒反事实变式追问 (Post-Lab Retrieval Practice) */}
            {canReview && challenge && !isSandbox ? (
              <div className="space-y-3.5 rounded-xl border border-amber-400/30 bg-zinc-950/90 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-amber-300">
                    <HelpCircle size={16} />
                    <span>原理提取巩固 · 反事实变式追问（答对解锁本节记忆闪卡）</span>
                  </div>
                  {challenge.already_passed || challengeResult?.challenge_passed ? (
                    <span className="rounded bg-emerald-500/15 px-2.5 py-0.5 text-xs text-emerald-300">
                      已完成巩固 ✓
                    </span>
                  ) : null}
                </div>

                <div className="text-[0.9375rem] font-medium leading-7 text-zinc-100">
                  {challenge.prompt}
                </div>

                <div className="space-y-2">
                  {challenge.options.map((opt, idx) => {
                    const isSelected = selectedOpt === idx;
                    const isRight = challengeResult && challengeResult.correct_index === idx;
                    const isWrongPick =
                      challengeResult && isSelected && !challengeResult.is_correct;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setSelectedOpt(idx);
                          if (challengeResult && !challengeResult.is_correct) {
                            setChallengeResult(null);
                          }
                        }}
                        className={cn(
                          "flex w-full items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-left text-sm leading-relaxed transition-colors",
                          isRight
                            ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-200"
                            : isWrongPick
                              ? "border-rose-500/60 bg-rose-500/15 text-rose-200"
                              : isSelected
                                ? "border-amber-400/60 bg-amber-400/15 text-amber-200"
                                : "border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:border-zinc-700",
                        )}
                      >
                        <span>
                          {String.fromCharCode(65 + idx)}. {opt}
                        </span>
                        {isRight ? <CheckCircle2 size={16} className="shrink-0 text-emerald-400" /> : null}
                        {isWrongPick ? <XCircle size={16} className="shrink-0 text-rose-400" /> : null}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {challengeResult ? (
                    <div
                      className={cn(
                        "flex-1 rounded-lg px-3.5 py-2.5 text-sm leading-relaxed",
                        challengeResult.is_correct
                          ? "bg-emerald-500/10 text-emerald-200"
                          : "bg-rose-500/10 text-rose-200",
                      )}
                    >
                      <strong>{challengeResult.is_correct ? "回答正确：" : "再想一步："}</strong>
                      {challengeResult.explanation}
                    </div>
                  ) : (
                    <span className="text-xs text-zinc-500">
                      结合刚才的实验现象推演边界变化，强化长期记忆锚点。
                    </span>
                  )}

                  {!challengeResult?.is_correct ? (
                    <button
                      type="button"
                      disabled={selectedOpt === null || submittingChallenge}
                      onClick={handleAnswerChallenge}
                      className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {submittingChallenge ? "校验中..." : "核对追问"}
                    </button>
                  ) : hasNextTopic && onNextTopic ? (
                    <button
                      type="button"
                      onClick={onNextTopic}
                      className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-300"
                    >
                      掌握完毕 · 下一课题 →
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* 核心规律记忆闪卡 (Takeaway Memory Flashcard) */}
            {showTakeaway && takeawayRule ? (
              <div className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-4 py-3.5">
                <BookMarked size={18} className="mt-0.5 shrink-0 text-emerald-400" />
                <div className="space-y-1 text-sm">
                  <div className="font-semibold text-emerald-300">
                    核心记忆闪卡 · {takeawayTitle}
                  </div>
                  <p className="leading-relaxed text-zinc-300">{takeawayRule}</p>
                </div>
              </div>
            ) : null}
          </div>
        </>
      ) : null}
    </section>
  );
}

export function MetricTile({
  label,
  value,
  sub,
  tone = "default",
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "default" | "amber" | "emerald" | "rose";
}) {
  const toneClass =
    tone === "amber"
      ? "text-amber-300"
      : tone === "emerald"
        ? "text-emerald-400"
        : tone === "rose"
          ? "text-rose-400"
          : "text-zinc-100";
  return (
    <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/65 px-3.5 py-2.5">
      <div className="text-xs text-zinc-400">{label}</div>
      <div className={cn("mt-0.5 font-mono text-lg font-semibold tabular-nums", toneClass)}>
        {value}
      </div>
      {sub ? <div className="mt-0.5 text-xs text-zinc-500">{sub}</div> : null}
    </div>
  );
}

export function SvgLineChart({
  title,
  series,
  xLabel,
  yLabel,
  height = 190,
}: {
  title: string;
  series: { label: string; color: string; points: { x: number; y: number }[] }[];
  xLabel?: string;
  yLabel?: string;
  height?: number;
}) {
  const width = 460;
  const padL = 46;
  const padR = 18;
  const padT = 20;
  const padB = 32;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const allPoints = series.flatMap((s) => s.points);
  const minX = allPoints.length ? Math.min(...allPoints.map((p) => p.x)) : 0;
  const maxX = allPoints.length ? Math.max(...allPoints.map((p) => p.x)) : 10;
  const maxYRaw = allPoints.length ? Math.max(...allPoints.map((p) => p.y)) : 10;
  const maxY = maxYRaw <= 0 ? 10 : maxYRaw * 1.12;
  const spanX = maxX - minX || 1;

  const sx = (x: number) => padL + ((x - minX) / spanX) * plotW;
  const sy = (y: number) => padT + plotH - (Math.max(0, y) / maxY) * plotH;

  return (
    <div className="netlab-keep-dark rounded-xl border border-zinc-800/80 bg-[#0b0d13] p-3.5">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm font-medium text-zinc-200">{title}</span>
        <div className="flex items-center gap-3">
          {series.map((s) => (
            <span key={s.label} className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: s.color }}
              />
              {s.label}
            </span>
          ))}
        </div>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full overflow-visible">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padT + plotH * (1 - t);
          return (
            <g key={t}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="#27272a"
                strokeDasharray="2 3"
              />
              <text
                x={padL - 6}
                y={y + 3}
                textAnchor="end"
                className="fill-zinc-400 font-mono text-[0.6875rem]"
              >
                {Math.round(maxY * t)}
              </text>
            </g>
          );
        })}
        <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#3f3f46" />
        <line
          x1={padL}
          y1={padT + plotH}
          x2={width - padR}
          y2={padT + plotH}
          stroke="#3f3f46"
        />
        {series.map((s) => {
          const d = s.points
            .map((p, idx) => `${idx === 0 ? "M" : "L"} ${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)}`)
            .join(" ");
          return (
            <g key={s.label}>
              <path d={d} fill="none" stroke={s.color} strokeWidth={2.2} />
              {s.points.length <= 24 &&
                s.points.map((p, idx) => (
                  <circle
                    key={idx}
                    cx={sx(p.x)}
                    cy={sy(p.y)}
                    r={2.8}
                    fill={s.color}
                  />
                ))}
            </g>
          );
        })}
        {xLabel ? (
          <text
            x={padL + plotW / 2}
            y={height - 6}
            textAnchor="middle"
            className="fill-zinc-400 text-xs"
          >
            {xLabel}
          </text>
        ) : null}
        {yLabel ? (
          <text
            x={12}
            y={padT + plotH / 2}
            textAnchor="middle"
            transform={`rotate(-90 12 ${padT + plotH / 2})`}
            className="fill-zinc-400 text-xs"
          >
            {yLabel}
          </text>
        ) : null}
      </svg>
    </div>
  );
}
