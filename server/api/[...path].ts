import { z } from "zod";
import { randomUUID } from "node:crypto";
import { diagnoseEngine, EngineError } from "../core/engine.mjs";
import {
  query,
  listWorkspaces,
  getWorkspace,
  createWorkspace,
  updateWorkspace,
  versions,
  appendVersion,
  editorialRecords,
} from "../core/db.mjs";
import { jobRequest, topicSchema } from "../core/contracts.mjs";
import { startJob, cancelJob, readJob, jobList, busy } from "../core/jobs.mjs";
import { createAsset, listAssets, readAsset } from "../core/assets.mjs";
import { chartRequest, renderChart } from "../core/charts.mjs";
import { assertStoryReady } from "../core/story-planning.mjs";
const uuid = z.string().uuid();
async function limitedBody(event: any, max = 150000) {
  let size = 0;
  const chunks = [];
  for await (const b of event.node.req) {
    size += b.length;
    if (size > max)
      throw createError({
        statusCode: 413,
        statusMessage: "Request too large",
      });
    chunks.push(b);
  }
  return Buffer.concat(chunks);
}
async function json(event: any) {
  const b = await limitedBody(event);
  try {
    return JSON.parse(b.toString("utf8"));
  } catch {
    throw createError({ statusCode: 400, statusMessage: "Invalid JSON" });
  }
}
export default defineEventHandler(async (event) => {
  const parts = (getRouterParam(event, "path") || "")
    .split("/")
    .filter(Boolean);
  try {
    if (parts[0] === "diagnostics" && event.method === "GET") {
      let db = false;
      try {
        const r = await query(
          "SELECT DATABASE() AS db,@@port AS port,CURRENT_USER() AS account",
        );
        db =
          r[0].db === "storyo" &&
          r[0].port === 3307 &&
          r[0].account === "storyo_user@127.0.0.1";
      } catch {}
      let engine;
      try {
        engine = await diagnoseEngine();
      } catch {
        engine = { available: false, auth: "blocked", apiFallback: false };
      }
      return { db, engine, localOnly: true, busy: busy() };
    }
    if (parts[0] === "jobs") {
      if (parts.length === 1 && event.method === "GET") return jobList();
      if (parts.length === 1 && event.method === "POST") {
        const request = jobRequest.parse(await json(event));
        return startJob(request);
      }
      const id = uuid.parse(parts[1]);
      if (parts[2] === "cancel" && event.method === "POST")
        return cancelJob(id);
      if (parts.length === 2 && event.method === "GET") {
        const j = await readJob(id);
        if (!j)
          throw createError({
            statusCode: 404,
            statusMessage: "Job not found",
          });
        return j;
      }
    }
    if (parts[0] === "assets" && parts.length === 2 && event.method === "GET") {
      const id = uuid.parse(parts[1]);
      const image = await readAsset(id);
      if (!image)
        throw createError({
          statusCode: 404,
          statusMessage: "Image not found",
        });
      setHeader(event, "Content-Type", "image/webp");
      return image;
    }
    if (parts[0] === "workspaces") {
      if (parts.length === 1 && event.method === "GET") return listWorkspaces();
      if (parts.length === 1 && event.method === "POST") {
        if (busy())
          throw new EngineError("BUSY", "실행 중인 AI 작업을 먼저 완료하세요.");
        const input = z
          .object({ jobId: uuid, topicId: z.string().max(80) })
          .strict()
          .parse(await json(event));
        const j = await readJob(input.jobId);
        const topic =
          j?.state === "succeeded" && j.task === "discover"
            ? j.result?.output.topics.find((t: any) => t.id === input.topicId)
            : null;
        if (!topic || topic.evidenceStatus !== "verified")
          throw new EngineError(
            "INPUT",
            "원문 근거가 확인된 후보만 선택할 수 있습니다.",
          );
        return createWorkspace(topic);
      }
      const id = uuid.parse(parts[1]);
      const w = await getWorkspace(id);
      if (!w)
        throw createError({
          statusCode: 404,
          statusMessage: "Workspace not found",
        });
      if (parts.length === 2 && event.method === "GET")
        return {
          ...w,
          versions: await versions(id),
          assets: await listAssets(id),
          editorialRecords: await editorialRecords(id),
        };
      if (parts[2] === "versions" && event.method === "GET")
        return versions(id);
      if (event.method === "POST" && busy())
        throw new EngineError(
          "BUSY",
          "AI 작업이 진행 중입니다. 완료 또는 취소 후 수정하세요.",
        );
      if (parts[2] === "select-story" && event.method === "POST") {
        const b = z
          .object({ storyId: z.string().max(80), revision: z.number().int() })
          .strict()
          .parse(await json(event));
        if (!w.document.stories.some((s: any) => s.id === b.storyId))
          throw new EngineError("INPUT", "스토리를 찾을 수 없습니다.");
        assertStoryReady(w.document.stories.find((s: any) => s.id === b.storyId), w.document.research);
        return updateWorkspace(
          id,
          {
            ...w.document,
            selectedStoryId: b.storyId,
            currentVersionId: null,
            review: null,
            images: [],
            approvedVersionId: null,
          },
          b.revision,
        );
      }
      if (parts[2] === "versions" && event.method === "POST") {
        const b = z
          .object({
            title: z.string().min(1).max(220),
            content: z.string().min(1).max(25000),
            revision: z.number().int(),
            restoreId: uuid.optional(),
          })
          .strict()
          .parse(await json(event));
        if (b.restoreId) {
          const v = (await versions(id)).find((v: any) => v.id === b.restoreId);
          if (!v)
            throw new EngineError("INPUT", "이전 버전을 찾을 수 없습니다.");
          return appendVersion(
            id,
            {
              title: v.title,
              content: v.content,
              stage: "restore",
              parentId: v.id,
            },
            b.revision,
          );
        }
        return appendVersion(
          id,
          {
            title: b.title,
            content: b.content,
            stage: "manual",
            parentId: w.document.currentVersionId,
          },
          b.revision,
        );
      }
      if (parts[2] === "approve" && event.method === "POST") {
        const b = z
          .object({ revision: z.number().int(), confirmed: z.literal(true) })
          .strict()
          .parse(await json(event));
        const current = w.document.currentVersionId;
        if (
          !current ||
          w.document.review?.versionId !== current ||
          w.document.review?.needsChanges
        )
          throw new EngineError(
            "INPUT",
            "현재 버전의 사실 검증을 먼저 통과해야 합니다. 미확인 주장은 수정 후 다시 검토하세요.",
          );
        const approvedAt = new Date().toISOString();
        return updateWorkspace(
          id,
          {
            ...w.document,
            approvedVersionId: current,
            approvedAt,
            approvalHistory: [
              ...(w.document.approvalHistory || []),
              { versionId: current, approvedAt },
            ],
          },
          b.revision,
        );
      }
      if (parts[2] === "chart" && event.method === "POST") {
        const b = chartRequest.parse(await json(event));
        if (!w.document.images.some((c: any) => c.id === b.cardId))
          throw new EngineError("INPUT", "이미지 카드가 없습니다.");
        try {
          const chart = await renderChart(b, w.document.research);
          const asset = await createAsset(id, b.cardId, chart.buffer, {
            versionId: w.document.currentVersionId,
            chartData: b,
            illustrative: false,
            caption:
              "확인된 원문 수치의 로컬 그래프 · 데이터 대응은 사람 검토 필요",
          });
          const images = w.document.images.map((c: any) =>
            c.id === b.cardId
              ? {
                  ...c,
                  kind: "chart",
                  role: b.title,
                  description: b.title,
                  caption: `${b.condition} · 단위 ${b.unit} · ${chart.data.sources[0].publisher} · 원문 확인 ${chart.data.sources[0].accessedAt.slice(0, 10)}`,
                  prompt:
                    "로컬 그래프 데이터: " +
                    JSON.stringify(b.points) +
                    " / 동일 조건 " +
                    b.condition +
                    " / 출처 " +
                    chart.data.sources[0].url,
                }
              : c,
          );
          await updateWorkspace(
            id,
            { ...w.document, images, approvedVersionId: null },
            w.revision,
          );
          return asset;
        } catch {
          throw new EngineError(
            "CHART",
            "선택한 근거와 원문 발췌에 수치·단위가 모두 있어야 합니다. 서로 다른 조건의 값을 같은 비교로 묶지 마세요.",
          );
        }
      }
      if (parts[2] === "images" && event.method === "POST") {
        const cardId = z
          .string()
          .max(80)
          .parse(getHeader(event, "x-storyo-card"));
        if (!w.document.images.some((c: any) => c.id === cardId))
          throw new EngineError(
            "INPUT",
            "현재 원고의 이미지 카드를 찾을 수 없습니다.",
          );
        const b = await limitedBody(event, 10000000);
        try {
          const asset = await createAsset(id, cardId, b, {
            versionId: w.document.currentVersionId,
          });
          await updateWorkspace(
            id,
            { ...w.document, approvedVersionId: null },
            w.revision,
          );
          return asset;
        } catch {
          throw new EngineError(
            "IMAGE",
            "이미지는 JPEG/PNG/WebP, 10MB 이하, 200×150 이상이어야 합니다. 애니메이션과 SVG는 지원하지 않습니다.",
          );
        }
      }
      if (parts[2] === "export" && event.method === "GET") {
        if (
          w.document.approvedVersionId !== w.document.currentVersionId ||
          !w.document.approvedVersionId
        )
          throw new EngineError(
            "INPUT",
            "최종 승인된 현재 버전만 발행 준비 파일로 내보낼 수 있습니다.",
          );
        const v = (await versions(id)).find(
          (v: any) => v.id === w.document.currentVersionId,
        );
        setHeader(event, "Content-Type", "text/markdown; charset=utf-8");
        setHeader(
          event,
          "Content-Disposition",
          'attachment; filename="storyo-approved.md"',
        );
        return `# ${v.title}\n\n${v.content}\n\n---\n사람 승인: ${w.document.approvedAt}\n네이버 수동 발행용. 이미지와 제휴 표시는 게시 전 직접 확인하세요.\n`;
      }
    }
    throw createError({ statusCode: 404, statusMessage: "Not found" });
  } catch (e: any) {
    if (e.statusCode) throw e;
    if (e instanceof z.ZodError)
      throw createError({
        statusCode: 400,
        statusMessage: "Invalid input",
        data: { message: "요청 형식 또는 입력 길이를 확인하세요." },
      });
    if (e instanceof EngineError || e.code === "CONFLICT")
      throw createError({
        statusCode: e.code === "BUSY" || e.code === "CONFLICT" ? 409 : 400,
        statusMessage: "STORYO request rejected",
        data: { code: e.code, message: e.message },
      });
    throw createError({
      statusCode: 500,
      statusMessage: "STORYO local operation failed",
      data: {
        message:
          "로컬 저장소 또는 실행 환경을 확인하세요. 인증정보는 표시하지 않습니다.",
      },
    });
  }
});
