import { z } from "zod";
import { runCodex } from "../server/core/engine.mjs";
import { verifySources } from "../server/core/sources.mjs";
import { mkdir, writeFile } from "node:fs/promises";
const schema = z
  .object({
    sources: z
      .array(
        z
          .object({
            url: z.string(),
            title: z.string(),
            publisher: z.string(),
            publishedAt: z.string(),
            quote: z.string(),
          })
          .strict(),
      )
      .min(1)
      .max(2),
    note: z.string(),
  })
  .strict();
const out = process.argv[2];
if (!out) throw new Error("external evidence directory required");
await mkdir(out, { recursive: true });
try {
  const r = await runCodex({
    schema,
    effort: "low",
    search: true,
    timeoutMs: 180000,
    onProgress: (p) => console.log(JSON.stringify(p)),
    prompt:
      "도구로 웹 검색을 1회 하라: site:incheon.go.kr 액체형 세탁세제 품질비교. 이어서 https://www.incheon.go.kr/eco/ECO020301/3029112 를 실제 열고 본문 제목의 연속된 한국어 원문 25~60자를 정확하게 quote에 넣어라. PDF는 열지 말고 재게시 HTML 페이지만 확인하라. 이 URL을 source로 반환하라. title/url/publisher/publishedAt(미확인시 빈문자열)도 반환. 불필요한 추가 조사 없이 즉시 JSON을 완성하라. 도구 사용 실패시 source를 꾸미지 말고 중단하라. 현재 날짜 " +
      new Date().toISOString().slice(0, 10),
  });
  const verified = await verifySources(r.output.sources);
  await writeFile(
    out + "/search-probe.json",
    JSON.stringify({ ...r, verified }, null, 2),
  );
  console.log(
    JSON.stringify({
      webCalls: r.web.length,
      elapsedMs: r.elapsedMs,
      sources: verified.map((s) => ({
        url: s.url,
        status: s.status,
        reason: s.reason,
      })),
    }),
  );
} catch (e) {
  console.log(
    JSON.stringify({
      status: "BLOCKED",
      code: e.code || "ERROR",
      message: e.message,
    }),
  );
  process.exitCode = 1;
}
