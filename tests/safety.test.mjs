import test from "node:test";
import assert from "node:assert/strict";
import {
  publicAddress,
  sourceURL,
  verifySource,
} from "../server/core/sources.mjs";
import { classifyError } from "../server/core/engine.mjs";
import { checkResearch, replaceSelection } from "../server/core/pipeline.mjs";
import { jobRequest } from "../server/core/contracts.mjs";
test("source retrieval blocks loopback, LAN, link-local, mapped IPv6 and metadata endpoints", async () => {
  for (const ip of [
    "127.0.0.1",
    "10.0.0.1",
    "192.168.1.1",
    "172.16.1.1",
    "169.254.169.254",
    "0.0.0.0",
    "::1",
    "fc00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
  ])
    assert.equal(publicAddress(ip), false, ip);
  assert.equal(publicAddress("8.8.8.8"), true);
  const r = await verifySource({
    url: "http://127.0.0.1:3307/",
    quote: "not a real source",
  });
  assert.equal(r.status, "blocked");
});
test("URL parser rejects credentials, non-web schemes and arbitrary ports", () => {
  for (const url of [
    "file:///C:/secret",
    "javascript:alert(1)",
    "https://a:b@example.com/",
    "http://example.com:3307/",
  ])
    assert.throws(() => sourceURL(url));
  assert.equal(
    sourceURL("https://example.com/a#fragment").href,
    "https://example.com/a",
  );
});
test("unsupported and unverified sources cannot turn a research claim into supported evidence", () => {
  const source = {
    url: "https://example.com/a",
    status: "verified",
    excerpt: "기관이 발표한 원문 인용문은 실제로 이렇게 확인되었습니다.",
  };
  const claim = {
    id: "c1",
    text: "example",
    quote: "기관이 발표한 원문 인용문",
    sourceUrls: [source.url],
    status: "supported",
  };
  assert.equal(
    checkResearch({ sources: [source], claims: [claim] }).claims[0].status,
    "supported",
  );
  assert.equal(
    checkResearch({
      sources: [{ ...source, status: "unverified" }],
      claims: [claim],
    }).claims[0].status,
    "uncertain",
  );
  assert.equal(
    checkResearch({
      sources: [source],
      claims: [{ ...claim, quote: "없는 인용문을 여기 새로 만들어냅니다." }],
    }).claims[0].status,
    "uncertain",
  );
  assert.equal(
    checkResearch({
      sources: [source],
      claims: [{ ...claim, sourceUrls: ["https://invented.example/a"] }],
    }).claims[0].status,
    "uncertain",
  );
});
test("auth and quota errors are distinguished without returning raw credentials", () => {
  assert.equal(classifyError("HTTP 429 usage limit reached"), "LIMIT");
  assert.equal(classifyError("401 unauthorized refresh token"), "AUTH");
  assert.equal(classifyError("unsupported model 400"), "MODEL");
});
test("job contract cannot request shell, API provider or arbitrary models", () => {
  assert.equal(
    jobRequest.safeParse({ task: "discover", apiKey: "not-allowed" }).success,
    false,
  );
  assert.equal(
    jobRequest.safeParse({ task: "discover", model: "external-paid-model" })
      .success,
    false,
  );
  assert.equal(jobRequest.parse({ task: "discover" }).effort, "medium");
});
test("partial rewriting preserves paragraph boundaries and every unselected byte", () => {
  const original =
    "첫 문단입니다.\n\n둘째 문단은 반드시 그대로입니다.\n\n셋째도 그대로.";
  const result = replaceSelection(
    original,
    "첫 문단입니다.\n",
    "새 첫 문단입니다.",
  );
  assert.equal(
    result,
    "새 첫 문단입니다.\n\n둘째 문단은 반드시 그대로입니다.\n\n셋째도 그대로.",
  );
  assert.throws(() => replaceSelection(original, "\n", "추가 문단"));
});
