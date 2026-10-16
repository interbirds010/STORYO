import https from "node:https";
import http from "node:http";
import { lookup } from "node:dns/promises";
import ipaddr from "ipaddr.js";
import { load } from "cheerio";
import { createHash } from "node:crypto";

export const normalize = (s) => s.replace(/\s+/g, " ").trim();
// HTML spans and plain-text extraction often insert different word spacing.
// Ignore whitespace only; never fuzzy-match changed words, digits or units.
export function quotePosition(text, quote) {
  const direct = text.indexOf(quote);
  if (direct >= 0) return direct;
  const compact = quote.replace(/\s/g, "");
  if (compact.length < 12) return -1;
  let joined = "";
  const positions = [];
  for (let i = 0; i < text.length; i++)
    if (!/\s/.test(text[i])) {
      joined += text[i];
      positions.push(i);
    }
  const index = joined.indexOf(compact);
  return index < 0 ? -1 : positions[index];
}
export function publicAddress(address) {
  try {
    const a = ipaddr.process(address);
    return a.range() === "unicast";
  } catch {
    return false;
  }
}
export function sourceURL(input) {
  const u = new URL(input);
  if (
    !["https:", "http:"].includes(u.protocol) ||
    u.username ||
    u.password ||
    (u.port && !["80", "443"].includes(u.port)) ||
    /^(localhost|.*\.localhost|.*\.local)$/i.test(u.hostname) ||
    (!u.hostname.includes(".") && !u.hostname.includes(":"))
  )
    throw new Error("UNSAFE_URL");
  u.hash = "";
  return u;
}
async function retrieve(input, signal, depth = 0) {
  const u = sourceURL(input);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const addresses = ipaddr.isValid(host)
    ? [{ address: host, family: ipaddr.parse(host).kind() === "ipv6" ? 6 : 4 }]
    : await lookup(host, { all: true });
  if (!addresses.length || addresses.some((x) => !publicAddress(x.address)))
    throw new Error("UNSAFE_ADDRESS");
  const pinned = addresses[0];
  const r = await new Promise((resolve, reject) => {
    const req = (u.protocol === "https:" ? https : http).get(
      u,
      {
        signal,
        lookup: (_hostname, options, cb) => {
          if (options?.all) cb(null, [pinned]);
          else cb(null, pinned.address, pinned.family);
        },
        headers: {
          "User-Agent":
            "STORYO-Local-Research/0.1 (single-user source verification)",
          Accept: "text/html,text/plain;q=0.9",
          "Accept-Encoding": "identity",
        },
      },
      (res) => {
        if (
          [301, 302, 303, 307, 308].includes(res.statusCode) &&
          res.headers.location
        ) {
          res.resume();
          resolve({ redirect: new URL(res.headers.location, u).href });
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error("HTTP_" + res.statusCode));
          return;
        }
        const type = res.headers["content-type"] || "";
        if (!/text\/html|text\/plain|application\/xhtml/i.test(type)) {
          res.resume();
          reject(new Error("UNSUPPORTED_CONTENT"));
          return;
        }
        let bytes = 0;
        const chunks = [];
        res.on("data", (b) => {
          bytes += b.length;
          if (bytes > 3000000) {
            req.destroy(new Error("SOURCE_TOO_LARGE"));
            return;
          }
          chunks.push(b);
        });
        res.on("error", reject);
        res.on("end", () =>
          resolve({ buffer: Buffer.concat(chunks), type, url: u.href }),
        );
      },
    );
    req.setTimeout(15000, () => req.destroy(new Error("SOURCE_TIMEOUT")));
    req.on("error", reject);
  });
  if (r.redirect) {
    if (depth >= 3) throw new Error("TOO_MANY_REDIRECTS");
    return retrieve(r.redirect, signal, depth + 1);
  }
  return r;
}
export function claimEvidence(text, claimQuotes) {
  return [...new Set(claimQuotes)].slice(0, 10).map((q) => {
    const normalized = normalize(q);
    const position = normalized.length >= 12 ? quotePosition(text, normalized) : -1;
    return { quote: q, matched: position >= 0,
      excerpt: position >= 0 ? text.slice(Math.max(0, position - 180), position + q.length + 600) : "" };
  });
}
export async function verifySource(source, signal, claimQuotes = []) {
  const accessedAt = new Date().toISOString();
  const base = {
    ...source,
    accessedAt,
    status: "unverified",
    reason: "",
    excerpt: "",
    sha256: null,
  };
  try {
    const r = await retrieve(source.url, signal);
    let encoding = /charset\s*=\s*["']?([\w-]+)/i.exec(r.type)?.[1] || "utf-8";
    const early = r.buffer.toString("ascii", 0, 6000);
    if (!/charset/i.test(r.type))
      encoding = /charset\s*=\s*["']?([\w-]+)/i.exec(early)?.[1] || encoding;
    let html;
    try {
      html = new TextDecoder(encoding).decode(r.buffer);
    } catch {
      html = r.buffer.toString("utf8");
    }
    const $ = load(html);
    $("script,style,noscript,nav,header,footer").remove();
    const text = normalize($("body").text() || $.root().text());
    const quote = normalize(source.quote || "");
    const at = quote.length >= 12 ? quotePosition(text, quote) : -1;
    let excerpt =
      at >= 0
        ? text.slice(Math.max(0, at - 300), at + quote.length + 1800)
        : text.slice(0, 1800);
    // One fetch, several exact quotations: retain every claim's context instead
    // of silently losing facts outside the source's first excerpt window.
    const evidenceChecks = claimEvidence(text, claimQuotes);
    if (claimQuotes.length)
      excerpt = [excerpt, ...evidenceChecks.filter((q) => q.matched).map((q) => q.excerpt)].join("\n\n[…]\n\n");
    return {
      ...base,
      resolvedUrl: r.url,
      pageTitle: normalize($("title").text()).slice(0, 300),
      sha256: createHash("sha256").update(r.buffer).digest("hex"),
      status: at >= 0 ? "verified" : "unverified",
      reason:
        at >= 0
          ? "원문 열람 및 제시 인용문 일치"
          : "페이지는 열렸지만 제시 인용문을 원문에서 확인하지 못함",
      excerpt,
      ...(claimQuotes.length ? { evidenceChecks } : {}),
    };
  } catch (e) {
    if (signal?.aborted) throw e;
    return {
      ...base,
      status: "blocked",
      reason: /UNSAFE/.test(e.message)
        ? "내부망 또는 허용되지 않은 URL 차단"
        : /UNSUPPORTED/.test(e.message)
          ? "현재 HTML/텍스트 원문 확인만 지원함"
          : /HTTP_/.test(e.message)
            ? e.message
            : "원문 접속 실패 또는 시간 초과",
    };
  }
}
export async function verifyResearchSources(research, signal) {
  const out = [];
  for (const source of research.sources) {
    if (signal?.aborted) throw new Error("CANCELLED");
    out.push(await verifySource(source, signal, research.claims
      .filter((c) => c.sourceUrls.includes(source.url)).map((c) => c.quote)));
  }
  return out;
}
export async function verifySources(sources, signal) {
  const unique = [...new Map(sources.map((s) => [s.url, s])).values()].slice(
    0,
    20,
  );
  const out = [];
  for (const s of unique) {
    if (signal?.aborted) throw new Error("CANCELLED");
    out.push(await verifySource(s, signal));
  }
  return out;
}
