// Select from the actual subject, never from the detergent style reference.
export function topicWritingGuidance(topic) {
  if (!/세탁|빨래|세제|섬유유연제/.test(topic?.question || "")) return "";
  return `세탁 주제 참고: '빠는 양'보다 '세탁하는 양', 압축된 비용 용어보다 '빨래 한 번에 쓰는 세제', '몇 알을 쓰는지'처럼 대상을 풀어 쓴다.
제품별 비용은 같은 세탁량·필요한 사용 개수·가격 시점이 확인될 때만 비교한다. 다른 제품이나 범위의 양 끝값으로 가격 역전을 만들지 않는다.`;
}

export function commonLanguageGuidance(document) {
  const heading = /^## 문체 규칙[ \t]*\r?$/m.exec(document);
  if (!heading) return document;
  // Historical feedback/examples remain in the source document as context.
  return document.slice(heading.index + heading[0].length)
    .split(/\r?\n## /, 1)[0].trim();
}
