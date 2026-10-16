<script setup lang="ts">
const diagnostics = ref<any>(null),
  workspaces = ref<any[]>([]),
  workspace = ref<any>(null),
  topics = ref<any[]>([]),
  discoveryId = ref("");
const activeJob = ref<any>(null),
  lastJob = ref<any>(null),
  notice = ref(""),
  error = ref(""),
  loading = ref(false);
const step = ref("discover"),
  model = ref("gpt-6.1-sol"),
  effort = ref("medium");
const title = ref(""),
  content = ref(""),
  selectedText = ref(""),
  instruction = ref(""),
  compareId = ref(""),
  preview = ref(false),
  humanConfirmed = ref(false);
const clockTick = ref(Date.now());
let timer: ReturnType<typeof setInterval> | undefined;
const stages = [
  { id: "discover", label: "주제 발굴", note: "질문을 찾다" },
  { id: "research", label: "자료 조사", note: "근거를 확인하다" },
  { id: "stories", label: "스토리 설계", note: "흐름을 고르다" },
  { id: "draft", label: "원고 작업", note: "이야기를 다듬다" },
  { id: "images", label: "이미지·발행 준비", note: "마지막으로 살피다" },
];
const doc = computed(() => workspace.value?.document);
const current = computed(() =>
  workspace.value?.versions?.find(
    (v: any) => v.id === doc.value?.currentVersionId,
  ),
);
const dirty = computed(
  () =>
    !!current.value &&
    (title.value !== current.value.title ||
      content.value !== current.value.content),
);
const busy = computed(() => !!activeJob.value);
const review = computed(() =>
  doc.value?.review?.versionId === current.value?.id ? doc.value?.review : null,
);
const selectedStory = computed(() =>
  doc.value?.stories.find((s: any) => s.id === doc.value?.selectedStoryId),
);
const comparison = computed(() =>
  workspace.value?.versions?.find((v: any) => v.id === compareId.value),
);
const editorialTarget = computed(() => comparison.value || current.value);
const editorialRecord = computed(() =>
  workspace.value?.editorialRecords?.find(
    (r: any) => r.versionId === editorialTarget.value?.id && r.editorial,
  ),
);
const comparisonReview = computed(
  () =>
    comparison.value &&
    workspace.value?.editorialRecords?.find(
      (r: any) => r.versionId === comparison.value.id && r.review,
    )?.review,
);
const paragraphs = computed<string[]>(() =>
  String(content.value)
    .split(/\n\s*\n/)
    .filter(Boolean),
);
const labels: Record<string, string> = {
  discover: "주제 발굴",
  research: "자료 조사",
  stories: "스토리 설계",
  draft: "원고 작성",
  factcheck: "사실 검증",
  edit: "문장 편집",
  partial: "부분 수정",
  images: "이미지 기획",
};
const planningLabels: Record<string, string> = {
  question: "독자의 질문", evidence: "전개 근거", discovery: "중반 발견",
  relevance: "일상 연결", progression: "반복 없는 전개", sources: "출처 확인",
  enough: "충분", missing: "추가 조사", unsuitable: "부적합",
};
const findingLabels: Record<string, string> = {
  supported: "근거 연결",
  interpretation: "해석·제안",
  uncertain: "불확실",
  unsupported: "근거 부족",
};
const stateLabels: Record<string, string> = {
  queued: "실행 준비",
  running: "AI 작업 중",
  succeeded: "완료",
  failed: "실패",
  blocked: "확인 필요",
  cancelled: "취소됨",
};
const escapeMarkdown = (s: string) =>
  s.replace(/^#{1,4}\s+/, "").replace(/\*\*/g, "");
async function api(path: string, options: any = {}) {
  return $fetch<any>("/api/" + path, {
    ...options,
    headers: { "x-storyo-request": "1", ...options.headers },
  });
}
function message(e: any) {
  return (
    e?.data?.data?.message ||
    e?.data?.message ||
    e?.message ||
    "요청을 처리하지 못했습니다."
  );
}
async function action(fn: () => Promise<any>) {
  error.value = "";
  notice.value = "";
  loading.value = true;
  try {
    return await fn();
  } catch (e) {
    error.value = message(e);
  } finally {
    loading.value = false;
  }
}
async function refreshList() {
  workspaces.value = await api("workspaces");
}
async function loadWorkspace(id: string, target?: string) {
  if (
    dirty.value &&
    !confirm("저장하지 않은 변경이 있습니다. 다른 원고를 불러올까요?")
  )
    return;
  await action(async () => {
    workspace.value = await api("workspaces/" + id);
    title.value = current.value?.title || "";
    content.value = current.value?.content || "";
    selectedText.value = "";
    compareId.value = "";
    humanConfirmed.value = false;
    localStorage.setItem("storyo-workspace", id);
    if (target) step.value = target;
    else
      step.value = current.value
        ? "draft"
        : doc.value.selectedStoryId
          ? "draft"
          : doc.value.stories.length
            ? "stories"
            : doc.value.research
              ? "stories"
              : "research";
  });
}
async function reloadWorkspace() {
  if (!workspace.value) return;
  workspace.value = await api("workspaces/" + workspace.value.id);
  title.value = current.value?.title || "";
  content.value = current.value?.content || "";
  selectedText.value = "";
  humanConfirmed.value = false;
  await refreshList();
}
async function chooseTopic(t: any) {
  await action(async () => {
    const created = await api("workspaces", {
      method: "POST",
      body: { jobId: discoveryId.value, topicId: t.id },
    });
    workspace.value = await api("workspaces/" + created.id);
    title.value = "";
    content.value = "";
    step.value = "research";
    localStorage.setItem("storyo-workspace", workspace.value.id);
    await refreshList();
  });
}
async function run(task: string, preserveCurrent = false, versionId?: string) {
  if (dirty.value) {
    error.value = "편집한 원고를 먼저 새 버전으로 저장하세요.";
    return;
  }
  await action(async () => {
    const request: any = { task, model: model.value, effort: effort.value };
    if (task !== "discover") request.workspaceId = workspace.value.id;
    if (["factcheck", "edit", "partial", "images"].includes(task))
      request.versionId = versionId || current.value.id;
    if (preserveCurrent) request.preserveCurrent = true;
    if (task === "partial") {
      if (!selectedText.value) {
        error.value = "원고에서 수정할 문장을 드래그해 선택하세요.";
        return;
      }
      request.selection = selectedText.value;
      request.instruction = instruction.value;
    }
    const r = await api("jobs", { method: "POST", body: request });
    activeJob.value = {
      ...r,
      ...request,
      progress: { elapsedMs: 0, webCount: 0 },
      startedAt: new Date().toISOString(),
    };
    lastJob.value = null;
    if (task === "discover") step.value = "discover";
  });
}
async function poll() {
  if (!activeJob.value) return;
  try {
    const j = await api("jobs/" + activeJob.value.id);
    activeJob.value = j;
    if (["succeeded", "failed", "blocked", "cancelled"].includes(j.state)) {
      lastJob.value = j;
      activeJob.value = null;
      if (j.state === "succeeded") {
        if (j.task === "discover") {
          topics.value = j.result.output.topics;
          discoveryId.value = j.id;
          notice.value = `주제 10개 중 ${j.result.output.verifiedCount}개의 원문 인용을 확인했습니다.`;
        } else {
          await reloadWorkspace();
          if (j.result?.output?.preservedCurrent) {
            compareId.value = j.result.output.version.id;
            notice.value =
              "현재 원고·이미지·승인은 그대로 두고 비교용 버전을 추가했습니다. 새 버전을 사실 검증한 뒤 직접 검토하세요.";
          }
          if (j.task === "research") step.value = "research";
          if (j.task === "stories") step.value = "stories";
          if (["draft", "edit", "partial", "factcheck"].includes(j.task))
            step.value = "draft";
          if (j.task === "images") step.value = "images";
        }
      } else error.value = j.error?.message || "작업이 완료되지 않았습니다.";
    }
  } catch (e) {
    error.value =
      "작업 상태 연결이 끊겼습니다. 새로고침하면 저장된 상태를 다시 확인합니다.";
  }
}
async function cancel() {
  await action(() =>
    api("jobs/" + activeJob.value.id + "/cancel", { method: "POST" }),
  );
}
async function chooseStory(id: string) {
  await action(async () => {
    await api("workspaces/" + workspace.value.id + "/select-story", {
      method: "POST",
      body: { storyId: id, revision: workspace.value.revision },
    });
    await reloadWorkspace();
    step.value = "draft";
  });
}
async function save() {
  await action(async () => {
    await api("workspaces/" + workspace.value.id + "/versions", {
      method: "POST",
      body: {
        title: title.value,
        content: content.value,
        revision: workspace.value.revision,
      },
    });
    await reloadWorkspace();
    notice.value = "새 버전으로 저장했습니다. 이전 버전도 보존됩니다.";
  });
}
async function restore(id: string) {
  await action(async () => {
    await api("workspaces/" + workspace.value.id + "/versions", {
      method: "POST",
      body: {
        title: title.value || "복원",
        content: content.value || "복원",
        revision: workspace.value.revision,
        restoreId: id,
      },
    });
    await reloadWorkspace();
    notice.value =
      "이전 내용을 새 버전으로 복원했습니다. 사실 검증과 승인은 다시 필요합니다.";
  });
}
function capture(e: Event) {
  const t = e.target as HTMLTextAreaElement;
  selectedText.value = t.value.slice(t.selectionStart, t.selectionEnd);
}
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    notice.value = "프롬프트를 복사했습니다.";
  } catch {
    error.value =
      "클립보드 접근을 허용하거나 프롬프트 텍스트를 직접 선택해 복사하세요.";
  }
}
function assetFor(card: string) {
  return workspace.value?.assets?.find(
    (a: any) =>
      a.cardId === card && a.versionId === doc.value?.currentVersionId,
  );
}
async function upload(card: string, event: Event) {
  const el = event.target as HTMLInputElement;
  const file = el.files?.[0];
  if (!file) return;
  await action(async () => {
    if (file.size > 10000000) throw new Error("10MB 이하 이미지를 선택하세요.");
    await api("workspaces/" + workspace.value.id + "/images", {
      method: "POST",
      body: file,
      headers: {
        "x-storyo-card": card,
        "content-type": file.type || "application/octet-stream",
      },
    });
    await reloadWorkspace();
    notice.value =
      "원본과 검증된 미리보기를 보존했습니다. 교체 전 이미지도 보존됩니다.";
  });
  el.value = "";
}
async function approve() {
  await action(async () => {
    await api("workspaces/" + workspace.value.id + "/approve", {
      method: "POST",
      body: { revision: workspace.value.revision, confirmed: true },
    });
    await reloadWorkspace();
    notice.value = "현재 버전을 승인했습니다. 네이버 발행은 직접 진행하세요.";
  });
}
function canStep(id: string) {
  return (
    id === "discover" ||
    (!!workspace.value &&
      (id === "research" ||
        (id === "stories" && doc.value?.research) ||
        (id === "draft" && !!selectedStory.value) ||
        (id === "images" && !!current.value)))
  );
}
onMounted(async () => {
  await action(async () => {
    diagnostics.value = await api("diagnostics");
    await refreshList();
    const jobs = await api("jobs");
    const d = jobs.find(
      (j: any) => j.task === "discover" && j.state === "succeeded",
    );
    if (d) {
      topics.value = d.result.output.topics;
      discoveryId.value = d.id;
    }
    const running = jobs.find((j: any) =>
      ["running", "queued"].includes(j.state),
    );
    if (running) activeJob.value = running;
    else if (
      jobs[0] &&
      ["failed", "blocked", "cancelled"].includes(jobs[0].state)
    ) {
      lastJob.value = jobs[0];
      error.value =
        jobs[0].error?.message || "이전 작업이 완료되지 않았습니다.";
    }
    const previous = localStorage.getItem("storyo-workspace");
    if (previous && workspaces.value.some((w) => w.id === previous))
      await loadWorkspace(previous);
  });
  timer = setInterval(() => {
    clockTick.value = Date.now();
    void poll();
  }, 1200);
});
onUnmounted(() => {
  if (timer) clearInterval(timer);
});
</script>

