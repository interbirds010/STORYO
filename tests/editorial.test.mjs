import test from "node:test";
import assert from "node:assert/strict";
import {
  materializeWriting,
  validateReview,
  writingPrompt,
  selectVersionReview,
} from "../server/core/editorial.mjs";
import { jobRequest } from "../server/core/contracts.mjs";

const url = "https://example.com/official";
const research = {
  sources: [
    {
      url,
      status: "verified",
      excerpt: "시험대상 제품의 권장 세탁량은 4kg이며 캡슐은 1개를 사용합니다.",
      publisher: "공식기관",
      title: "시험 조건",
      publishedAt: "2026-08-19",
      accessedAt: "2026-10-16T00:00:00Z",
    },
  ],
};
const writing = () => ({
  title: "한 알의 가격을 어떻게 비교할까?",
  plan: {
    readerQuestion: "핵심 질문",
    lifeContext: "일반적 생활 맥락",
    openingCuriosity: "처음의 궁금증",
    midpointDiscovery: "확인된 발견",
    conclusion: "생활 판단",
    comparisonLimits: "실제 제품별 가격 역전 미확인",
  },
  facts: [
    {
      id: "F1",
      claim: "시험 조건은 4kg이다.",
      passageId: "S1P1",
      limitation: "해당 시험에 한정",
    },
  ],
  paragraphs: Array.from({ length: 6 }, (_, i) => ({
    text: `문단 ${i + 1}은 독자의 질문을 따라 자연스럽게 이어집니다.`,
    role: i === 2 ? "evidence" : "interpretation",
    adds: `새 정보 ${i}`,
    linkFromPrevious: "앞 문단의 질문을 이어 설명",
    factIds: i === 2 ? ["F1"] : [],
  })),
  changes: ["계산 기준을 되풀이한 문단 통합"],
});
test("comparison editing uses only that version's preserved review without changing the active review", () => {
  const active = {
    versionId: "active",
    needsChanges: false,
    summary: "현재 원고의 검증",
  };
  const candidate = {
    versionId: "candidate",
    needsChanges: false,
    summary: "비교 원고의 검증",
  };
  const document = { review: active, approvedVersionId: "active" };
  const before = structuredClone(document);
  const records = [{ versionId: "candidate", review: candidate }];
  assert.equal(selectVersionReview(document, records, "candidate"), candidate);
  assert.equal(selectVersionReview(document, records, "active"), active);
  assert.equal(selectVersionReview(document, records, "unknown"), null);
  assert.deepEqual(document, before);
});
test("writing keeps internal planning out of prose and builds sources from verified evidence", () => {
  const r = materializeWriting(writing(), research);
  assert.ok(r.content.includes(url));
  assert.ok(!r.content.includes("실제 제품별 가격 역전 미확인"));
  assert.equal(
    r.editorial.plan.comparisonLimits,
    "실제 제품별 가격 역전 미확인",
  );
  assert.equal(r.editorial.paragraphs.length, 6);
  assert.equal(r.editorial.humanApproval, "pending");
  assert.equal(r.editorial.paragraphs[2].text, undefined);
});
test("writing refuses invented passage IDs, injected quotes and unverified sources", () => {
  const badUrl = writing();
  badUrl.facts[0].passageId = "invented";
  assert.throws(() => materializeWriting(badUrl, research), {
    code: "EVIDENCE",
  });
  const changed = writing();
  changed.facts[0].quote = "시험대상 제품의 권장 세탁량은 7kg이며";
  assert.throws(
    () => materializeWriting(changed, research),
    (error) => error.name === "ZodError",
  );
  assert.throws(
    () =>
      materializeWriting(writing(), {
        sources: [{ ...research.sources[0], status: "unverified" }],
      }),
    { code: "EVIDENCE" },
  );
});
test("paragraphs cannot cite missing or duplicate ledger facts", () => {
  const missing = writing();
  missing.paragraphs[2].factIds = ["invented"];
  assert.throws(() => materializeWriting(missing, research), {
    code: "EVIDENCE",
  });
  const empty = writing();
  empty.paragraphs[2].factIds = [];
  assert.throws(() => materializeWriting(empty, research), {
    code: "EVIDENCE",
  });
  const dup = writing();
  dup.facts.push({ ...dup.facts[0] });
  assert.throws(() => materializeWriting(dup, research), { code: "EVIDENCE" });
});
test("fact checking cannot claim support just because a URL exists", () => {
  const base = {
    needsChanges: false,
    requiredCaveats: ["시험 조건 유지"],
    summary: "검토",
    findings: [
      {
        claim: "4kg 조건",
        status: "supported",
        sourceUrls: [url],
        quote: "시험대상 제품의 권장 세탁량은 4kg이며",
        note: "원문 대조",
      },
    ],
  };
  assert.equal(validateReview(base, research).needsChanges, false);
  assert.equal(
    validateReview(
      { ...base, findings: [{ ...base.findings[0], passageIds: ["S1P1"] }] },
      research,
    ).needsChanges,
    false,
  );
  assert.equal(
    validateReview(
      {
        ...base,
        findings: [{ ...base.findings[0], passageIds: ["invented"] }],
      },
      research,
    ).needsChanges,
    true,
  );
  for (const quote of ["", "시험대상 제품의 권장 세탁량은 7kg이며"]) {
    const r = validateReview(
      { ...base, findings: [{ ...base.findings[0], quote }] },
      research,
    );
    assert.equal(r.findings[0].status, "uncertain");
    assert.equal(r.needsChanges, true);
  }
  assert.equal(
    validateReview(
      {
        ...base,
        findings: [
          {
            ...base.findings[0],
            status: "interpretation",
            sourceUrls: [],
            quote: "",
          },
        ],
      },
      research,
    ).needsChanges,
    false,
  );
});
test("subscription job contract preserves input-free discovery and existing stages", () => {
  for (const task of [
    "discover",
    "research",
    "stories",
    "draft",
    "factcheck",
    "edit",
    "partial",
    "images",
  ])
    assert.equal(jobRequest.parse({ task }).task, task);
  assert.equal(
    jobRequest.parse({ task: "edit", preserveCurrent: true }).preserveCurrent,
    true,
  );
  assert.equal(
    jobRequest.safeParse({ task: "research", preserveCurrent: true }).success,
    false,
  );
  const prompt = writingPrompt({
    role: "writer",
    reference: "文体参照",
    plainLanguage: "사용자 문체 계약: 첫 번째 읽기에 뜻을 알 수 있는 일상어",
    evidence: research,
    story: { question: "사용자 선택 질문" },
  });
  assert.ok(prompt.includes("가격 역전"));
  assert.ok(prompt.includes("사용자 선택 질문"));
  assert.ok(prompt.includes("스토리 작가"));
  assert.ok(
    prompt.includes("사용자 문체 계약: 첫 번째 읽기에 뜻을 알 수 있는 일상어"),
  );
});
