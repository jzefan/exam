import { ChevronDown, FilePlus2, ListChecks, ListOrdered, LoaderCircle, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export interface PracticePublishMenuProps {
  /** 进入多步「新建练习」向导。 */
  onCreate: () => void;
  onCreateClassroom: () => void;
  /** 打开智能创建练习。 */
  onSmartCreate: () => void;
  /** 用本课程题库全部题目直接发起练习。 */
  onWholeBank: () => void;
  /** 正在加载整库题目。 */
  loading?: boolean;
  className?: string;
}

/**
 * 课程详情里的「发布练习」下拉，供练习和题目页签共用。
 * 练习页签与题目页签共用同一套入口，避免两处操作口径不一致。
 * 每个菜单项带悬浮提示，说明什么场景该选哪个。
 */
export function PracticePublishMenu({
  onCreate,
  onCreateClassroom,
  onSmartCreate,
  onWholeBank,
  loading = false,
  className,
}: PracticePublishMenuProps) {
  return (
    <TooltipProvider delayDuration={150}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading}
            className={cn(className)}
          >
            {loading ? (
              <LoaderCircle
                size={14}
                className="mr-1.5 animate-spin"
                aria-hidden="true"
              />
            ) : (
              <FilePlus2 size={14} className="mr-1.5" aria-hidden="true" />
            )}
            发布练习
            <ChevronDown size={13} className="ml-1.5" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuGroup>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuItem onSelect={onCreate}>
                  <FilePlus2 size={14} className="mr-2" />
                  新建练习
                </DropdownMenuItem>
              </TooltipTrigger>
              <TooltipContent side="left" className="max-w-60">
                多步向导：精细设置知识点、题目、范围与时间
              </TooltipContent>
            </Tooltip>

            <DropdownMenuItem onSelect={onCreateClassroom}>
              <ListOrdered data-icon="inline-start" />
              逐题发布
            </DropdownMenuItem>

            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuItem onSelect={onSmartCreate}>
                  <Sparkles size={14} className="mr-2" />
                  智能创建练习
                </DropdownMenuItem>
              </TooltipTrigger>
              <TooltipContent side="left" className="max-w-60">
                智能组题：按题型比例或条件一键生成随堂练习
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuItem disabled={loading} onSelect={onWholeBank}>
                  <ListChecks size={14} className="mr-2" />
                  本课程题库作为练习
                </DropdownMenuItem>
              </TooltipTrigger>
              <TooltipContent side="left" className="max-w-60">
                整库练习：直接选用本课程全部题目
              </TooltipContent>
            </Tooltip>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </TooltipProvider>
  );
}
