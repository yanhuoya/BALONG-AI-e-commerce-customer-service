<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { useReceptionSketchCache } from '../sketchCache'
import { useEngineShop } from '../../../shared/state/engine'
import {
  outletReceptionKeywordsScreen,
  type OutletReceptionKeywords,
} from '@/shared/contracts/backend'
import type { ReceptionTransfer } from '../setup'

import HandoffKeywordDialog from './TransferKeywordPopup.vue'
import {
  liveTransferWords,
  groupsForKeywords,
  type TransferGroup,
} from '../../../shared/transferGroups'

function copyGroups(groups: TransferGroup[]) {
  return groups.map((group) => ({ ...group, words: [...group.words] }))
}
const libraryOpen = ref(false)
const keywordGroups = ref<TransferGroup[]>()
const props = defineProps<{ storeId: string; deferred?: ReceptionTransfer | null }>()
const emit = defineEmits<{ update: [value: ReceptionTransfer]; busy: [value: boolean] }>()
const runtime = useEngineShop()
const cache = useReceptionSketchCache()
const workspace = runtime.snapshot.workspaceId
const id = props.storeId
const key = 'shop-keywords'
const cached = cache.getSettings(workspace, id, key)?.shopKeywords
const stored = computed(() => runtime.snapshot.receptionKeywordsByStore?.[props.storeId])
const form = ref({ keywords: '', manualKeywords: '', handoffEnabled: true, manualEnabled: true })
const baseline = ref<OutletReceptionKeywords>()
const pending = ref(false)
const error = ref('')
let active = true
onBeforeUnmount(() => {
  if (!props.deferred && baseline.value) {
    const next = nextWorth()
    cache.putSettings(
      workspace,
      id,
      key,
      alike(next, baseline.value)
        ? {}
        : { shopKeywords: { draft: next, expected: baseline.value } },
    )
  }
  active = false
  if (pending.value) emit('busy', false)
})
function load(value: OutletReceptionKeywords | undefined) {
  if (!value) return
  keywordGroups.value = value.keywordGroups ? copyGroups(value.keywordGroups) : undefined
  baseline.value = {
    ...value,
    keywords: [...value.keywords],
    manualKeywords: [...value.manualKeywords],
  }
  form.value = {
    ...value,
    keywords: value.keywords.join('\n'),
    manualKeywords: value.manualKeywords.join('\n'),
  }
  error.value = ''
}
function lines(text: string) {
  return [
    ...new Set(
      text
        .split(/\r?\n/)
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  ]
}
function nextWorth(): OutletReceptionKeywords {
  return {
    handoffEnabled: form.value.handoffEnabled,
    keywords: lines(form.value.keywords),
    ...(keywordGroups.value ? { keywordGroups: copyGroups(keywordGroups.value) } : {}),
    manualEnabled: form.value.manualEnabled,
    manualKeywords: lines(form.value.manualKeywords),
  }
}
function alike(a?: OutletReceptionKeywords, b?: OutletReceptionKeywords) {
  return (
    !!a &&
    !!b &&
    a.handoffEnabled === b.handoffEnabled &&
    a.manualEnabled === b.manualEnabled &&
    JSON.stringify(a.keywordGroups) === JSON.stringify(b.keywordGroups) &&
    JSON.stringify(a.keywords) === JSON.stringify(b.keywords) &&
    JSON.stringify(a.manualKeywords) === JSON.stringify(b.manualKeywords)
  )
}
watch(
  () => props.deferred?.local,
  (v) => {
    if (v && !alike(nextWorth(), v)) load(v)
  },
  { immediate: true },
)
watch(
  [stored, libraryOpen],
  ([v]) => {
    if (props.deferred?.local) {
      if (!baseline.value) load(props.deferred.local)
      return
    }
    if (
      !libraryOpen.value &&
      !pending.value &&
      (!baseline.value || alike(nextWorth(), baseline.value))
    )
      load(v)
  },
  { immediate: true },
)
function refreshSketch() {
  const next = nextWorth()
  if (props.deferred) emit('update', { inherited: false, keywords: next.keywords, local: next })
}
if (!props.deferred && cached) {
  load(cached.draft)
  baseline.value = cached.expected
}
function toggleKeyword() {
  refreshSketch()
  void save()
}
let queued: OutletReceptionKeywords | undefined
async function save() {
  if (props.deferred || !baseline.value) return
  queued = nextWorth()
  if (pending.value) return
  pending.value = true
  emit('busy', true)
  error.value = ''
  try {
    while (active && queued && baseline.value) {
      const next = queued
      queued = undefined
      if (alike(next, baseline.value)) continue
      const result = await runtime.run({
        action: 'save-config',
        screenId: outletReceptionKeywordsScreen,
        storeId: id,
        values: {
          expected: {
            // Copy nested group data before crossing the Electron IPC boundary.
            ...baseline.value,
            ...(baseline.value.keywordGroups
              ? { keywordGroups: copyGroups(baseline.value.keywordGroups) }
              : {}),
            keywords: [...baseline.value.keywords],
            manualKeywords: [...baseline.value.manualKeywords],
          },
          next,
        },
      })
      if (!active || workspace !== runtime.snapshot.workspaceId || id !== props.storeId) return
      if (result.status !== 'ok' || !alike(stored.value, next))
        throw Error('保存后回读不一致，请重新载入确认')
      baseline.value = next
      if (alike(nextWorth(), next)) load(next)
      ElMessage.success('保存成功')
    }
  } catch (cause) {
    queued = undefined
    if (active) error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    if (active) {
      pending.value = false
      emit('busy', false)
    }
  }
}
const dialogGroups = computed(() => groupsForKeywords(nextWorth()))
async function applyGroups(
  groups: TransferGroup[],
  manualKeywords = lines(form.value.manualKeywords),
  manualEnabled = form.value.manualEnabled,
) {
  const before = nextWorth()
  form.value.manualEnabled = manualEnabled
  form.value.manualKeywords = manualKeywords.join('\n')
  if (JSON.stringify(groups) !== JSON.stringify(dialogGroups.value)) keywordGroups.value = groups
  form.value.keywords = liveTransferWords(groups).join('\n')
  refreshSketch()
  await save()
  if (!error.value) libraryOpen.value = false
  else {
    form.value.manualEnabled = before.manualEnabled
    form.value.manualKeywords = before.manualKeywords.join('\n')
    keywordGroups.value = before.keywordGroups
    form.value.keywords = before.keywords.join('\n')
  }
}
function openLibrary() {
  error.value = ''
  libraryOpen.value = true
}
</script>
<template>
  <section class="shopKeywordFields">
    <div class="shopKeywordCard">
      <header>
        <div><strong>买家转人工</strong><small>买家发出关键词时转人工处理</small></div>
        <el-switch
          v-model="form.handoffEnabled"
          :disabled="!baseline || !runtime.available"
          class="keyword-switch-handoff"
          aria-label="启用本店转人工关键词"
          @change="toggleKeyword"
        />
      </header>
      <div class="shopKeywordActions">
        <el-button
          class="libraryEntry"
          :disabled="!baseline || !runtime.available || pending"
          @click="openLibrary"
          >转人工关键词 <span class="entryChevron" aria-hidden="true">›</span></el-button
        >
        <slot name="actions" />
      </div>
    </div>
    <HandoffKeywordDialog
      v-if="baseline"
      v-model="libraryOpen"
      :groups="dialogGroups"
      :manual-keywords="lines(form.manualKeywords)"
      :manual-enabled="form.manualEnabled"
      :enabled="form.handoffEnabled"
      :busy="pending"
      :error="error"
      :deferred="!!deferred"
      @apply="applyGroups"
    />
    <p v-if="error && !libraryOpen" role="alert">
      {{ error }} <el-button size="small" @click="load(stored)">重新载入</el-button>
    </p>
    <p v-if="deferred" class="receptionDeferred">导入的关键词将在最后一步保存到本店。</p>
  </section>
</template>
<style scoped>
.shopKeywordActions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.shopKeywordActions :deep(.libraryEntry) {
  --el-button-text-color: #1b49ae;
  --el-button-bg-color: #fff;
  --el-button-border-color: #cfddf7;
  --el-button-hover-text-color: #17418f;
  --el-button-hover-bg-color: #ebf1fd;
  --el-button-hover-border-color: #aebfe1;
  border-radius: 7px;
  font-weight: 650;
  min-height: 36px;
  margin: 0;
}
.shopKeywordActions :deep(.entryChevron) {
  margin-left: 8px;
}
.shopKeywordFields {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
@container shop-guide (max-width: 580px) {
  .shopKeywordFields {
    grid-template-columns: 1fr;
  }
}
.shopKeywordCard {
  border: 1px solid #e0e8f8;
  border-radius: 9px;
  background: #f4f7fd;
  padding: 12px;
}
.shopKeywordCard header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 8px;
}
.shopKeywordCard small {
  display: block;
  color: #5c6b80;
  margin-top: 4px;
}
.shopKeywordFields p {
  grid-column: 1/-1;
  margin: 0;
}
</style>
