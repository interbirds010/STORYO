import { mkdir, open, readFile, rmdir, unlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { buildReport, dateInSeoul } from "../server/core/community-discovery.mjs";
import { readHistory } from "../server/core/community-history.mjs";

const missing = (value) => value ?? "미확인";
const markdown = (value) => String(missing(value)).replace(/\s+/g, " ").replace(/[\\`*_{}\[\]<>|]/g, "\\$&");
const link = (name, address) => `[${markdown(name)}](<${address.replaceAll(">", "%3E")}>)`;
const list = (items) => items?.length ? items.map(markdown).join(" · ") : "미확인";
const metric = (value) => value === null ? "미확인" : value.toLocaleString("ko-KR");
const headings = (rows) => rows.length ? rows.join("\n") : "- 확인된 항목 없음";

const status = {
  confirmed: "확인", partial: "부분 확인", policy_blocked: "정책상 보류", tool_blocked: "도구 승인 제한",
  rate_limited: "429로 중단", technical_failure: "기술 실패", not_checked: "미확인",
  reused_same_day: "당일 정책 확인 재사용", unconfirmed: "미확인", unavailable: "접근 불가",
};
const historyLine = ({ statuses, matches }) => [
  list(statuses),
  ...matches.map((m) => [markdown(m.title), markdown(m.previous_status), [m.date_kind, m.date].filter(Boolean).map(markdown).join(" ") || "미확인",
    markdown(m.overlap), markdown(m.follow_up), m.url && link("기존 콘텐츠", m.url)].filter(Boolean).join(" · ")),
].join("\n  - ");
const distributions = (object) => list(Object.entries(object).map(([key, value]) => `${key} ${value}건`));
const sourceLinks = (items) => items.map((r) => link(r.title, r.original_url)).join(" · ");

export function previewReport(data, history) {
  const { results, themes, candidates } = buildReport(data, history, { preview: true });
  const { scope, window, sites, counts, posts } = results;
  return [
    "## 조사 개요",
    `\n${scope.kind === "default" ? "기본 STORYO 분야" : "지정 분야"} ${list(scope.fields)}`,
    `\n${window.from} ~ ${window.through} KST · 게시글 ${counts.collected}건 · 공개 댓글 표본 ${counts.sampled_comments}개 · 조사 ${results.duration_seconds}초`,
    "",
    ...sites.map((s) => `- **${markdown(s.community)}** · 목록 ${status[s.list_access]} · 원문 ${status[s.post_access]} · 댓글 ${status[s.comment_access]}${s.selection_reason ? ` · ${markdown(s.selection_reason)}` : ""}${s.limitations.length ? ` · ${list(s.limitations)}` : ""}`),
    ...results.limitations.map((n) => `- ${markdown(n)}`),
    ...results.history_sources.filter((s) => s.status !== "confirmed").map((s) => `- ${markdown(s.source)} 이력 ${status[s.status]}`),
    "\n## 실제 인기 게시글",
    ...(posts.length ? [
      "",
      "| 커뮤니티 | 실제 게시글 제목 | 작성일 | 조회 | 추천 | 댓글 | 원문 | 기존 이력 |",
      "| --- | --- | --- | ---: | ---: | ---: | --- | --- |",
      ...posts.map((p) => `| ${markdown(p.community)} | ${markdown(p.title)} | ${p.posted_date} | ${metric(p.views)} | ${metric(p.recommendations)} | ${metric(p.comment_count)} | ${link("원문", p.original_url)} | ${list(p.content_history.statuses)} |`),
      ...posts.filter((p) => p.content_history.matches.length).flatMap((p) => [
        `\n- ${link(p.title, p.original_url)}의 이력 ${historyLine(p.content_history)}`,
      ]),
    ] : ["\n조건에 맞아 원문을 확인한 게시글이 없습니다."]),
    "\n## 사람들이 관심을 보인 이유",
    ...(themes.length ? themes.flatMap((t) => [
      `\n### ${markdown(t.title)}`,
      `\n- 실제 반응 ${list(t.observed_reactions)}`,
      `- 반복 질문 ${list(t.recurring_questions)}`,
      `- 의견 차이 ${list(t.divided_reactions)}`,
      `- 관심 이유에 관한 해석 ${markdown(t.inferred_interest)}`,
      `- 근거 ${sourceLinks(t.refs)}`,
    ]) : ["\n해석할 수 있는 댓글 반복 신호를 확인하지 못했습니다."]),
    "\n## 추천 콘텐츠",
    ...(candidates.length ? candidates.flatMap((c, i) => [
      `\n### ${i + 1}. ${markdown(c.title)}`,
      `\n- 카테고리 ${markdown(c.category)}`,
      `- 콘텐츠 기획 방향 ${markdown(c.planning_direction ?? c.question)}`,
      ...(c.planning_direction ? [`- 핵심 질문 ${markdown(c.question)}`] : []),
      `- 사람들이 관심을 보인 이유 ${markdown(c.interest)}`,
      `- 기존 콘텐츠 중복·유사 이력 ${historyLine(c.content_history)}`,
      `- 확인할 발견 ${markdown(c.potential_discovery)}`,
      `- 추가 조사 ${list(c.research)}`,
      `- 추천 이유 ${markdown(c.recommendation_reason)}`,
      "\n**커뮤니티 원문과 참여 지표**",
      "",
      "| 커뮤니티 | 실제 원본 게시글 제목 | 작성일 | 조회수 | 추천 수 | 댓글 수 | 원문 URL |",
      "| --- | --- | --- | ---: | ---: | ---: | --- |",
      ...c.refs.map((p) => `| ${markdown(p.community)} | ${markdown(p.title)} | ${p.posted_date} | ${metric(p.views)} | ${metric(p.recommendations)} | ${metric(p.comment_count)} | ${link("원문 보기", p.original_url)} |`),
      "\n**추가 조사에 활용할 공식 자료**",
      "",
      ...(c.official_sources.length ? c.official_sources.map((s) => `- ${link(s.title, s.url)}`) : ["- 미확인"]),
    ]) : ["\n검증된 근거로 추천할 후보가 없습니다."]),
  ].join("\n");
}

