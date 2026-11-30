# STORYO V2 실행 자료 구조

폴더의 보조 명령은 [입력 검증 코드](../../../../server/core/community-discovery.mjs)를 사용한다. 스킬을 실행하는 Codex가 실제 브라우저에서 확인한 값과 편집 판단을 아래 구조로 만들고 표준입력 또는 임시 JSON으로 전달한다.

| 객체 | 필수 필드 |
| --- | --- |
| 실행 | `mode: "v2"`, `started_at`, `finished_at`, `sites`, `posts`, `attempts`, `themes`, `candidates`, `limitations`. 검증이면 `verification_only: true`. |
| 선택 범위 `scope` | `fields`에 요청에서 해석한 분야 이름을 넣는다. 생략하거나 빈 목록이면 기존 여섯 분야를 사용한다. 기간 지정 시 `period: {from, through}`를 포함한다. 조사일의 정책 확인 시점과 게시일 범위는 별개다. |
| 사이트 | `community`, `policy_urls`, `policy_checked_at`, `policy_access`, `list_access`, `post_access`, `comment_access`, `lists`, `limitations`. 정책은 `confirmed`, `reused_same_day`, `unconfirmed` 중 하나다. |
| 선택 설명 | 사이트의 `selection_reason`에 활동성과 분야 적합성을, 추천의 `potential_discovery`에 추가 조사로 확인할 발견을 적는다. 지정 분야의 `category`에는 해당 분야와 관련된 이름을 사용한다. |
| 인기 목록 | `url`, `kind` (실시간, 일간, 주간, 기타 인기), `label`, `checked_at`, `status`. 표시된 집계 기준 `period_label` 및 `note`는 선택 항목이다. |
| 원문 | `community`, `board`, `title`, `posted_date`, 선택 `posted_at`, `checked_at`, `original_url`, `views`, `recommendations`, `comment_count`, `appearances`, `category`, `body_summary`, `comment_reactions`, `comments_sampled`, `recurring_questions`, `inferred_interest`, `content_potential`, `verification` (confirmed, partial), `limitations`. `divided_reactions`, `history_review`는 선택 항목이다. |
| 출현 | `list_url`과 화면의 `rank`. 인기 목록임을 확인했으나 순위를 모르면 null을 사용한다. |
| 접근 실패·제외 | `community`, `url` (미확인이면 null), `checked_at`, `outcome` (failed, excluded), `reason`, 가능한 경우 `http_status`. |
| 주제 분석 | `title`, `category`, `post_urls`, `observed_reactions`, `recurring_questions`, `inferred_interest`, `divided_reactions`, `seasonality` (미확인이면 null), `development`. |
| 추천 소재 | `title`, `category`, `post_urls`, `interest`, `question`, `research`, `keywords`, `verification_path`, `recommendation_reason`, `unconfirmed`, 선택 `history_review`. |
| 채팅용 후보 정보 | `preview`에서만 선택적 `planning_direction`과 `official_sources: [{title, url}]`를 사용한다. 기획 방향 생략 시 핵심 질문을 사용한다. 공식 자료는 이미 확보한 출처를 넣고 유효한 항목이 없으면 비운다. 원문 링크는 `post_urls`에서 연결된 게시글의 제목·작성일·지표와 함께 별도 표에 표시한다. |
| 이력 검토 | `compared`와 `matches`. 일치·유사할 때는 `id`, `relation` (same, similar), `overlap`, `follow_up` (미확인이면 null)을 기록한다. 이력 명령에서 직접 확인한 ID를 사용한다. |

날짜는 YYYY-MM-DD, 시각은 오프셋을 포함한 ISO 8601로 입력한다. 게시 시간이 분까지만 표시되면 분까지만 기록한다. 게시 시간이 없으면 날짜까지만 기록한다. 접근 상태는 `confirmed`, `partial`, `policy_blocked`, `tool_blocked`, `rate_limited`, `technical_failure`, `not_checked` 중 하나다. 숫자를 보고한 출처는 해당 게시글과 확인 시각이다. 실제 지표가 없는 숫자는 null, 확인된 댓글·관심이 없으면 목록을 비워 둔다. 확인 기록은 게시 시각과 구분한다. 동일 원문 통합 건수는 확인된 인기 목록의 중복 출현 수다.

기본 이력은 `D_BLOG_HOME/topic-history.json` 또는 `Documents/_ProjectArtifacts/D-blog/topic-history.json`과 현재 설정된 STORYO MariaDB를 읽는다. 두 경로의 결과와 실패를 각각 기록한다. `--history <파일>`로 사용자가 지정한 d-blog 이력을 참조할 수 있다. 파일이 없거나 DB에 접근할 수 없으면 초기화하지 않는다. 날짜는 발행일·작성일이 확인된 경우 우선 사용하고 그 외에는 이력에 기록된 시각을 표시한다.

`preview --input -`는 표준입력, `preview --input <파일>`은 JSON 파일을 읽어 검증된 채팅용 Markdown을 표준출력으로 돌려준다. Codex는 이 내용을 최종 채팅에 표시한다. `write`는 입력을 동일하게 받고 명시적 파일 요청에 네 파일을 저장한다. `write --json-only`는 원문·주제 분석·추천 소재를 모두 담아 한 JSON 파일을 저장한다. 출력 경로는 실행일의 새 폴더이며 `--output <새 폴더>`로 지정할 수 있다. 기존 폴더는 덮어쓰지 않는다. 추천은 입력 순서대로 번호를 매긴다. 두 명령 모두 커뮤니티를 조회하거나 이력을 쓰지 않는다.
