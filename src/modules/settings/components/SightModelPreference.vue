<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  fallbackDefaultSightModelStill,
  toSightExpected,
  type SightModelService,
  type SightModelPreferenceScreen,
  type SightModelStill,
  type SightMode,
} from '../../../shared/contracts/sight'
import { sketchFromStill, confirmSightModelSketch, visionModelPresets } from '../sightModelService'

const props = defineProps<{ service?: SightModelService }>()
const mode = ref<SightMode>('inherit')
const baseUrl = ref('')
const model = ref('')
const apiKey = ref('')
const loaded = ref<SightModelStill>(fallbackDefaultSightModelStill())
const hauledRevisionNo = ref(0)
const dirty = ref(false)
const pendingAction = ref<'load' | 'save' | 'probe' | 'verify' | 'clear' | null>(null)
const error = ref('')
const message = ref('')
const connection = ref('')
const showClearConfirm = ref(false)
let actionIdent = 0
let canceller: AbortController | undefined
let discarded = false

const isPending = computed(() => pendingAction.value !== null)
const canUse = computed(() => Boolean(props.service))
const statusText = computed(() => {
  switch (loaded.value.status) {
    case 'inherit':
      return '沿用文字模型 · 未独立验证'
    case 'unverified':
      return '未验证'
    case 'verified':
      return '已验证'
    case 'failed':
      return '验证失败'
    case 'stale':
      return '配置已变更，需重新验证'
    default:
      return '状态未知'
  }
})
const apiKeyText = computed(() => (loaded.value.apiKeyConfigured ? '已配置（不会回显）' : '未配置'))

function resetSketch(snapshot: SightModelStill): void {
  const draft = sketchFromStill(snapshot)
  mode.value = draft.mode
  baseUrl.value = draft.baseUrl
  model.value = draft.model
  apiKey.value = ''
  dirty.value = false
}

function adoptScreen(view: SightModelPreferenceScreen): void {
  loaded.value = { ...view.snapshot }
  hauledRevisionNo.value = view.revision
  resetSketch(view.snapshot)
}

function expectedMode() {
  return toSightExpected({ snapshot: loaded.value, revision: hauledRevisionNo.value })
}

function safeFault(value: unknown): string {
  return value instanceof Error && value.message ? value.message : '图片模型操作失败，请重试'
}

function markDirty(): void {
  dirty.value = true
}

function selectMode(value: string | number | boolean | undefined): void {
  if (value !== 'inherit' && value !== 'custom') return
  if (mode.value === value) return
  mode.value = value
  dirty.value = true
  showClearConfirm.value = false
}

function fillPreset(): void {
  const preset = visionModelPresets[0]
  mode.value = 'custom'
  baseUrl.value = preset.baseUrl
  model.value = preset.model
  dirty.value = true
  showClearConfirm.value = false
}

function beginAction(kind: NonNullable<typeof pendingAction.value>) {
  canceller?.abort()
  canceller = new AbortController()
  const id = ++actionIdent
  pendingAction.value = kind
  error.value = ''
  message.value = ''
  return {
    signal: canceller.signal,
    isCurrent: () => !discarded && id === actionIdent,
  }
}

function finishAction(isCurrent: () => boolean): void {
  if (isCurrent()) pendingAction.value = null
}

async function load(service: SightModelService): Promise<void> {
  const action = beginAction('load')
  try {
    const view = await service.load({ signal: action.signal })
    if (!action.isCurrent()) return
    adoptScreen(view)
    connection.value = ''
  } catch (reason) {
    if (!action.isCurrent() || action.signal.aborted) return
    error.value = safeFault(reason)
  } finally {
    finishAction(action.isCurrent)
  }
}

watch(
  () => props.service,
  (service) => {
    canceller?.abort()
    canceller = undefined
    actionIdent++
    pendingAction.value = null
    error.value = ''
    message.value = ''
    connection.value = ''
    showClearConfirm.value = false
    const initial = fallbackDefaultSightModelStill()
    loaded.value = initial
    hauledRevisionNo.value = 0
    resetSketch(initial)
    if (service) void load(service)
  },
  { immediate: true },
)

