import { z } from "zod";
import { EngineError } from "./engine.mjs";
import { normalize, quotePosition } from "./sources.mjs";

export const promptVersion = "phase1-plain-language-20261016-v4";
const short = z.string().min(1).max(900);
export const writingSchema = z
  .object({
    title: z.string().min(5).max(220),
    plan: z
      .object({
        readerQuestion: short,
        lifeContext: short,
        openingCuriosity: short,
        midpointDiscovery: short,
        conclusion: short,
        comparisonLimits: short,
      })
      .strict(),
    facts: z
      .array(
        z
          .object({
            id: z.string().min(1).max(40),
            claim: short,
            passageId: z.string().min(1).max(40),
            limitation: short,
          })
          .strict(),
      )
      .min(1)
      .max(10),
    paragraphs: z
      .array(
        z
          .object({
            text: z.string().min(15).max(1200),
            role: z.enum([
              "opening",
              "question",
              "evidence",
              "discovery",
              "interpretation",
              "decision",
            ]),
            adds: short,
            linkFromPrevious: short,
            factIds: z.array(z.string().max(40)).max(10),
          })
          .strict(),
      )
      .min(6)
      .max(20),
    changes: z.array(short).min(1).max(8),
  })
  .strict();

export const narrativeRules = `독자는 하나의 궁금증을 따라가며 실제 근거에서 답을 발견한다.
일반 독자에게 옆에서 이야기하듯 부드러운 한국어로 쓴다. 독자가 한 번 읽고 바로 이해할 수 있도록 제목과 문장의 정보 순서를 다시 잡는다. '싼'을 '저렴한'으로 바꾸는 정도로 끝내지 않는다.
제목에는 무엇을 알아보는 글인지 바로 드러낸다. 가격 단위와 세탁 상황을 꼬아 만든 질문이나 추상적인 대비로 독자에게 해석을 맡기지 않는다.
도입에서는 나눗셈·공식·비교 조건부터 설명하지 않는다. 독자가 모습을 떠올릴 수 있는 일상의 장면에서 시작하고 그 상황에서 세제를 고를 때의 궁금증으로 자연스럽게 이어간다. 구매/사용을 직접 해봤다고 말하지 않는다.
내부 계획·검증 기록의 문체를 본문으로 옮기지 않는다. '산정 조건', '반영한 비용', '후보', '투입 개수' 같은 추상적 압축 표현보다 '빨래 한 번에 쓰는 세제', '두 제품', '몇 알을 쓰는지'처럼 대상을 풀어 말한다. '빠는 양'보다는 '세탁하는 양'처럼 뜻이 바로 잡히는 표현을 쓴다.
한 문장에 숫자·조건·단위를 겹치지 말고 필요한 정보를 앞뒤 문장에 나눈다. 숫자를 삭제해 쉽게 보이게 하지 말고, 숫자가 무엇을 뜻하는지 쉬운 말로 연결한다.
친절하게 설명하되 어린아이를 가르치듯 단순화하거나 가벼운 농담·과장으로 재미를 만들지 않는다. 앞 문단에서 생긴 궁금증에 다음 문단이 답하며 읽는 재미를 만든다. '그런데/여기서/결국'을 연결 접착제처럼 반복하지 않는다.
쓰기 전에 plan으로 독자의 질문, 일반적인 생활 상황, 도입의 궁금증, 중반의 새 사실, 결론을 짧게 설계한다.
선택한 스토리의 질문과 약속을 존중하되, 기존 원고의 지루한 순서를 답습하지 않는다.
도입은 관련 있는 생활의 작은 판단에서 시작한다. 특정 가족의 구매·사용 경험이나 직접 시험한 장면은 만들지 않는다.
각 paragraphs 항목은 실제 본문 한 문단이다. adds에 그 문단만의 새 정보/판단을, linkFromPrevious에 앞 문단과 연결되는 이유를 별도 기록한다.
독자는 내부 역할명이나 연결 설명을 읽지 않는다. 본문에 '첫 발견/반전/다음으로' 같은 진행 표지를 기계적으로 붙이지 않는다.
같은 교훈을 다시 설명할 목적뿐인 문단은 합치거나 없앤다. 분량을 맞추려고 계산 기준/주의사항/결론을 반복하지 않는다.
중반은 이미 읽은 사실의 재진술이 아니라 조건을 맞춘 실제 비교나 새롭게 이해되는 사실로 진행한다.
제품별 가격 역전은 같은 제품·시점·세탁량·사용 개수가 함께 확인될 때만 쓴다. 범위의 최솟값/최댓값을 특정 제품에 임의 배정하거나 같은 제품으로 연결하지 않는다.
비교 자료가 부족하면 comparisonLimits에 기록하고, 확인된 다른 발견으로 전개한다. 가상의 가격 비교로 빈칸을 채우지 않는다.
facts에는 원문 구간 목록의 passageId를 선택하고 그 구간이 직접 지지하는 주장만 넣는다. ID/인용문/URL을 생성하지 마라. 문단의 측정 사실은 factIds로 연결하고 생활 해석은 구분한다.
중요한 시험 조건·연도·적용 한계와 필요한 안전 정보는 독자가 오해할 위치에 남긴다. 세부 검증 메모는 내부 기록에 두고 주의문을 매 문단 반복하지 않는다.
소제목은 꼭 필요할 때만 쓰며, 소제목 없이도 문장이 이어져야 한다. 마지막은 앞의 설명을 요약 반복하기보다 처음 질문에 답하고 부담 없는 판단으로 닫는다.
본문은 대략 1200~2200자를 참고하되 충분히 전달되면 짧게 끝낸다. sources/자료 목록/검수 메모는 paragraphs에 넣지 마라. 서버가 출처 목록을 붙인다.
v3는 연결·호흡의 참조다. 문장/도입/제품명/숫자를 복사하거나 다른 주제의 사실 근거로 쓰지 마라. AI 자체 점수나 사용자 승인 선언은 쓰지 마라.`;

