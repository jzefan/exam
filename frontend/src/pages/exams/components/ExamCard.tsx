import { useRef, useState, type ReactNode } from "react";
import {
  Clock,
  ClipboardList,
  Download,
  Eye,
  FileCheck,
  FileText,
  GraduationCap,
  Lock,
  MoreHorizontal,
  Pencil,
  PieChart,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { GradingDetailExportFormat } from "@/lib/grading-detail-export";
import { cn } from "@/lib/utils";

import { ExamStatusBadge } from "./ExamStatusBadge";
import { getEffectiveExamStatus } from "../utils";

export interface ExamCardKnowledgePoint {
  id: string;
  name: string;
}

export interface ExamCardData {
  id: string;
  category: string;
  title: string;
  status: string;
  start_time: string | null;
  end_time: string | null;
  total_questions: number;
  total_score: number;
  total_students: number;
  submitted_count: number;
  has_student_history: boolean;
  has_gradable_questions?: boolean;
  knowledge_points: ExamCardKnowledgePoint[];
}

function formatDateTime(iso: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ExamCard({
  exam,
  onView,
  onAnalysis,
  onGrade,
  onGenerateMock,
  onClose,
  onDelete,
  onExport,
  onExportGradingDetails,
  extraBadges,
  extraActions,
  moreActions,
  collapseSecondaryActions = false,
  canManage = true,
  revealActionsOnHover = false,
}: {
  exam: ExamCardData;
  onView: () => void;
  onAnalysis: () => void;
  onGrade?: () => void;
  onGenerateMock?: () => void;
  onClose: () => void;
  onDelete: () => void;
  onExport?: (format: "docx" | "pdf", answers: boolean) => void;
  onExportGradingDetails?: (format: GradingDetailExportFormat) => Promise<void> | void;
  extraBadges?: ReactNode;
  extraActions?: ReactNode;
  moreActions?: ReactNode;
  collapseSecondaryActions?: boolean;
  canManage?: boolean;
  revealActionsOnHover?: boolean;
}) {
  const effectiveStatus = getEffectiveExamStatus(exam);
  const canViewAnalysis =
    effectiveStatus !== "draft" &&
    effectiveStatus !== "upcoming" &&
    exam.submitted_count > 0;
  const categoryLabel = exam.category === "practice" ? "练习" : "考试";
  const categoryBadgeClass =
    exam.category === "practice"
      ? "border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300"
      : "border-blue-500/20 bg-blue-500/10 text-blue-700 dark:text-blue-300";
  const visibleKnowledgePoints = exam.knowledge_points.slice(0, 4);
  const hiddenKnowledgePointCount = Math.max(
    0,
    exam.knowledge_points.length - visibleKnowledgePoints.length,
  );
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [gradingDetailExportFormat, setGradingDetailExportFormat] =
    useState<GradingDetailExportFormat | null>(null);
  const [actionsPinnedByCardClick, setActionsPinnedByCardClick] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const lastMenuOutsideTargetWasInCardRef = useRef(false);
  const keepActionsVisible =
    revealActionsOnHover &&
    (exportMenuOpen || moreMenuOpen || actionsPinnedByCardClick || Boolean(gradingDetailExportFormat));
  const getMenuOutsideTarget = (event: Event) => {
    const originalEvent = (event as CustomEvent<{ originalEvent?: Event }>).detail
      ?.originalEvent;
    return originalEvent?.target ?? event.target;
  };
  const handleMenuInteractOutside = (event: Event) => {
    const target = getMenuOutsideTarget(event);
    const targetIsInCard =
      target instanceof Node && Boolean(cardRef.current?.contains(target));
    lastMenuOutsideTargetWasInCardRef.current = targetIsInCard;
    setActionsPinnedByCardClick(targetIsInCard);
  };
  const handleMenuCloseAutoFocus = (event: Event) => {
    if (!revealActionsOnHover) return;
    if (!lastMenuOutsideTargetWasInCardRef.current) {
      // Outside-card clicks should close the menu without returning focus to the
      // trigger; otherwise focus-within would keep the hidden actions visible.
      event.preventDefault();
    }
    lastMenuOutsideTargetWasInCardRef.current = false;
  };
  const handleExportGradingDetails = async (format: GradingDetailExportFormat) => {
    if (!onExportGradingDetails || gradingDetailExportFormat) return;
    setGradingDetailExportFormat(format);
    setExportMenuOpen(false);
    setMoreMenuOpen(false);
    try {
      await onExportGradingDetails(format);
    } finally {
      setGradingDetailExportFormat(null);
    }
  };
  const exportMenuItems = onExport ? (
    <>
      <DropdownMenuGroup>
        <DropdownMenuLabel className="text-xs">导出 Word</DropdownMenuLabel>
        <DropdownMenuItem onClick={() => onExport("docx", true)}>
          <Download />
          含答案
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onExport("docx", false)}>
          <Download />
          空白试卷
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuLabel className="text-xs">导出 PDF</DropdownMenuLabel>
        <DropdownMenuItem onClick={() => onExport("pdf", true)}>
          <Download />
          含答案
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onExport("pdf", false)}>
          <Download />
          空白试卷
        </DropdownMenuItem>
      </DropdownMenuGroup>
    </>
  ) : null;
  const gradingDetailExportItems = onExportGradingDetails ? (
    <DropdownMenuGroup>
      <DropdownMenuLabel className="text-xs">导出批改明细</DropdownMenuLabel>
      <DropdownMenuItem onClick={() => void handleExportGradingDetails("xlsx")}>
        <FileCheck />
        答题与批改明细（Excel）
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => void handleExportGradingDetails("html")}>
        <FileText />
        答题与批改明细（HTML）
      </DropdownMenuItem>
    </DropdownMenuGroup>
  ) : null;
  const mockMenuItem =
    onGenerateMock && exam.category === "exam" ? (
      <DropdownMenuItem onClick={onGenerateMock}>
        <Sparkles size={14} className="mr-2 text-primary" />
        生成模拟卷
      </DropdownMenuItem>
    ) : null;
  const moreMenu =
    canManage &&
    (moreActions ||
      (collapseSecondaryActions && (onExport || onExportGradingDetails || mockMenuItem))) ? (
    <DropdownMenu open={moreMenuOpen} onOpenChange={setMoreMenuOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="inline-flex h-8 items-center gap-1.5 px-2 text-xs font-semibold"
          aria-label={gradingDetailExportFormat ? "正在分析并生成答题与批改明细" : "更多操作"}
          disabled={Boolean(gradingDetailExportFormat)}
        >
          {gradingDetailExportFormat ? (
            <>
              <Spinner data-icon="inline-start" />
              <span>正在生成</span>
            </>
          ) : (
            <>
              <MoreHorizontal size={14} />
              <span>更多</span>
            </>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-48 max-h-[min(32rem,calc(100vh-2rem))] overflow-y-auto overscroll-contain"
        onPointerDownOutside={handleMenuInteractOutside}
        onFocusOutside={handleMenuInteractOutside}
        onCloseAutoFocus={handleMenuCloseAutoFocus}
      >
        {collapseSecondaryActions && onExport ? exportMenuItems : null}
        {collapseSecondaryActions && onExport && gradingDetailExportItems ? (
          <DropdownMenuSeparator />
        ) : null}
        {collapseSecondaryActions ? gradingDetailExportItems : null}
        {collapseSecondaryActions && (onExport || gradingDetailExportItems) && mockMenuItem ? (
          <DropdownMenuSeparator />
        ) : null}
        {collapseSecondaryActions ? mockMenuItem : null}
        {collapseSecondaryActions && (onExport || gradingDetailExportItems || mockMenuItem) && moreActions ? (
          <DropdownMenuSeparator />
        ) : null}
        {moreActions}
      </DropdownMenuContent>
    </DropdownMenu>
  ) : null;
  const exportMenu = canManage && (onExport || onExportGradingDetails) && !collapseSecondaryActions ? (
    <DropdownMenu open={exportMenuOpen} onOpenChange={setExportMenuOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="inline-flex h-8 items-center gap-1.5 px-2 text-xs font-semibold"
          aria-label={gradingDetailExportFormat ? "正在分析并生成答题与批改明细" : "导出"}
          disabled={Boolean(gradingDetailExportFormat)}
        >
          {gradingDetailExportFormat ? (
            <>
              <Spinner data-icon="inline-start" />
              <span>正在生成</span>
            </>
          ) : (
            <>
              <Download size={14} />
              <span>导出</span>
            </>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-48"
        onPointerDownOutside={handleMenuInteractOutside}
        onFocusOutside={handleMenuInteractOutside}
        onCloseAutoFocus={handleMenuCloseAutoFocus}
      >
        {exportMenuItems}
        {exportMenuItems && gradingDetailExportItems ? <DropdownMenuSeparator /> : null}
        {gradingDetailExportItems}
      </DropdownMenuContent>
    </DropdownMenu>
  ) : null;

  return (
    <div
      ref={cardRef}
      className="group relative overflow-hidden rounded-xl border border-border/50 bg-card p-0 transition-all hover:border-primary/20 hover:shadow-xl hover:shadow-primary/[0.03]"
      onPointerLeave={() => setActionsPinnedByCardClick(false)}
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 p-5">
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex items-center gap-3 flex-wrap">
            <h3 className="text-base font-bold text-foreground tracking-tight truncate">
              {exam.title}
            </h3>
            <Badge variant="outline" className={categoryBadgeClass}>
              {categoryLabel}
            </Badge>
            <ExamStatusBadge status={effectiveStatus} />
            {extraBadges}
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <div className="flex items-center gap-2 text-[11px] font-medium text-muted-foreground/80">
              <Clock size={14} className="text-muted-foreground/40" />
              <span>
                {formatDateTime(exam.start_time)} — {formatDateTime(exam.end_time)}
              </span>
            </div>

            <div className="flex items-center gap-4">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground/80">
                <FileText size={14} className="text-muted-foreground/40" />
                <span>
                  {exam.total_questions} 题目 / {exam.total_score} 分
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground/80">
                <Users size={14} className="text-muted-foreground/40" />
                <span>考生 {exam.total_students} 人</span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground/80">
                <UserCheck
                  size={14}
                  className={cn(
                    exam.submitted_count > 0
                      ? "text-emerald-500/60"
                      : "text-muted-foreground/40",
                  )}
                />
                <span
                  className={cn(
                    exam.submitted_count > 0 && "text-emerald-600/80",
                  )}
                >
                  已交 {exam.submitted_count} 人
                </span>
              </div>
            </div>
          </div>

          {exam.category === "practice" && exam.knowledge_points.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground/80">
                <GraduationCap size={14} className="text-muted-foreground/40" />
                <span>知识点</span>
              </div>
              {visibleKnowledgePoints.map((kp) => (
                <Badge
                  key={kp.id}
                  variant="outline"
                  className="max-w-[160px] truncate border-amber-500/15 bg-amber-500/5 text-[11px] text-amber-700 dark:text-amber-300"
                  title={kp.name}
                >
                  {kp.name}
                </Badge>
              ))}
              {hiddenKnowledgePointCount > 0 && (
                <Badge
                  variant="outline"
                  className="border-border/70 text-[11px] text-muted-foreground"
                >
                  +{hiddenKnowledgePointCount}
                </Badge>
              )}
            </div>
          )}
        </div>

        <div
          className={cn(
            "flex items-center gap-1 self-end md:self-center",
            revealActionsOnHover && !keepActionsVisible && "md:invisible md:pointer-events-none",
            keepActionsVisible && "md:visible md:pointer-events-auto",
            revealActionsOnHover && [
              "md:group-hover:visible md:group-hover:pointer-events-auto",
              "md:group-focus-within:visible md:group-focus-within:pointer-events-auto",
            ],
          )}
        >
          <Button
            variant="ghost"
            size="sm"
            className="inline-flex h-8 items-center gap-1.5 px-2 text-xs font-semibold"
            onClick={onView}
          >
            {canManage ? <Pencil size={14} /> : <Eye size={14} />}
            <span>{canManage ? "修改" : "查看"}</span>
          </Button>

          {canManage && onGrade ? (
            <Button
              variant="ghost"
              size="sm"
              className="inline-flex h-8 items-center gap-1.5 px-2 text-xs font-semibold text-primary hover:bg-primary/5 hover:text-primary"
              onClick={onGrade}
            >
              <FileCheck size={14} />
              <span>批改</span>
            </Button>
          ) : null}

          {canManage && effectiveStatus !== "closed" && (
            <Button
              variant="ghost"
              size="sm"
              className="inline-flex h-8 items-center gap-1.5 px-2 text-xs font-semibold text-amber-600 hover:bg-amber-50 hover:text-amber-700"
              onClick={onClose}
            >
              <Lock size={14} />
              <span>关闭</span>
            </Button>
          )}

          {canManage && (effectiveStatus === "draft" ||
            effectiveStatus === "upcoming" ||
            effectiveStatus === "completed" ||
            effectiveStatus === "closed" ||
            (effectiveStatus === "ongoing" && !exam.has_student_history)) && (
            <Button
              variant="ghost"
              size="sm"
              className="inline-flex h-8 items-center gap-1.5 px-2 text-xs font-semibold text-destructive hover:bg-destructive/5 hover:text-destructive"
              onClick={onDelete}
            >
              <Trash2 size={14} />
              <span>删除</span>
            </Button>
          )}

          {canManage && onGenerateMock && exam.category === "exam" && !collapseSecondaryActions ? (
            <Button
              variant="ghost"
              size="sm"
              className="inline-flex h-8 items-center gap-1.5 px-2 text-xs font-semibold text-primary hover:bg-primary/5 hover:text-primary"
              onClick={onGenerateMock}
            >
              <Sparkles size={14} />
              <span>生成模拟卷</span>
            </Button>
          ) : null}

          {canViewAnalysis && (
            <Button
              variant="ghost"
              size="sm"
              className="inline-flex h-8 items-center gap-1.5 px-2 text-xs font-semibold"
              onClick={onAnalysis}
            >
              <PieChart size={14} />
              <span>结果分析</span>
            </Button>
          )}

          {exportMenu}
          {canManage ? extraActions : null}
          {moreMenu}
        </div>
      </div>
    </div>
  );
}

// Keep the empty state next to the card so the two places that render exam lists
// can share the same "暂无" panel without duplicating copy.
export function ExamCardEmptyState({
  title = "暂无考试或练习记录",
  description = "可以先创建考试，或按知识点发布一套练习",
}: {
  title?: string;
  description?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-24 rounded-2xl border-2 border-dashed border-border/40 bg-muted/5">
      <div className="h-16 w-16 rounded-2xl bg-muted/50 flex items-center justify-center mb-4">
        <ClipboardList size={32} className="text-muted-foreground/30" />
      </div>
      <p className="text-sm font-medium text-muted-foreground">{title}</p>
      {description ? (
        <p className="text-xs text-muted-foreground/60 mt-1">{description}</p>
      ) : null}
    </div>
  );
}
