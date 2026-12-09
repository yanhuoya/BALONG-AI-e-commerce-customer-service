<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { ElInput, ElInputNumber, ElMessage, ElSwitch } from 'element-plus'
import { useEngineShop } from '../../../shared/state/engine'
import type { AutopilotSpare } from '../../../shared/contracts/autopilotSpare'

const runtime = useEngineShop()
const stored = computed(() => runtime.snapshot.config.reply.automationFallback)
const form = reactive({ ...stored.value })
const pending = ref(false)
const error = ref('')
let generation = 0
let queued: Partial<AutopilotSpare> | undefined
let visible = true

watch(
  () => runtime.snapshot.workspaceId,
  () => {
    generation++
    queued = undefined
    pending.value = false
    error.value = ''
    Object.assign(form, stored.value)
  },
  { flush: 'sync' },
)
watch(stored, (next, previous) => {
  if (form.enabled === previous.enabled) form.enabled = next.enabled
  if (form.seconds === previous.seconds) form.seconds = next.seconds
  if (form.text === previous.text) form.text = next.text
})
onBeforeUnmount(() => {
  visible = false
})

async function save(patch: Partial<AutopilotSpare>) {
  const workspace = runtime.snapshot.workspaceId
  if (!workspace || !runtime.available) return
  queued = { ...queued, ...patch }
  if (pending.value) return
  const owner = generation
  const isCurrent = () => owner === generation && workspace === runtime.snapshot.workspaceId
  pending.value = true
  try {
    while (queued && isCurrent()) {
      const desired = queued
      queued = undefined
      if (
        Object.entries(desired).every(
          ([key, value]) => stored.value[key as keyof AutopilotSpare] === value,
        )
      )
        continue
      error.value = ''
      try {
        const result = await runtime.run({ action: 'save-automation-fallback', values: desired })
        if (!isCurrent()) return
        if (
          result.status !== 'ok' ||
          Object.entries(desired).some(
            ([key, value]) => stored.value[key as keyof AutopilotSpare] !== value,
          )
        )
          throw Error('保存结果尚未确认，请再试一次。')
        if (visible) ElMessage.success('保存成功')
      } catch (cause) {
        if (isCurrent() && visible) {
          const confirmed = stored.value
          if (
            form.enabled === desired.enabled &&
            (queued as Partial<AutopilotSpare> | undefined)?.enabled === undefined
          )
            form.enabled = confirmed.enabled
          if (
            form.seconds === desired.seconds &&
            (queued as Partial<AutopilotSpare> | undefined)?.seconds === undefined
          )
            form.seconds = confirmed.seconds
          if (
            form.text.trim() === desired.text &&
            (queued as Partial<AutopilotSpare> | undefined)?.text === undefined
          )
            form.text = confirmed.text
          error.value = (cause instanceof Error ? cause.message : '保存失败，请重试。').replace(
            /^Error invoking remote method '[^']+': (?:Error: )?/,
            '',
          )
        }
      }
    }
  } finally {
    if (isCurrent()) pending.value = false
  }
}

function saveSeconds(value: number | undefined) {
  if (value === undefined || !Number.isInteger(value) || value < 1 || value > 120) {
    error.value = '请输入 1 到 120 秒。'
    return
  }
  void save({ seconds: value })
}
</script>

<template>
  <section class="automationFallback automationCard" aria-label="回复超时兜底">
    <header>
      <div>
        <h2>回复超时兜底</h2>
        <p>从开始生成本轮 AI 回复起计时。当前客户端仅保存兜底配置。</p>
      </div>
      <ElSwitch
        v-model="form.enabled"
        aria-label="启用兜底配置"
        :active-text="form.enabled ? '已启用配置' : '已关闭配置'"
        :disabled="!runtime.available"
        @change="save({ enabled: $event === true })"
      />
    </header>
    <div class="fallbackFields">
      <label>
        生成超时（秒）
        <ElInputNumber
          v-model="form.seconds"
          aria-label="生成超时（秒）"
          :min="1"
          :max="120"
          :precision="0"
          :disabled="!runtime.available"
          @change="saveSeconds"
        />
      </label>
      <label>
        兜底话术
        <ElInput
          v-model="form.text"
          aria-label="兜底话术"
          type="textarea"
          maxlength="500"
          :rows="3"
          :disabled="!runtime.available"
          @blur="save({ text: form.text.trim() })"
        />
      </label>
    </div>
    <p v-if="error" class="fallbackError" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.automationFallback header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 20px;
  margin-bottom: 16px;
}
.automationFallback h2 {
  margin: 0;
  font-size: 17px;
}
.automationFallback header p {
  margin: 4px 0 0;
  color: #55657c;
  font-size: 13px;
}
.fallbackFields {
  display: grid;
  grid-template-columns: minmax(150px, auto) minmax(0, 1fr);
  gap: 16px;
}
.fallbackFields label {
  display: grid;
  align-content: start;
  gap: 6px;
  min-width: 0;
}
.fallbackError {
  margin-bottom: 0;
  color: #a43b43;
}
@media (max-width: 760px) {
  .fallbackFields {
    grid-template-columns: 1fr;
  }
}
</style>