export function writingPrompt({
  role,
  reference,
  plainLanguage = "",
  evidence,
  story,
  current,
  review,
}) {
  return `${narrativeRules}\n역할: ${role === "writer" ? "스토리 작가" : "문장 편집자"}.
${role === "editor" ? "이미 검토된 초안을 편집한다. 사실 검토 기록을 먼저 읽고 핵심 수치·조건·중요한 한계를 잃지 마라. 확인된 원문에서 새로운 사실을 사용했다면 facts와 changes에 명시하여 재검증 대상으로 남겨라. 불확실한 내용을 확정하거나 근거 부족을 주의문만 붙여 살리지 마라." : "독자의 질문을 먼저 설계하고 supported 자료와 확인된 원문만으로 새로운 초안을 작성한다."}
스타일 참고(내용은 근거 아님):\n${reference}
이번 문체 편집 계약(작가·편집자 모두 적용):\n${plainLanguage}
검증 자료:\n${JSON.stringify(evidence)}
선택 가능한 원문 구간 (인용문은 서버가 원본 그대로 연결):\n${JSON.stringify(evidencePassages(evidence.research || evidence))}
사용자가 선택한 스토리:\n${JSON.stringify(story)}
${current ? `기존 원고:\n${JSON.stringify({ title: current.title, content: current.content })}` : ""}
${review ? `원고와 분리된 검증 기록:\n${JSON.stringify(review)}` : ""}
plan/facts/paragraphs/changes를 반환하라. 제출 전 제목과 본문만 다시 읽고, 한 번에 뜻이 잡히지 않는 문장·보고서 같은 압축 표현·반복 설명을 자연스러운 일상어로 다시 써라. 중요한 사실·조건·안전 정보는 지키고, 새 사실이나 비교를 추가했다면 changes에 밝혀 재검증 대상으로 남겨라.`;
}

export function selectVersionReview(document, records, versionId) {
  if (document.review?.versionId === versionId) return document.review;
  return (
    records.find((r) => r.versionId === versionId && r.review)?.review || null
  );
}

export function evidencePassages(research) {
  return research.sources
    .filter((s) => s.status === "verified")
    .flatMap((s, sourceIndex) => {
      const excerpt = normalize(s.excerpt || "");
      // Fixed overlapping windows keep numeric conditions near their context,
      // including manufacturer pages that have no sentence punctuation.
      const passages = [];
      for (
        let start = 0, index = 0;
        start < excerpt.length;
        start += 240, index++
      ) {
        const quote = excerpt.slice(start, start + 480);
        if (quote.replace(/\s/g, "").length >= 12)
          passages.push({
            id: `S${sourceIndex + 1}P${index + 1}`,
            sourceUrl: s.url,
            quote,
          });
      }
      return passages;
    });
}

