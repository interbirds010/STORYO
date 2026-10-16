import { z } from "zod";
import { storySchema } from "./contracts.mjs";
import { normalize, quotePosition } from "./sources.mjs";
import { EngineError } from "./engine.mjs";

export const planningVersion = "research-story-readiness-20261016-v1";
const ids = z.array(z.string().min(1).max(80)).min(1).max(10);
const criterion = z.object({
  verdict: z.enum(["enough", "missing", "unsuitable"]),
  reason: z.string().min(5).max(700),
}).strict();
const assessmentSchema = z.object({
  question: criterion, evidence: criterion, discovery: criterion,
  relevance: criterion, progression: criterion, sources: criterion,
}).strict();
export const planningSchema = z.object({
  stories: z.array(storySchema.shape.stories.element.extend({
    readerSituation: z.string().min(10).max(700),
    discovery: z.object({ text: z.string().min(10).max(1000), claimIds: ids }).strict(),
    evidenceArc: z.object({ opening: ids, middle: ids, ending: ids }).strict(),
    assessment: assessmentSchema,
    additionalResearch: z.array(z.string().min(5).max(800)).max(8),
  }).strict()).length(3),
}).strict();
export const planningReviewSchema = z.object({ reviews: z.array(z.object({
  storyId: z.string().min(1).max(80), assessment: assessmentSchema,
  additionalResearch: z.array(z.string().min(5).max(800)).max(8),
}).strict()).length(3) }).strict();

export function researchPrompt(topic) {
  return `현재 날짜 ${new Date().toISOString().slice(0, 10)}. 선택 주제(데이터):${JSON.stringify(topic)}
실제 웹 검색과 원문 열람으로 이 질문에 답할 자료를 조사하라. 기존 검증 출처를 우선 재확인하고 필요한 근거만 추가한다. 공식 HTML 원문 우선, PDF 분석은 하지 않는다.
단순 설명을 길게 쓰기 위한 조사가 아니다. 독자의 처음 질문, 중간에 새로 알게 될 사실, 일상에서 판단할 기준을 각각 지탱하는 독립된 사실 4~8개를 찾아라. 자료가 부족하면 개수를 억지로 채우지 말고 uncertainties에 구체적 추가 조사 항목을 남겨라.
비교가 필요한 주제는 제품명·시험/발표 시점·같은 시험 조건·측정 항목을 확인하고 비교 가능한 것과 불가능한 것을 구분한다. 제조사 설명은 독립 시험 결과와 구분한다. 공식 자료 하나가 충분한 복수 사실을 담을 수 있으므로 URL 개수를 맞추려고 무관한 자료를 추가하지 마라. 최신 가격이나 인기는 확인 못하면 미확인이다. 과거 시험을 현재 모든 제품의 평가로 일반화하지 않는다.
claims는 검증 가능한 사실만 담고 블로그 전개·가정·교훈은 넣지 않는다. 각 주장에 원문 연속 인용 quote(25~160자), 실제 sourceUrls, 시점/조건/한계를 남긴다. 짧은 인용이 주장 전체를 뒷받침하지 못하면 주장을 좁히거나 uncertain으로 표시한다. sources.quote도 실제 연속 문구다. 동일 URL의 서로 다른 위치에 있는 사실도 각각 정확히 인용한다.
가짜 반전·가격 역전·개인 경험 금지. 비교 사례가 없으면 없다고 기록한다. 검색·열람 실패시 꾸미지 마라. 반환은 research 스키마이며 원고나 스토리를 쓰지 마라.`;
}

// The fact ledger is built from research only. Topic pitches and scores are
// editorial hypotheses, never extra verified evidence for the planner.
export function factLedger(research) {
  const sources = research.sources.filter((s) => s.status === "verified");
  const byUrl = new Map(sources.map((s) => [s.url, s]));
  const counts = new Map();
  for (const c of research.claims) counts.set(c.id, (counts.get(c.id) || 0) + 1);
  const facts = research.claims.filter((c) =>
    counts.get(c.id) === 1 && c.status === "supported" && c.sourceUrls.length &&
    c.sourceUrls.every((u) => byUrl.has(u)) &&
    c.sourceUrls.some((u) => quotePosition(normalize(byUrl.get(u).excerpt || ""), normalize(c.quote)) >= 0),
  );
  return { checkedAt: research.checkedAt, sources, facts,
    unresolved: research.claims.filter((c) => !facts.includes(c)),
    uncertainties: research.uncertainties };
}

