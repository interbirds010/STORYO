import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildReport, categories, postIdentity, sevenDays } from "../server/core/community-discovery.mjs";
import { previewReport, writeReports } from "../scripts/storyo-discover.mjs";

const real = "https://m.pann.nate.com/talk/talker?order=RAN";
const week = "https://m.pann.nate.com/talk/ranking/w";
const first = "https://m.pann.nate.com/talk/1";
const second = "https://m.pann.nate.com/talk/2";
const observed = "2026-11-30T10:02:00+09:00";
const history = {
  sources: [{ source: "fixture", status: "confirmed", count: 1 }],
  records: [{ id: "fixture:published", title: "테스트용 발행 기록", status: "발행", date: "2026-10-01", url: null, source: "fixture" }],
};
const match = { compared: true, matches: [{ id: "fixture:published", relation: "same", overlap: "같은 핵심 질문", follow_up: "다른 사용 조건" }] };

function fixture() {
  const post = {
    community: "네이트판", board: "일상", title: "테스트용 원문",
    posted_date: "2026-11-24", posted_at: null, checked_at: observed,
    original_url: first, views: null, recommendations: 0, comment_count: 2,
    appearances: [{ list_url: real, rank: 4 }],
    category: "생활과 생활용품", body_summary: "테스트 본문 요약",
    comment_reactions: ["테스트 댓글 요약"], comments_sampled: 1,
    recurring_questions: ["요약된 질문"], inferred_interest: "테스트 해석",
    content_potential: "공식 자료 확인 가능", verification: "partial", limitations: [],
    history_review: match,
  };
  return {
    mode: "v2", verification_only: true,
    started_at: "2026-11-30T01:00:00Z", finished_at: "2026-11-30T10:05:00+09:00",
    sites: [{
      community: "네이트판", policy_urls: ["https://m.pann.nate.com/robots.txt"],
      policy_access: "confirmed", policy_checked_at: "2026-11-30T10:00:03+09:00",
      list_access: "confirmed", post_access: "confirmed", comment_access: "partial",
      lists: [
        { url: real, kind: "실시간", label: "실시간 테스트", checked_at: observed, status: "confirmed" },
        { url: week, kind: "주간", label: "주간 테스트", checked_at: observed, status: "confirmed" },
      ],
      limitations: [],
    }],
    posts: [
      post,
      { ...post, original_url: first + "?page=1", appearances: [{ list_url: week, rank: 2 }], history_review: { compared: false, matches: [] } },
      { ...post, original_url: second, history_review: { compared: true, matches: [] } },
    ],
    attempts: [],
    themes: [],
    candidates: [{
      title: "테스트 소재", category: "생활과 생활용품", post_urls: [first, second],
      interest: "실제 입력에서 해석", question: "어떤 조건 때문인가?",
      research: ["공식 기준"], keywords: ["검증 키워드"], verification_path: "공개 문서",
      recommendation_reason: "두 별도 게시글에서 반복", unconfirmed: [], history_review: match,
    }],
    limitations: ["단위 테스트 입력"],
  };
}

test("seven Seoul dates are inclusive and roll across a year", () => {
  assert.deepEqual(sevenDays("2026-12-31T15:00:00Z"), { from: "2026-12-26", through: "2027-01-01", timezone: "Asia/Seoul" });
});

test("legacy inputs use six default fields and explicitly requested fields have no category allowlist", () => {
  const input = fixture();
  assert.deepEqual(buildReport(input, history).results.scope, { kind: "default", fields: categories });
  input.scope = { fields: ["창업·경영", "교육 정책", "창업·경영"] };
  input.posts[2].category = "창업 준비";
  input.candidates[0].category = "교육 제도";
  const { results, candidates } = buildReport(input, history);
  assert.deepEqual(results.scope, { kind: "custom", fields: ["창업·경영", "교육 정책"] });
  assert.equal(results.posts[1].category, "창업 준비");
  assert.equal(candidates[0].category, "교육 제도");
  delete input.scope;
  assert.throws(() => buildReport(input, history), /scope\.fields/);
});

test("a requested historical period changes publication eligibility without changing policy freshness", () => {
  const input = fixture();
  input.scope = { period: { from: "2026-11-05", through: "2026-11-15" } };
  for (const post of input.posts) post.posted_date = "2026-11-05";
  const report = buildReport(input, history);
  assert.equal(report.results.window.through, "2026-11-15");
  assert.equal(report.results.posts.length, 2);
  input.sites[0].policy_checked_at = "2026-11-15T10:00:00+09:00";
  assert.throws(() => buildReport(input, history), /당일 정책/);
  input.scope.period.from = "2026-11-16";
  assert.throws(() => buildReport(input, history), /시작일/);
});