// This establishes quote provenance only. Semantic support is checked by the
// independent reviewer and ultimately by a person, never by this string match.
export function materializeWriting(output, research) {
  const value = writingSchema.parse(output);
  const sources = new Map(
    research.sources
      .filter((s) => s.status === "verified")
      .map((s) => [s.url, s]),
  );
  const ids = new Set();
  const passages = new Map(evidencePassages(research).map((p) => [p.id, p]));
  const facts = value.facts.map((fact) => ({
    ...fact,
    sourceUrl: passages.get(fact.passageId)?.sourceUrl,
    quote: passages.get(fact.passageId)?.quote,
  }));
  for (const fact of facts) {
    const source = sources.get(fact.sourceUrl);
    if (
      ids.has(fact.id) ||
      !source ||
      quotePosition(normalize(source.excerpt), normalize(fact.quote)) < 0
    )
      throw new EngineError(
        "EVIDENCE",
        `근거 ${fact.id}의 원문 구간 ID를 확인하지 못해 저장하지 않았습니다.`,
      );
    ids.add(fact.id);
  }
  for (const paragraph of value.paragraphs) {
    if (
      paragraph.factIds.some((id) => !ids.has(id)) ||
      (["evidence", "discovery"].includes(paragraph.role) &&
        !paragraph.factIds.length)
    )
      throw new EngineError(
        "EVIDENCE",
        "문단의 사실과 검증 기록 연결이 맞지 않아 저장하지 않았습니다.",
      );
  }
  const used = new Set(value.paragraphs.flatMap((p) => p.factIds));
  const usedUrls = new Set(
    facts.filter((f) => used.has(f.id)).map((f) => f.sourceUrl),
  );
  const notes = [...usedUrls].map((url) => {
    const s = sources.get(url);
    return `- ${s.publisher}, 「${s.title}」${s.publishedAt ? ` (${s.publishedAt})` : ""}. ${url} — 원문 확인: ${s.accessedAt.slice(0, 10)}`;
  });
  const content =
    value.paragraphs.map((p) => p.text.trim()).join("\n\n") +
    "\n\n자료 목록\n\n" +
    notes.join("\n");
  return {
    title: value.title,
    content,
    editorial: {
      promptVersion,
      plan: value.plan,
      facts,
      paragraphs: value.paragraphs.map(({ text, ...audit }, i) => ({
        number: i + 1,
        ...audit,
      })),
      changes: value.changes,
      humanApproval: "pending",
    },
  };
}

export function validateReview(output, research) {
  const sources = new Map(
    research.sources
      .filter((s) => s.status === "verified")
      .map((s) => [s.url, s]),
  );
  const passages = new Map(evidencePassages(research).map((p) => [p.id, p]));
  const findings = output.findings.map((original) => {
    const selected = original.passageIds?.map((id) => passages.get(id));
    const f = selected
      ? {
          ...original,
          quote: selected
            .filter(Boolean)
            .map((p) => p.quote)
            .join("\n"),
          sourceUrls: [
            ...new Set(selected.filter(Boolean).map((p) => p.sourceUrl)),
          ],
        }
      : original;
    const invalidPassage = selected?.some((p) => !p);
    return {
      ...f,
      status:
        f.status === "supported" &&
        (invalidPassage ||
          !f.sourceUrls.length ||
          f.sourceUrls.some((url) => !sources.has(url)) ||
          !f.quote?.trim() ||
          !(selected?.length
            ? selected.every(
                (p) =>
                  p &&
                  quotePosition(
                    normalize(sources.get(p.sourceUrl)?.excerpt || ""),
                    normalize(p.quote),
                  ) >= 0,
              )
            : f.sourceUrls.some(
                (url) =>
                  quotePosition(
                    normalize(sources.get(url)?.excerpt || ""),
                    normalize(f.quote),
                  ) >= 0,
              )))
          ? "uncertain"
          : f.status,
    };
  });
  return {
    ...output,
    findings,
    needsChanges:
      output.needsChanges ||
      findings.some((f) => ["uncertain", "unsupported"].includes(f.status)),
  };
}

export function reviewPrompt(current, research, evidence) {
  return `사실 검증자 역할이다. 원고 ${JSON.stringify(current)}\n자료 ${evidence}\n원문 구간 목록 ${JSON.stringify(evidencePassages(research))}\n원고 주장을 항목별 검토하고 sourceUrls와 passageIds(위 목록의 ID)로 연결하라. 인용문은 서버가 원본 그대로 붙인다. 제품명·가격·사용량·시험 조건·발표일을 문맥까지 대조하라. supported는 verified 원문 구간과 메타데이터가 주장 전체를 직접 뒷받침할 때만 허용하라. 범위의 최저/최고를 같은 제품의 변화로 연결하거나 독립적인 제조사 제품을 시험대상과 동일시하면 unsupported. 자료가 뒷받침하지 않는 수치/성능/가상 체험은 unsupported, 중요한 시점/조건 누락은 uncertain. 웹을 새로 검색한 척하지 마라. 스타일 점수로 사실 PASS를 대체하지 마라. 편집 제안·명시적 가정·생활 해석은 측정 사실과 구분되면 interpretation으로 기록하고 passageIds는 비워둘 수 있다. requiredCaveats에 본문에 꼭 남겨야 할 핵심 조건/안전/한계만 기록하라. 반복 주의문으로 본문을 채우지 말고 검증 기록을 별도 유지한다. 하나라도 unsupported/uncertain이면 needsChanges=true. 내용 재작성은 하지 마라.`;
}
