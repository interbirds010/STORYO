import test from "node:test";
import assert from "node:assert/strict";
import { discoveryPrompt } from "../server/core/pipeline.mjs";
import { jobRequest } from "../server/core/contracts.mjs";

test("input-free discovery remains unrestricted after a scoped run", () => {
  const ordinary = discoveryPrompt();
  const exclusions = "이번 실험에서 세제·세탁·섬유유연제·공기청정기와 유사 주제를 제외";
  const request = jobRequest.parse({ task: "discover", instruction: exclusions });
  const scoped = discoveryPrompt(request.instruction);
  assert.ok(scoped.includes(exclusions));
  assert.ok(scoped.includes("다음 실행에는 적용하지 않음"));
  assert.ok(scoped.includes("후보10개·출처 확인 규칙을 생략하거나 바꾸지 마라"));
  assert.equal(discoveryPrompt(), ordinary);
  assert.equal(discoveryPrompt(""), ordinary);
  assert.ok(!ordinary.includes(exclusions));
  assert.ok(ordinary.includes("아무 입력 없이"));
  assert.ok(ordinary.includes("실제 웹 검색과 원문 open"));
  assert.equal(jobRequest.parse({ task: "discover" }).instruction, undefined);
});
