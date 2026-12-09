<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElButton } from 'element-plus'
import KnowledgeVisualEvidence from './ExpertiseVisualProof.vue'
import KnowledgeQuestionList from './ExpertiseQuestionRoster.vue'
import { ceilingExpertiseQuestionVariants } from '../../../shared/contracts/expertise'
import type { KnowledgeDraftInput, MerchandiseTie } from '../../../shared/contracts/expertise'
import { distinctQuestionVariants } from '@/shared/knowledge/questionVariants'
const props = defineProps<{
  draft: KnowledgeDraftInput
  bindings: MerchandiseTie[]
  stores: { id: string; storeName: string }[]
  hasCanonical: boolean
  productEditor?: boolean
  fixedScope?: boolean
  selectApplicableShops?: boolean
  requireReview?: boolean
  questionVariantsRequireReview: boolean
  questionSuggestions: string[]
  suggestingQuestions: boolean
  questionSuggestionError: string
  answerSuggestion: string
  suggestingAnswer: boolean
  answerSuggestionError: string
  canReview: boolean
  scopeValue?: string
  loadAsset?: (id: string) => Promise<string>
}>()
const emit = defineEmits<{
  patch: [patch: Partial<KnowledgeDraftInput>]
  scope: [value: string]
  template: [storeId: string, applied: boolean]
  save: []
  review: []
  discard: []
  'generate-questions': []
  'generate-answer': []
  'use-answer': []
}>()
const value = (event: Event) => (event.target as HTMLInputElement).value
const selectedSuggestions = ref<string[]>([])
watch(
  () => props.questionSuggestions,
  () => (selectedSuggestions.value = []),
)
const keywords = computed(() => props.draft.keywords ?? [])
const questionCapacity = computed(() => ceilingExpertiseQuestionVariants - keywords.value.length)
const newSuggestions = computed(() =>
  distinctQuestionVariants(
    props.questionSuggestions,
    [props.draft.question, ...keywords.value],
    props.questionSuggestions.length,
  ),
)
const selectedNewSuggestions = computed(() =>
  newSuggestions.value.filter((candidate) => selectedSuggestions.value.includes(candidate)),
)
const canAddSuggestions = computed(
  () =>
    selectedNewSuggestions.value.length > 0 &&
    selectedNewSuggestions.value.length <= questionCapacity.value,
)
function addSuggestions() {
  if (!canAddSuggestions.value) return
  emit('patch', { keywords: [...keywords.value, ...selectedNewSuggestions.value] })
  selectedSuggestions.value = []
}
const needsReview = computed(() => props.requireReview || props.questionVariantsRequireReview)
const templateStores = computed(() => {
  const ids = props.draft.scope.kind === 'template' ? props.draft.scope.storeIds : []
  return [
    ...props.stores,
    ...ids
      .filter((id) => !props.stores.some((s) => s.id === id))
      .map((id) => ({ id, storeName: '已移除店铺 ' + id })),
  ]
})
const minDate = computed(() => new Date().toISOString().slice(0, 16))
</script>
<template>
  <form class="knowledgeEditor" @submit.prevent="emit('save')">
    <section class="knowledgeQuestionVariants">
      <KnowledgeQuestionList
        :question="draft.question"
        :variants="keywords"
        @change="(question, keywords) => emit('patch', { question, keywords })"
      />
      <div class="knowledgeQuestionActions">
        <ElButton
          data-testid="generate-question-variants"
          :disabled="!draft.question.trim() || !draft.answer.trim() || questionCapacity <= 0"
          :loading="suggestingQuestions"
          @click="emit('generate-questions')"
        >
          AI 生成相似问法
        </ElButton>
        <span class="knowledgeMuted">使用当前模型额度</span>
      </div>
      <p v-if="questionSuggestionError" role="status" class="knowledgeMuted">
        {{ questionSuggestionError }}
      </p>
      <fieldset v-if="newSuggestions.length" class="knowledgeQuestionCandidates">
        <legend>勾选要加入草稿的问法</legend>
        <label v-for="candidate in newSuggestions" :key="candidate">
          <input v-model="selectedSuggestions" type="checkbox" :value="candidate" />
          <span>{{ candidate }}</span>
        </label>
        <p
          v-if="selectedNewSuggestions.length > questionCapacity"
          role="status"
          class="knowledgeMuted"
        >
          最多还能添加 {{ questionCapacity }} 条
        </p>
        <ElButton
          :disabled="!canAddSuggestions"
          data-testid="add-question-variants"
          @click="addSuggestions"
        >
          加入草稿
        </ElButton>
      </fieldset>
    </section>
    <div class="knowledgeAnswer">
      <div class="knowledgeAnswerHeading">
        <label for="knowledge-draft-answer">标准答案</label>
        <ElButton
          data-testid="generate-draft-answer"
          :loading="suggestingAnswer"
          :disabled="!draft.question.trim()"
          title="使用当前模型额度"
          @click="emit('generate-answer')"
        >
          {{ draft.answer.trim() ? 'AI 润色回复' : 'AI 生成回复' }}
        </ElButton>
      </div>
      <textarea
        id="knowledge-draft-answer"
        data-testid="draft-answer"
        :value="draft.answer"
        @input="emit('patch', { answer: value($event) })"
        rows="7"
        maxlength="30000"
      />
      <p v-if="answerSuggestionError" role="status" class="knowledgeMuted">
        {{ answerSuggestionError }}
      </p>
      <section v-if="answerSuggestion" class="knowledgeAnswerPreview" aria-label="AI 建议回复">
        <strong>AI 建议回复</strong>
        <p data-testid="draft-answer-suggestion" aria-live="polite">{{ answerSuggestion }}</p>
        <ElButton data-testid="use-draft-answer" @click="emit('use-answer')"> 使用此回复 </ElButton>
      </section>
    </div>
    <label v-if="!productEditor && !fixedScope"
      >生效范围<select :value="scopeValue" @change="emit('scope', value($event))">
        <option v-if="hasCanonical" value="canonical">共享商品（影响所有关联店铺）</option>
        <option v-for="binding in bindings" :key="binding.id" :value="'binding:' + binding.id">
          本店 {{ binding.skuId ? 'SKU ' + binding.skuId : '商品覆盖' }}
        </option>
        <option value="store">本店通用问答</option>
        <option v-if="!requireReview" value="template">公共模板（选择应用店铺）</option>
      </select></label
    >
    <fieldset v-if="draft.scope.kind === 'template' && (!fixedScope || selectApplicableShops)">
      <legend>适用店铺</legend>
      <label v-for="shop in templateStores" :key="shop.id"
        ><input
          type="checkbox"
          :checked="draft.scope.storeIds.includes(shop.id)"
          :disabled="
            !!selectApplicableShops &&
            draft.scope.storeIds.length === 1 &&
            draft.scope.storeIds.includes(shop.id)
          "
          @change="emit('template', shop.id, ($event.target as HTMLInputElement).checked)"
        />{{ shop.storeName }}</label
      >
    </fieldset>
    <label v-if="!productEditor && !fixedScope"
      >资料类型<select
        :value="draft.field"
        @change="emit('patch', { field: value($event) as KnowledgeDraftInput['field'] })"
      >
        <option value="fact">静态事实</option>
        <option :disabled="['canonical', 'template'].includes(draft.scope.kind)" value="price">
          价格
        </option>
        <option :disabled="['canonical', 'template'].includes(draft.scope.kind)" value="stock">
          库存
        </option>
        <option :disabled="['canonical', 'template'].includes(draft.scope.kind)" value="activity">
          活动
        </option>
      </select></label
    ><label v-if="draft.field !== 'fact'"
      >有效至（留空使用配置TTL）<input
        type="datetime-local"
        :min="minDate"
        :value="
          draft.expiresAt
            ? new Date(draft.expiresAt - new Date().getTimezoneOffset() * 60000)
                .toISOString()
                .slice(0, 16)
            : ''
        "
        @change="
          emit('patch', { expiresAt: value($event) ? new Date(value($event)).getTime() : null })
        "
    /></label>
    <p class="knowledgeMuted">{{ draft.sourceRefs?.length || 0 }} 条来源；手写修改须审核后生效。</p>
    <KnowledgeVisualEvidence
      v-if="draft.modelEvidence && loadAsset"
      :evidence="draft.modelEvidence"
      :load="loadAsset"
    />
    <div class="knowledgeEditorActions">
      <ElButton data-testid="save-draft" native-type="submit">
        {{ draft.scope.kind === 'store' && !needsReview ? '保存并生效' : '保存草稿' }}
      </ElButton>
      <button
        v-if="canReview && (draft.scope.kind !== 'store' || needsReview)"
        data-testid="review-draft"
        type="button"
        class="primary"
        @click="emit('review')"
      >
        审核并发布…
      </button>
      <slot name="entry-actions" />
      <button v-if="!productEditor" type="button" @click="emit('discard')">放弃未保存编辑</button>
    </div>
  </form>
</template>

<style scoped>
.knowledgeAnswer {
  display: grid;
  gap: 6px;
  margin: 8px 0 13px;
  min-width: 0;
}
.knowledgeAnswerHeading {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
}
.knowledgeAnswer .knowledgeAnswerHeading label,
.knowledgeAnswer p {
  margin: 0;
}
.knowledgeAnswerPreview {
  display: grid;
  justify-items: start;
  gap: 8px;
  min-width: 0;
  padding: 10px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 6px;
  background: var(--el-fill-color-light);
}
.knowledgeAnswerPreview p {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.knowledgeQuestionVariants {
  display: grid;
  gap: 8px;
  min-width: 0;
}
.knowledgeQuestionVariants p {
  margin: 0;
}
.knowledgeQuestionActions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.knowledgeQuestionCandidates {
  display: grid;
  justify-items: start;
  gap: 8px;
  min-width: 0;
}
.knowledgeQuestionCandidates label {
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  gap: 8px;
  margin: 0;
  overflow-wrap: anywhere;
}
.knowledgeQuestionCandidates input {
  width: auto;
  margin-top: 3px;
}
</style>
