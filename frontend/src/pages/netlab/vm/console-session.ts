import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import MachineWorker from "./machine.worker?worker&inline";
import wasmUrl from "v86/build/v86-fallback.wasm?url";
import biosUrl from "./images/seabios.bin?url";
import kernelUrl from "./images/buildroot-6.8.12.bin?url";
import type { VmLessonKey } from "./lessons";
import type { VmRequest, VmResponse } from "./protocol";

export function openConsole(
  host: HTMLElement,
  onReady: () => void,
  onError: (message: string) => void,
  onExit: () => void,
) {
  const term = new Terminal({
    fontFamily: "ui-monospace, Menlo, Consolas, monospace",
    fontSize: 14,
    cursorBlink: true,
    scrollback: 1500,
    screenReaderMode: true,
    theme: { background: "#101318", foreground: "#e5e7eb", cursor: "#e5e7eb" },
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  const worker = new MachineWorker();
  const send = (message: VmRequest) => worker.postMessage(message);
  let ready = false;
  let nextId = 0;
  let pending:
    | {
        id: number;
        resolve: (checks: [boolean, boolean]) => void;
        reject: (err: Error) => void;
        timer: number;
      }
    | undefined;
  function cancelCheck(message: string) {
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(new Error(message));
      pending = undefined;
    }
  }
  function resize() {
    if (host.clientWidth && host.clientHeight) fit.fit();
    if (ready) send({ type: "resize", cols: term.cols, rows: term.rows });
  }
  const observer = new ResizeObserver(resize);
  const bootTimer = window.setTimeout(() => onError("启动超时，请重新启动虚拟机。"), 120_000);
  function dispose() {
    clearTimeout(bootTimer);
    observer.disconnect();
    worker.terminate();
    term.dispose();
    cancelCheck("虚拟机已关闭");
    host.replaceChildren();
  }
  try {
    term.open(host);
    term.textarea?.setAttribute("aria-label", "Linux 虚拟机终端");
    observer.observe(host);
    term.onData((data) => {
      if (ready) send({ type: "input", data });
    });
    worker.onmessage = ({ data }: MessageEvent<VmResponse>) => {
      switch (data.type) {
        case "output":
          term.write(data.bytes);
          break;
        case "ready":
          clearTimeout(bootTimer);
          ready = true;
          resize();
          onReady();
          if (host.clientWidth) term.focus();
          break;
        case "exit":
          onExit();
          break;
        case "result":
          if (pending?.id === data.id) {
            clearTimeout(pending.timer);
            pending.resolve(data.checks);
            pending = undefined;
          }
          break;
        case "error":
          onError(data.message);
          break;
      }
    };
    worker.onerror = () => onError("虚拟机运行中断，请重新启动。");
    const absolute = (url: string) => new URL(url, document.baseURI).href;
    send({
      type: "boot",
      assets: { wasm: absolute(wasmUrl), bios: absolute(biosUrl), kernel: absolute(kernelUrl) },
    });
  } catch (error) {
    dispose();
    throw error;
  }
  return {
    dispose,
    interrupt: () => {
      send({ type: "input", data: "\x03" });
      term.focus();
    },
    check(topic: VmLessonKey) {
      const id = ++nextId;
      return new Promise<[boolean, boolean]>((resolve, reject) => {
        cancelCheck("已开始新的检查");
        const timer = window.setTimeout(() => cancelCheck("虚拟机未响应检查，请重试。"), 12_000);
        pending = { id, resolve, reject, timer };
        send({ type: "check", id, topic });
      });
    },
  };
}

export type VmConsole = ReturnType<typeof openConsole>;
