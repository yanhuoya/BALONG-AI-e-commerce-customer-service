<script setup lang="ts">
import { computed, ref } from 'vue'
import type { z } from 'zod'
import { SetupAnswerImages } from '@/modules/knowledge'
import ProductSelect from '../../../shared/ui/MerchandiseSelect.vue'
import type { MerchandiseChoice } from '../../../shared/ui/merchandiseChoice'
import type { turnChangeSchema } from '@/shared/contracts/qcTurns'

type PersistAnswer = Extract<z.infer<typeof turnChangeSchema>['operation'], { kind: 'save' }>
const props = defineProps<{
  question: string
  answer: string
  workspaceId: string
  options: MerchandiseChoice[]
  saving: boolean
  error: string
}>()
const emit = defineEmits<{ close: []; save: [operation: PersistAnswer] }>()
const question = ref(props.question),
  answer = ref(props.answer),
  category = ref(''),
  keywords = ref<string[]>([]),
  keyword = ref(''),
  images = ref<string[]>([]),
  matchEnabled = ref(true),
  matchChanged = ref(false),
  scope = ref<'store' | 'products'>('store'),
  selectedProducts = ref<string[]>([])
const questionInput = ref<HTMLInputElement>()
const keywordInput = ref<HTMLInputElement>()
const tidy = (value: string) => value.trim().normalize('NFKC').toLocaleLowerCase()
const additionalQuestions = computed(() =>
  keywords.value.filter((value) => tidy(value) !== tidy(question.value)),
)
const canSave = computed(
  () =>
    !props.saving &&
    Boolean(question.value.trim() && answer.value.trim()) &&
    question.value.trim().length <= 1000 &&
    answer.value.length <= 8000 &&
    (scope.value === 'store' || selectedProducts.value.length > 0),
)

function addQuestion() {
  const text = keyword.value.trim()
  if (
    text &&
    keywords.value.length < 100 &&
    ![question.value, ...keywords.value].some((value) => tidy(value) === tidy(text))
  )
    keywords.value = [...keywords.value, text]
  keyword.value = ''
}
function onQuestionEnter(event: KeyboardEvent) {
  if (event.isComposing) return
  event.preventDefault()
  addQuestion()
}
function addAndFocusQuestion() {
  addQuestion()
  keywordInput.value?.focus()
}

function save() {
  if (!canSave.value) return
  addQuestion()
  const products = scope.value === 'products' ? selectedProducts.value : []
  emit('save', {
    kind: 'save',
    question: question.value.trim(),
    answer: answer.value.trim(),
    scope: scope.value,
    bindings: products
      .filter((value) => value.startsWith('binding:'))
      .map((value) => value.slice(8)),
    catalogProductIds: products
      .filter((value) => value.startsWith('catalog:'))
      .map((value) => value.slice(8)),
    ...(category.value.trim() ? { category: category.value.trim() } : {}),
    ...(additionalQuestions.value.length ? { keywords: additionalQuestions.value } : {}),
    ...(images.value.length ? { answerImageIds: images.value } : {}),
    ...(matchChanged.value ? { matchEnabled: matchEnabled.value } : {}),
  })
}
</script>

