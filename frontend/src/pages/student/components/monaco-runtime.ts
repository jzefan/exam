import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor/esm/vs/editor/editor.api.js";
import "monaco-editor/esm/vs/editor/edcore.main.js";
import "monaco-editor/esm/vs/basic-languages/cpp/cpp.contribution.js";
import "monaco-editor/esm/vs/basic-languages/go/go.contribution.js";
import "monaco-editor/esm/vs/basic-languages/java/java.contribution.js";
import "monaco-editor/esm/vs/basic-languages/javascript/javascript.contribution.js";
import "monaco-editor/esm/vs/basic-languages/python/python.contribution.js";
import "monaco-editor/esm/vs/basic-languages/sql/sql.contribution.js";
import "monaco-editor/esm/vs/language/typescript/monaco.contribution.js";
import editorWorkerUrl from "monaco-editor/esm/vs/editor/editor.worker.js?worker&url";
import typescriptWorkerUrl from "monaco-editor/esm/vs/language/typescript/ts.worker.js?worker&url";

function resolveWorkerUrl(url: string) {
  const workerUrl = new URL(url, window.location.href);
  if (workerUrl.origin === window.location.origin) return workerUrl.href;

  // A worker must start on the app origin, even when Vite serves assets from a CDN.
  return URL.createObjectURL(
    new Blob([`import ${JSON.stringify(workerUrl.href)};`], { type: "text/javascript" }),
  );
}

const editorWorker = resolveWorkerUrl(editorWorkerUrl);
const typescriptWorker = resolveWorkerUrl(typescriptWorkerUrl);

globalThis.MonacoEnvironment = {
  getWorker(_workerId, label) {
    const url = label === "typescript" || label === "javascript" ? typescriptWorker : editorWorker;
    return new Worker(url, { type: "module", name: label });
  },
};

loader.config({ monaco });
