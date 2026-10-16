import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  codexPath,
  subscriptionEnv,
  runtimeRoot,
  runtimeDirs,
} from "./config.mjs";

export class EngineError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
export function classifyError(s) {
  return /usage.limit|quota|rate.limit|limit.reached|usage cap|429/i.test(s)
    ? "LIMIT"
    : /unauthorized|authentication|not.logged|refresh.token|401|sign.in/i.test(
          s,
        )
      ? "AUTH"
      : /model.*not|unsupported|400/i.test(s)
        ? "MODEL"
        : "ENGINE";
}
const messages = {
  LIMIT:
    "구독 사용량 한도에 도달했습니다. 한도 초기화 후 직접 다시 실행하세요.",
  AUTH: "ChatGPT 로그인 확인이 필요합니다. Codex에서 로그인 상태를 확인하세요.",
  MODEL: "선택한 모델 또는 추론 설정을 사용할 수 없습니다.",
  ENGINE: "Codex 실행이 실패했습니다. 진단을 확인한 후 다시 실행하세요.",
};
function smallProcess(exe, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, args, {
      shell: false,
      windowsHide: true,
      env: subscriptionEnv(),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    p.stdout.on("data", (b) => (out += b));
    p.stderr.on("data", (b) => (out += b));
    const timer = setTimeout(() => p.kill(), 10000);
    p.on("error", () => {
      clearTimeout(timer);
      reject(
        new EngineError("ENGINE", "Codex 실행 파일을 시작할 수 없습니다."),
      );
    });
    p.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, out });
    });
  });
}
export async function diagnoseEngine() {
  const exe = await codexPath();
  const v = await smallProcess(exe, ["--version"]);
  const a = await smallProcess(exe, ["login", "status"]);
  return {
    available: v.code === 0,
    path: exe,
    version: v.out
      .trim()
      .replace(/[^a-zA-Z0-9 ._-]/g, "")
      .slice(0, 100),
    auth:
      a.code === 0 && /Logged in using ChatGPT/i.test(a.out)
        ? "chatgpt"
        : "blocked",
    model: "gpt-6.1-sol",
    reasoning: ["low", "medium", "high"],
    apiFallback: false,
  };
}
export async function runCodex({
  prompt,
  schema,
  model = "gpt-6.1-sol",
  effort = "medium",
  search = false,
  onProgress = () => {},
  signal,
  timeoutMs = 240000,
  outputFormat = "structured",
}) {
  const outputArgs = codexOutputArgs(outputFormat, "schema.json");
  if (outputFormat === "structured" && !schema)
    throw new EngineError("INPUT", "구조화 출력 스키마가 필요합니다.");
  const diagnostic = await diagnoseEngine();
  if (diagnostic.auth !== "chatgpt")
    throw new EngineError("AUTH", messages.AUTH);
  await runtimeDirs();
  const cwd = await mkdtemp(path.join(runtimeRoot, "job-"));
  const schemaFile = path.join(cwd, "schema.json");
  if (outputArgs.length)
    await writeFile(schemaFile, JSON.stringify(z.toJSONSchema(schema)));
  const args = [
    "exec",
    "--ignore-user-config",
    "--ephemeral",
    "--skip-git-repo-check",
    "--sandbox",
    "read-only",
    "--json",
    "--color",
    "never",
    "--model",
    model,
    "-c",
    'forced_login_method="chatgpt"',
    "-c",
    `model_reasoning_effort="${effort}"`,
    "-c",
    `web_search="${search ? "live" : "disabled"}"`,
    ...[
      "shell_tool",
      "apps",
      "hooks",
      "multi_agent",
      "image_generation",
    ].flatMap((x) => ["--disable", x]),
    ...codexOutputArgs(outputFormat, schemaFile),
    "-",
  ];
  const started = Date.now();
  let final = "",
    usage = null,
    completed = false,
    errorCode = "",
    bytes = 0;
  const web = [];
  try {
    const p = spawn(diagnostic.path, args, {
      cwd,
      env: subscriptionEnv(),
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stopped = "";
    const stop = (code) => {
      stopped = code;
      p.kill();
    };
    const abort = () => stop("CANCELLED");
    if (signal?.aborted) abort();
    signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(() => stop("TIMEOUT"), timeoutMs);
    const rl = createInterface({ input: p.stdout });
    p.stderr.on("data", () => {});
    p.stdin.on("error", () => {});
    rl.on("line", (line) => {
      bytes += Buffer.byteLength(line);
      if (bytes > 2500000) {
        stop("OUTPUT_LIMIT");
        return;
      }
      let e;
      try {
        e = JSON.parse(line);
      } catch {
        return;
      }
      if (
        e.type === "error" ||
        e.type === "turn.failed" ||
        e.item?.type === "error"
      )
        errorCode = classifyError(JSON.stringify(e));
      if (e.type === "turn.completed") {
        completed = true;
        usage = e.usage;
      }
      if (e.type === "item.completed" && e.item?.type === "agent_message")
        final = e.item.text;
      if (e.item?.type === "web_search" && e.type === "item.completed") {
        const w = {
          action: e.item.action,
          query: e.item.query,
          results: e.item.results,
          status: e.item.status,
        };
        web.push(w);
      }
      onProgress({
        type: e.type,
        itemType: e.item?.type,
        elapsedMs: Date.now() - started,
        webCount: web.length,
      });
    });
    p.stdin.end(prompt);
    const exit = await new Promise((resolve) => {
      p.once("error", () => resolve(-1));
      p.once("close", (code) => resolve(code));
    });
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
    rl.close();
    if (stopped)
      throw new EngineError(
        stopped,
        stopped === "CANCELLED"
          ? "작업을 취소했습니다."
          : stopped === "TIMEOUT"
            ? "작업 제한 시간을 초과했습니다. 저장된 이전 결과는 유지됩니다."
            : "결과 크기 제한을 초과했습니다.",
      );
    if (exit !== 0 || !completed)
      throw new EngineError(
        errorCode || "ENGINE",
        messages[errorCode] || messages.ENGINE,
      );
    let output;
    try {
      output =
        outputFormat === "markdown"
          ? z.string().min(100).max(30000).parse(final)
          : schema.parse(JSON.parse(final));
    } catch {
      throw new EngineError(
        "SCHEMA",
        "AI 결과 형식이 맞지 않아 저장하지 않았습니다. 다시 실행할 수 있습니다.",
      );
    }
    if (search && !web.length)
      throw new EngineError(
        "SEARCH_BLOCKED",
        "실제 웹 도구 실행 증거가 없어 조사 결과를 채택하지 않았습니다.",
      );
    return {
      output,
      web,
      usage,
      elapsedMs: Date.now() - started,
      model,
      effort,
    };
  } finally {
    const relative = path.relative(runtimeRoot, cwd);
    if (relative && !relative.startsWith("..") && !path.isAbsolute(relative))
      await rm(cwd, { recursive: true, force: true });
  }
}

export function codexOutputArgs(format, schemaFile) {
  if (format === "structured") return ["--output-schema", schemaFile];
  if (format === "markdown") return [];
  throw new EngineError("INPUT", "지원하지 않는 출력 방식입니다.");
}

// Opt-in experiment transport; subscription, sandbox and failure handling are
// shared with the default path. JSONL events do not constrain the prose output.
export function runCodexMarkdown(options) {
  return runCodex({
    ...options,
    outputFormat: "markdown",
    schema: undefined,
    search: false,
  });
}
