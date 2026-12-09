<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { useEngineShop } from '../../../shared/state/engine'
import {
  describeReplyPacing,
  sameReplyPacing,
  replyPacingOptions,
} from '../../../shared/answerCadence'
import {
  fallbackDefaultAnswerCadence,
  answerCadenceSchema,
  type AnswerCadence,
  type ReplyPacingMode,
} from '@/shared/contracts/backend'

const props = defineProps<{
  compact?: boolean
  storeId?: string
  deferred?: AnswerCadence
  deferredBaseline?: AnswerCadence
}>()
const emit = defineEmits<{
  confirmed: [pacing: AnswerCadence, written: boolean]
  busy: [value: boolean]
}>()
const runtime = useEngineShop()
const pacingMode = ref<ReplyPacingMode>(fallbackDefaultAnswerCadence.mode)
const pacingMin = ref<number | null>(),
  pacingMax = ref<number | null>()
const busy = ref(false),
  dirty = ref(false),
  error = ref('')
const actualPacing = computed(
  () =>
    (props.storeId && runtime.snapshot.pacingByStore[props.storeId]) ||
    fallbackDefaultAnswerCadence,
)
const pacingCustom = computed(() => pacingMode.value === 'custom')
const baseline = ref<AnswerCadence>({ ...fallbackDefaultAnswerCadence })
const desired = computed(() => {
  const result = answerCadenceSchema.safeParse({
    mode: pacingMode.value,
    customMinSeconds: pacingCustom.value
      ? (pacingMin.value ?? null)
      : baseline.value.customMinSeconds,
    customMaxSeconds: pacingCustom.value
      ? (pacingMax.value ?? null)
      : baseline.value.customMaxSeconds,
  })
  return result.success ? result.data : undefined
})
const pacingRangeInvalid = computed(() => pacingCustom.value && !desired.value)
interface CadenceLineup {
  workspace: string
  storeId: string
  expected: AnswerCadence
  latest?: AnswerCadence
}
let active: CadenceLineup | undefined
function display(pacing: AnswerCadence) {
  pacingMode.value = pacing.mode
  pacingMin.value = pacing.customMinSeconds
  pacingMax.value = pacing.customMaxSeconds
}
function load() {
  baseline.value = { ...(props.deferredBaseline ?? actualPacing.value) }
  display(props.deferred ?? actualPacing.value)
  dirty.value = false
  error.value = ''
}
function reset() {
  active = undefined
  busy.value = false
  emit('busy', false)
  load()
}
watch([() => runtime.snapshot.workspaceId, () => props.storeId], reset, {
  immediate: true,
  flush: 'sync',
})
watch([actualPacing, () => props.deferred, () => props.deferredBaseline], () => {
  if (!dirty.value && !busy.value) load()
})
onBeforeUnmount(() => {
  active = undefined
  emit('busy', false)
})
function reloadPacing() {
  baseline.value = { ...actualPacing.value }
  display(actualPacing.value)
  dirty.value = false
  error.value = ''
  emit('confirmed', { ...actualPacing.value }, false)
}
async function savePacing() {
  if (!props.storeId || !runtime.available || runtime.showShopConfigLock(props.storeId)) return
  dirty.value = true
  if (active) {
    active.latest = desired.value
    return
  }
  if (!desired.value) return
  const lineup: CadenceLineup = {
    workspace: runtime.snapshot.workspaceId,
    storeId: props.storeId,
    expected: { ...baseline.value },
    latest: desired.value,
  }
  active = lineup
  busy.value = true
  emit('busy', true)
  try {
    await nextTick()
    let wrote = false
    while (lineup.latest && lineup.workspace === runtime.snapshot.workspaceId) {
      const next = lineup.latest
      lineup.latest = undefined
      const shopCadence =
        runtime.snapshot.pacingByStore[lineup.storeId] ?? fallbackDefaultAnswerCadence
      if (
        !sameReplyPacing(next, lineup.expected) ||
        (!wrote && !sameReplyPacing(next, shopCadence))
      ) {
        const result = await runtime.run({
          action: 'save-config',
          screenId: 'REPLY_PACING',
          storeId: lineup.storeId,
          values: { ...next, expected: lineup.expected },
        })
        const written = answerCadenceSchema.safeParse(result.data.pacing)
        if (result.status !== 'ok' || !written.success || !sameReplyPacing(written.data, next))
          throw Error('未能确认本店回复间隔，请重新载入已保存设置')
        wrote = true
      }
      lineup.expected = next
      if (active === lineup) {
        baseline.value = next
        emit('confirmed', { ...next }, wrote)
      }
    }
    if (active === lineup && desired.value && sameReplyPacing(desired.value, lineup.expected)) {
      dirty.value = false
      error.value = ''
      if (wrote) ElMessage.success('回复间隔已保存')
    }
  } catch (cause) {
    if (active === lineup) error.value = cause instanceof Error ? cause.message : '回复间隔保存失败'
  } finally {
    if (active === lineup) {
      active = undefined
      busy.value = false
      emit('busy', false)
    }
  }
}
</script>
<template>
  <section class="replyPacingSettings" aria-label="AI 回复间隔">
    <el-button
      v-if="storeId && runtime.shopConfigSource(storeId)"
      @click="runtime.showShopConfigLock(storeId)"
    >
      修改回复间隔
    </el-button>
    <form v-else class="runtimeForm replyPacing" @submit.prevent="savePacing">
      <label class="pacingLabel" for="reply-pacing-mode">回复间隔</label>
      <el-select
        id="reply-pacing-mode"
        :teleported="false"
        :model-value="pacingMode"
        aria-label="回复间隔模式"
        size="small"
        :disabled="!runtime.available || !storeId"
        @update:model-value="
          (value: ReplyPacingMode) => {
            pacingMode = value
            savePacing()
          }
        "
      >
        <el-option
          v-for="option in replyPacingOptions"
          :key="option.value"
          :label="option.label"
          :value="option.value"
        />
      </el-select>
      <span v-if="pacingCustom" class="pacingRange">
        <el-input-number
          :model-value="pacingMin"
          aria-label="随机间隔下限（秒）"
          size="small"
          :min="1"
          :max="3600"
          :step="1"
          :precision="0"
          :disabled="!runtime.available || !storeId"
          @update:model-value="
            (value: number | undefined) => {
              pacingMin = value
              savePacing()
            }
          "
        /><span class="pacingSep">～</span
        ><el-input-number
          :model-value="pacingMax"
          aria-label="随机间隔上限（秒）"
          size="small"
          :min="1"
          :max="3600"
          :step="1"
          :precision="0"
          :disabled="!runtime.available || !storeId"
          @update:model-value="
            (value: number | undefined) => {
              pacingMax = value
              savePacing()
            }
          "
        /><span class="pacingUnit">秒</span>
      </span>
      <p class="pacingCurrent" :title="'当前已保存：' + describeReplyPacing(actualPacing)">
        {{
          busy
            ? '保存中…'
            : deferred && !sameReplyPacing(deferred, actualPacing)
              ? '复用的间隔将在最后一步保存'
              : storeId
                ? '仅当前店铺生效'
                : '请先选择店铺'
        }}
      </p>
    </form>
    <p v-if="!compact" class="pacingHint">
      同一买家的连续回复按所选间隔调度；模型生成和审核耗时另计。
    </p>
    <p v-if="error || pacingRangeInvalid" class="pacingError" role="alert">
      {{ pacingRangeInvalid ? '请输入 1～3600 的整数秒，且下限不能大于上限' : error }}
      <el-button
        v-if="error"
        size="small"
        text
        :disabled="busy"
        aria-label="重新载入已保存设置"
        @click="reloadPacing"
        >重新载入已保存设置</el-button
      >
    </p>
  </section>
</template>

<style scoped>
.replyPacingSettings {
  margin: 12px 0;
}
.replyPacing {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
  margin: 0;
}
.pacingLabel {
  font-size: 13px;
  white-space: nowrap;
}
.replyPacing :deep(.el-select) {
  width: 168px;
}
.replyPacing :deep(.el-input-number) {
  width: 96px;
}
.pacingSep,
.pacingUnit {
  font-size: 13px;
}
/* 起止输入与单位作为一组换行，窄容器里不把“～”或“秒”拆到另一行。 */
.pacingRange {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
.pacingCurrent {
  margin: 0;
  font-size: 12px;
  color: #71819a;
  line-height: 1.5;
  min-width: 0;
}
.pacingHint {
  margin: 6px 0 0;
  font-size: 12px;
  color: #71819a;
  line-height: 1.5;
}
.replyPacingSettings > p.pacingError {
  margin: 6px 0 0;
  font-size: 12px;
}
.pacingError {
  color: #c45656;
}
</style>