<template>
  <div class="workspace-shell">
    <aside class="sidebar">
      <button
        class="brand"
        aria-label="STORYO 주제 발굴로"
        @click="step = 'discover'"
      >
        <span class="brand-symbol">s<span>•</span></span
        ><span>STORYO<small>이야기 작업실</small></span>
      </button>
      <div class="sidebar-caption">한 편의 글이 되는 과정</div>
      <nav aria-label="제작 단계">
        <button
          v-for="(s, i) in stages"
          :key="s.id"
          :class="['stage-link', { active: step === s.id }]"
          :disabled="!canStep(s.id)"
          @click="step = s.id"
        >
          <span class="stage-number">{{
            String(Number(i) + 1).padStart(2, "0")
          }}</span
          ><span
            >{{ s.label }}<small>{{ s.note }}</small></span
          ><span v-if="step === s.id" class="active-dot">•</span>
        </button>
      </nav>
      <div class="sidebar-caption saved-heading">
        저장된 이야기 <span>{{ workspaces.length }}</span>
      </div>
      <div class="saved-list">
        <button
          v-for="w in workspaces"
          :key="w.id"
          :disabled="busy"
          :class="{ selected: workspace?.id === w.id }"
          @click="loadWorkspace(w.id)"
        >
          {{ w.title
          }}<small>{{
            new Date(w.updated_at).toLocaleDateString("ko-KR")
          }}</small>
        </button>
        <p v-if="!workspaces.length">아직 저장된 이야기가 없습니다.</p>
      </div>
      <div class="local-badge">
        <span class="status-dot"></span> 이 PC에 저장됩니다<small
          >Windows · localhost · 사람의 최종 승인</small
        >
      </div>
    </aside>
    <main class="main-workspace">
      <header class="topbar">
        <div>
          <span class="eyebrow">LOCAL CONTENT STUDIO</span
          ><span class="topbar-separator">/</span
          ><span>{{ stages.find((s) => s.id === step)?.label }}</span>
        </div>
        <div class="engine-badge">
          <span
            :class="[
              'status-dot',
              { off: diagnostics?.engine?.auth !== 'chatgpt' },
            ]"
          ></span
          >{{
            diagnostics?.engine?.auth === "chatgpt"
              ? "ChatGPT 구독 연결"
              : "인증 확인 필요"
          }}<span class="db-label"
            >DB {{ diagnostics?.db ? "연결됨" : "확인 필요" }}</span
          >
        </div>
      </header>
      <div class="content-area">
        <details v-if="workspaces.length" class="mobile-library">
          <summary>저장된 이야기 {{ workspaces.length }}개</summary>
          <button
            v-for="w in workspaces"
            :key="w.id"
            :disabled="busy"
            @click="loadWorkspace(w.id)"
          >
            {{ w.title }}
          </button>
        </details>
        <div v-if="error" role="alert" class="message error-message">
          <strong>작업을 확인해 주세요</strong><span>{{ error }}</span
          ><button aria-label="오류 알림 닫기" @click="error = ''">×</button>
        </div>
        <div v-if="notice" role="status" class="message success-message">
          {{ notice }}
        </div>
        <section v-if="activeJob" class="job-banner" aria-live="polite">
          <div class="spinner"></div>
          <div>
            <strong
              >{{ labels[activeJob.task] }} ·
              {{ stateLabels[activeJob.state] }}</strong
            >
            <p>
              {{ activeJob.progress?.webCount || 0 }}회 웹 도구 확인 ·
              {{
                Math.max(
                  0,
                  Math.floor(
                    (clockTick - new Date(activeJob.startedAt).getTime()) /
                      1000,
                  ),
                )
              }}초 경과 · 화면을 새로고침해도 상태를 다시 불러옵니다.
            </p>
          </div>
          <button class="button subtle" @click="cancel">작업 취소</button>
        </section>
        <section
          v-if="
            lastJob &&
            ['failed', 'blocked', 'cancelled'].includes(lastJob.state)
          "
          class="job-result"
        >
          <span
            >{{ labels[lastJob.task] }} · {{ stateLabels[lastJob.state] }} ·
            {{ lastJob.error?.code }}</span
          ><button
            v-if="lastJob.task !== 'partial'"
            class="text-button"
            :disabled="busy"
            @click="run(lastJob.task)"
          >
            이 단계 다시 실행 →
          </button>
        </section>

        <template v-if="step === 'discover'">
          <section class="discovery-intro">
            <div>
              <div class="section-kicker">01 — 주제 발굴</div>
              <h1>오늘은 어떤 질문에서<br />이야기를 시작할까요?</h1>
              <p>
                생활 속 궁금증을 찾고, 실제 자료를 확인합니다.<br />당신은
                마음에 드는 이야기를 골라 주세요.
              </p>
              <div class="action-row">
                <button
                  class="button primary large"
                  :disabled="
                    busy || loading || diagnostics?.engine?.auth !== 'chatgpt'
                  "
                  @click="run('discover')"
                >
                  <span>✦</span>
                  {{
                    topics.length ? "새 주제 10개 발굴" : "주제 10개 발굴"
                  }}</button
                ><span class="muted small"
                  >키워드나 자료 입력 없이 시작합니다.</span
                >
              </div>
            </div>
            <div class="editorial-mark" aria-hidden="true">
              <span>?</span>
              <div>작은 질문 하나가<br />좋은 이야기의 시작.</div>
              <i></i>
            </div>
          </section>
          <div class="section-heading">
            <h2>
              {{
                topics.length ? "발견한 질문들" : "아직 발견하지 않은 이야기"
              }}
            </h2>
            <span class="muted small"
              >관심 · 스토리 · 수익 점수는 AI의 편집 추정입니다</span
            >
          </div>
          <div v-if="!topics.length" class="empty-state">
            <span class="empty-number">01</span>
            <h3>첫 번째 이야기를 찾아보세요</h3>
            <p>
              공식 자료를 우선해 주제를 조사합니다.<br />검색이 실패하면
              확인하지 못한 내용을 만들지 않습니다.
            </p>
          </div>
          <div class="topic-grid">
            <article v-for="(t, i) in topics" :key="t.id" class="topic-card">
              <div class="card-top">
                <span class="topic-index">{{
                  String(Number(i) + 1).padStart(2, "0")
                }}</span
                ><span
                  :class="[
                    'evidence-pill',
                    t.evidenceStatus === 'verified' ? 'verified' : 'unknown',
                  ]"
                  >{{
                    t.evidenceStatus === "verified"
                      ? "원문 인용 확인"
                      : "근거 확인 필요"
                  }}</span
                >
              </div>
              <h3>{{ t.question }}</h3>
              <p class="basis">{{ t.basis }}</p>
              <div class="scores">
                <span
                  >관심 <b>{{ t.interest }}</b></span
                ><span
                  >스토리 <b>{{ t.storyPotential }}</b></span
                ><span
                  >수익 <b>{{ t.revenuePotential }}</b></span
                >
              </div>
              <details>
                <summary>출처와 불확실성 확인</summary>
                <div v-for="s in t.sources" :key="s.url" class="source-compact">
                  <a :href="s.url" target="_blank" rel="noopener noreferrer"
                    >{{ s.title }} ↗</a
                  ><small
                    >{{ s.publisher }} ·
                    {{
                      s.status === "verified" ? "인용 일치" : s.reason
                    }}</small
                  >
                  <blockquote>{{ s.quote }}</blockquote>
                  <small
                    >확인
                    {{
                      new Date(s.accessedAt).toLocaleDateString("ko-KR")
                    }}</small
                  >
                </div>
                <p v-for="u in t.uncertainties" :key="u" class="small muted">
                  {{ u }}
                </p>
              </details>
              <button
                class="button full"
                :disabled="busy || t.evidenceStatus !== 'verified'"
                @click="chooseTopic(t)"
              >
                이 질문으로 시작 <span>→</span>
              </button>
            </article>
          </div>
        </template>

        <template v-else-if="workspace">
          <section class="workspace-title">
            <div class="section-kicker">
              {{ stages.find((s) => s.id === step)?.label }}
            </div>
            <h1>{{ workspace.title }}</h1>
            <p v-if="selectedStory" class="muted">
              선택한 스토리 · {{ selectedStory.title }}
            </p>
          </section>
          <template v-if="step === 'research'">
            <div class="action-panel">
              <div>
                <h2>이 질문의 근거를 더 깊게 살펴봅니다</h2>
                <p>
                  실제 원문을 열고 주장·출처·시점을 연결합니다. 확인하지 못한
                  내용은 구분해 남깁니다.
                </p>
              </div>
              <button
                class="button primary"
                :disabled="busy"
                @click="run('research')"
              >
                {{ doc.research ? "자료 다시 조사" : "자료 조사" }}
              </button>
            </div>
            <template v-if="doc.research"
              ><div class="section-heading">
                <h2>조사 메모</h2>
                <button
                  class="button primary"
                  :disabled="busy"
                  @click="run('stories')"
                >
                  스토리 3안 만들기 →
                </button>
              </div>
              <p class="research-summary">{{ doc.research.summary }}</p>
              <div class="research-layout">
                <div>
                  <article
                    v-for="c in doc.research.claims"
                    :key="c.id"
                    class="claim-card"
                  >
                    <span
                      :class="[
                        'evidence-pill',
                        c.status === 'supported' ? 'verified' : 'unknown',
                      ]"
                      >{{
                        c.status === "supported"
                          ? "원문 인용 연결됨"
                          : "미확인·추정"
                      }}</span
                    >
                    <h3>{{ c.text }}</h3>
                    <p>{{ c.limitations }}</p>
                    <blockquote>{{ c.quote }}</blockquote>
                    <a
                      v-for="url in c.sourceUrls"
                      :key="url"
                      :href="url"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="source-url"
                      >{{ url }} ↗</a
                    >
                  </article>
                </div>
                <aside class="source-panel">
                  <h3>확인한 자료 {{ doc.research.sources.length }}</h3>
                  <article v-for="s in doc.research.sources" :key="s.url">
                    <a :href="s.url" target="_blank" rel="noopener noreferrer"
                      >{{ s.title }} ↗</a
                    ><small
                      >{{ s.publisher }} ·
                      {{ s.publishedAt || "발행일 미확인" }}</small
                    >
                    <p>{{ s.reason }}</p>
                    <small
                      >원문 확인
                      {{
                        new Date(s.accessedAt).toLocaleString("ko-KR")
                      }}</small
                    >
                  </article>
                  <h3>남은 불확실성</h3>
                  <p v-for="u in doc.research.uncertainties" :key="u">
                    {{ u }}
                  </p>
                </aside>
              </div></template
            >
            <div v-else class="empty-state">
              <h3>제목에서 한 걸음 더</h3>
              <p>
                자료 조사 버튼을 누르면 선택한 주제의 근거와 반례를 살펴봅니다.
              </p>
            </div>
          </template>
          <template v-if="step === 'stories'"
            ><div class="section-heading">
              <h2>어떤 흐름으로 풀어볼까요?</h2>
              <button class="button" :disabled="busy" @click="run('stories')">
                3안 다시 만들기
              </button>
            </div>
            <div class="story-grid">
              <article
                v-for="(s, i) in doc.stories"
                :key="s.id"
                :class="[
                  'story-card',
                  { chosen: doc.selectedStoryId === s.id },
                ]"
              >
                <span class="topic-index"
                  >STORY {{ String(Number(i) + 1).padStart(2, "0") }}</span
                >
                <div class="story-pattern">{{ s.pattern }}</div>
                <h2>{{ s.title }}</h2>
                <p class="story-promise">{{ s.promise }}</p>
                <template v-if="s.readiness">
                  <p><strong>{{ s.readiness.status }}</strong> · 사전 평가 / 사용자 검토 필요</p>
                  <p><strong>중반의 발견</strong> · {{ s.discovery.text }}</p>
                  <details>
                    <summary>중심 사실과 조사 공백</summary>
                    <p v-for="id in s.claimIds" :key="id">
                      {{ id }} · {{ doc.research.claims.find((c: any) => c.id === id)?.text }}
                    </p>
                    <p v-for="gap in s.readiness.gaps" :key="gap">추가 조사 · {{ gap }}</p>
                    <p v-for="(a, key) in s.assessment" :key="key">{{ planningLabels[String(key)] }} · {{ planningLabels[a.verdict] }} · {{ a.reason }}</p>
                  </details>
                </template>
                <ol>
                  <li v-for="o in s.outline" :key="o">{{ o }}</li>
                </ol>
                <div class="ending">
                  <small>독자에게 남길 것</small>
                  <p>{{ s.ending }}</p>
                </div>
                <button
                  class="button full"
                  :disabled="busy || (s.readiness && s.readiness.status !== 'READY')"
                  @click="chooseStory(s.id)"
                >
                  {{
                    doc.selectedStoryId === s.id
                      ? "선택한 스토리로 이동"
                      : "이 흐름 선택"
                  }}
                  →
                </button>
              </article>
            </div></template
          >
          <template v-if="step === 'draft'">
            <div v-if="!current" class="action-panel">
              <div>
                <h2>선택한 이야기를 한 편의 글로</h2>
                <p>
                  승인 v3의 문장 호흡과 자연스러운 연결을 참고합니다. 생성문은
                  검수 전 초안입니다.
                </p>
              </div>
              <button
                class="button primary"
                :disabled="busy"
                @click="run('draft')"
              >
                원고 작성
              </button>
            </div>
            <template v-else
              ><div class="editor-toolbar">
                <div>
                  <span class="evidence-pill unknown"
                    >{{
                      doc.approvedVersionId === current.id
                        ? "사람 승인됨"
                        : "검수·승인 전"
                    }}
                    · v{{ current.version_no }}</span
                  ><span v-if="dirty" class="unsaved">저장하지 않은 변경</span>
                </div>
                <div class="button-group">
                  <button class="button" @click="preview = !preview">
                    {{ preview ? "편집하기" : "읽기 미리보기" }}</button
                  ><button
                    class="button primary"
                    :disabled="busy || !dirty"
                    @click="save"
                  >
                    새 버전 저장
                  </button>
                </div>
              </div>
              <div class="editor-layout">
                <div class="writing-panel">
                  <template v-if="!preview"
                    ><label class="field-label" for="draft-title">제목</label
                    ><input
                      id="draft-title"
                      v-model="title"
                      :disabled="busy"
                      class="title-input"
                      maxlength="220"
                    /><label class="field-label" for="draft-content"
                      >본문
                      <span
                        >수정할 문장을 드래그하면 해당 구간만 AI로 다듬을 수
                        있습니다</span
                      ></label
                    ><textarea
                      id="draft-content"
                      v-model="content"
                      :disabled="busy"
                      class="draft-input"
                      @mouseup="capture"
                      @keyup="capture"
                    />
                  </template>
                  <article v-else class="article-preview">
                    <h1>{{ title }}</h1>
                    <template v-for="(p, i) in paragraphs" :key="i"
                      ><p>{{ escapeMarkdown(p) }}</p>
                      <template
                        v-for="card in doc.images.filter(
                          (c: any) => c.placement === i + 1,
                        )"
                        :key="card.id"
                        ><figure v-if="assetFor(card.id)">
                          <img
                            :src="'/api/assets/' + assetFor(card.id).id"
                            :alt="card.description"
                          />
                          <figcaption>{{ card.caption }}</figcaption>
                        </figure></template
                      ></template
                    >
                  </article>
                </div>
                <aside class="editor-side">
                  <section>
                    <h3>역할을 나눠 다듬습니다</h3>
                    <p>
                      작가의 초안 → 사실 검증 → 문장 편집.<br />AI 검토는 사람의
                      판단을 대신하지 않습니다.
                    </p>
                    <button
                      class="button full"
                      :disabled="busy || dirty"
                      @click="run('factcheck')"
                    >
                      사실 검증</button
                    ><button
                      class="button full"
                      :disabled="busy || dirty || !review"
                      @click="run('edit')"
                    >
                      문장 편집</button
                    ><button
                      class="button full"
                      :disabled="busy || dirty || !review"
                      @click="run('edit', true)"
                    >
                      현재 원고 유지 · 비교용 편집</button
                    ><button
                      class="text-button"
                      :disabled="busy || dirty"
                      @click="run('draft')"
                    >
                      선택한 스토리로 초안 다시 작성
                    </button>
                  </section>
                  <section>
                    <h3>선택 구간만 수정</h3>
                    <p class="selected-excerpt">
                      {{
                        selectedText || "본문에서 문장이나 문단을 선택하세요."
                      }}
                    </p>
                    <label for="partial-instruction" class="field-label"
                      >수정 방향</label
                    ><input
                      id="partial-instruction"
                      v-model="instruction"
                      placeholder="예: 앞 문단과 부드럽게 연결"
                      maxlength="2000"
                    /><button
                      class="button full"
                      :disabled="busy || dirty || !selectedText"
                      @click="run('partial')"
                    >
                      선택 구간 다듬기
                    </button>
                  </section>
                  <section>
                    <h3>원고 버전 {{ workspace.versions.length }}</h3>
                    <select v-model="compareId" aria-label="비교할 이전 버전">
                      <option value="">이전 버전 선택</option>
                      <option
                        v-for="v in workspace.versions"
                        :key="v.id"
                        :value="v.id"
                      >
                        v{{ v.version_no }} · {{ v.stage }} ·
                        {{ new Date(v.created_at).toLocaleTimeString("ko-KR") }}
                      </option></select
                    ><button
                      class="button full"
                      :disabled="busy || !compareId || dirty"
                      @click="restore(compareId)"
                    >
                      선택 버전 복원
                    </button>
                    <p>
                      복원도 새 버전으로 저장합니다.<br />원래 이력은
                      유지됩니다.
                    </p>
                  </section>
                  <section>
                    <button
                      class="button full"
                      :disabled="busy || dirty"
                      @click="step = 'images'"
                    >
                      이미지·발행 준비 →
                    </button>
                  </section>
                </aside>
              </div>
              <section v-if="comparison" class="version-comparison">
                <div class="section-heading">
                  <h2>
                    v{{ comparison.version_no }} ↔ 현재 v{{
                      current.version_no
                    }}
                  </h2>
                  <button class="text-button" @click="compareId = ''">
                    비교 닫기
                  </button>
                </div>
                <div class="compare-columns">
                  <article>
                    <h3>
                      비교 v{{ comparison.version_no }} · {{ comparison.title }}
                    </h3>
                    <pre>{{ comparison.content }}</pre>
                  </article>
                  <article>
                    <h3>현재 · {{ title }}</h3>
                    <pre>{{ content }}</pre>
                  </article>
                </div>
                <button
                  class="button"
                  :disabled="busy || dirty"
                  @click="run('factcheck', false, comparison.id)"
                >
                  비교 원고 사실 검증
                </button>
                <div v-if="comparisonReview" class="review-panel">
                  <h3>
                    비교 원고 검증 기록 ·
                    {{
                      comparisonReview.needsChanges
                        ? "수정 필요"
                        : "사람 확인 필요"
                    }}
                  </h3>
                  <p>{{ comparisonReview.summary }}</p>
                  <p
                    v-for="(c, i) in comparisonReview.requiredCaveats || []"
                    :key="'caveat-' + i"
                  >
                    {{ c }}
                  </p>
                  <div
                    v-for="(f, i) in comparisonReview.findings"
                    :key="i"
                    class="finding"
                  >
                    <strong>{{ findingLabels[f.status] }}</strong>
                    <div>
                      {{ f.claim }}<small>{{ f.note }}</small>
                    </div>
                  </div>
                </div>
              </section>
              <details v-if="editorialRecord" class="review-panel">
                <summary>
                  v{{ editorialTarget.version_no }} 이야기 계획·문단 근거
                  (본문과 별도)
                </summary>
                <p>
                  <strong>중심 질문</strong>
                  {{ editorialRecord.editorial.plan.readerQuestion }}
                </p>
                <p>
                  <strong>중반의 발견</strong>
                  {{ editorialRecord.editorial.plan.midpointDiscovery }}
                </p>
                <p>
                  <strong>비교의 한계</strong>
                  {{ editorialRecord.editorial.plan.comparisonLimits }}
                </p>
                <div
                  v-for="p in editorialRecord.editorial.paragraphs"
                  :key="p.number"
                  class="finding"
                >
                  <strong>문단 {{ p.number }}</strong>
                  <div>
                    {{ p.adds
                    }}<small
                      >{{ p.linkFromPrevious }} · 근거
                      {{ p.factIds.join(", ") || "생활 맥락·해석" }}</small
                    >
                  </div>
                </div>
                <div
                  v-for="f in editorialRecord.editorial.facts"
                  :key="f.id"
                  class="finding"
                >
                  <strong>{{ f.id }}</strong>
                  <div>
                    {{ f.claim
                    }}<small>{{ f.quote }} · {{ f.limitation }}</small
                    ><a :href="f.sourceUrl" target="_blank" rel="noreferrer"
                      >원문</a
                    >
                  </div>
                </div>
              </details>
              <section v-if="review" class="review-panel">
                <div class="section-heading">
                  <h2>현재 v{{ current.version_no }} 사실 검토 기록</h2>
                  <span
                    :class="[
                      'evidence-pill',
                      review.needsChanges ? 'unknown' : 'verified',
                    ]"
                    >{{
                      review.needsChanges
                        ? "수정·재검증 필요"
                        : "AI 검토 완료 · 사람 확인 필요"
                    }}</span
                  >
                </div>
                <p>{{ review.summary }}</p>
                <div v-for="(f, i) in review.findings" :key="i" class="finding">
                  <strong>{{ findingLabels[f.status] || "검토 필요" }}</strong>
                  <div>
                    {{ f.claim }}<small>{{ f.note }}</small>
                  </div>
                </div>
              </section></template
            >
          </template>
          <template v-if="step === 'images'"
            ><div class="action-panel">
              <div>
                <h2>이야기를 돕는 이미지</h2>
                <p>
                  프롬프트를 복사해 ChatGPT에서 생성한 뒤 업로드하세요. 자동
                  이미지 API는 호출하지 않습니다.
                </p>
              </div>
              <button
                class="button primary"
                :disabled="busy || dirty"
                @click="run('images')"
              >
                {{ doc.images.length ? "이미지 다시 기획" : "이미지 기획" }}
              </button>
            </div>
            <div v-if="doc.images.length" class="section-heading">
              <h2>이미지 카드 {{ doc.images.length }}</h2>
              <button
                class="text-button"
                @click="copy(doc.images.map((i: any) => i.prompt).join('\n\n'))"
              >
                전체 프롬프트 복사
              </button>
            </div>
            <div class="image-grid">
              <article
                v-for="card in doc.images"
                :key="card.id"
                class="image-card"
              >
                <div class="image-preview">
                  <img
                    v-if="assetFor(card.id)"
                    :src="'/api/assets/' + assetFor(card.id).id"
                    :alt="card.description"
                  /><span v-else>{{
                    card.kind === "chart"
                      ? "검증 데이터로 로컬 제작"
                      : "수동 생성 후 업로드"
                  }}</span>
                </div>
                <div class="image-card-content">
                  <span class="eyebrow"
                    >{{ card.placement }}번째 문단 뒤 · {{ card.kind }}</span
                  >
                  <h3>{{ card.role }}</h3>
                  <p>{{ card.description }}</p>
                  <details>
                    <summary>생성 프롬프트</summary>
                    <p class="prompt-text">{{ card.prompt }}</p>
                  </details>
                  <div class="button-group">
                    <button class="button" @click="copy(card.prompt)">
                      프롬프트 복사</button
                    ><label class="button upload-button"
                      >{{ assetFor(card.id) ? "이미지 교체" : "이미지 업로드"
                      }}<input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        :disabled="busy"
                        @change="upload(card.id, $event)"
                    /></label>
                  </div>
                  <p class="small muted">{{ card.caption }}</p>
                  <p v-if="assetFor(card.id)" class="small">
                    {{ assetFor(card.id).width }}×{{
                      assetFor(card.id).height
                    }}
                    · {{ Math.round(assetFor(card.id).bytes / 1024) }}KB · 원본
                    보존
                  </p>
                </div>
              </article>
            </div>
            <section class="approval-panel">
              <span class="section-kicker">마지막 결정은 사람에게</span>
              <h2>직접 읽고, 확인한 뒤 발행합니다</h2>
              <p>
                가격·효능·시점과 이미지 표현을 확인하세요. 제휴 링크를 넣었다면
                경제적 이해관계 표시도 직접 점검하세요.
              </p>
              <p v-if="!review || review.needsChanges" class="approval-warning">
                현재 버전의 사실 검증이 완료되지 않았거나 수정할 항목이
                있습니다. 원고 작업에서 먼저 확인하세요.
              </p>
              <label class="check-label"
                ><input v-model="humanConfirmed" type="checkbox" />현재 원고와
                출처, 이미지의 표현을 직접 확인했습니다.</label
              >
              <div class="button-group">
                <button
                  class="button primary"
                  :disabled="
                    busy ||
                    dirty ||
                    !humanConfirmed ||
                    !review ||
                    review.needsChanges
                  "
                  @click="approve"
                >
                  현재 버전 최종 승인</button
                ><a
                  v-if="doc.approvedVersionId === current?.id"
                  :href="'/api/workspaces/' + workspace.id + '/export'"
                  class="button"
                  download
                  >수동 발행용 원고 내려받기</a
                ><button
                  class="button"
                  @click="
                    step = 'draft';
                    preview = true;
                  "
                >
                  원고 미리보기
                </button>
              </div>
              <p class="small muted">
                네이버 자동 게시·서버 배포는 하지 않습니다. 업로드 또는 원고
                변경 후에는 다시 승인해야 합니다.
              </p>
            </section></template
          >
        </template>
        <EvidenceChart
          v-if="step === 'images' && doc?.images.length && !busy"
          :workspace="workspace"
          @saved="
            reloadWorkspace();
            notice =
              '로컬 그래프를 저장했습니다. 데이터 대응을 최종 확인하세요.';
          "
          @error="error = $event"
        />
        <footer class="workspace-footer">
          <span>STORYO · 질문에서 시작해, 당신의 판단으로 완성합니다.</span>
          <details>
            <summary>AI 실행 설정</summary>
            <div class="settings">
              <label
                >모델<select v-model="model" :disabled="busy">
                  <option>gpt-6.1-sol</option>
                  <option>gpt-6-sol</option>
                  <option>gpt-6-luna</option>
                </select></label
              ><label
                >추론 강도<select v-model="effort" :disabled="busy">
                  <option value="low">low</option>
                  <option value="medium">medium</option>
                  <option value="high">high</option>
                </select></label
              >
              <p>구독 사용량을 소비합니다. 유료 API로 전환하지 않습니다.</p>
              <small>{{ diagnostics?.engine?.version || "진단 중" }}</small>
            </div>
          </details>
        </footer>
      </div>
    </main>
  </div>
</template>