<template>
  <el-dialog
    :model-value="true"
    title="存进知识库"
    class="qcSaveAnswerDialog"
    width="640px"
    align-center
    append-to-body
    :close-on-click-modal="false"
    :close-on-press-escape="!saving"
    :show-close="!saving"
    @opened="questionInput?.focus()"
    @update:model-value="$event || emit('close')"
  >
    <form class="qcAnswerForm" @submit.prevent="save">
      <fieldset class="qcAnswerScope" :disabled="saving">
        <legend>适用范围</legend>
        <div class="qcScopeOptions">
          <label :class="{ chosen: scope === 'store' }">
            <input v-model="scope" type="radio" value="store" name="qc-answer-scope" />
            店铺通用
          </label>
          <label :class="{ chosen: scope === 'products' }">
            <input v-model="scope" type="radio" value="products" name="qc-answer-scope" />
            指定商品
          </label>
        </div>
        <ProductSelect
          v-if="scope === 'products'"
          v-model="selectedProducts"
          :options="options"
          :disabled="saving"
          label="选择适用商品"
          multiple
        />
      </fieldset>
      <div class="qcAnswerFields">
        <label>
          买家问题
          <input ref="questionInput" v-model="question" :disabled="saving" maxlength="1000" />
        </label>
        <label>
          问题类型
          <input
            v-model="category"
            :disabled="saving"
            maxlength="200"
            placeholder="例如发货与运费"
          />
        </label>
      </div>
      <section class="qcAnswerQuestions" aria-label="相似问题">
        <label for="qc-similar-question">相似问题</label>
        <ul v-if="additionalQuestions.length" class="qcAnswerChips">
          <li v-for="text in additionalQuestions" :key="text">
            <span>{{ text }}</span>
            <button
              type="button"
              :disabled="saving"
              :aria-label="'移除相似问题：' + text"
              @click="keywords = keywords.filter((value) => value !== text)"
            >
              ×
            </button>
          </li>
        </ul>
        <div class="qcQuestionInput">
          <input
            id="qc-similar-question"
            ref="keywordInput"
            v-model="keyword"
            :disabled="saving || keywords.length >= 100"
            maxlength="200"
            placeholder="输入另一种问法"
            @keydown.enter="onQuestionEnter"
          />
          <el-button
            :disabled="saving || !keyword.trim() || keywords.length >= 100"
            @click="addAndFocusQuestion"
            >添加</el-button
          >
        </div>
      </section>
      <label class="qcAnswerEditor">
        回答
        <textarea v-model="answer" :disabled="saving" rows="4" maxlength="8000" />
      </label>
      <fieldset class="qcAnswerMedia" :disabled="saving">
        <SetupAnswerImages v-model="images" :workspace-id="workspaceId" />
      </fieldset>
      <label class="qcAnswerMatch">
        <input
          v-model="matchEnabled"
          type="checkbox"
          :disabled="saving"
          @change="matchChanged = true"
        />
        参与匹配
      </label>
      <p v-if="error" class="qcAnswerError" role="alert">{{ error }}</p>
    </form>
    <template #footer>
      <div class="qcAnswerFooter">
        <span>保存为待审核草稿</span>
        <el-button :disabled="saving" @click="emit('close')">取消</el-button>
        <el-button type="primary" :disabled="!canSave" :loading="saving" @click="save">
          保存草稿
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<style>
.qcSaveAnswerDialog.el-dialog {
  --qcAnswerInset: clamp(14px, 3vw, 24px);
  width: min(640px, calc(100% - 24px));
  max-height: calc(100dvh - 28px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 0;
  border-radius: 16px;
}
.qcSaveAnswerDialog > .el-dialog__header {
  flex-shrink: 0;
  padding: 16px var(--qcAnswerInset);
  border-bottom: 1px solid #e1e7ef;
}
.qcSaveAnswerDialog > .el-dialog__header .el-dialog__title {
  font-weight: 700;
}
.qcSaveAnswerDialog > .el-dialog__body {
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 18px var(--qcAnswerInset);
}
.qcSaveAnswerDialog > .el-dialog__footer {
  flex-shrink: 0;
  padding: 12px var(--qcAnswerInset);
  background: #f7f9fc;
  border-top: 1px solid #e1e7ef;
}
</style>

<style scoped>
.qcAnswerForm,
.qcAnswerScope,
.qcAnswerFields,
.qcAnswerQuestions {
  display: grid;
  gap: 10px;
  min-width: 0;
}
.qcAnswerForm {
  gap: 16px;
  color: #24344b;
  font-size: 14px;
}
.qcAnswerScope,
.qcAnswerMedia {
  border: 0;
  margin: 0;
  padding: 0;
  min-width: 0;
}
.qcAnswerScope legend,
.qcAnswerFields label,
.qcAnswerQuestions > label,
.qcAnswerEditor {
  font-weight: 600;
}
.qcAnswerScope legend {
  padding: 0 0 8px;
}
.qcScopeOptions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.qcScopeOptions label {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
  border: 1px solid #d5deed;
  border-radius: 8px;
}
.qcScopeOptions .chosen {
  color: #244fbf;
  border-color: #6889e9;
  background: #edf2ff;
}
.qcAnswerFields {
  grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
}
.qcAnswerFields label,
.qcAnswerEditor {
  display: grid;
  gap: 6px;
}
.qcAnswerForm input:not([type]),
.qcAnswerForm textarea {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: 9px 11px;
  border: 1px solid #cdd8e8;
  border-radius: 8px;
  background: #fff;
  color: #202c38;
  font: inherit;
  font-weight: 400;
}
.qcAnswerForm input:focus-visible,
.qcAnswerForm textarea:focus-visible {
  outline: 2px solid #4c72e3;
  outline-offset: 1px;
}
.qcAnswerForm textarea {
  line-height: 1.6;
  min-height: 108px;
  resize: vertical;
}
.qcQuestionInput {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
  align-items: center;
}
.qcAnswerChips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  list-style: none;
  margin: 0;
  padding: 0;
}
.qcAnswerChips li {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
  padding: 4px 8px;
  overflow-wrap: anywhere;
  border-radius: 7px;
  background: #edf2fa;
}
.qcAnswerChips button {
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.qcAnswerMedia :deep(.answerImages) {
  margin: 0;
}
.qcAnswerMatch {
  display: flex;
  align-items: center;
  gap: 6px;
}
.qcAnswerMatch input,
.qcScopeOptions input {
  accent-color: #315cdb;
}
.qcAnswerError {
  margin: 0;
  color: #a42d2d;
}
.qcAnswerFooter {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  gap: 8px;
}
.qcAnswerFooter span:first-child {
  margin-right: auto;
  color: #5a687d;
  font-size: 13px;
}
.qcAnswerFooter .el-button {
  margin: 0;
}
@media (max-width: 515px) {
  .qcAnswerFields {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
