import init from "./guest/netlab-init?raw";
import control from "./guest/netlab-control?raw";
import http from "./guest/netlab-http?raw";

// Linux accepts a newc archive as an overlay on the kernel's built-in rootfs.
// Pack the source scripts directly so the running image always matches the lessons.
export function makeLabInitrd() {
  const encoder = new TextEncoder();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const files = [
    ["netlab-init", init],
    ["netlab-control", control],
    ["netlab-http", http],
    ["TRAILER!!!", ""],
  ];
  for (const [index, [name, contents]] of files.entries()) {
    const data = encoder.encode(contents);
    const fields = [index + 1, 0o100755, 0, 0, 1, 0, data.length, 0, 0, 0, 0, name.length + 1, 0];
    const header = "070701" + fields.map((n) => n.toString(16).padStart(8, "0")).join("");
    const prefix = encoder.encode(header + name + "\0");
    chunks.push(
      prefix,
      new Uint8Array((4 - (prefix.length % 4)) % 4),
      data,
      new Uint8Array((4 - (data.length % 4)) % 4),
    );
  }
  return new Blob(chunks).arrayBuffer();
}
