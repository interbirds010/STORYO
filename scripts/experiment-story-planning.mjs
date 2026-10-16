import { mkdir, readdir, realpath, readFile, writeFile, appendFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import path from "node:path";
import os from "node:os";
import { runCodex } from "../server/core/engine.mjs";
import { researchSchema } from "../server/core/contracts.mjs";
import { verifyResearchSources } from "../server/core/sources.mjs";
import { safety, checkResearch } from "../server/core/pipeline.mjs";
import { planningVersion, researchPrompt, planningPrompt, planningSchema, factLedger, assessStories,
  planningReviewPrompt, planningReviewSchema, reviewStories } from "../server/core/story-planning.mjs";
import { uploadsRoot } from "../server/core/config.mjs";

const [discoveryFile, topicId, outputDirectory] = process.argv.slice(2);
if (!discoveryFile || !topicId || !outputDirectory) throw Error("Discovery evidence, topic ID and new output directory required");
const allowed = path.join(os.homedir(), "Documents", "_ProjectArtifacts", "STORYO", "verification");
const root = path.resolve(outputDirectory);
const inside = (base, target) => { const r = path.relative(base, target); return r && !r.startsWith("..") && !path.isAbsolute(r); };
if (!inside(allowed, root) || !/^\d{8}-[a-z0-9-]+$/.test(path.basename(root))) throw Error("Use a dedicated STORYO external verification directory");
await mkdir(root, { recursive: true });
if (!inside(await realpath(allowed), await realpath(root)) || (await readdir(root)).length) throw Error("Output must be a new empty directory");
const save = (name, value) => writeFile(path.join(root, name), typeof value === "string" ? value : JSON.stringify(value, null, 2), { flag: "wx" });
const hash = (data) => createHash("sha256").update(data).digest("hex");
const get = async (route) => { const r = await fetch("http://127.0.0.1:3107/api/" + route); if (!r.ok) throw Error("Local read failed"); return r.json(); };
async function snapshot() {
  const rows = await get("workspaces"), workspaces = [], assets = [];
  for (const row of rows) {
    const w = await get("workspaces/" + row.id); workspaces.push(w);
    for (const a of w.assets) for (const name of [a.original, a.preview]) {
      if (path.basename(name) !== name) throw Error("Unexpected image path");
      assets.push({ name, sha256: hash(await readFile(path.join(uploadsRoot, name))) });
    }
  }
  return { workspaces, assets };
}
async function available() {
  const d = await get("diagnostics");
  if (!d.db || d.busy || d.engine.auth !== "chatgpt" || d.engine.apiFallback !== false) throw Error("Subscription/app state unavailable or busy");
  return d;
}
let before;
try {
  const diagnostic = await available();
  before = await snapshot();
  await save("state-before.json", before);
  const bytes = await readFile(discoveryFile), discovery = JSON.parse(bytes);
  const candidates = discovery.result?.output?.topics || discovery.topics;
  const topic = candidates?.find((t) => t.id === topicId);
  if (!topic || topic.evidenceStatus !== "verified" || /세제|세탁|섬유유연|의류관리/.test(topic.question)) throw Error("Use an existing verified non-laundry topic");
  await save("candidate-selection.json", { originalFile: path.resolve(discoveryFile), originalSha256: hash(bytes), reusedTopic: topic,
    candidates: candidates.map((t) => ({ id: t.id, question: t.question, evidenceStatus: t.evidenceStatus,
      excluded: /세제|세탁|섬유유연|의류관리/.test(t.question) })),
    reason: "기존 원문 확인 후보 재사용. 미세먼지/가스 성능과 안전성의 실제 비교 사실이 있는지 추가 조사. 점수·독자 관심은 편집 가설." });
  await save("run-contract.json", { diagnostic, planningVersion, model: "gpt-6.1-sol", effort: "medium", maxCalls: 3, manuscripts: 0, dbWrites: false, paidApiFallback: false });
  async function call(stage, schema, prompt, search) {
    await available();
    await save(stage + ".prompt.txt", safety + "\n" + prompt);
    console.log(JSON.stringify({ stage, state: "running" }));
    const result = await runCodex({ schema, prompt: safety + "\n" + prompt, search,
      onProgress: (p) => { if (p.type === "turn.completed") console.log(JSON.stringify({ stage, ...p })); } });
    await save(stage + ".result.json", result);
    await appendFile(path.join(root, "progress.jsonl"), JSON.stringify({ stage, elapsedMs: result.elapsedMs, webCount: result.web.length }) + "\n");
    return result;
  }
  const raw = await call("research", researchSchema, researchPrompt(topic), true);
  const sources = await verifyResearchSources(raw.output);
  const research = checkResearch({ ...raw.output, sources, checkedAt: new Date().toISOString() });
  await save("research-verified.json", research);
  await save("fact-ledger.json", factLedger(research));
  if (!research.claims.some((c) => c.status === "supported")) throw Error("No verified claim; planning blocked");
  const planned = await call("stories", planningSchema, planningPrompt(topic, research), false);
  const initial = assessStories(planned.output, research);
  await save("stories-initial-assessed.json", initial);
  const critique = await call("planning-review", planningReviewSchema, planningReviewPrompt(topic, research, initial.stories), false);
  const result = reviewStories(initial, critique.output, research);
  await save("stories-assessed.json", result);
  const text = result.stories.map((s, i) => `## ${i + 1}. ${s.title} — ${s.readiness.status}\n\n질문: ${s.question}\n\n생활 상황: ${s.readerSituation}\n\n중반 발견: ${s.discovery.text} (${s.discovery.claimIds.join(", ")})\n\n${s.outline.map((x, j) => `${j + 1}. ${x}`).join("\n")}\n\n마무리: ${s.ending}\n\n근거 흐름: ${JSON.stringify(s.evidenceArc)}\n\n${Object.entries(s.assessment).map(([key, a]) => `- ${key}: ${a.verdict} — ${a.reason}`).join("\n")}\n\n추가 조사: ${s.readiness.gaps.join(" / ") || "필수 공백 미표시"}`).join("\n\n");
  await save("STORY_PLANS.md", `# 새 주제 조사·스토리 기획 실험\n\n${topic.question}\n\nREADY는 원고 품질 합격·사용자 승인이 아닌 사전 평가다. 새 원고를 생성하지 않았다.\n\n${text}\n\n## 확인 출처\n\n${research.sources.map((s) => `- [${s.title}](${s.url}) — ${s.status}, ${s.accessedAt}`).join("\n")}\n`);
  await save("summary.json", { topic: topic.question, statuses: result.stories.map((s) => ({ id: s.id, status: s.readiness.status })),
    verifiedSources: sources.filter((s) => s.status === "verified").length, supportedClaims: factLedger(research).facts.length,
    aiCalls: 3, humanApproval: "pending", manuscripts: 0 });
} catch (e) {
  await save("failure.json", { code: e.code || "EXPERIMENT", message: e.code ? e.message : "조사/기획 실험이 중단됐습니다. 저장된 단계별 결과를 확인하세요." });
  console.error("Planning experiment stopped; no automatic retry or manuscript generation.");
  process.exitCode = 1;
} finally {
  if (before) {
    const after = await snapshot();
    await save("state-after.json", after);
    const unchanged = isDeepStrictEqual(before, after);
    await save("preservation.json", { exact: unchanged, workspaces: after.workspaces.length,
      versionCounts: after.workspaces.map((w) => w.versions.length), imageFiles: after.assets.length });
    if (!unchanged) { process.exitCode = 1; console.error("Preservation mismatch; stop and investigate."); }
  }
}
