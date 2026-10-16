import test from "node:test";
import assert from "node:assert/strict";
import { codexOutputArgs, EngineError } from "../server/core/engine.mjs";
import { writingSchema } from "../server/core/editorial.mjs";
import { jobRequest } from "../server/core/contracts.mjs";
import {
  experimentContext,
  naturalWritingPrompt,
  parseNaturalDraft,
  executeWritingExperiment,
} from "../server/core/natural-writing-experiment.mjs";

const url = "https://example.com/official";
const research = {
  sources: [
    {
      url,
      status: "verified",
      excerpt: "공식 시험은 세탁량 4kg에 필요한 세제의 비용을 비교했습니다.",
      publisher: "공식기관",
      title: "시험",
      publishedAt: "2026-08-19",
      accessedAt: "2026-10-16T00:00:00Z",
    },
  ],
  claims: [
    {
      id: "C1",
      text: "4kg 비용 비교",
      quote: "공식 시험은 세탁량 4kg에 필요한 세제의 비용을 비교했습니다.",
      sourceUrls: [url],
      status: "supported",
      limitations: "과거 시험 조건 한정",
    },
  ],
};
const workspace = {
  document: {
    topic: { question: "같은 빨래 양에서 비교할까?" },
    research,
    stories: [{ id: "s1", question: "같은 빨래 양에서 비교할까?" }],
    selectedStoryId: "s1",
    approvedVersionId: "preserved",
  },
};
const context = () =>
  experimentContext(workspace, {
    reference: "문장 복제가 아닌 v3 읽는 느낌",
    plainLanguage: "기존 일상어 계약",
  });
const prose = Array.from(
  { length: 8 },
  (_, i) =>
    `자연어 문단 ${i + 1}입니다. 빨래를 모아 세탁하는 날에는 필요한 세제 양도 살펴보게 됩니다. 같은 양의 빨래를 비교해야 비용 차이를 살필 수 있습니다. 이 이야기는 실제 사용 후기가 아닙니다.`,
).join("\n\n");
const writing = () => ({
  title: "구조화 방식 시험 원고 제목",
  plan: {
    readerQuestion: "질문",
    lifeContext: "생활 맥락",
    openingCuriosity: "궁금증",
    midpointDiscovery: "발견",
    conclusion: "판단",
    comparisonLimits: "실측 한계",
  },
  facts: [
    {
      id: "f1",
      claim: "4kg 비교",
      passageId: "S1P1",
      limitation: "당시 조건 한정",
    },
  ],
  paragraphs: Array.from({ length: 6 }, (_, i) => ({
    text: `구조화 문단 ${i + 1}입니다. ` + prose.slice(0, 100),
    role: "evidence",
    adds: "정보",
    linkFromPrevious: "질문을 이어 설명",
    factIds: ["f1"],
  })),
  changes: ["문장 흐름 편집"],
});
const review = () => ({
  summary: "독립 사실 검토",
  needsChanges: false,
  requiredCaveats: ["당시 조건 유지"],
  findings: [
    {
      claim: "4kg 비용 비교",
      status: "supported",
      sourceUrls: [url],
      passageIds: ["S1P1"],
      note: "원문 대조",
    },
  ],
});

test("Markdown mode removes only the output schema gate and cannot be selected through the default API contract", () => {
  assert.deepEqual(codexOutputArgs("structured", "schema.json"), [
    "--output-schema",
    "schema.json",
  ]);
  assert.deepEqual(codexOutputArgs("markdown", "schema.json"), []);
  assert.throws(() => codexOutputArgs("unknown", "x"), { code: "INPUT" });
  assert.equal(
    jobRequest.safeParse({ task: "draft", outputFormat: "markdown" }).success,
    false,
  );
});
test("natural writer receives the same evidence and story without requesting paragraph analysis", () => {
  const c = context(),
    prompt = naturalWritingPrompt(c);
  assert.ok(prompt.includes(c.evidence));
  assert.ok(prompt.includes(c.storyJSON));
  for (const field of ["linkFromPrevious", "factIds", "paragraphs", "adds"])
    assert.ok(!prompt.includes(field));
  assert.equal(
    experimentContext(structuredClone(workspace), {
      reference: c.reference,
      plainLanguage: c.plainLanguage,
    }).inputHashes.evidence,
    c.inputHashes.evidence,
  );
  const bad = structuredClone(workspace);
  bad.document.research.sources[0].status = "unverified";
  assert.throws(
    () => experimentContext(bad, { reference: "r", plainLanguage: "p" }),
    { code: "EVIDENCE" },
  );
});
test("natural parsing preserves continuous prose and rejects JSON or invented source links", () => {
  const d = parseNaturalDraft("# 자연어 원고 제목\n\n" + prose, research);
  assert.equal(d.content.split("\n\n자료 목록")[0], prose);
  assert.ok(d.content.endsWith("원문 확인: 2026-10-16"));
  assert.throws(
    () => parseNaturalDraft('{"content":"not markdown"}', research),
    { code: "SCHEMA" },
  );
  assert.throws(
    () =>
      parseNaturalDraft(
        "# 원고 제목\n\n" + prose + "\n\nhttps://invented.example/",
        research,
      ),
    { code: "EVIDENCE" },
  );
});
test("paired experiment separates writing, review and editing with eight matched calls and preserves input", async () => {
  const before = structuredClone(workspace),
    calls = [],
    events = [];
  const result = await executeWritingExperiment(context(), {
    structured: async (args) => {
      calls.push({ mode: "structured", ...args });
      return { output: args.schema === writingSchema ? writing() : review() };
    },
    markdown: async (args) => {
      calls.push({ mode: "markdown", ...args });
      return { output: "# 자연어 원고 제목\n\n" + prose };
    },
    onStage: async (e) => events.push(e),
  });
  assert.equal(calls.length, 8);
  assert.equal(calls.filter((c) => c.mode === "markdown").length, 2);
  assert.equal(calls.filter((c) => c.schema === writingSchema).length, 2);
  assert.ok(
    calls.every(
      (c) =>
        c.model === "gpt-6.1-sol" &&
        c.effort === "medium" &&
        c.search === false,
    ),
  );
  const naturalEditor = events.find(
    (e) => e.arm === "natural" && e.stage === "editor" && e.prompt,
  );
  assert.ok(naturalEditor.prompt.includes("독립 사실 검토"));
  assert.ok(naturalEditor.prompt.includes(prose));
  assert.equal(result.readyForHumanComparison, true);
  assert.equal(result.humanStyleApproval, "pending");
  assert.equal(result.defaultEngineChanged, false);
  assert.deepEqual(workspace, before);
});
test("quota failures stop the experiment without retry or default-engine substitution", async () => {
  let calls = 0;
  await assert.rejects(
    executeWritingExperiment(context(), {
      structured: async () => {
        calls++;
        return { output: writing() };
      },
      markdown: async () => {
        calls++;
        throw new EngineError("LIMIT", "구독 한도");
      },
    }),
    { code: "LIMIT" },
  );
  assert.equal(calls, 2);
});
test("unresolved final facts prevent a comparison-ready result, regardless of prose quality", async () => {
  const result = await executeWritingExperiment(context(), {
    structured: async (args) => ({
      output:
        args.schema === writingSchema
          ? writing()
          : {
              ...review(),
              needsChanges: true,
              findings: [{ ...review().findings[0], status: "uncertain" }],
            },
    }),
    markdown: async () => ({ output: "# 자연어 원고 제목\n\n" + prose }),
  });
  assert.equal(result.readyForHumanComparison, false);
  assert.equal(result.humanStyleApproval, "pending");
});