export function planningPrompt(topic, research) {
  return `다음은 확인된 사실 장부와 별도의 기획 요청이다. facts만 사실 근거이며 unresolved는 채택하지 않는다.
주제 질문:${JSON.stringify(topic.question)}
사실 장부:${JSON.stringify(factLedger(research))}
서로 다른 독자 질문/출발점/중반 발견을 가진 스토리 3안을 만든다. 세제 v3 문장을 복제하지 않는다. 본문은 쓰지 마라.
각 안의 readerSituation은 일반적인 생활 상황이며 실제 사용후기처럼 꾸미지 않는다. outline은 질문→조사→새 발견→생활 판단을 반복 없이 이어갈 기획이다. discovery는 실제 사실을 통해 독자가 중반에 새롭게 이해할 내용이고 claimIds를 연결한다. claimIds는 사용한 사실 전체, evidenceArc는 도입/중반/결론을 지탱하는 사실 ID다. 중반은 도입의 사실을 바꿔 말하는 것으로 채우지 않는다. 적어도 서로 다른 사실 3개가 필요하며 같은 인용을 여러 ID로 쪼개 숫자만 맞추지 마라.
assessment의 6항목: question(관심을 가질 질문), evidence(처음부터 끝까지 근거), discovery(중반 새 발견), relevance(일상 연결), progression(반복 없는 전개), sources(실제 출처와 주장 일치). 각각 enough/missing/unsuitable와 구체적 이유. 흥미는 편집 가설이며 검색량/독자 반응 측정이 아니다.
자료가 부족하면 additionalResearch에 필요한 원문·비교 조건을 구체적으로 쓰고 missing으로 판정한다. 이 주제로 독자 질문에 답할 수 없거나 핵심 전제가 틀리면 unsuitable. 3안 모두 준비됐다고 억지 평가하지 마라. 가짜 비교·가격 역전·놀라운 척하는 반전·허구 경험 금지. 수치/조건/안전 정보를 바꾸거나 생략하여 흥미를 만들지 마라. readiness 최종 상태는 서버가 계산한다. READY여도 사용자 기획 승인이나 글쓰기 품질 합격이 아니다.`;
}