async function save(): Promise<void> {
  const service = props.service
  if (!service || isPending.value) return
  const validation = confirmSightModelSketch(
    { mode: mode.value, baseUrl: baseUrl.value, model: model.value, apiKey: apiKey.value },
    loaded.value.apiKeyConfigured,
    loaded.value.baseUrl,
  )
  if (validation) {
    error.value = validation
    return
  }
  const action = beginAction('save')
  try {
    const key = apiKey.value.trim()
    const view = await service.save({
      mode: mode.value,
      baseUrl: baseUrl.value.trim(),
      model: model.value.trim(),
      ...(key ? { apiKey: key } : {}),
      expected: expectedMode(),
    })
    if (!action.isCurrent()) return
    adoptScreen(view)
    connection.value = ''
    message.value = '图片模型配置已保存；未自动测试连接或图片验证。'
  } catch (reason) {
    if (!action.isCurrent()) return
    error.value = safeFault(reason)
  } finally {
    finishAction(action.isCurrent)
  }
}

async function probe(): Promise<void> {
  const service = props.service
  if (!service || isPending.value || dirty.value) return
  const action = beginAction('probe')
  try {
    const result = await service.probe({
      signal: action.signal,
      expected: expectedMode(),
    })
    if (!action.isCurrent()) return
    connection.value = result.ok ? '连接成功' : '连接失败'
    if (result.ok) message.value = result.message
    else error.value = result.message
  } catch (reason) {
    if (!action.isCurrent() || action.signal.aborted) return
    connection.value = '连接失败'
    error.value = safeFault(reason)
  } finally {
    finishAction(action.isCurrent)
  }
}

async function verify(): Promise<void> {
  const service = props.service
  if (!service || isPending.value || dirty.value) return
  const action = beginAction('verify')
  try {
    const result = await service.verify({
      signal: action.signal,
      expected: expectedMode(),
    })
    if (!action.isCurrent()) return
    loaded.value = { ...loaded.value, status: result.status, reason: result.message }
    hauledRevisionNo.value = result.revision
    if (result.ok) message.value = result.message
    else error.value = result.message
  } catch (reason) {
    if (!action.isCurrent() || action.signal.aborted) return
    error.value = safeFault(reason)
  } finally {
    finishAction(action.isCurrent)
  }
}

function requestClearKey(): void {
  if (!props.service || isPending.value) return
  showClearConfirm.value = true
  error.value = ''
  message.value = ''
}

async function clearKey(): Promise<void> {
  const service = props.service
  if (!service || isPending.value) return
  const action = beginAction('clear')
  showClearConfirm.value = false
  try {
    const view = await service.clearKey(expectedMode(), {
      signal: action.signal,
    })
    if (!action.isCurrent()) return
    adoptScreen(view)
    message.value = '已清除已保存的图片模型 Key；图片学习保持关闭。'
  } catch (reason) {
    if (!action.isCurrent()) return
    error.value = safeFault(reason)
  } finally {
    finishAction(action.isCurrent)
  }
}

onBeforeUnmount(() => {
  discarded = true
  actionIdent++
  canceller?.abort()
  canceller = undefined
})
</script>