function renderReports({ results, themes, candidates }) {
  const { counts } = results;
  const summary = [
    "# STORYO V2 커뮤니티 조사",
    `\n${results.verification_only ? "검증 실행" : "정식 조사"} · ${results.started_at} ~ ${results.finished_at}`,
    `\n게시일 범위 ${results.window.from} ~ ${results.window.through} (한국시간). 소요 시간 ${results.duration_seconds}초.`,
    `\n조사 분야 ${list(results.scope.fields)}`,
    `\n후보 관찰 ${counts.selected_observations}건 · 수집 ${counts.collected}건 · 제외 ${counts.excluded}건 · 실패 ${counts.failed}건 · 동일 원문 통합 ${counts.merged}건.`,
    `\n공개 댓글 표본 ${counts.sampled_comments}개 · 댓글 표본이 있는 원문 ${counts.posts_with_sampled_comments}건.`,
    `\n게시일 ${distributions(counts.by_date)}\n\n분야 ${distributions(counts.by_category)}\n\n커뮤니티 ${distributions(counts.by_community)}`,
    `\n이력 상태 ${distributions(counts.content_history)}. 글 하나에 여러 이력 상태가 해당할 수 있습니다.`,
    "\n## 사이트와 인기 목록",
    ...results.sites.flatMap((s) => [
      `\n### ${markdown(s.community)}`,
      `\n- 정책 ${status[s.policy_access]} (${missing(s.policy_checked_at)}). ${s.policy_urls.map((u, i) => link(`정책 ${i + 1}`, u)).join(" · ")}`,
      `- 목록 ${status[s.list_access]} · 원문 ${status[s.post_access]} · 댓글 ${status[s.comment_access]}.`,
      ...(s.selection_reason ? [`- 선정 근거 ${markdown(s.selection_reason)}`] : []),
      ...s.lists.map((l) => `- ${link(l.label, l.url)} · ${l.kind} · ${status[l.status]} · ${markdown(l.period_label)} · ${l.checked_at}${l.note ? ` · ${markdown(l.note)}` : ""}`),
      ...s.limitations.map((n) => `- ${markdown(n)}`),
    ]),
    "\n## 제외·실패 기록",
    headings(results.attempts.map((a) => `- ${a.outcome === "failed" ? "실패" : "제외"} · ${markdown(a.community)} · ${markdown(a.reason)} · ${a.checked_at}${a.http_status ? ` · HTTP ${a.http_status}` : ""}${a.url ? ` · ${link("확인 경로", a.url)}` : ""}`)),
    "\n## 이력과 미확인 항목",
    headings(results.history_sources.map((s) => `- ${s.source} · ${status[s.status]} · ${missing(s.count)}건${s.reason ? ` · ${s.reason}` : ""}`)),
    "- 신규 표시는 위에서 읽은 이력 범위에 한정합니다.",
    ...results.limitations.map((item) => `- ${markdown(item)}`),
  ].join("\n");
  const analysis = [
    "# STORYO V2 독자 관심사",
    `\n${results.window.from} ~ ${results.window.through}에 게시된 글 ${counts.collected}건을 기준으로 정리했습니다.`,
    "\n## 분야별 관심사와 공통 질문",
    ...themes.flatMap((t) => [
      `\n### ${markdown(t.title)}`,
      `\n- 분야 ${markdown(t.category)} · 관련 커뮤니티 ${list([...new Set(t.refs.map((p) => p.community))])}`,
      `- 실제 댓글 반응 ${list(t.observed_reactions)}`,
      `- 반복 질문 ${list(t.recurring_questions)}`,
      `- 관심 이유에 관한 해석 ${markdown(t.inferred_interest)}`,
      `- 의견이 갈린 지점 ${list(t.divided_reactions)}`,
      `- 계절성과 시의성 ${markdown(t.seasonality)}`,
      `- 콘텐츠 가능성 ${markdown(t.development)}`,
      `- 관련 글 ${sourceLinks(t.refs)}`,
    ]),
    "\n## 원문별 기록과 콘텐츠 이력",
    ...results.posts.flatMap((p) => [
      `\n### ${link(p.title, p.original_url)}`,
      `\n- ${markdown(p.community)} · ${p.posted_date} · ${markdown(p.category)} · ${list(p.popular_lists.map((l) => l.label))}`,
      `- 본문 핵심 ${markdown(p.body_summary)}`,
      `- 실제 댓글 ${list(p.comment_reactions)} (표본 ${metric(p.comments_sampled)}개)`,
      `- 기존 이력 ${historyLine(p.content_history)}`,
    ]),
    "\n## 자료 한계",
    headings(results.limitations.map((n) => `- ${markdown(n)}`)),
  ].join("\n");
  const topics = [
    "# STORYO V2 추천 소재",
    "\n공식 자료로 확인할 질문과 근거를 정리했습니다. 원문 지표는 각 게시글 확인 당시의 표시값입니다.",
    ...(candidates.length ? candidates.flatMap((item, index) => [
      `\n## ${index + 1}. ${markdown(item.title)}`,
      `\n- 분야 ${markdown(item.category)}`,
      `- 관심 이유 ${markdown(item.interest)}`,
      `- 핵심 질문 ${markdown(item.question)}`,
      `- 확인할 발견 ${markdown(item.potential_discovery)}`,
      `- 추가 조사 ${list(item.research)}`,
      `- 검색어 ${list(item.keywords)}`,
      `- 공식 자료 검증 경로 ${markdown(item.verification_path)}`,
      `- 이력과 후속 관점 ${historyLine(item.content_history)}`,
      `- 추천 이유 ${markdown(item.recommendation_reason)}`,
      `- 미확인 ${list(item.unconfirmed)}`,
      ...item.refs.map((p) => `- ${link(p.title, p.original_url)} · 조회 ${metric(p.views)} · 추천 ${metric(p.recommendations)} · 댓글 ${metric(p.comment_count)} · ${p.checked_at}`),
    ]) : ["\n검증된 근거로 추천할 후보가 이번 실행에 없습니다."]),
  ].join("\n");
  return {
    "collection_report.md": summary + "\n",
    "community_posts.json": JSON.stringify(results, null, 2) + "\n",
    "community_analysis.md": analysis + "\n",
    "topic_candidates.md": topics + "\n",
  };
}

