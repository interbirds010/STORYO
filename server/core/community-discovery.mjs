import { z } from "zod";

export const categories = [
  "디지털·가전", "생활과 생활용품", "똑똑한 소비",
  "식품·건강", "가짜 먹거리", "세상과 우리 생활",
];
const text = z.string().trim().min(1);
const category = text.max(120);
const notes = text.max(1000);
const time = z.iso.datetime({ offset: true });
const publicationTime = z.union([time, z.iso.datetime({ offset: true, precision: -1 })]);
const date = z.iso.date();
const metric = z.number().int().nonnegative().nullable();
const url = z.url({ protocol: /^https?$/ });
const kind = z.enum(["실시간", "일간", "주간", "기타 인기"]);
const access = z.enum(["confirmed", "partial", "policy_blocked", "tool_blocked", "rate_limited", "technical_failure", "not_checked"]);
const evidence = z.object({
  url, kind, label: text, checked_at: time, status: access,
  period_label: text.nullish(),
  note: notes.nullish(),
});
const site = z.object({
  community: text,
  selection_reason: notes.optional(),
  policy_urls: z.array(url).min(1),
  policy_checked_at: time.nullable(),
  policy_access: z.enum(["confirmed", "reused_same_day", "unconfirmed"]),
  list_access: access,
  post_access: access,
  comment_access: access,
  lists: z.array(evidence),
  limitations: z.array(notes),
});
const appearance = z.object({
  list_url: url, rank: z.number().int().positive().nullable(),
});
const match = z.object({
  id: text, relation: z.enum(["same", "similar"]),
  overlap: notes, follow_up: notes.nullable(),
});
const review = z.object({
  compared: z.boolean(), matches: z.array(match),
}).default({ compared: false, matches: [] });
const post = z.object({
  community: text, board: text, title: text.max(260),
  posted_date: date, posted_at: publicationTime.nullish(), checked_at: time,
  original_url: url,
  views: metric, recommendations: metric, comment_count: metric,
  appearances: z.array(appearance).min(1),
  category, body_summary: notes,
  comment_reactions: z.array(notes), comments_sampled: metric,
  recurring_questions: z.array(notes), divided_reactions: z.array(notes).default([]),
  inferred_interest: notes, content_potential: notes,
  verification: z.enum(["confirmed", "partial"]), limitations: z.array(notes),
  history_review: review,
});
const candidate = z.object({
  title: text.max(160), category, post_urls: z.array(url).min(1),
  interest: notes, question: notes, research: z.array(notes).min(1),
  keywords: z.array(text).min(1), verification_path: notes,
  recommendation_reason: notes, unconfirmed: z.array(notes),
  potential_discovery: notes.optional(),
  history_review: review,
});
const theme = z.object({
  title: text, category, post_urls: z.array(url).min(1),
  observed_reactions: z.array(notes), recurring_questions: z.array(notes),
  inferred_interest: notes, divided_reactions: z.array(notes),
  seasonality: notes.nullable(), development: notes,
});
const attempt = z.object({
  community: text, url: url.nullable(), checked_at: time,
  outcome: z.enum(["failed", "excluded"]), reason: notes,
  http_status: z.number().int().min(100).max(599).nullish(),
});
const input = z.object({
  mode: z.literal("v2"), started_at: time, finished_at: time,
  scope: z.object({
    fields: z.array(category).default([]),
    period: z.object({ from: date, through: date }).optional(),
  }).optional(),
  sites: z.array(site).min(1), posts: z.array(post), attempts: z.array(attempt),
  themes: z.array(theme), candidates: z.array(candidate).max(10),
  limitations: z.array(notes), verification_only: z.boolean().default(false),
});
const previewInput = input.extend({
  candidates: z.array(candidate.extend({
    planning_direction: notes.optional(),
    official_sources: z.array(z.object({
      title: text.max(260),
      url: url.refine((value) => {
        const address = URL.parse(value);
        return address !== null && !address.username && !address.password;
      }, "인증 정보가 포함된 공식 자료 URL은 사용할 수 없습니다."),
    })).default([]),
  })).max(10),
});

const kst = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
});

export function dateInSeoul(instant) {
  return kst.format(new Date(instant));
}

