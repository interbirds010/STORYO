import test from "node:test";
import assert from "node:assert/strict";
import { assessStories, factLedger, assertStoryReady, planningPrompt, reviewStories } from "../server/core/story-planning.mjs";
import { claimEvidence } from "../server/core/sources.mjs";
const url = "https://example.com/official";
const quotes = ["시험에서 확인한 첫 번째 서로 다른 사실입니다.", "제품별 두 번째 성능 차이는 이 조건에서 확인했습니다.", "세 번째 안전성 결과도 같은 공식 자료에 기록했습니다."];
const research = {
  sources: [{ url, status: "verified", excerpt: quotes.join(" ") }],
  claims: quotes.map((quote, i) => ({ id: `C${i + 1}`, text: quote, quote, sourceUrls: [url], status: "supported" })),
  uncertainties: ["현재 판매가격과 검색량 미확인"],
};
const proposal = () => ({ stories: Array.from({ length: 3 }, (_, i) => ({
  id: `S${i + 1}`, title: "가격만으로 제품을 골라도 될까요?", pattern: "비교", promise: "조건별 차이 확인",
  question: "제품 선택에 필요한 사실이 무엇일까?", outline: ["처음의 질문", "새로운 사실", "생활 판단"], ending: "조건을 확인하고 선택",
  claimIds: ["C1", "C2", "C3"], readerSituation: "필터 교체 시기가 되어 제품 정보를 비교하는 상황",
  discovery: { text: "처음 본 성능과 다른 항목의 결과는 다르다.", claimIds: ["C2"] },
  evidenceArc: { opening: ["C1"], middle: ["C2"], ending: ["C3"] },
  assessment: Object.fromEntries(["question", "evidence", "discovery", "relevance", "progression", "sources"].map((k) => [k, { verdict: "enough", reason: `${k}에 필요한 근거를 연결했다.` }])),
  additionalResearch: [],
})) });
test("READY requires separate verified facts and a new, linked midpoint, not the model label alone", () => {
  const ready = assessStories(proposal(), research);
  assert.equal(ready.stories[0].readiness.status, "READY");
  assert.equal(ready.stories[0].readiness.humanApproval, "pending");
  assert.doesNotThrow(() => assertStoryReady(ready.stories[0], research));
  const same = proposal(); same.stories[0].evidenceArc.opening.push("C2");
  assert.equal(assessStories(same, research).stories[0].readiness.status, "NEED_MORE_RESEARCH");
  const repeated = structuredClone(research); repeated.claims[1].quote = quotes[0];
  assert.equal(assessStories(proposal(), repeated).stories[0].readiness.status, "NEED_MORE_RESEARCH");
});
test("missing research and unsuitable premises remain different outcomes", () => {
  const p = proposal(); p.stories[0].additionalResearch = ["같은 시험 조건의 실제 비교 제품을 확인해야 함"];
  p.stories[1].assessment.discovery = { verdict: "missing", reason: "도입 이후 새로운 사실이 없다." };
  p.stories[2].assessment.question = { verdict: "unsuitable", reason: "독자가 기대한 질문에 답하지 못하는 자료다." };
  assert.deepEqual(assessStories(p, research).stories.map((s) => s.readiness.status), ["NEED_MORE_RESEARCH", "NEED_MORE_RESEARCH", "NOT_SUITABLE"]);
});
test("independent critique can withhold author READY but cannot upgrade an author research gap", () => {
  const p = proposal(); p.stories[1].assessment.discovery = { verdict: "missing", reason: "중반 자료가 충분하지 않다." };
  const initial = assessStories(p, research);
  const reviews = initial.stories.map((s) => ({ storyId: s.id, assessment: structuredClone(proposal().stories[0].assessment), additionalResearch: [] }));
  reviews[0].assessment.progression = { verdict: "missing", reason: "숫자 설명 이후의 이야기를 진행할 자료가 없다." };
  const checked = reviewStories(initial, { reviews }, research);
  assert.deepEqual(checked.stories.map((s) => s.readiness.status), ["NEED_MORE_RESEARCH", "NEED_MORE_RESEARCH", "READY"]);
  assert.equal(initial.stories[0].readiness.status, "READY");
  assert.throws(() => assertStoryReady(checked.stories[0], research), { code: "STORY_NOT_READY" });
  assert.doesNotThrow(() => assertStoryReady(checked.stories[2], research));
  reviews[0].storyId = "unknown";
  assert.throws(() => reviewStories(initial, { reviews }, research), { code: "SCHEMA" });
});
test("invented IDs, unverifiable quotes and duplicate fact IDs cannot make a story ready", () => {
  const p = proposal(); p.stories[0].discovery.claimIds = ["FAKE"];
  assert.equal(assessStories(p, research).stories[0].readiness.status, "NEED_MORE_RESEARCH");
  const r = structuredClone(research); r.claims[0].quote = "실제 자료에 존재하지 않는 인용문을 만들어냅니다.";
  assert.equal(factLedger(r).facts.length, 2);
  r.claims[1].id = r.claims[2].id;
  assert.equal(factLedger(r).facts.length, 0);
  const duplicates = proposal(); duplicates.stories[1].id = duplicates.stories[0].id;
  assert.throws(() => assessStories(duplicates, research), { code: "SCHEMA" });
});
test("draft gate rechecks evidence, preserves legacy editing and never mutates old records", () => {
  const r = structuredClone(research), original = structuredClone(r);
  const story = assessStories(proposal(), r).stories[0];
  assert.deepEqual(r, original);
  r.sources[0].status = "blocked";
  assert.throws(() => assertStoryReady(story, r), { code: "STORY_NOT_READY" });
  assert.doesNotThrow(() => assertStoryReady({ id: "old-story", title: "기존 기획" }, r));
});
test("one source retains distant exact claim passages without accepting changed figures or empty quotes", () => {
  const first = "공식 시험에서 확인한 미세먼지 성능 우수 제품은 8개입니다.";
  const last = "다른 항목인 유해가스 기준 충족 제품은 4개입니다.";
  const text = first + " 중간의 다른 문장입니다. ".repeat(500) + last;
  const result = claimEvidence(text, [first, last, last.replace("4개", "8개"), ""]);
  assert.deepEqual(result.map((r) => r.matched), [true, true, false, false]);
  assert.ok(result[1].excerpt.includes(last));
  assert.ok(!result[1].excerpt.includes(first));
});
test("planner receives only the research fact ledger, not topic pitch or unsupported claims as facts", () => {
  const prompt = planningPrompt({ question: "어떤 조건을 확인할까?", basis: "THIS_IS_NOT_EVIDENCE" }, research);
  assert.ok(!prompt.includes("THIS_IS_NOT_EVIDENCE"));
  assert.ok(prompt.includes("현재 판매가격과 검색량 미확인"));
  assert.ok(prompt.includes(quotes[0]));
});
