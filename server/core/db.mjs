import mariadb from "mariadb";
import { randomUUID } from "node:crypto";
import { databaseConfig } from "./config.mjs";
let pool;
export async function database() {
  return (pool ??= mariadb.createPool(await databaseConfig()));
}
export async function closeDatabase() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
export const parseDocument = (v) => (typeof v === "string" ? JSON.parse(v) : v);
export async function query(sql, args = []) {
  return (await database()).query(sql, args);
}
export async function createWorkspace(topic) {
  const id = randomUUID();
  const doc = {
    topic,
    research: null,
    stories: [],
    selectedStoryId: null,
    currentVersionId: null,
    review: null,
    images: [],
    approvedVersionId: null,
    publication: null,
  };
  await query(
    "INSERT INTO storyo_workspaces(id,title,document) VALUES (?,?,?)",
    [id, topic.question, JSON.stringify(doc)],
  );
  return getWorkspace(id);
}
export async function listWorkspaces() {
  return query(
    "SELECT id,title,revision,created_at,updated_at FROM storyo_workspaces ORDER BY updated_at DESC LIMIT 100",
  );
}
export async function getWorkspace(id) {
  const rows = await query("SELECT * FROM storyo_workspaces WHERE id=?", [id]);
  if (!rows.length) return null;
  const w = rows[0];
  return { ...w, document: parseDocument(w.document) };
}
export async function updateWorkspace(id, doc, revision) {
  const r = await query(
    "UPDATE storyo_workspaces SET document=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP(3) WHERE id=? AND revision=?",
    [JSON.stringify(doc), id, revision],
  );
  if (r.affectedRows !== 1)
    throw Object.assign(
      new Error(
        "다른 변경이 먼저 저장되었습니다. 새로고침 후 다시 시도하세요.",
      ),
      { code: "CONFLICT" },
    );
  return getWorkspace(id);
}
export async function versions(id) {
  return query(
    "SELECT id,version_no,stage,title,content,parent_id,created_at FROM storyo_versions WHERE workspace_id=? ORDER BY version_no DESC",
    [id],
  );
}
export async function appendVersion(
  id,
  { title, content, stage = "manual", parentId = null, activate = true },
  expectedRevision,
) {
  const conn = await (await database()).getConnection();
  try {
    await conn.beginTransaction();
    const rows = await conn.query(
      "SELECT document,revision FROM storyo_workspaces WHERE id=? FOR UPDATE",
      [id],
    );
    if (!rows.length) throw new Error("NOT_FOUND");
    const w = rows[0];
    if (expectedRevision !== undefined && w.revision !== expectedRevision)
      throw Object.assign(
        new Error("편집 중 다른 버전이 저장됐습니다. 다시 불러오세요."),
        { code: "CONFLICT" },
      );
    const ns = await conn.query(
      "SELECT COALESCE(MAX(version_no),0)+1 AS n FROM storyo_versions WHERE workspace_id=?",
      [id],
    );
    const v = {
      id: randomUUID(),
      version_no: Number(ns[0].n),
      stage,
      title,
      content,
      parent_id: parentId,
    };
    await conn.query(
      "INSERT INTO storyo_versions(id,workspace_id,version_no,stage,title,content,parent_id) VALUES (?,?,?,?,?,?,?)",
      [v.id, id, v.version_no, stage, title, content, parentId],
    );
    if (activate) {
      const doc = parseDocument(w.document);
      doc.currentVersionId = v.id;
      doc.approvedVersionId = null;
      doc.review = null;
      doc.images = [];
      await conn.query(
        "UPDATE storyo_workspaces SET document=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP(3) WHERE id=?",
        [JSON.stringify(doc), id],
      );
    }
    await conn.commit();
    return v;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}
export async function editorialRecords(workspaceId) {
  const rows = await query(
    "SELECT detail FROM storyo_jobs WHERE workspace_id=? AND state='succeeded' AND task IN ('draft','edit','factcheck') ORDER BY created_at DESC LIMIT 100",
    [workspaceId],
  );
  return rows
    .map((r) => parseDocument(r.detail))
    .map((j) => ({
      jobId: j.id,
      task: j.task,
      promptVersion: j.promptVersion,
      versionId: j.result?.output?.version?.id || j.result?.output?.versionId,
      editorial: j.result?.output?.editorial || null,
      review: j.task === "factcheck" ? j.result?.output : null,
    }))
    .filter((r) => r.versionId);
}
export async function saveJob(job) {
  await query(
    "INSERT INTO storyo_jobs(id,workspace_id,task,state,detail) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE state=VALUES(state),detail=VALUES(detail),updated_at=CURRENT_TIMESTAMP(3)",
    [job.id, job.workspaceId || null, job.task, job.state, JSON.stringify(job)],
  );
}
export async function getJob(id) {
  const rows = await query("SELECT detail FROM storyo_jobs WHERE id=?", [id]);
  return rows.length ? parseDocument(rows[0].detail) : null;
}
export async function recentJobs() {
  const rows = await query(
    "SELECT detail FROM storyo_jobs ORDER BY created_at DESC LIMIT 20",
  );
  return rows.map((r) => parseDocument(r.detail));
}
export async function recoverJobs() {
  const jobs = await recentJobs();
  for (const j of jobs)
    if (["queued", "running"].includes(j.state)) {
      j.state = "failed";
      j.error = {
        code: "INTERRUPTED",
        message:
          "이전 앱 실행에서 작업이 중단되었습니다. 이전 결과는 보존되었으며 직접 재실행할 수 있습니다.",
      };
      await saveJob(j);
    }
}
