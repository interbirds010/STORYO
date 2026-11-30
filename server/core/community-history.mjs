import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { closeDatabase, database, parseDocument } from "./db.mjs";

const getDate = (value) => value instanceof Date ? value.toISOString()
  : typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value) ? value : null;
const getUrl = (value) => {
  if (typeof value !== "string") return null;
  try {
    const link = new URL(value);
    return ["http:", "https:"].includes(link.protocol) && !link.username && !link.password ? link.href : null;
  } catch {
    return null;
  }
};
const clean = (value) => typeof value === "string" ? value.trim().slice(0, 500) || null : null;
function historyDate(published, written, recorded) {
  const pair = [["발행일", published], ["작성일", written], ["기록일", recorded]]
    .map(([kind, value]) => [kind, getDate(value)]).find(([, date]) => date);
  return { date: pair?.[1] ?? null, date_kind: pair?.[0] ?? null };
}

async function blogHistory(location) {
  const doc = JSON.parse((await readFile(location, "utf8")).replace(/^\uFEFF/, ""));
  if (!Array.isArray(doc.topics)) throw new Error("INVALID_HISTORY");
  return doc.topics.filter((item) => item?.id && clean(item.title)).map((item) => ({
    id: `d-blog:${item.id}`, source: "d-blog",
    title: clean(item.title), status: clean(item.status),
    question: clean(item.question), finding: clean(item.finding), conclusion: clean(item.conclusion),
    ...historyDate(item.published_at, item.written_at, item.updated_at ?? item.created_at), url: getUrl(item.url),
  }));
}

async function workspaceHistory() {
  try {
    const connection = await (await database()).getConnection();
    try {
      await connection.query("START TRANSACTION READ ONLY");
      const workspaces = await connection.query(`SELECT w.id, w.title, w.document, w.created_at, w.updated_at,
        EXISTS(SELECT 1 FROM storyo_versions v WHERE v.workspace_id=w.id) AS has_version
        FROM storyo_workspaces w`);
      const jobs = await connection.query(`SELECT id, created_at, JSON_EXTRACT(detail, '$.result.output.topics') AS topics
        FROM storyo_jobs WHERE task='discover' AND state='succeeded'`);
      const records = workspaces.map((row) => {
        const doc = parseDocument(row.document) ?? {};
        const selected = doc.stories?.find((s) => s.id === doc.selectedStoryId);
        const publication = doc.publication;
        const publishedAt = getDate(publication?.publishedAt ?? publication?.published_at);
        const publishedUrl = getUrl(publication?.url);
        const status = publishedAt || publishedUrl ? "발행"
          : doc.approvedVersionId ? "승인" : row.has_version ? "작성" : "선택";
        return {
          id: `workspace:${row.id}`, source: "MariaDB",
          title: clean(doc.topic?.title) || clean(row.title),
          question: clean(doc.topic?.question), finding: clean(selected?.discovery?.text),
          conclusion: clean(selected?.conclusion?.text ?? selected?.conclusion),
          status, ...historyDate(publishedAt, null, row.updated_at ?? row.created_at), url: publishedUrl,
        };
      });
      for (const job of jobs) {
        const topics = parseDocument(job.topics);
        if (!Array.isArray(topics)) continue;
        for (const t of topics) {
          if (!t?.id || !(t.title || t.question)) continue;
          records.push({
            id: `discover:${job.id}:${t.id}`, source: "MariaDB",
            title: clean(t.title || t.question), status: "추천", question: clean(t.question),
            finding: null, conclusion: null, ...historyDate(null, null, job.created_at), url: null,
          });
        }
      }
      return records.filter((item) => item.title);
    } finally {
      try {
        await connection.rollback();
      } finally {
        connection.release();
      }
    }
  } finally {
    await closeDatabase();
  }
}

export async function readHistory({
  historyPath = path.join(process.env.D_BLOG_HOME || path.join(os.homedir(), "Documents", "_ProjectArtifacts", "D-blog"), "topic-history.json"),
} = {}) {
  const inputs = [["d-blog", () => blogHistory(historyPath)], ["MariaDB", workspaceHistory]];
  const outcomes = await Promise.allSettled(inputs.map(([, read]) => read()));
  return {
    records: outcomes.flatMap((r) => r.status === "fulfilled" ? r.value : []),
    sources: outcomes.map((r, i) => ({
      source: inputs[i][0], status: r.status === "fulfilled" ? "confirmed" : "unavailable",
      count: r.status === "fulfilled" ? r.value.length : null,
      reason: r.status === "fulfilled" ? null
        : /^[A-Z0-9_]+$/.test(r.reason?.code ?? r.reason?.message ?? "") ? r.reason.code ?? r.reason.message : "READ_FAILED",
    })),
  };
}
