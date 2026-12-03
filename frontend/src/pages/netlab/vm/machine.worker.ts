import { V86 } from "v86";
import { makeLabInitrd } from "./initrd";
import type { VmRequest, VmResponse } from "./protocol";

let machine: V86 | undefined;
const encoder = new TextEncoder();
const send = (message: VmResponse) => self.postMessage(message);

async function loadAsset(url: string, label: string) {
  const response = await fetch(url, { credentials: "omit" });
  if (!response.ok || response.headers.get("content-type")?.includes("text/html")) {
    throw new Error(`${label}加载失败，请重试。`);
  }
  return response.arrayBuffer();
}

async function boot({ assets }: Extract<VmRequest, { type: "boot" }>) {
  const [module, bios, kernel, initrd] = await Promise.all([
    loadAsset(assets.wasm, "虚拟机引擎").then((bytes) => WebAssembly.compile(bytes)),
    loadAsset(assets.bios, "固件"),
    loadAsset(assets.kernel, "Linux 镜像"),
    makeLabInitrd(),
  ]);
  machine = new V86({
    wasm_fn: async (imports) => (await WebAssembly.instantiate(module, imports)).exports,
    bios: { buffer: bios },
    bzimage: { buffer: kernel },
    initrd: { buffer: initrd },
    cmdline: "console=ttyS0,115200 quiet tsc=reliable random.trust_cpu=on rdinit=/netlab-init",
    memory_size: 96 * 1024 * 1024,
    disable_keyboard: true,
    disable_mouse: true,
    disable_speaker: true,
    uart1: true,
    autostart: true,
  });

  // Batch serial bytes so a long command output does not flood the UI thread.
  let output: number[] = [];
  machine.add_listener("serial0-output-byte", (byte) => {
    if (!output.length)
      setTimeout(() => {
        send({ type: "output", bytes: Uint8Array.from(output) });
        output = [];
      }, 8);
    output.push(byte);
  });
  let line = "";
  machine.add_listener("serial1-output-byte", (byte) => {
    if (byte !== 10) {
      if (byte !== 13) line = (line + String.fromCharCode(byte)).slice(-100);
      return;
    }
    if (line === "READY") send({ type: "ready" });
    if (line === "EXIT") send({ type: "exit" });
    const result = /^RESULT (\d+) ([01]) ([01])$/.exec(line);
    if (result)
      send({
        type: "result",
        id: Number(result[1]),
        checks: [result[2] === "1", result[3] === "1"],
      });
    line = "";
  });
}

self.onmessage = ({ data }: MessageEvent<VmRequest>) => {
  switch (data.type) {
    case "boot":
      void boot(data).catch((error) =>
        send({ type: "error", message: String(error.message || error) }),
      );
      break;
    case "input":
      machine?.serial_send_bytes(0, encoder.encode(data.data));
      break;
    case "resize":
      machine?.serial_send_bytes(1, encoder.encode(`SIZE ${data.cols} ${data.rows}\n`));
      break;
    case "check":
      machine?.serial_send_bytes(1, encoder.encode(`CHECK ${data.id} ${data.topic}\n`));
      break;
  }
};
