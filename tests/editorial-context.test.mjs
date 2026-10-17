import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { writingPrompt, narrativeRules, contextEditingRules } from "../server/core/editorial.mjs";
import { topicWritingGuidance, commonLanguageGuidance } from "../server/core/editorial-guidance.mjs";

const research = { sources: [], claims: [] };
const options = (question) => ({
  reference: "세제 v3는 스타일 참고이며 실제 사실 근거가 아니다.",
  plainLanguage: "한 번 읽어 이해하는 문장",
  evidence: { topic: { question, basis: "세제 v3 문체를 참고한다" }, research },
  story: { question },
});

test("laundry instructions follow the actual topic, never its style reference or background", () => {
  assert.equal(topicWritingGuidance({ question: "공기청정기 호환필터를 고를까?", basis: "세제 참고" }), "");
  assert.equal(topicWritingGuidance(undefined), "");
  assert.ok(topicWritingGuidance({ question: "캡슐 세제의 세탁 비용은?" }).includes("같은 세탁량"));
  assert.ok(!/세탁|세제|몇 알|빨래/.test(narrativeRules));
  const filter = writingPrompt({ role: "writer", ...options("공기청정기 필터를 고를까?") });
  const laundry = writingPrompt({ role: "writer", ...options("세탁세제의 가격을 비교할까?") });
  assert.ok(!filter.includes("세탁 주제 참고:"));
  assert.ok(laundry.includes("세탁 주제 참고:"));
});

test("the real language document provides common rules without importing historical laundry examples", async () => {
  const document = await readFile(new URL("../docs/EDITORIAL_PLAIN_LANGUAGE.md", import.meta.url), "utf8");
  const common = commonLanguageGuidance(document);
  assert.ok(common.includes("첫 번째 읽기"));
  assert.ok(common.includes("안전 정보"));
  assert.ok(!/세탁|세제|빨래|몇 알|수정 예시|사용자는 캡슐/.test(common));
  assert.equal(commonLanguageGuidance(document.replaceAll("\n", "\r\n")), common.replaceAll("\n", "\r\n"));
  assert.equal(commonLanguageGuidance("별도 사용자의 문체 계약"), "별도 사용자의 문체 계약");
});

test("existing editing receives continuous prose before evidence, excluding appended notes and old metadata", () => {
  const current = {
    title: "필터를 고르려다 가격이 궁금해졌다면",
    content: "모델명으로 제품을 찾았습니다.\n\n가격이 달라 성능을 살폈습니다.\n\n자료 목록\n\nOLD_SOURCE_NOTE",
    editorial: { linkFromPrevious: "METADATA_SAYS_PASS" },
  };
  const before = structuredClone(current);
  const review = { summary: "중요한 안전 정보와 확인 시점 보존", requiredCaveats: ["현재 사양 미확인"] };
  const prompt = writingPrompt({ role: "editor", ...options("공기청정기 필터를 고를까?"), current, review });
  assert.ok(prompt.includes(`# ${current.title}\n\n모델명으로 제품을 찾았습니다.\n\n가격이 달라 성능을 살폈습니다.`));
  assert.ok(prompt.indexOf("편집할 완성 원고") < prompt.indexOf("검증 자료:"));
  assert.ok(!prompt.includes("OLD_SOURCE_NOTE"));
  assert.ok(!prompt.includes("METADATA_SAYS_PASS"));
  assert.ok(prompt.includes(JSON.stringify(review)));
  assert.ok(prompt.includes("passageId"));
  assert.ok(prompt.includes("재검증"));
  assert.deepEqual(current, before);
});

test("whole-article context editing uses the existing editor contract without adding a writer stage", () => {
  const editor = writingPrompt({ role: "editor", ...options("공기청정기 필터를 고를까?") });
  const writer = writingPrompt({ role: "writer", ...options("공기청정기 필터를 고를까?") });
  assert.ok(editor.includes(contextEditingRules));
  assert.ok(!writer.includes(contextEditingRules));
  assert.ok(editor.includes("자연스러움을 보장하지 않는다"));
  assert.ok(editor.includes("기계적으로 치환하지 않는다"));
  assert.ok(editor.includes("안전 정보를 삭제해"));
  assert.ok(writer.includes("스토리 작가"));
  assert.ok(editor.includes("문장 편집자"));
});
