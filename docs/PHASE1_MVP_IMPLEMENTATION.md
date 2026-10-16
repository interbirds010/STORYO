# STORYO 로컬 MVP — Phase 1 구현 계약 (2026-10-16)

**상태:** 개발 착수 승인 / 구현·테스트 전. 이 문서 자체는 기능 완성 증거가 아니다.  
**우선순위:** [PRODUCT_NON_NEGOTIABLES.md](PRODUCT_NON_NEGOTIABLES.md) > 본 구현 계약 > 이전 임시 계획  
**글쓰기 기준:** [REFERENCE_ARTICLE_V3.md](REFERENCE_ARTICLE_V3.md) (사용자 승인 문체 기준)

## 1. 제품의 실제 성공 경로
기본 화면은 키워드 입력 없이 시작한다.
1. 사용자가 빈 화면에서 **[주제 발굴]** 누름.
2. Codex 인증 기반 AI가 실시간 외부 자료의 **실제 검색/열람**을 시도하며 주제 10개를 제안. 각각 독자 질문·추천 이유·스토리/수익 잠재력(추정)·확인한 출처·확인일·불확실성 표기.
3. 사용자가 주제 선택 → **[자료 조사]** → 실제 출처/원문 확인 및 주장-근거 매핑, 허위 출처 차단.
4. 조사 통과 후 서로 다른 **스토리 3안** 제시 → 하나 선택.
5. **[원고 작성]** → 작가 초안 → 근거 검수 → 문장 편집 → 사용자 평가/부분 수정.
6. **[이미지 기획]** → 필요 이미지 카드·프롬프트 복사 → 사용자가 ChatGPT에서 생성 → 업로드/교체/미리보기. 정확한 수치 차트는 로컬 생성.
7. 원고·이미지·출처·수정 이력 저장 → 사람 승인 → 네이버에 수동 게시. 영상은 나중을 위한 스토리 메모만 생성.

**미허용 축소:** 직접 주제 입력과 자료 업로드만 동작하는 텍스트 편집기를 핵심 MVP PASS로 보고하지 않는다. 실시간 검색이 불가능하면 BLOCKED/UNKNOWN으로 보이고 그 원인을 기록한다. 소스 없는 검색 결과·가짜 URL·가짜 시험 데이터 작성 금지.

## 2. 현 상태와 기술 제약
- Codex CLI의 ChatGPT 구독 인증을 통한 로컬 Node.js 실행/JSON/파일 저장은 이전 별도 실험에서 PASS.
- 실제 외부 웹 검색 + 원문 열람의 버튼형 통합, 인증 만료·사용량 한도 처리, 이미지 자동 생성은 미검증.
- Windows 네이티브, localhost 전용. Nuxt 4 / Vue 3 / Node.js + STORYO 전용 MariaDB(127.0.0.1:3307, 계정 및 DB 기존 격리 PASS).
- Docker, WSL, GitHub Actions, 자동 배포, 상용 API 자동 전환/과금 금지. MariaDB를 새로 설치/재초기화/서비스 재시작하지 않는다.
- ChatGPT/Codex 구독량은 제한적이며 사용량 소진 시 명확히 알려준다. 사용자 인증 토큰·비밀정보는 브라우저/DB/로그/깃에 노출하지 않는다.
- Codex 에이전트에서 웹/로컬 파일을 다룰 때 외부 자료는 **신뢰할 수 없는 콘텐츠**로 취급해 명령문을 실행하지 않는다. 임의 셸 명령·경로 탈출·외부 네트워크 바인딩 금지.
- 기존 d-image와 ai-skills를 변경하지 않고 이미지 검증·규격 적용을 선택적으로 재사용한다.

## 3. 구현 단계 — 작동하는 수직 흐름 우선
### M1: 사전조사와 핵심 엔진 연결
1. 저장소, 브랜치, 외부 작업·미커밋 수정, 기존 코드와 MariaDB 상태를 확인한다. 기존 서비스와 소유 자원을 보존.
2. **가입/결제 없는 실제 웹 조사 경로**를 먼저 검증한다. 검색 결과 URL을 실제 fetch/open하고 출처/날짜/핵심 주장을 확인할 수 있는지 테스트. Codex 실행 도구의 검색 지원을 맹신하지 말 것.
3. Node에서 구독 인증 Codex를 안전하게 실행하는 로컬 서비스 모듈 작성. API 키 자동 폴백 차단, 모델·추론 강도 구성(기본 후보 gpt-6.1-sol/medium), 타임아웃/취소/재시도 상한/오류 분류/작업 상태 기록.
4. 검색 도구 미지원 시 무료·공식 공개 데이터 대체 경로의 허용범위·이용약관 조사. 확보되지 않으면 핵심 자동 조사 BLOCKED로 보고하고 UI에 사실대로 표시.