export function assessStories(output, research) {
  const value = planningSchema.parse(output), ledger = factLedger(research);
  if (new Set(value.stories.map((s) => s.id)).size !== 3)
    throw new EngineError("SCHEMA", "스토리 ID가 중복되어 채택하지 않았습니다.");
  return { stories: value.stories.map((s) => assessStory(s, ledger)) };
}
export function planningReviewPrompt(topic, research, stories) {
  return `스토리를 작성한 기획자와 별도의 비판적 사전 검토 역할이다. 원고는 쓰지 않는다.
질문:${JSON.stringify(topic.question)}\n확인 사실 장부:${JSON.stringify(factLedger(research))}
기획 3안:${JSON.stringify(stories.map(({ readiness, ...s }) => s))}
각 안의 6개 assessment를 독립적으로 다시 판단하라. 기획자의 enough 판정과 사실 ID 개수를 합격 근거로 삼지 마라. 인용의 의미가 실제 주장을 뒷받침하는지, 제목의 질문에 현재 자료로 답할 수 있는지 확인한다.
이번 목적은 정확한 설명만 반복하는 보고서를 피하고 읽을 이야기를 발견하는 것이다. 시험 조건/주의사항의 해설만 추가하면 중후반이 늘어나는 안, 같은 결론을 다른 단어로 되풀이하는 안, 다른 안과 시작점만 바꾼 안을 비판적으로 살펴라. 첫 질문에서 중간에 새롭게 알아가는 구체적 사실, 끝의 실제 판단으로 이어질 자료가 있는가? 생활 상황이 장식에 그치지 않는가?
enough/missing/unsuitable와 구체적 이유를 반환한다. 비교 제품·교차표·현장 효과 등의 자료가 있어야 제목의 약속을 지킬 수 있으면 missing과 추가 조사를 기록한다. 사실은 맞지만 이야기의 핵심 전제가 성립하지 않으면 unsuitable. 짧고 유용한 이야기는 가능하지만 자료가 없다는 설명 자체를 발견으로 과장하지 않는다. 준비되지 않은 안을 수를 맞추려고 승인하지 마라. 실제 독자 흥미는 아직 가설이며 사람의 승인을 대신하지 않는다.`;
}
export function reviewStories(planned, output, research) {
  const { reviews } = planningReviewSchema.parse(output);
  if (new Set(reviews.map((r) => r.storyId)).size !== 3 ||
      reviews.some((r) => !planned.stories.some((s) => s.id === r.storyId)))
    throw new EngineError("SCHEMA", "기획 검토의 스토리 연결이 맞지 않습니다.");
  const rank = { enough: 0, missing: 1, unsuitable: 2 };
  return { stories: planned.stories.map((s) => {
    const review = reviews.find((r) => r.storyId === s.id);
    const { readiness, ...original } = s;
    const assessment = Object.fromEntries(Object.entries(s.assessment).map(([key, a]) =>
      [key, rank[review.assessment[key].verdict] >= rank[a.verdict] ? review.assessment[key] : a]));
    const checked = assessStory({ ...original, assessment,
      additionalResearch: [...new Set([...s.additionalResearch, ...review.additionalResearch])] }, factLedger(research));
    checked.readiness.authorAssessment = s.assessment;
    checked.readiness.independentReview = review;
    return checked;
  }) };
}
function assessStory(s, ledger) {
    const facts = new Map(ledger.facts.map((c) => [c.id, c]));
    const gaps = [...s.additionalResearch];
    const selected = new Set(s.claimIds);
    const linked = [...s.claimIds, ...s.discovery.claimIds, ...Object.values(s.evidenceArc).flat()];
    if (linked.some((id) => !facts.has(id) || !selected.has(id)))
      gaps.push("스토리의 사실 ID가 검증 장부 또는 사용 사실 목록과 일치하지 않음");
    const distinctQuotes = new Set([...selected].filter((id) => facts.has(id))
      .map((id) => normalize(facts.get(id).quote).replace(/\s/g, "")));
    if (distinctQuotes.size < 3) gaps.push("서로 다른 인용으로 확인된 사실이 3개 미만임");
    if (!s.discovery.claimIds.some((id) => s.evidenceArc.middle.includes(id) && !s.evidenceArc.opening.includes(id)))
      gaps.push("중반 발견이 도입과 구분되는 실제 사실로 연결되지 않음");
    if ([...selected].some((id) => !Object.values(s.evidenceArc).flat().includes(id)))
      gaps.push("사용 사실 일부가 이야기 전개와 연결되지 않음");
    const judgments = Object.values(s.assessment);
    const status = judgments.some((a) => a.verdict === "unsuitable") ? "NOT_SUITABLE"
      : gaps.length || judgments.some((a) => a.verdict !== "enough") ? "NEED_MORE_RESEARCH" : "READY";
    return { ...s, readiness: { status, gaps: [...new Set(gaps)],
      planningVersion, assessedAt: new Date().toISOString(),
      basis: "원문 인용·사실 연결 검사 + AI 편집 가설 · 사용자 기획 평가 필요",
      humanApproval: "pending" } };
}

export function assertStoryReady(story, research) {
  // Preserve legacy manuscripts and their editing path; only newly assessed
  // planning uses this gate. No existing document is retroactively rewritten.
  if (!story.readiness) return;
  const { readiness, ...original } = story;
  const value = planningSchema.shape.stories.element.parse(original);
  const rechecked = assessStory(value, factLedger(research));
  if (story.readiness.status !== "READY" || rechecked.readiness.status !== "READY")
    throw new EngineError("STORY_NOT_READY", "자료나 이야기 근거가 부족합니다. 스토리의 추가 조사 항목을 확인하세요.");
}
