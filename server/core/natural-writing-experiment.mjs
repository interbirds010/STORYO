import { createHash } from "node:crypto";
import { runCodex, runCodexMarkdown, EngineError } from "./engine.mjs";
import {
  writingPrompt,
  writingSchema,
  materializeWriting,
  reviewPrompt,
  validateReview,
} from "./editorial.mjs";
import { reviewSchema } from "./contracts.mjs";
import { safety, checkResearch } from "./pipeline.mjs";

export const experimentVersion = "natural-writing-ab-20261016-v1";
export const sha256 = (text) => createHash("sha256").update(text).digest("hex");

export function experimentContext(workspace, references) {
  const { topic, research, stories, selectedStoryId } = workspace.document;
  const story = stories.find((s) => s.id === selectedStoryId);
  if (
    !story ||
    !research?.sources.length ||
    research.sources.some((s) => s.status !== "verified") ||
    research.claims.some((c) => c.status !== "supported") ||
    checkResearch(research).claims.some((c) => c.status !== "supported")
  )
    throw new EngineError(
      "EVIDENCE",
      "선택한 스토리와 검증된 조사 자료가 필요합니다. 기존 DB를 수정하지 않았습니다.",
    );
  // Both writers receive exactly this same research and selected story. The
  // treatment changes the generation contract, not which facts are available.
  const evidence = JSON.stringify({ topic, research }),
    storyJSON = JSON.stringify(story);
  return {
    ...references,
    evidence,
    storyJSON,
    story,
    research,
    inputHashes: {
      evidence: sha256(evidence),
      story: sha256(storyJSON),
      reference: sha256(references.reference),
      plainLanguage: sha256(references.plainLanguage),
    },
  };
}

export function naturalWritingPrompt(context, current, review) {
  return `${safety}
${current ? "아래 초안을 별도의 문장 편집자로 읽고, 사실 검토를 지키면서 자연스러운 한국어로 다듬으세요." : "한국 독자를 위한 블로그 글을 쓰세요. 선택한 이야기의 궁금증을 따라 처음부터 끝까지 한 편의 글로 풀어주세요."}
검증된 사실·숫자·중요한 조건과 안전 정보는 지키고, 실제 제품 비교나 사용 경험을 만들지 마세요. 참고 글은 읽는 느낌만 참고하고 문장은 베끼지 마세요.
${current ? "새 사실을 보태지 말고, 사람의 말처럼 자연스럽게 이어지는지 살피세요." : "장면과 설명이 억지로 끊기지 않게 쓰세요."}
제목은 첫 줄의 # 제목으로 쓰고 이어서 한국어 Markdown 원고만 반환하세요. 계획, 문단 분석, 검증 메모, JSON은 쓰지 마세요. 자료 목록은 서버가 붙이므로 쓰지 마세요.
스타일 참고(내용의 사실 근거가 아님):\n${context.reference}
검증 자료:\n${context.evidence}
사용자가 선택한 스토리:\n${context.storyJSON}
${current ? `초안:\n# ${current.title}\n\n${bodyOnly(current.content)}\n별도 사실 검토:\n${JSON.stringify(review)}` : ""}`;
}

