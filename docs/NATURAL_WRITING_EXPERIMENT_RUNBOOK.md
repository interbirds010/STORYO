# 자연어 우선 경로 A/B 실험 실행

이 명령은 명시적으로 선택하는 로컬 실험이다. 웹앱의 기본 작가·편집자·스키마·승인 절차는 교체하지 않는다. 원고/작업을 DB에 추가하거나 현재 선택과 승인을 바꾸지 않고, 결과를 프로젝트 밖의 새 실험 폴더에 보존한다.

```powershell
npm run experiment:natural -- <workspace UUID> C:/Users/user/Documents/_ProjectArtifacts/STORYO/verification/20261016-architecture-ab-01
```

기존 STORYO 앱과 MariaDB가 실행 중이어야 한다. 출력 경로는 승인된 STORYO verification 아래의 새 빈 `YYYYMMDD-task` 폴더로 제한한다. 기존 실험 폴더를 재사용하거나 덮어쓰지 않는다. 앱의 다른 AI 작업이 실행 중이면 중단한다. 실험 중에는 앱에서 별도 생성/편집을 동시에 실행하지 않는다. 완료 시 workspace 전체와 이미지 해시를 전후 비교하고 달라졌으면 비교 유효성 오류로 처리한다.

## 같은 조건과 다른 조건

- 공통: 같은 주제, 검증된 research JSON, 선택한 스토리, v3 참조, `gpt-6.1-sol / medium`, ChatGPT 인증, read-only sandbox, 웹/셸/이미지 생성 비활성화.
- A: 기존 `writingPrompt`와 `writingSchema`를 그대로 사용한다. 원고와 plan/facts/문단별 role/adds/linkFromPrevious/factIds/changes를 함께 생성한다.
- B: 짧은 별도 작문 지시로 제목과 연속된 Markdown 원고만 생성한다. `--output-schema`를 전달하지 않는다. JSONL은 CLI 진행 이벤트 전송 형식이며, Markdown 원고를 JSON 객체로 쓰게 하는 제약이 아니다.
- 두 경로 모두 작가 → 독립 사실 검증 → 별도 편집자 → 최종 사실 검증을 한 번씩 실행한다. 단계별 A/B를 번갈아 실행하며 최대 8회 호출한다. 초안과 편집본을 모두 보존한다. 실패/한도 도달 시 중단하고 자동 재시도·유료 API 전환을 하지 않는다.
- 같은 사실 검증 프롬프트와 원문 구간 연결 검사를 사용하며 중요한 사실/조건 누락도 검토한다. 출처 목록은 서버의 확인된 메타데이터로 붙인다. AI가 만든 출처 URL은 채택하지 않는다.

## 결과 읽기

- `structured-writer.md`, `natural-writer.md`: 편집 전 비교.
- `structured-editor.md`, `natural-editor.md`: 같은 횟수의 편집을 거친 최종 비교.
- `*.result.json`, `*.review.json`, `*.prompt.txt`: 실제 응답·검증·입력 증거. 자연어 원본 응답은 `*.raw.md`로도 보존한다.
- `sample-1.md`, `sample-2.md`: 방식 이름을 가린 최종 원고. `sample-key.json`은 대응표다. 먼저 두 글을 읽고 평가하면 방식 이름에 따른 선호 편향을 줄이는 데 도움이 된다.
- `summary.json`: 실행 조건, 사실 검증 결과, 보존 결과. `readyForHumanComparison`은 최종 미해결 사실 항목이 없다는 기술 상태이며 문체 품질 합격을 뜻하지 않는다.
- `FULL_COMPARISON.md`: 방식 이름을 표시한 두 최종 원고 전문.

자연스러운 단어 선택, 문장 호흡, 문단 연결, 몰입감, 정보 정확성을 사람이 비교한다. AI 자기 점수는 만들지 않는다. 불확실한 사실이 남으면 그 원고는 수정 필요 상태로 읽어야 한다. 사용자 승인 전에는 기본 엔진으로 전환하지 않는다.

## 해석의 한계

이는 **스키마·동시 메타데이터 생성·프롬프트 밀도를 함께 바꾸는 단일 A/B 쌍**이다. B가 낫더라도 JSON 스키마 하나가 원인이라고 증명하지 못한다. 샘플 변동, 호출 순서, 모델의 비결정성도 남는다. 독립적인 스키마 효과나 여러 주제에서의 재현성은 추가로 구분해 검증해야 한다. 기존 보안 high 경고와 인증 해시 출력 이력도 이 실험으로 해결되지 않는다.
