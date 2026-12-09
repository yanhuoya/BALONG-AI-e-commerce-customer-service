<script setup lang="ts">
import { computed, ref } from 'vue'
import { decodeSetupFaqKeywords } from '../setupFaqSketch'
import { distinctQuestionVariants } from '@/shared/knowledge/questionVariants'
import { ceilingExpertiseQuestionVariants } from '../../../shared/contracts/expertise'

const props = defineProps<{
  question: string
  heading?: string
  hint?: string
  editable?: boolean
}>()
const keywordWordingText = defineModel<string>('keywords')
const variants = defineModel<string[]>('variants')
const input = ref('')
const expanded = ref(false)
const keywords = computed(
  () => variants.value ?? decodeSetupFaqKeywords(keywordWordingText.value ?? ''),
)
const candidate = computed(() => input.value.trim())
const atLimit = computed(() => keywords.value.length >= ceilingExpertiseQuestionVariants)
const canAdd = computed(
  () =>
    candidate.value.length > 0 &&
    !atLimit.value &&
    (variants.value
      ? distinctQuestionVariants([candidate.value], [props.question, ...keywords.value], 1).length >
        0
      : !keywords.value.includes(candidate.value)),
)

function addKeyword(event?: KeyboardEvent) {
  if (event?.isComposing || event?.keyCode === 229) return
  event?.preventDefault()
  if (!canAdd.value) return
  refreshKeywords([...keywords.value, candidate.value])
  input.value = ''
}

function refreshKeywords(updated: string[]) {
  if (variants.value) variants.value = updated
  else keywordWordingText.value = updated.join('\n')
}

function removeKeyword(index: number) {
  refreshKeywords(keywords.value.filter((_, i) => i !== index))
}
</script>

<template>
  <div :class="heading ? 'shippingHeading' : 'faqFields'">
    <template v-if="heading">
      <header>
        <h2>{{ heading }}</h2>
        <button
          v-if="editable"
          type="button"
          class="faqToggle"
          :aria-expanded="expanded"
          @click="expanded = !expanded"
        >
          相似问法（{{ keywords.length }}）<span aria-hidden="true">{{
            expanded ? '▴' : '▾'
          }}</span>
        </button>
      </header>
      <p v-if="hint">{{ hint }}</p>
    </template>
    <span v-else class="faqFieldsLabel">相似问法</span>
    <div v-if="!heading || (editable && expanded)" class="faqEditor">
      <ul v-if="keywords.length" class="faqKeywords">
        <li v-for="(keyword, index) in keywords" :key="index" class="faqKeyword">
          <span>{{ keyword }}</span>
          <button
            type="button"
            class="faqKeywordRemove"
            :aria-label="'移除问法：' + keyword"
            @click="removeKeyword(index)"
          >
            <span aria-hidden="true">×</span>
          </button>
        </li>
      </ul>
      <div class="faqKeywordInput">
        <el-input
          v-model="input"
          maxlength="200"
          :disabled="atLimit"
          :placeholder="atLimit ? '相似问法最多 100 条' : '输入一种问法，按回车添加'"
          :aria-label="question + '的相似问法'"
          @keydown.enter="addKeyword"
        />
        <el-button :disabled="!canAdd" aria-label="添加相似问法" @click="addKeyword()"
          >添加</el-button
        >
      </div>
    </div>
  </div>
</template>

<style scoped>
.faqFields {
  display: grid;
  gap: 8px;
  min-width: 0;
  margin-top: 10px;
}
.shippingHeading {
  margin-bottom: 12px;
}
.shippingHeading header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
}
.shippingHeading header h2 {
  margin: 0;
  font-family: inherit;
  font-size: 18px;
  font-weight: 650;
  line-height: 1.45;
}
.shippingHeading p {
  margin: 4px 0 0;
  font-size: 13px;
  color: #66768b;
}
.faqToggle {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  border: 0;
  border-radius: 5px;
  background: #f1f5fc;
  color: #425e88;
  padding: 4px 8px;
  cursor: pointer;
  font-size: 12px;
}
.faqToggle:hover {
  background: #e5edfb;
}
.faqEditor {
  display: grid;
  gap: 8px;
  min-width: 0;
}
.shippingHeading .faqEditor {
  margin-top: 10px;
}
.faqFieldsLabel {
  font-size: 14px;
}
.faqKeywords {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.faqKeyword {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  padding: 2px 4px 2px 10px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 6px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-primary);
  font-size: 13px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.faqKeywordRemove {
  flex: 0 0 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--el-text-color-regular);
  font: inherit;
  font-size: 17px;
  line-height: 1;
  cursor: pointer;
}
.faqKeywordRemove:hover,
.faqKeywordRemove:focus-visible {
  background: var(--el-fill-color-dark);
  color: var(--el-text-color-primary);
}
.faqKeywordInput {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
}
</style>