<template>
  <section class="visionModelSettings" aria-label="图片识别模型">
    <header class="visionHead">
      <div>
        <h3>知识库图片学习模型</h3>
        <p>本机所有店铺共用。可为知识库中的商品图片单独选择模型。</p>
      </div>
    </header>

    <p v-if="!service" class="visionError" role="alert">
      未提供图片模型配置服务，本机独立图片模型设置不可用。
    </p>

    <el-radio-group
      :model-value="mode"
      aria-label="图片识别模型模式"
      :disabled="!canUse || isPending"
      @update:model-value="selectMode"
    >
      <el-radio-button value="inherit">沿用文字模型</el-radio-button>
      <el-radio-button value="custom">独立配置</el-radio-button>
    </el-radio-group>

    <p class="visionStatus" data-vision-status>
      验证状态：<strong>{{ statusText }}</strong>
    </p>
    <p v-if="loaded.status !== 'inherit' && loaded.reason" class="visionReason">
      {{ loaded.reason }}
    </p>

    <div v-if="mode === 'custom'" class="visionFields">
      <div class="visionPreset">
        <el-button
          size="small"
          :disabled="!canUse || isPending"
          aria-label="填入 DeepSeek 视觉预设"
          @click="fillPreset"
          >填入 DeepSeek 视觉预设</el-button
        >
        <span>{{ visionModelPresets[0].label }} · {{ visionModelPresets[0].model }}</span>
      </div>
      <label for="vision-base-url">API 地址</label>
      <el-input
        id="vision-base-url"
        v-model="baseUrl"
        aria-label="图片模型 API 地址"
        placeholder="https://api.deepseek.com"
        autocomplete="off"
        :disabled="!canUse || isPending"
        @input="markDirty"
      />
      <label for="vision-model-name">模型名称</label>
      <el-input
        id="vision-model-name"
        v-model="model"
        aria-label="图片模型名称"
        placeholder="deepseek-flash"
        autocomplete="off"
        :disabled="!canUse || isPending"
        @input="markDirty"
      />
      <label for="vision-api-key">API Key</label>
      <el-input
        id="vision-api-key"
        v-model="apiKey"
        type="password"
        show-password
        aria-label="图片模型 API Key"
        :placeholder="loaded.apiKeyConfigured ? '已配置，留空保持不变' : '输入图片模型 API Key'"
        autocomplete="new-password"
        :disabled="!canUse || isPending"
        @input="markDirty"
      />
      <p class="visionKeyState">Key 状态：{{ apiKeyText }}。Key 会加密保存在本机，不会显示原文。</p>
      <div class="visionKeyActions">
        <el-button
          size="small"
          :disabled="!canUse || isPending || !loaded.apiKeyConfigured"
          aria-label="清除图片模型 Key"
          @click="requestClearKey"
          >清除 Key</el-button
        >
        <span class="visionDirty" v-if="dirty">未保存</span>
      </div>
      <div v-if="showClearConfirm" class="visionClearConfirm" role="alert">
        <span>确认清除已保存的图片模型 Key？清除后图片学习需重新配置并验证。</span>
        <el-button size="small" aria-label="取消清除图片模型 Key" @click="showClearConfirm = false"
          >取消</el-button
        >
        <el-button size="small" type="danger" aria-label="确认清除图片模型 Key" @click="clearKey"
          >确认清除</el-button
        >
      </div>
    </div>

    <div class="visionActions">
      <el-button
        type="primary"
        size="small"
        :disabled="!canUse || isPending"
        :loading="pendingAction === 'save'"
        aria-label="保存图片模型设置"
        @click="save"
        >保存配置</el-button
      >
      <el-button
        size="small"
        :disabled="!canUse || isPending || dirty"
        :loading="pendingAction === 'probe'"
        aria-label="测试图片模型连接"
        @click="probe"
        >测试连接</el-button
      >
      <el-button
        size="small"
        :disabled="!canUse || isPending || dirty"
        :loading="pendingAction === 'verify'"
        aria-label="验证图片识别能力"
        @click="verify"
        >验证图片识别</el-button
      >
    </div>
    <p v-if="connection" class="visionConnection" role="status">
      {{ connection }}；图片验证状态：{{ statusText }}
    </p>
    <p class="visionHint">保存后可测试连接，再验证模型能否识别图片。</p>
    <p v-if="dirty" class="visionHint">有未保存修改；请先保存再测试连接或验证图片。</p>
    <p v-if="error" class="visionError" role="alert">{{ error }}</p>
    <p v-if="message" class="visionMessage" role="status">{{ message }}</p>
  </section>
</template>

<style scoped>
.visionModelSettings {
  border: 1px solid var(--el-border-color-light);
  border-radius: 12px;
  padding: 20px;
  margin: 0;
  background: var(--el-bg-color);
}
.visionHead {
  margin-bottom: 12px;
}
.visionHead h3 {
  margin: 0 0 4px;
  font-size: 15px;
}
.visionHead p,
.visionHint,
.visionReason {
  margin: 4px 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.55;
}
.visionStatus {
  margin: 10px 0 2px;
  font-size: 13px;
}
.visionFields {
  display: grid;
  grid-template-columns: 88px minmax(0, 1fr);
  gap: 8px 10px;
  align-items: center;
  margin-top: 12px;
}
.visionFields label {
  font-size: 13px;
}
.visionPreset,
.visionKeyState,
.visionKeyActions,
.visionClearConfirm,
.visionActions {
  grid-column: 1 / -1;
}
.visionPreset {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.visionKeyState {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.visionKeyActions,
.visionActions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.visionActions {
  margin-top: 12px;
}
.visionClearConfirm {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border: 1px solid var(--el-color-warning-light-5);
  background: var(--el-color-warning-light-9);
  border-radius: 6px;
  font-size: 12px;
}
.visionDirty {
  color: var(--el-color-warning);
  font-size: 12px;
}
.visionConnection {
  margin: 8px 0 0;
  color: var(--el-color-success);
  font-size: 12px;
}
.visionError {
  color: var(--el-color-danger);
  font-size: 12px;
  margin: 8px 0 0;
}
.visionMessage {
  color: var(--el-color-success);
  font-size: 12px;
  margin: 8px 0 0;
}
</style>