export function sevenDays(instant) {
  const through = dateInSeoul(instant);
  const from = new Date(`${through}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - 6);
  return { from: from.toISOString().slice(0, 10), through, timezone: "Asia/Seoul" };
}

export function postIdentity(address) {
  const link = new URL(address);
  if (link.username || link.password) throw new Error("인증 정보가 포함된 URL은 사용할 수 없습니다.");
  const host = link.hostname.replace(/^www\./, "");
  const p = link.searchParams;
  const nateId = /^\/talk\/(\d+)\/?$/.exec(link.pathname)?.[1];
  if (/^(m\.)?pann\.nate\.com$/.test(host) && nateId) return `nate:${nateId}`;
  if (host === "82cook.com" && link.pathname === "/entiz/read.php" && p.has("num")) {
    return `82cook:${p.get("bn")}:${p.get("num")}`;
  }
  if (/^(m\.)?ppomppu\.co\.kr$/.test(host) && /\/(view|bbs_view)\.php$/.test(link.pathname) && p.has("no")) {
    return `ppomppu:${p.get("id")}:${p.get("no")}`;
  }
  link.hash = "";
  for (const key of [...p.keys()]) {
    if (/^utm_/i.test(key) || ["fbclid", "gclid"].includes(key)) p.delete(key);
  }
  p.sort();
  return link.href;
}

const statusLabel = {
  "추천": "기존 추천 주제", "선택": "기존 추천 주제", "작성": "기존 작성 주제",
  "승인": "기존 승인 주제", "발행": "기존 발행 주제", "제외": "유사 주제",
};

function compareHistory(review, history) {
  if (!review.compared && review.matches.length) throw new Error("이력 비교 여부를 확인하세요.");
  const available = history.sources.some((s) => s.status === "confirmed");
  const sourceRecords = new Map(history.records.map((r) => [r.id, r]));
  const matches = review.matches.map((m) => {
    const record = sourceRecords.get(m.id);
    if (!record) throw new Error(`확인된 이력에 없는 기록 ${m.id}`);
    const status = m.relation === "similar" ? "유사 주제" : statusLabel[record.status] ?? "유사 주제";
    return {
      status, title: record.title, previous_status: record.status,
      date: record.date, date_kind: record.date_kind ?? null, url: record.url, overlap: m.overlap, follow_up: m.follow_up,
      history_source: record.source, history_id: record.id,
    };
  });
  return {
    statuses: matches.length ? [...new Set(matches.map((m) => m.status))]
      : [available && review.compared ? "신규 주제" : "이력 확인 불가"],
    matches,
  };
}

function inspectEntries(run, window) {
  const sites = new Map(run.sites.map((s) => [s.community, s]));
  if (sites.size !== run.sites.length) throw new Error("사이트별 확인 기록은 하나씩 입력하세요.");
  const start = Date.parse(run.started_at);
  const end = Date.parse(run.finished_at);
  const runDate = dateInSeoul(start);
  const within = (value) => Date.parse(value) >= start && Date.parse(value) <= end;
  if (end < start) throw new Error("실행 종료 시각이 시작보다 빠릅니다.");
  const stops = new Map();
  for (const item of run.attempts) {
    if (!sites.has(item.community) || !within(item.checked_at)) throw new Error("후보 접근 기록의 사이트 또는 시각을 확인하세요.");
    if (item.http_status === 429) {
      if (item.outcome !== "failed") throw new Error("429 요청은 실패로 기록하세요.");
      const seen = Date.parse(item.checked_at);
      stops.set(item.community, Math.min(stops.get(item.community) ?? seen, seen));
    }
  }
  const stopCheck = (community, time) => {
    if (Date.parse(time) > (stops.get(community) ?? Infinity)) {
      throw new Error(`${community}에서 429 이후의 조회가 발견됐습니다.`);
    }
  };
  for (const item of run.attempts) stopCheck(item.community, item.checked_at);
  const accepted = new Map();
  for (const source of run.sites) {
    if (new Set(source.lists.map((l) => l.url)).size !== source.lists.length) throw new Error(`${source.community}의 목록 URL이 중복됐습니다.`);
    if (source.policy_access !== "unconfirmed" && (!source.policy_checked_at || dateInSeoul(source.policy_checked_at) !== runDate)) {
      throw new Error(`${source.community}의 당일 정책 확인 시각이 필요합니다.`);
    }
    for (const list of source.lists) {
      if (!within(list.checked_at)) throw new Error("인기 목록 확인 시각을 확인하세요.");
      stopCheck(source.community, list.checked_at);
    }
  }
  for (const item of run.posts) {
    const source = sites.get(item.community);
    if (!source || source.policy_access === "unconfirmed" || !["confirmed", "partial", "rate_limited"].includes(source.post_access)) {
      throw new Error(`${item.community}의 정책 또는 원문 접근 상태를 확인하세요.`);
    }
    const published = item.posted_at;
    if (!within(item.checked_at) || item.posted_date < window.from || item.posted_date > window.through ||
        (published && (dateInSeoul(published) !== item.posted_date || Date.parse(published) > Date.parse(item.checked_at))) ||
        item.posted_date > dateInSeoul(item.checked_at)) {
      throw new Error(`게시일 또는 확인 시각이 조사 범위를 벗어났습니다. ${item.original_url}`);
    }
    stopCheck(item.community, item.checked_at);
    if ((item.comments_sampled ?? 0) > (item.comment_count ?? Infinity) ||
        item.comment_reactions.length > 0 && !(item.comments_sampled > 0)) {
      throw new Error(`댓글 표본의 수와 반응을 확인하세요. ${item.original_url}`);
    }
    const id = postIdentity(item.original_url);
    const prior = accepted.get(id);
    const lists = new Map(prior?.popular_lists.map((l) => [l.list_url, l]) ?? []);
    for (const a of item.appearances) {
      const record = source.lists.find((l) => l.url === a.list_url && ["confirmed", "partial"].includes(l.status));
      if (!record) throw new Error(`실제로 확인한 인기 목록을 지정하세요. ${item.original_url}`);
      const last = lists.get(a.list_url);
      if (last?.rank != null && a.rank != null && last.rank !== a.rank) throw new Error(`같은 목록의 순위가 다릅니다. ${item.original_url}`);
      if (!last || last.rank === null) lists.set(a.list_url, { ...a, kind: record.kind, label: record.label, period_label: record.period_label ?? null, checked_at: record.checked_at });
    }
    if (prior) {
      if (prior.community !== item.community || prior.posted_date !== item.posted_date) throw new Error(`중복 원문 기록이 일치하지 않습니다. ${item.original_url}`);
    }
    const { appearances, ...details } = item;
    const current = !prior || Date.parse(item.checked_at) >= Date.parse(prior.checked_at) ? details : prior;
    const reviews = [prior?.history_review, item.history_review].filter(Boolean);
    const historyReview = {
      compared: reviews.some((review) => review.compared),
      matches: [...new Map(reviews.flatMap((review) => review.matches)
        .map((match) => [`${match.id}:${match.relation}`, match])).values()],
    };
    accepted.set(id, { ...current, history_review: historyReview, post_id: id, popular_lists: [...lists.values()] });
  }
  return accepted;
}

export function buildReport(data, history, { preview = false } = {}) {
  const run = (preview ? previewInput : input).parse(data);
  const fields = [...new Set(run.scope?.fields ?? [])];
  const scope = { kind: fields.length ? "custom" : "default", fields: fields.length ? fields : categories };
  if (scope.kind === "default" && [...run.posts, ...run.themes, ...run.candidates].some((item) => !categories.includes(item.category))) {
    throw new Error("기본 조사 분류는 STORYO 기본 분야를 사용하세요. 지정 분야에는 scope.fields를 입력하세요.");
  }
  const window = run.scope?.period
    ? { ...run.scope.period, timezone: "Asia/Seoul" }
    : sevenDays(run.started_at);
  if (window.from > window.through) throw new Error("조사 기간의 시작일이 종료일보다 늦습니다.");
  const accepted = inspectEntries(run, window);
  const posts = [...accepted.values()].map(({ history_review, ...item }) => ({
    ...item,
    posted_at: item.posted_at ?? null,
    publication_time_precision: !item.posted_at ? "date"
      : /T\d{2}:\d{2}:\d{2}/.test(item.posted_at) ? "second" : "minute",
    hours_since_post: item.posted_at ? Number(((Date.parse(item.checked_at) - Date.parse(item.posted_at)) / 3600000).toFixed(2)) : null,
    comments_per_100_views: item.views > 0 && item.comment_count !== null ? Number((item.comment_count / item.views * 100).toFixed(2)) : null,
    content_history: compareHistory(history_review, history),
  }));
  const postMap = new Map(posts.map((p) => [p.post_id, p]));
  const connect = (items) => items.map(({ post_urls, ...item }) => {
    const refs = [...new Set(post_urls.map(postIdentity))].map((id) => {
      if (!postMap.has(id)) throw new Error(`수집 본문과 일치하지 않는 근거 ${id}`);
      return postMap.get(id);
    });
    return { ...item, refs };
  });
  const candidates = connect(run.candidates).map(({ history_review, ...item }) => ({
    ...item, content_history: compareHistory(history_review, history),
  }));
  const themes = connect(run.themes);
  const count = (list, value) => Object.fromEntries([...new Set(list.map(value))]
    .map((key) => [key, list.filter((item) => value(item) === key).length]));
  const statusCounts = Object.fromEntries([
    "신규 주제", "기존 추천 주제", "기존 작성 주제", "기존 승인 주제", "기존 발행 주제", "유사 주제", "이력 확인 불가",
  ].map((s) => [s, posts.filter((p) => p.content_history.statuses.includes(s)).length]));
  const placements = posts.reduce((total, post) => total + post.popular_lists.length, 0);
  const counts = {
    selected_observations: placements + run.attempts.length,
    collected: posts.length, merged: placements - posts.length,
    failed: run.attempts.filter((a) => a.outcome === "failed").length,
    excluded: run.attempts.filter((a) => a.outcome === "excluded").length,
    posts_with_sampled_comments: posts.filter((post) => post.comments_sampled > 0).length,
    sampled_comments: posts.reduce((sum, post) => sum + (post.comments_sampled ?? 0), 0),
    by_community: count(posts, (p) => p.community),
    by_date: count(posts, (p) => p.posted_date),
    by_category: count(posts, (p) => p.category),
    content_history: statusCounts,
  };
  const results = {
    project: "STORYO", mode: "v2", verification_only: run.verification_only,
    scope, window, started_at: run.started_at, finished_at: run.finished_at,
    duration_seconds: Math.round((Date.parse(run.finished_at) - Date.parse(run.started_at)) / 1000),
    counts, sites: run.sites, attempts: run.attempts, history_sources: history.sources,
    limitations: run.limitations, posts,
  };
  return { results, themes, candidates };
}
