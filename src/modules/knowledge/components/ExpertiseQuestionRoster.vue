<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { ElButton } from 'element-plus'
import {
  maxKnowledgeQuestionVariantLength,
  ceilingExpertiseQuestionVariants,
} from '../../../shared/contracts/expertise'
import {
  distinctQuestionVariants,
  questionVariantTokenKey,
} from '@/shared/knowledge/questionVariants'

const props = defineProps<{ question: string; variants: string[] }>()
const emit = defineEmits<{ change: [question: string, variants: string[]] }>()

const items = computed(() => [props.question, ...props.variants].filter(Boolean))
const list = ref<HTMLOListElement>()
const edit = ref<{ index: number; text: string }>()
const input = ref('')
const error = ref('')
const source = ref<number>()
const target = ref<number>()
const atLimit = computed(() => items.value.length > ceilingExpertiseQuestionVariants)
const canAdd = computed(() =>
  items.value.length
    ? !atLimit.value && distinctQuestionVariants([input.value], items.value, 1).length > 0
    : Boolean(input.value.trim()),
)

function change(items: string[]) {
  const [question = '', ...variants] = items
  error.value = ''
  emit('change', question, variants)
}

function add(event?: KeyboardEvent) {
  if (event?.isComposing || event?.keyCode === 229) return
  event?.preventDefault()
  if (!canAdd.value) return
  change([...items.value, input.value.trim()])
  input.value = ''
}

async function startEdit(index: number) {
  edit.value = { index, text: items.value[index] }
  error.value = ''
  await nextTick()
  list.value?.querySelector<HTMLInputElement>('.questionEdit')?.focus()
}

function finishEdit(event?: KeyboardEvent) {
  if (event?.isComposing || event?.keyCode === 229) return
  event?.preventDefault()
  if (!edit.value) return
  const { index, text } = edit.value
  const updated = text.trim()
  if (updated === items.value[index]) {
    edit.value = undefined
    error.value = ''
    return
  }
  const key = questionVariantTokenKey(updated)
  if (!key || items.value.some((item, i) => i !== index && questionVariantTokenKey(item) === key)) {
    error.value = '请输入一条不同的问法。'
    return
  }
  edit.value = undefined
  change(items.value.map((item, i) => (i === index ? updated : item)))
}

function cancelEdit() {
  edit.value = undefined
  error.value = ''
}

function remove(index: number) {
  cancelEdit()
  change(items.value.filter((_, i) => i !== index))
}

function move(from: number, to: number) {
  if (from === to || to < 0 || to >= items.value.length) return false
  const next = [...items.value]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  if (
    next[0] !== items.value[0] &&
    (items.value[0].length > maxKnowledgeQuestionVariantLength || /[\r\n]/u.test(items.value[0]))
  ) {
    error.value = '首条超过 200 字或包含换行，请编辑后再调整顺序。'
    return false
  }
  change(next)
  return true
}

async function moveWithKeyboard(index: number, offset: number) {
  if (!move(index, index + offset)) return
  await nextTick()
  list.value?.querySelectorAll<HTMLButtonElement>('.questionGrip')[index + offset]?.focus()
}

function beginDrag(event: DragEvent, index: number) {
  if (!event.dataTransfer) return
  source.value = index
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain', String(index))
}

function dragOver(event: DragEvent, index: number) {
  if (source.value === undefined) return
  if (source.value === index) {
    target.value = undefined
    return
  }
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  target.value = index
}

function dragLeave(event: DragEvent) {
  if (
    event.currentTarget instanceof HTMLElement &&
    event.relatedTarget instanceof Node &&
    event.currentTarget.contains(event.relatedTarget)
  )
    return
  target.value = undefined
}

function endDrag() {
  source.value = undefined
  target.value = undefined
}

function drop(event: DragEvent, index: number) {
  if (source.value === undefined) return
  event.preventDefault()
  move(source.value, index)
  endDrag()
}
</script>

<template>
  <div class="questionList">
    <span>问法</span>
    <ol v-if="items.length" ref="list" aria-label="问法">
      <li
        v-for="(item, index) in items"
        :key="index"
        :data-drop="
          target === index && source !== undefined ? (source < index ? 'after' : 'before') : null
        "
        @dragover="dragOver($event, index)"
        @dragleave="dragLeave"
        @drop="drop($event, index)"
      >
        <button
          v-if="items.length > 1"
          type="button"
          class="questionGrip"
          :draggable="!edit"
          :disabled="!!edit"
          :aria-label="'调整顺序：' + item"
          title="拖动或用上下方向键排序"
          @dragstart="beginDrag($event, index)"
          @dragend="endDrag"
          @keydown.up.prevent="moveWithKeyboard(index, -1)"
          @keydown.down.prevent="moveWithKeyboard(index, 1)"
        >
          <span aria-hidden="true">⠿</span>
        </button>
        <input
          v-if="edit?.index === index"
          v-model="edit.text"
          class="questionEdit"
          aria-label="编辑问法"
          :maxlength="index === 0 ? 4000 : maxKnowledgeQuestionVariantLength"
          @keydown.enter="finishEdit"
          @keydown.esc.stop.prevent="cancelEdit"
          @blur="finishEdit()"
        />
        <button
          v-else
          type="button"
          class="questionText"
          :disabled="!!edit"
          title="点击编辑问法"
          @click="startEdit(index)"
        >
          {{ item }}
        </button>
        <small v-if="index === 0">列表标题</small>
        <button
          v-if="items.length > 1"
          type="button"
          class="questionRemove"
          :disabled="!!edit"
          :aria-label="'移除问法：' + item"
          @click="remove(index)"
        >
          <span aria-hidden="true">×</span>
        </button>
      </li>
    </ol>
    <p v-if="error" role="status" class="knowledgeMuted">{{ error }}</p>
    <div class="questionAdd">
      <el-input
        v-model="input"
        :maxlength="items.length ? maxKnowledgeQuestionVariantLength : 4000"
        :disabled="atLimit || !!edit"
        :placeholder="atLimit ? '已达到问法数量上限' : '输入问法，按回车添加'"
        aria-label="新增问法"
        @keydown.enter="add"
      />
      <ElButton data-testid="append-question" :disabled="!canAdd || !!edit" @click="add()">
        添加
      </ElButton>
    </div>
  </div>
</template>

<style scoped>
.questionList,
.questionList ol {
  display: grid;
  gap: 6px;
  min-width: 0;
}
.questionList ol {
  margin: 0;
  padding: 0;
  list-style: none;
}
.questionList li {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  padding: 3px 5px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 6px;
  background: var(--el-fill-color-light);
}
.questionList li[data-drop='before'] {
  box-shadow: 0 -2px var(--kmAccent);
}
.questionList li[data-drop='after'] {
  box-shadow: 0 2px var(--kmAccent);
}
.questionList button.questionGrip,
.questionList button.questionText,
.questionList button.questionRemove {
  margin: 0;
  border: 0;
  background: transparent;
}
.questionGrip,
.questionRemove {
  flex: 0 0 auto;
  padding: 3px 6px;
}
.questionGrip {
  cursor: grab;
}
.questionList button.questionText,
.questionEdit {
  flex: 1 1 auto;
  min-width: 0;
  padding: 3px 6px;
  text-align: left;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.questionList small {
  flex: 0 0 auto;
  color: var(--kmMuted);
}
.questionAdd {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
}
</style>
