import type { VmLessonKey } from "./lessons";

export type VmRequest =
  | { type: "boot"; assets: { wasm: string; bios: string; kernel: string } }
  | { type: "input"; data: string }
  | { type: "resize"; cols: number; rows: number }
  | { type: "check"; id: number; topic: VmLessonKey };

export type VmResponse =
  | { type: "output"; bytes: Uint8Array }
  | { type: "ready" }
  | { type: "exit" }
  | { type: "error"; message: string }
  | { type: "result"; id: number; checks: [boolean, boolean] };
