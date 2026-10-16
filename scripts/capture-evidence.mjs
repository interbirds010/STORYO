import { mkdir, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
const root = process.argv[2],
  phase = process.argv[3];
if (!root || !["before-restart", "after-restart"].includes(phase))
  throw new Error("external evidence directory and phase required");
await mkdir(root, { recursive: true });
async function preserve(name, value) {
  const file = path.join(root, name);
  const bytes =
    typeof value === "string" ? value : JSON.stringify(value, null, 2) + "\n";
  try {
    await writeFile(file, bytes, { flag: "wx" });
  } catch (e) {
    if (e.code !== "EEXIST" || (await readFile(file, "utf8")) !== bytes)
      throw new Error("Evidence already exists with different bytes: " + name);
  }
}
const base = "http://127.0.0.1:3107";
const list = await (await fetch(base + "/api/workspaces")).json();
const w = await (await fetch(base + "/api/workspaces/" + list[0].id)).json();
const jobs = await (await fetch(base + "/api/jobs")).json();
await preserve("workspace-" + phase + ".json", w);
for (const j of jobs) await preserve(j.task + "-" + j.id + ".json", j);
for (const v of w.versions)
  await preserve(
    "draft-v" + v.version_no + ".md",
    "# " + v.title + "\n\n" + v.content + "\n",
  );
const result = {
  phase,
  workspaceId: w.id,
  versionCount: w.versions.length,
  assets: w.assets.length,
  approvedVersionId: w.document.approvedVersionId,
  currentVersionId: w.document.currentVersionId,
  latestReviewNeedsChanges: w.document.review?.needsChanges,
  workspaceHash: createHash("sha256").update(JSON.stringify(w)).digest("hex"),
  jobs: jobs.map((j) => ({
    id: j.id,
    task: j.task,
    state: j.state,
    model: j.model,
    effort: j.effort,
    durationMs: j.durationMs,
    usage: j.result?.usage,
    webCalls: j.result?.web?.length,
  })),
};
if (phase === "after-restart") {
  const prior = JSON.parse(
    await readFile(path.join(root, "workspace-before-restart.json"), "utf8"),
  );
  result.persistenceExact = JSON.stringify(prior) === JSON.stringify(w);
  if (!result.persistenceExact) throw new Error("Restart persistence mismatch");
}
await preserve("summary-" + phase + ".json", result);
console.log(
  JSON.stringify(
    {
      phase,
      versionCount: result.versionCount,
      assets: result.assets,
      approved: result.approvedVersionId,
      persistenceExact: result.persistenceExact,
      jobs: result.jobs.map((j) => ({
        task: j.task,
        state: j.state,
        durationMs: j.durationMs,
      })),
    },
    null,
    2,
  ),
);