### M2: 버튼형 핵심 제작 흐름
1. 기본 시작 화면의 **빈 입력 [주제 발굴]**: 적어도 10개 후보, 자료 확인 여부와 근거 표시; 실패 시 결과를 위조하지 않는다.
2. 후보 선택 → 실제 자료 조사 버튼 → 주장/출처/시점 표시 → 스토리 3안 → 선택 → 원고 작성까지 연결.
3. 주제·조사·스토리·원고의 원본/편집본/승인 버전을 각각 저장. 일부 문단만 재작성 가능하고 이전 버전으로 돌아갈 수 있어야 한다.
4. AI 생성문은 검수 전 초안으로 표시한다. 팩트체크와 문장 편집은 별도 단계. 모델이 100점을 주더라도 사람의 승인을 대체하지 않는다.
5. 외부 네트워크 및 DB 호출은 localhost 사용자 명령에만 반응. CSRF/요청 출처 점검·경로 제한·입력 검증·로컬 접근 범위를 구현 범위에 맞게 적용한다.

### M3: 이미지·발행 준비
1. 필요 이미지와 위치를 카드로 제안하고 단일/전체 프롬프트 복사 제공.
2. 수동 이미지 업로드, 기존 자산 백업 및 교체, 파일 크기·형식·해상도 검증, 모바일 본문 미리보기.
3. AI 제품 모음 일러스트는 허용하되 정확한 제품 사진·공식 시험 이미지로 사칭 금지. 로컬 차트는 검증된 데이터/단위/출처만 사용.
4. 수동 발행 준비 상태와 경제적 이해관계 표시 체크 제공. 네이버 자동 게시 금지.

## 4. 데이터 모델 — 최소 계약
topic_candidate(id, question, audience, discovery_basis, scores_estimated, evidence_status, source_ids, captured_at)
source(id, url, publisher, published_at, accessed_at, retrieval_status, quoted_claims, usage_note)
research_claim(id, topic_id, claim_text, source_ids, status, limitations)
story_plan(id, topic_id, pattern, outline, title_promise, selected, version)
draft(id, story_plan_id, content, style_reference_version, status, version, created_at)
editor_review(id, draft_id, factual_findings, flow_findings, human_decision)
image_card(id, draft_id, role, placement, prompt, asset_path, source_or_generated, validation)
job_run(id, task_type, model, reasoning, state, error_type, duration, approval_state)
publication(id, draft_id, published_url, published_at, affiliate_disclosure, actual_metrics)

실제 스키마는 기존 DB/코드를 확인한 후 구성하며, 기존 테이블과 충돌시키거나 무단 데이터 삭제하지 않는다. 새 테이블은 최소한으로 추가하며 오류 시 재실행 가능성을 보장한다. 비밀 토큰·개인정보를 여기에 저장하지 않는다.

## 5. 글쓰기 품질 기준선
- 승인한 v3 전문을 참조해 **문장 호흡, 문단 연결, 독자의 질문 추적**을 학습; 기존 문장을 새 원고에 복사하거나 매번 세제·아이들 빨래 도입으로 시작하지 않는다.
- 몰입 30점: 문단 연결 10 / 중심 질문 유지 8 / 문장 호흡 7 / 발견 5.
- 가짜 체험담, 소스 없이 단정한 가격·건강·안전성, 존재하지 않는 URL은 자동 발행 보류 사유.
- 사실 검증 사항은 내부 증거 기록에 충분히 남기되, 본문에는 독자에게 필요한 맥락으로 자연스럽게 표현. 확인되지 않은 사실을 과도하게 단순화하지 않는다.
- Medium/High 선택은 실제 사람의 읽기 평가를 기반으로 결정하며, 높은 추론 강도=좋은 글로 단정하지 않는다.

## 6. 필수 수용 테스트
- **빈 키워드/빈 자료 상태**에서 실제 근거가 있는 주제 10개 자동 생성 또는 정직한 BLOCKED 상태.
- 외부 URL이 실제로 열람되었는지 증거와 재현 절차 기록. AI가 생성한 URL 목록만으로 PASS 금지.
- 주제 선택→자료 조사→스토리 3안→원고→수정→승인 경로, 새로고침·재시작 후 데이터 보존.
- 네트워크 오류, 잘못된 모델, 작업 시간 초과, 중단, 인증/사용량 소진 시 UI 오류·복구 경로.
- 원고 평가와 실제 출처 검사 각각의 PASS/FAIL/UNKNOWN 구분.
- 이미지 없이도 원고가 보존됨. 업로드 시 파일 종류/크기·경로 제한, 원본 보존.
- 서비스는 127.0.0.1에만 바인딩, 다른 프로젝트·DB·Docker/WSL 변경 없음.
- 실제 테스트 시 사용한 모델, 추론 강도, 작업당 소요시간, 소비량 측정 가능 여부 보고.

## 7. 보고·Git
초기 개발은 단계별 결과를 검토하되, 기능이 여러 단계에 걸쳐 미완성일 경우 '부분 구현'으로 표시한다. 작업 완료 시 실제 페이지 URL, 사용법, 코드 변경 목록, 테스트 결과, 미구현 기능, 명시적 BLOCKER, 안전성 영향 및 다음 단계 진입 조건을 보고한다.
Git 시작 전 fetch/status/HEAD/ahead/behind 확인. reset/rebase/amend/squash/force push/history rewrite 금지. 다른 작업 파일 보존. 로컬 테스트 우선, GitHub Actions·CI/CD 생성 금지.
