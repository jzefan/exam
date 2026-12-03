import { useEffect, useRef, useState } from "react";
import { Check, CircleAlert, LoaderCircle, Play, RotateCcw, SquareTerminal } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import type { LabEvaluation, NetLabTier } from "../types";
import type { VmConsole } from "./console-session";
import { vmLessons, type VmLessonKey } from "./lessons";

type Status = "idle" | "starting" | "ready" | "exited" | "error";
const statusLabels: Record<Status, string> = {
  idle: "未启动",
  starting: "正在启动",
  ready: "运行中",
  exited: "已退出",
  error: "已中断",
};

function VmInstructions({
  topic,
  session,
  submitDisabled,
  onSubmit,
}: {
  topic: VmLessonKey;
  session: VmConsole | null;
  submitDisabled: boolean;
  onSubmit: (result: LabEvaluation) => Promise<boolean>;
}) {
  const [checks, setChecks] = useState<boolean[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const steps = vmLessons[topic];
  async function submit() {
    if (!session || busy || submitDisabled) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await session.check(topic);
      if (!mounted.current) return;
      setChecks(result);
      const passed = result.every(Boolean);
      const saved = await onSubmit({
        passed,
        stars: passed ? 3 : 0,
        score: result.filter(Boolean).length * 50,
        statusText: passed ? "两项操作均已通过" : "请完成标出的操作后再次检查",
        metrics: { checks: result },
      });
      if (mounted.current)
        setMessage(
          passed
            ? saved
              ? "实训成绩已保存。"
              : "成绩保存失败，请重新提交。"
            : saved
              ? "本次结果已记录。请完成待通过的操作后再次提交。"
              : "请完成待通过的操作后再次提交。",
        );
    } catch (error) {
      if (mounted.current)
        setMessage(error instanceof Error ? error.message : "检查失败，请重试。");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <div className="order-2 flex min-w-0 flex-col gap-4 p-4 lg:order-1">
      <h2 className="text-sm font-semibold text-zinc-100">实验任务</h2>
      <ol className="flex flex-col gap-4">
        {steps.map((step, index) => (
          <li key={step.command} className="flex flex-col gap-1.5">
            <div className="flex items-baseline gap-2 text-sm leading-6 text-zinc-200">
              <span className="text-xs tabular-nums text-zinc-500">{index + 1}.</span>
              <span>{step.title}</span>
            </div>
            <code className="block whitespace-pre-wrap break-all rounded-md bg-zinc-950/80 px-2.5 py-2 font-mono text-xs leading-5 text-zinc-300">
              {step.command}
            </code>
            {checks && (
              <span
                className={
                  checks[index]
                    ? "flex items-center gap-1 text-xs text-emerald-400"
                    : "flex items-center gap-1 text-xs text-amber-300"
                }
              >
                {checks[index] ? <Check size={14} /> : <CircleAlert size={14} />}
                {checks[index] ? "已通过" : "待通过"}
              </span>
            )}
          </li>
        ))}
      </ol>
      <div className="mt-auto flex flex-col items-start gap-2">
        <Button size="sm" onClick={() => void submit()} disabled={!session || busy || submitDisabled}>
          {busy ? (
            <LoaderCircle data-icon="inline-start" className="animate-spin" />
          ) : (
            <Check data-icon="inline-start" />
          )}
          {busy ? "正在检查" : "检查并提交"}
        </Button>
        <p role="status" className="text-xs text-zinc-400">
          {message}
        </p>
      </div>
    </div>
  );
}

export function VmWorkspace({
  topic,
  tier,
  onSubmit,
  onReset,
  submitDisabled = false,
}: {
  topic: VmLessonKey | null;
  tier: NetLabTier;
  onSubmit: (result: LabEvaluation) => Promise<boolean>;
  onReset: () => void;
  submitDisabled?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const session = useRef<VmConsole | null>(null);
  const [launch, setLaunch] = useState(0);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!launch) return;
    let active = true;
    function close() {
      active = false;
      session.current?.dispose();
      session.current = null;
    }
    function fail(message: string) {
      if (!active) return;
      close();
      setError(message);
      setStatus("error");
    }
    import("./console-session")
      .then(({ openConsole }) => {
        if (!active || !host.current) return;
        session.current = openConsole(host.current, () => setStatus("ready"), fail, () => {
          if (!active) return;
          close();
          setStatus("exited");
        });
      })
      .catch(() => fail("无法加载虚拟机，请检查网络并重试。"));
    return close;
  }, [launch]);

  function start() {
    setError("");
    setStatus("starting");
    setLaunch((value) => value + 1);
    onReset();
  }
  return (
    <section
      hidden={!topic}
      aria-label="Linux 虚拟机实验"
      className="overflow-hidden rounded-xl border border-zinc-800/85 bg-zinc-900/55"
    >
      <div className="grid min-w-0 lg:grid-cols-[minmax(13rem,1fr)_minmax(0,2fr)]">
        {topic && (
          <VmInstructions
            key={`${topic}-${tier}-${launch}`}
            topic={topic}
            session={status === "ready" ? session.current : null}
            submitDisabled={submitDisabled}
            onSubmit={onSubmit}
          />
        )}
        <div className="netlab-keep-dark order-1 min-w-0 bg-[#101318] text-zinc-100 lg:order-2">
          <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-3 py-1.5">
            <h2 className="inline-flex items-center gap-2 text-sm font-medium">
              <SquareTerminal size={16} /> Linux 虚拟机
              <span role="status" className="text-xs font-normal text-zinc-400">
                {statusLabels[status]}
              </span>
            </h2>
            {status === "ready" && (
              <div className="flex items-center gap-3 text-xs text-zinc-300">
                <button
                  type="button"
                  onClick={() => session.current?.interrupt()}
                  title="中断当前命令"
                  className="hover:text-white"
                >
                  Ctrl+C
                </button>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <button
                      type="button"
                      aria-label="重置虚拟机"
                      title="重置虚拟机"
                      className="inline-flex p-1 hover:text-white"
                    >
                      <RotateCcw size={14} />
                    </button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>重置虚拟机？</AlertDialogTitle>
                      <AlertDialogDescription>
                        本次会话的文件、进程和网络配置将被清除。已提交的成绩保存在课程中。
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>取消</AlertDialogCancel>
                      <AlertDialogAction onClick={start}>重置虚拟机</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            )}
          </div>
          <div className="relative h-[clamp(17rem,48dvh,32rem)]">
            <div ref={host} className="absolute inset-2" />
            {status !== "ready" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#101318] px-4 text-center">
                {status === "starting" ? (
                  <>
                    <LoaderCircle size={20} className="animate-spin text-zinc-400" />
                    <p className="text-sm text-zinc-300">正在加载 Linux 环境…</p>
                  </>
                ) : (
                  <>
                    <Button size="sm" variant="secondary" onClick={start}>
                      <Play data-icon="inline-start" />
                      {status === "error" ? "重新启动" : "启动虚拟机"}
                    </Button>
                    <p
                      role={error ? "alert" : undefined}
                      className="max-w-sm text-xs leading-5 text-zinc-400"
                    >
                      {error || "在浏览器中运行。离开实训或刷新页面后，本次环境会清空。"}
                    </p>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
