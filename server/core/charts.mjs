import sharp from "sharp";
import { z } from "zod";
export const chartRequest = z
  .object({
    cardId: z.string().max(80),
    claimId: z.string().max(80),
    title: z.string().min(3).max(70),
    unit: z.string().min(1).max(16),
    condition: z.string().min(3).max(100),
    points: z
      .array(
        z
          .object({
            label: z.string().min(1).max(40),
            value: z.number().finite().positive().max(1e9),
          })
          .strict(),
      )
      .min(2)
      .max(6),
  })
  .strict();
const escape = (s) =>
  String(s).replace(
    /[<>&"']/g,
    (c) =>
      ({
        "<": "&lt;",
        ">": "&gt;",
        "&": "&amp;",
        '"': "&quot;",
        "'": "&apos;",
      })[c],
  );
export function validateChart(data, research) {
  const d = chartRequest.parse(data);
  const claim = research.claims.find(
    (c) => c.id === d.claimId && c.status === "supported",
  );
  if (!claim) throw new Error("CHART_UNVERIFIED_CLAIM");
  const sources = research.sources.filter(
    (s) => claim.sourceUrls.includes(s.url) && s.status === "verified",
  );
  if (!sources.length) throw new Error("CHART_NO_SOURCE");
  const evidence = sources.map((s) => s.excerpt.replace(/,/g, "")).join(" ");
  const statement = claim.text.replace(/,/g, "");
  for (const point of d.points) {
    const n = String(point.value).replace(".", "\\.");
    const re = new RegExp("(?<![\\d.])" + n + "(?![\\d.])");
    if (!re.test(evidence) || !re.test(statement))
      throw new Error("CHART_VALUE_NOT_IN_EVIDENCE");
  }
  if (!evidence.includes(d.unit) || !statement.includes(d.unit))
    throw new Error("CHART_UNIT_NOT_IN_EVIDENCE");
  if (
    !evidence.replace(/\s/g, "").includes(d.condition.replace(/\s/g, "")) ||
    !statement.replace(/\s/g, "").includes(d.condition.replace(/\s/g, ""))
  )
    throw new Error("CHART_CONDITION_NOT_IN_EVIDENCE");
  return { ...d, claim, sources };
}
export async function renderChart(data, research) {
  const d = validateChart(data, research);
  const width = 1400,
    height = 440 + d.points.length * 100,
    max = Math.max(...d.points.map((p) => p.value));
  const lines = (s, n = 65) =>
    Array.from(s).reduce((a, c, i) => {
      if (i % n === 0) a.push("");
      a[a.length - 1] += c;
      return a;
    }, []);
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#f8f7f2"/><g font-family="Malgun Gothic, sans-serif" fill="#2c3d30"><text x="70" y="85" font-size="38" font-weight="bold">${escape(d.title)}</text><text x="70" y="137" font-size="22">${escape(d.condition)} · 단위 ${escape(d.unit)}</text>`;
  for (const [i, p] of d.points.entries()) {
    const y = 200 + i * 100;
    lines(p.label, 18)
      .slice(0, 3)
      .forEach(
        (l, j) =>
          (svg += `<text x="70" y="${y + j * 25}" font-size="22">${escape(l)}</text>`),
      );
    svg += `<rect x="470" y="${y - 25}" width="${(p.value / max) * 680}" height="44" rx="4" fill="${i % 2 ? "#879d7b" : "#3f6950"}"/><text x="${490 + (p.value / max) * 680}" y="${y + 6}" font-size="25">${p.value.toLocaleString("ko-KR")}</text>`;
  }
  const footer = 200 + d.points.length * 100;
  svg += `<text x="70" y="${footer}" font-size="19">사용자가 근거에서 선택한 값 · 이름/수치/조건의 대응은 게시 전 직접 확인</text>`;
  const source = d.sources[0];
  lines("출처: " + source.publisher + " · " + source.title, 65)
    .slice(0, 2)
    .forEach(
      (l, j) =>
        (svg += `<text x="70" y="${footer + 35 + j * 25}" font-size="17">${escape(l)}</text>`),
    );
  lines(source.url, 110)
    .slice(0, 2)
    .forEach(
      (l, j) =>
        (svg += `<text x="70" y="${footer + 92 + j * 22}" font-size="15">${escape(l)}</text>`),
    );
  svg += `<text x="70" y="${footer + 154}" font-size="17">원문 확인 ${escape(source.accessedAt.slice(0, 10))} · AI가 그림으로 만든 수치가 아닌 로컬 렌더링</text></g></svg>`;
  return { buffer: await sharp(Buffer.from(svg)).png().toBuffer(), data: d };
}
