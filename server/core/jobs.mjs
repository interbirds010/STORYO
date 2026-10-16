import { randomUUID } from "node:crypto";
import { saveJob, getJob, recentJobs, recoverJobs } from "./db.mjs";
import { executeTask } from "./pipeline.mjs";
import { EngineError } from "./engine.mjs";
import { promptVersion } from "./editorial.mjs";
import { planningVersion } from "./story-planning.mjs";
let active = null,
  initialized = false;
const finishedJobs = new Map();
export async function initializeJobs() {
  if (!initialized) {
    await recoverJobs();
    initialized = true;
  }
}
export async function startJob(request) {
  await initializeJobs();
  if (active)
    throw new EngineError(
      "BUSY",
      "다른 AI 작업이 실행 중입니다. 완료 또는 취소 후 다시 실행하세요.",
    );
  const job = {
    id: randomUUID(),
    workspaceId: request.workspaceId || null,
    task: request.task,
    state: "queued",
    model: request.model,
    effort: request.effort,
    request: structuredClone(request),
    promptVersion,
    ...(["research", "stories"].includes(request.task) ? { planningVersion } : {}),
    startedAt: new Date().toISOString(),
    progress: { type: "queued", elapsedMs: 0, webCount: 0 },
    error: null,
    result: null,
  };
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort("TIMEOUT"), 360000);
  active = { job, controller };
  try {
    await saveJob(job);
  } catch {
    clearTimeout(deadline);
    active = null;
    throw new EngineError(
      "DB",
      "작업을 저장하지 못해 AI를 실행하지 않았습니다. DB 연결을 확인하세요.",
    );
  }
  void (async () => {
    let lastSave = 0,
      pending = Promise.resolve();
    try {
      job.state = "running";
      await saveJob(job);
      const result = await executeTask(request, {
        signal: controller.signal,
        onProgress: (p) => {
          job.progress = p;
          if (Date.now() - lastSave > 1500) {
            lastSave = Date.now();
            const snapshot = structuredClone(job);
            pending = pending.then(() => saveJob(snapshot)).catch(() => {});
          }
        },
      });
      if (controller.signal.aborted)
        throw new EngineError("CANCELLED", "작업을 취소했습니다.");
      job.result = result;
      job.state = "succeeded";
    } catch (e) {
      const code = controller.signal.aborted
        ? controller.signal.reason === "TIMEOUT"
          ? "TIMEOUT"
          : "CANCELLED"
        : e.code || "INTERNAL";
      job.state =
        code === "CANCELLED"
          ? "cancelled"
          : ["AUTH", "LIMIT", "SEARCH_BLOCKED", "RESEARCH_BLOCKED", "STORY_NOT_READY"].includes(
                code,
              )
            ? "blocked"
            : "failed";
      job.error = {
        code,
        message:
          controller.signal.reason === "TIMEOUT"
            ? "전체 작업 제한 시간 6분을 초과했습니다. 이전 결과는 보존됩니다."
            : code === "CANCELLED"
              ? "작업을 취소했습니다."
              : e instanceof EngineError || code === "CONFLICT"
                ? e.message
                : "작업 처리에 실패했습니다. DB 연결 및 앱 진단을 확인하세요.",
      };
    } finally {
      clearTimeout(deadline);
      job.finishedAt = new Date().toISOString();
      job.durationMs = Date.parse(job.finishedAt) - Date.parse(job.startedAt);
      try {
        await pending;
        await saveJob(job);
      } catch {
        job.state = "failed";
        job.error = {
          code: "DB_SAVE",
          message:
            "최종 작업 상태를 DB에 저장하지 못했습니다. 저장된 원고 목록을 다시 확인하세요.",
        };
      } finally {
        finishedJobs.set(job.id, job);
        if (finishedJobs.size > 20)
          finishedJobs.delete(finishedJobs.keys().next().value);
        active = null;
      }
    }
  })();
  return { id: job.id, state: job.state };
}
export async function cancelJob(id) {
  if (active?.job.id !== id)
    throw new EngineError("INPUT", "실행 중인 작업이 아닙니다.");
  active.controller.abort();
  return { cancelRequested: true };
}
export async function readJob(id) {
  return active?.job.id === id
    ? active.job
    : finishedJobs.get(id) || getJob(id);
}
export async function jobList() {
  await initializeJobs();
  return recentJobs();
}
export function busy() {
  return !!active;
}
