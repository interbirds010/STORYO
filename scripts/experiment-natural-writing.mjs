import {
  mkdir,
  readFile,
  writeFile,
  appendFile,
  readdir,
  realpath,
} from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { randomInt } from "node:crypto";
import path from "node:path";
import os from "node:os";
import { z } from "zod";
import {
  experimentContext,
  executeWritingExperiment,
  sha256,
} from "../server/core/natural-writing-experiment.mjs";
import { uploadsRoot } from "../server/core/config.mjs";

const [workspaceId, outputDirectory] = process.argv.slice(2);
z.string().uuid().parse(workspaceId);
if (!outputDirectory)
  throw new Error("Workspace ID and external evidence directory required");
const allowed = path.join(
  os.homedir(),
  "Documents",
  "_ProjectArtifacts",
  "STORYO",
  "verification",
);
const root = path.resolve(outputDirectory),
  relative = path.relative(allowed, root);
if (
  !relative ||
  relative.startsWith("..") ||
  path.isAbsolute(relative) ||
  !/^\d{8}-[a-z0-9-]+$/.test(path.basename(root))
)
  throw new Error(
    "Use a dedicated YYYYMMDD-task directory in STORYO external verification artifacts",
  );
await mkdir(root, { recursive: true });
const realRelative = path.relative(
  await realpath(allowed),
  await realpath(root),
);
if (
  realRelative.startsWith("..") ||
  path.isAbsolute(realRelative) ||
  (await readdir(root)).length
)
  throw new Error(
    "Experiment output must be a new empty directory inside the approved artifact root",
  );
const base = "http://127.0.0.1:3107";
const get = async (route) => {
  const r = await fetch(base + "/api/" + route);
  if (!r.ok) throw Error("Local API read failed");
  return r.json();
};
const save = async (name, value) =>
  writeFile(
    path.join(root, name),
    typeof value === "string" ? value : JSON.stringify(value, null, 2),
    { flag: "wx" },
  );
const assets = async (w) => {
  const rows = [];
  for (const asset of w.assets)
    for (const name of [asset.original, asset.preview]) {
      if (
        path.basename(name) !== name ||
        !/^[a-f0-9-]+\.(?:original\.(?:png|jpeg|webp)|webp)$/.test(name)
      )
        throw Error("Unexpected image path");
      rows.push({
        name,
        sha256: sha256(await readFile(path.join(uploadsRoot, name))),
      });
    }
  return rows;
};
const available = async () => {
  const d = await get("diagnostics");
  if (
    !d.db ||
    d.busy ||
    d.engine.auth !== "chatgpt" ||
    d.engine.apiFallback !== false
  )
    throw Error(
      "Subscription environment unavailable or another app AI task is running",
    );
  return d;
};
try {
  const diagnostic = await available(),
    before = await get("workspaces/" + workspaceId),
    beforeAssets = await assets(before);
  const [reference, plainLanguage] = await Promise.all(
    ["REFERENCE_ARTICLE_V3.md", "EDITORIAL_PLAIN_LANGUAGE.md"].map((name) =>
      readFile(path.join(process.cwd(), "docs", name), "utf8"),
    ),
  );
  const context = experimentContext(before, { reference, plainLanguage });
  await save("workspace-before.json", before);
  await save("uploads-before.json", beforeAssets);
  await save("evidence-ledger.json", {
    evidence: JSON.parse(context.evidence),
    selectedStory: context.story,
  });
  await save("input-contract.json", {
    model: "gpt-6.1-sol",
    effort: "medium",
    maxCalls: 8,
    diagnostic,
    inputHashes: context.inputHashes,
    defaultEngineChanged: false,
    dbWrites: false,
    treatment: [
      "structured output contract versus Markdown only",
      "long existing prompt versus shorter writing prompt",
    ],
    limitation:
      "One paired sample; schema and prompt density are not independently isolated. No seed control or model-quality conclusion.",
  });
  const result = await executeWritingExperiment(context, {
    beforeCall: available,
    onStage: async (event) => {
      const name = event.arm + "-" + event.stage;
      console.log(
        JSON.stringify({
          arm: event.arm,
          stage: event.stage,
          state: event.state,
        }),
      );
      await appendFile(
        path.join(root, "progress.jsonl"),
        JSON.stringify({
          at: new Date().toISOString(),
          arm: event.arm,
          stage: event.stage,
          state: event.state,
        }) + "\n",
      );
      if (event.prompt) await save(name + ".prompt.txt", event.prompt);
      if (event.result) {
        await save(name + ".result.json", event.result);
        if (typeof event.result.output === "string")
          await save(name + ".raw.md", event.result.output);
      }
      if (event.draft)
        await save(
          name + ".md",
          `# ${event.draft.title}\n\n${event.draft.content}\n`,
        );
      if (event.review) await save(name + ".review.json", event.review);
    },
  });
  const after = await get("workspaces/" + workspaceId),
    afterAssets = await assets(after);
  await save("workspace-after.json", after);
  await save("uploads-after.json", afterAssets);
  if (
    !isDeepStrictEqual(before, after) ||
    !isDeepStrictEqual(beforeAssets, afterAssets)
  )
    throw Error(
      "Workspace or image state changed; experiment comparison is invalid",
    );
  result.preservationExact = true;
  await save("summary.json", result);
  const order = randomInt(2)
    ? ["natural", "structured"]
    : ["structured", "natural"];
  for (const [index, arm] of order.entries())
    await save(
      `sample-${index + 1}.md`,
      await readFile(path.join(root, arm + "-editor.md"), "utf8"),
    );
  await save(
    "sample-key.json",
    Object.fromEntries(order.map((arm, i) => [`sample-${i + 1}`, arm])),
  );
  await save(
    "FULL_COMPARISON.md",
    `# STORYO 구조 비교 실험 원고 전문\n\n사용자 품질 평가 전입니다. 단일 A/B 쌍으로 구조의 인과 효과를 확정하지 않습니다. 기본 엔진과 기존 DB는 바꾸지 않았습니다.\n\n## 기존 구조화 방식 · 최종 편집 원고\n\n${await readFile(path.join(root, "structured-editor.md"), "utf8")}\n\n---\n\n## 자연어 우선 방식 · 최종 편집 원고\n\n${await readFile(path.join(root, "natural-editor.md"), "utf8")}\n`,
  );
  console.log(
    JSON.stringify({
      complete: true,
      readyForHumanComparison: result.readyForHumanComparison,
      preservationExact: true,
      root,
    }),
  );
} catch (error) {
  await save("failure.json", {
    code: error.code || "EXPERIMENT",
    message: error.code
      ? error.message
      : "실험이 중단됐습니다. 저장된 단계별 기록을 확인하세요. 기존 DB는 변경하지 않았습니다.",
  });
  console.error(
    "Experiment stopped; no retry or default-engine switch. See external failure.json.",
  );
  process.exitCode = 1;
}
