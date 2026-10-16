<script setup lang="ts">
const props = defineProps<{ workspace: any }>();
const emit = defineEmits(["saved", "error"]);
const open = ref(false),
  saving = ref(false),
  cardId = ref(""),
  claimId = ref(""),
  chartTitle = ref(""),
  unit = ref(""),
  condition = ref("");
const points = ref([
  { label: "", value: "" },
  { label: "", value: "" },
]);
const claims = computed(
  () =>
    props.workspace.document.research?.claims.filter(
      (c: any) => c.status === "supported",
    ) || [],
);
async function create() {
  saving.value = true;
  try {
    await $fetch("/api/workspaces/" + props.workspace.id + "/chart", {
      method: "POST",
      headers: { "x-storyo-request": "1" },
      body: {
        cardId: cardId.value,
        claimId: claimId.value,
        title: chartTitle.value,
        unit: unit.value,
        condition: condition.value,
        points: points.value.map((p) => ({
          label: p.label,
          value: Number(p.value),
        })),
      },
    });
    emit("saved");
  } catch (e: any) {
    emit("error", e?.data?.data?.message || "수치와 원문 근거를 확인하세요.");
  } finally {
    saving.value = false;
  }
}
</script>
<template>
  <section class="chart-builder">
    <button class="text-button" @click="open = !open">
      {{ open ? "−" : "＋" }} 확인한 수치로 로컬 그래프 만들기
    </button>
    <form v-if="open" @submit.prevent="create">
      <p>
        선택한 주장과 실제 원문 발췌에 존재하는 수치·단위·조건만 사용할 수
        있습니다. 이름과 값의 대응은 직접 확인하세요.
      </p>
      <div class="chart-fields">
        <label
          >배치할 이미지 카드<select v-model="cardId" required>
            <option value="">선택</option>
            <option
              v-for="i in workspace.document.images"
              :key="i.id"
              :value="i.id"
            >
              {{ i.role }}
            </option>
          </select></label
        ><label
          >확인한 근거<select v-model="claimId" required>
            <option value="">선택</option>
            <option v-for="c in claims" :key="c.id" :value="c.id">
              {{ c.text }}
            </option>
          </select></label
        ><label
          >그래프 제목<input
            v-model="chartTitle"
            required
            maxlength="70" /></label
        ><label
          >동일 비교 조건 · 원문 문구<input
            v-model="condition"
            required
            maxlength="100"
            placeholder="예: 원문에 있는 세탁량 조건" /></label
        ><label
          >단위 · 원문에 있는 단위<input
            v-model="unit"
            required
            maxlength="16"
            placeholder="예: 원"
        /></label>
      </div>
      <div v-for="(p, i) in points" :key="i" class="chart-point">
        <label
          >{{ i + 1 }} 이름<input
            v-model="p.label"
            required
            maxlength="40" /></label
        ><label
          >수치<input
            v-model="p.value"
            required
            type="number"
            min="0.00001"
            max="1000000000"
            step="any"
        /></label>
      </div>
      <div class="button-group">
        <button
          type="button"
          class="button"
          :disabled="points.length >= 6"
          @click="points.push({ label: '', value: '' })"
        >
          항목 추가</button
        ><button type="submit" class="button primary" :disabled="saving">
          {{ saving ? "제작 중" : "근거 검사 후 그래프 저장" }}
        </button>
      </div>
    </form>
  </section>
</template>
<style scoped>
.chart-builder {
  margin: 25px 0;
  padding: 22px;
  border: 1px solid #dce4d0;
  border-radius: 6px;
  background: #f0f4e9;
}
.chart-builder p {
  font-size: 12px;
  color: #829573;
  margin: 15px 0;
}
.chart-fields {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 15px;
}
.chart-fields label,
.chart-point label {
  font-size: 11px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.chart-fields select {
  width: 100%;
  min-width: 0;
}
.chart-point {
  display: flex;
  gap: 15px;
  margin: 15px 0;
}
.chart-point label {
  flex: 1;
  min-width: 0;
}
@media (max-width: 600px) {
  .chart-fields {
    grid-template-columns: 1fr;
  }
  .chart-point {
    flex-direction: column;
  }
}
</style>