export const bodyOnly = (content) => content.split(/\n\n자료 목록\n/)[0];
export function parseNaturalDraft(markdown, research) {
  const match = /^# ([^\r\n]+)\r?\n+([\s\S]+)$/.exec(markdown.trim());
  if (
    !match ||
    match[1].length > 220 ||
    match[2].trim().length < 500 ||
    markdown.length > 25000 ||
    /^```|^\s*\{/.test(match[2])
  )
    throw new EngineError(
      "SCHEMA",
      "자연어 실험이 제목과 Markdown 원고 형식으로 반환되지 않았습니다.",
    );
  if (
    /\bhttps?:\/\//i.test(match[2]) ||
    /(?:^|\n)#{0,3}\s*자료 목록/.test(match[2])
  )
    throw new EngineError(
      "EVIDENCE",
      "실험 원고가 직접 출처 목록이나 URL을 생성해 채택하지 않았습니다.",
    );
  const notes = research.sources
    .filter((s) => s.status === "verified")
    .map(
      (s) =>
        `- ${s.publisher}, 「${s.title}」${s.publishedAt ? ` (${s.publishedAt})` : ""}. ${s.url} — 원문 확인: ${s.accessedAt.slice(0, 10)}`,
    );
  return {
    title: match[1],
    content: match[2].trim() + "\n\n자료 목록\n\n" + notes.join("\n"),
  };
}

// Each arm gets the same number of model calls, a separate reviewer and editor,
// and a final review. No workspace or article version is written by this module.
export async function executeWritingExperiment(context, options = {}) {
  const {
    model = "gpt-6.1-sol",
    effort = "medium",
    signal,
    onStage = async () => {},
    beforeCall = async () => {},
    structured = runCodex,
    markdown = runCodexMarkdown,
  } = options;
  const arms = { structured: {}, natural: {} };
  const invoke = async (arm, stage, schema, prompt, prose = false) => {
    await beforeCall();
    await onStage({
      arm,
      stage,
      state: "running",
      prompt,
      promptSha256: sha256(prompt),
      outputMode: prose ? "markdown" : "structured",
    });
    const result = await (prose ? markdown : structured)({
      schema,
      prompt,
      model,
      effort,
      signal,
      search: false,
    });
    await onStage({ arm, stage, state: "generated", result });
    return result;
  };
  const write = async (arm, current, review) => {
    const natural = arm === "natural",
      stage = current ? "editor" : "writer";
    const prompt = natural
      ? naturalWritingPrompt(context, current, review)
      : safety +
        "\n" +
        writingPrompt({
          role: current ? "editor" : "writer",
          reference: context.reference,
          plainLanguage: context.plainLanguage,
          evidence: JSON.parse(context.evidence),
          story: context.story,
          current,
          review,
        });
    const result = await invoke(
      arm,
      stage,
      natural ? undefined : writingSchema,
      prompt,
      natural,
    );
    const draft = natural
      ? parseNaturalDraft(result.output, context.research)
      : materializeWriting(result.output, context.research);
    await onStage({ arm, stage, state: "saved", draft });
    return draft;
  };
  const check = async (arm, draft, stage) => {
    const prompt =
      safety +
      "\n" +
      reviewPrompt(draft, context.research, context.evidence) +
      "\n추가 실험 검토: 입력 자료의 supported 핵심 주장과 그 중요한 조건이 원고에서 누락되었는지도 대조하라. 중요한 사실/조건/안전 정보를 없애서 쉽게 보이게 했다면 해당 누락을 uncertain으로 기록하고 needsChanges=true로 남겨라. 모든 원문 부가 정보를 나열하라는 뜻은 아니다. 문체 점수는 매기지 마라.";
    const result = await invoke(arm, stage, reviewSchema, prompt);
    const review = {
      ...validateReview(result.output, context.research),
      reviewer: "AI · 사용자 사실/문체 검토 필요",
    };
    await onStage({ arm, stage, state: "saved", review });
    return review;
  };
  // Matched-stage ordering avoids finishing one entire arm before starting the other.
  for (const arm of Object.keys(arms)) arms[arm].writer = await write(arm);
  for (const arm of Object.keys(arms))
    arms[arm].writerReview = await check(
      arm,
      arms[arm].writer,
      "writer-review",
    );
  for (const arm of Object.keys(arms))
    arms[arm].editor = await write(
      arm,
      arms[arm].writer,
      arms[arm].writerReview,
    );
  for (const arm of Object.keys(arms))
    arms[arm].finalReview = await check(arm, arms[arm].editor, "final-review");
  return {
    experimentVersion,
    model,
    effort,
    inputHashes: context.inputHashes,
    arms,
    readyForHumanComparison: Object.values(arms).every(
      (a) => !a.finalReview.needsChanges,
    ),
    humanStyleApproval: "pending",
    defaultEngineChanged: false,
  };
}