test("preview renders the four chat sections, original links, observed comments and selectable candidates", () => {
  const input = fixture();
  input.posts[0].title = input.posts[1].title = "실제 | 원문 제목";
  input.candidates[0].potential_discovery = "제도 적용 조건";
  input.themes = [{
    title: "실제 관심사", category: "생활과 생활용품", post_urls: [first],
    observed_reactions: ["공개 댓글에서 부담을 토로"], recurring_questions: ["어떤 조건인가?"],
    inferred_interest: "생활비 걱정으로 해석", divided_reactions: [],
    seasonality: null, development: "공식 안내를 확인",
  }];
  const preview = previewReport(input, history);
  for (const heading of ["조사 개요", "실제 인기 게시글", "사람들이 관심을 보인 이유", "추천 콘텐츠"]) {
    assert.match(preview, new RegExp(`## ${heading}`));
  }
  assert.ok(preview.includes("실제 \\| 원문 제목"));
  assert.ok(preview.includes("[원문](<https://m.pann.nate.com/talk/1?page=1>)"));
  assert.match(preview, /실제 반응 공개 댓글에서 부담을 토로/);
  assert.match(preview, /관심 이유에 관한 해석 생활비 걱정으로 해석/);
  assert.match(preview, /### 1\. 테스트 소재/);
  assert.match(preview, /확인할 발견 제도 적용 조건/);
  assert.match(preview, /기존 발행 주제/);
  assert.match(preview, /\*\*추가 조사에 활용할 공식 자료\*\*\n\n- 미확인/);
});

test("preview shows each related community post and separates previously collected official sources", () => {
  const input = fixture();
  const otherList = "https://example.org/top";
  const otherPost = "https://example.org/forum/2";
  input.sites.push({
    ...input.sites[0], community: "기술 포럼",
    lists: [{ ...input.sites[0].lists[0], url: otherList }],
  });
  input.posts[2] = {
    ...input.posts[2], community: "기술 포럼", title: "배포 토론",
    original_url: otherPost, appearances: [{ list_url: otherList, rank: 1 }],
    posted_date: "2026-11-25", views: 1210, recommendations: null, comment_count: 8,
  };
  Object.assign(input.candidates[0], {
    planning_direction: "배포 조건을 재현한다.",
    post_urls: [first, otherPost],
    official_sources: [{ title: "공식 배포 문서", url: "https://docs.example.org/deploy" }],
  });
  const [overview, recommendation] = previewReport(input, history).split("## 추천 콘텐츠");
  assert.match(overview, /\| 커뮤니티 \| 실제 게시글 제목 \|/);
  assert.match(recommendation, /### 1\. 테스트 소재/);
  assert.match(recommendation, /콘텐츠 기획 방향 배포 조건을 재현한다\./);
  const [community, official] = recommendation.split("**추가 조사에 활용할 공식 자료**");
  assert.match(community, /네이트판 \| 테스트용 원문 \| 2026-11-24 \| 미확인 \| 0 \| 2/);
  assert.ok(community.includes("| 기술 포럼 | 배포 토론 | 2026-11-25 | 1,210 | 미확인 | 8 | [원문 보기](<https://example.org/forum/2>) |"));
  assert.match(official, /\[공식 배포 문서\]\(<https:\/\/docs\.example\.org\/deploy>\)/);
  assert.ok(!official.includes(otherPost));
  const legacyCandidate = buildReport(input, history).candidates[0];
  assert.equal(legacyCandidate.planning_direction, undefined);
  assert.equal(legacyCandidate.official_sources, undefined);
});

test("links to one post merge across rankings while related posts and known history stay eligible", () => {
  const { results, candidates } = buildReport(fixture(), history);
  assert.equal(results.posts.length, 2);
  assert.equal(results.counts.merged, 1);
  assert.deepEqual(results.posts[0].popular_lists.map((x) => x.kind), ["실시간", "주간"]);
  assert.equal(results.posts[0].views, null);
  assert.equal(results.posts[0].recommendations, 0);
  assert.equal(results.posts[0].comments_per_100_views, null);
  assert.deepEqual(results.posts[0].content_history.statuses, ["기존 발행 주제"]);
  assert.deepEqual(results.posts[1].content_history.statuses, ["신규 주제"]);
  assert.equal(candidates[0].refs.length, 2);
  assert.deepEqual(candidates[0].content_history.statuses, ["기존 발행 주제"]);
  assert.equal(postIdentity("https://pann.nate.com/talk/1?foo=1"), postIdentity(first));
  assert.notEqual(postIdentity("https://example.com/read?id=1"), postIdentity("https://example.com/read?id=2"));
});

test("429 is a stop boundary and policy-blocked posts and out-of-window dates fail validation", () => {
  const input = fixture();
  input.attempts.push({ community: "네이트판", url: first, checked_at: "2026-11-30T10:01:55+09:00", outcome: "failed", reason: "HTTP 429", http_status: 429 });
  assert.throws(() => buildReport(input, history), /429 이후/);
  input.attempts[0].checked_at = "2026-11-30T10:03:00+09:00";
  assert.equal(buildReport(input, history).results.counts.failed, 1);
  input.sites[0].post_access = "policy_blocked";
  assert.throws(() => buildReport(input, history), /정책/);
  input.sites[0].post_access = "confirmed";
  input.posts[0].posted_date = "2026-11-23";
  assert.throws(() => buildReport(input, history), /조사 범위/);
});

test("one browser visit can record several ranking appearances and an existing written topic", () => {
  const run = fixture();
  run.posts[0].appearances = [...run.posts[0].appearances, ...run.posts[1].appearances];
  run.posts.splice(1, 1);
  run.posts[0].posted_at = "2026-11-24T10:00+09:00";
  const previouslyWritten = { ...history, records: [{ ...history.records[0], status: "작성" }] };
  const { results, candidates } = buildReport(run, previouslyWritten);
  assert.equal(results.counts.merged, 1);
  assert.equal(results.counts.selected_observations, 3);
  assert.equal(results.posts[0].publication_time_precision, "minute");
  assert.deepEqual(candidates[0].content_history.statuses, ["기존 작성 주제"]);
});

test("unknown history stays unknown and another discovery mode cannot enter the V2 writer", () => {
  const input = fixture();
  for (const item of [...input.posts, ...input.candidates]) item.history_review = { compared: true, matches: [] };
  const result = buildReport(input, { sources: [], records: [] });
  assert.equal(result.results.counts.content_history["이력 확인 불가"], 2);
  assert.throws(() => buildReport({ ...input, mode: "v1" }, history), /v2/);
});

test("writes four files and refuses to overwrite a completed run", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "storyo-discovery-test-"));
  const output = path.join(directory, "reports");
  const files = ["collection_report.md", "community_analysis.md", "community_posts.json", "topic_candidates.md"];
  t.after(async () => {
    const { unlink, rmdir } = await import("node:fs/promises");
    for (const name of files) await unlink(path.join(output, name)).catch(() => {});
    await rmdir(output).catch(() => {});
    await rmdir(directory);
  });
  await writeReports(fixture(), history, output);
  assert.deepEqual((await readdir(output)).sort(), files);
  const before = await readFile(path.join(output, "community_posts.json"), "utf8");
  await assert.rejects(writeReports(fixture(), history, output), { code: "EEXIST" });
  assert.equal(await readFile(path.join(output, "community_posts.json"), "utf8"), before);
  assert.match(await readFile(path.join(output, "topic_candidates.md"), "utf8"), /기존 발행 주제/);
});

test("explicit JSON-only export creates one file", async (t) => {
  const { unlink, rmdir } = await import("node:fs/promises");
  const directory = await mkdtemp(path.join(os.tmpdir(), "storyo-json-test-"));
  const output = path.join(directory, "reports");
  t.after(async () => {
    await unlink(path.join(output, "community_posts.json")).catch(() => {});
    await rmdir(output).catch(() => {});
    await rmdir(directory);
  });
  await writeReports(fixture(), history, output, { jsonOnly: true });
  assert.deepEqual(await readdir(output), ["community_posts.json"]);
  const json = JSON.parse(await readFile(path.join(output, "community_posts.json"), "utf8"));
  assert.equal(json.counts.collected, 2);
  assert.deepEqual(json.themes, []);
  assert.equal(json.candidates[0].title, "테스트 소재");
  assert.deepEqual(json.candidates[0].post_urls, [first + "?page=1", second]);
  assert.equal(json.candidates[0].refs, undefined);
});