export async function writeReports(data, history, output, { jsonOnly = false } = {}) {
  const report = buildReport(data, history);
  const { results } = report;
  const withPostUrls = ({ refs, ...item }) => ({ ...item, post_urls: refs.map((post) => post.original_url) });
  const files = jsonOnly ? {
    "community_posts.json": JSON.stringify({
      ...results,
      themes: report.themes.map(withPostUrls),
      candidates: report.candidates.map(withPostUrls),
    }, null, 2) + "\n",
  } : renderReports(report);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).format(new Date(results.started_at)).replaceAll(":", "");
  const destination = path.resolve(output ?? path.join(os.homedir(), "Documents", "_ProjectArtifacts", "STORYO",
    results.verification_only ? "verification" : "research", `${dateInSeoul(results.started_at).replaceAll("-", "")}-community-v2-${time}`));
  await mkdir(path.dirname(destination), { recursive: true });
  await mkdir(destination);
  const created = [];
  try {
    for (const [name, contents] of Object.entries(files)) {
      const file = path.join(destination, name);
      const handle = await open(file, "wx");
      created.push(file);
      try {
        await handle.writeFile(contents, "utf8");
      } finally {
        await handle.close();
      }
    }
  } catch (error) {
    await Promise.allSettled(created.map((file) => unlink(file)));
    await rmdir(destination).catch(() => {});
    throw error;
  }
  return { output: destination, files: Object.keys(files), counts: results.counts };
}

async function main() {
  const args = parseArgs({
    options: { input: { type: "string" }, output: { type: "string" }, history: { type: "string" }, "json-only": { type: "boolean" } },
    allowPositionals: true,
  });
  const [command] = args.positionals;
  if (args.positionals.length !== 1 || !["history", "preview", "write"].includes(command)) {
    throw new Error("사용법: node scripts/storyo-discover.mjs history | preview --input <JSON 파일 또는 -> | write --input <JSON 파일 또는 -> [--output <새 폴더>] [--json-only]");
  }
  if (command !== "write" && (args.values.output || args.values["json-only"])) throw new Error("파일 출력 옵션은 write 명령에서 사용하세요.");
  if (command === "history") return readHistory({ historyPath: args.values.history });
  if (!args.values.input) throw new Error("실제로 확인한 조사 JSON을 --input으로 지정하세요.");
  let content = "";
  if (args.values.input === "-") {
    process.stdin.setEncoding("utf8");
    for await (const chunk of process.stdin) content += chunk;
  } else {
    content = await readFile(args.values.input, "utf8");
  }
  const data = JSON.parse(content.replace(/^\uFEFF/, ""));
  const history = await readHistory({ historyPath: args.values.history });
  return command === "preview" ? previewReport(data, history)
    : writeReports(data, history, args.values.output, { jsonOnly: args.values["json-only"] });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await main();
    console.log(typeof result === "string" ? result : JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
