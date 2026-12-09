<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useEngineShop } from '../../../shared/state/engine'
import { permanentAccountExpiry } from '../../../shared/contracts/hosted'
import { useChore } from '../../../shared/ui/useChore'
import { modelPresets, isLocalEndpoint } from '../modelPresets'
import type { ModelPresetId } from '../modelPresets'
import { hostedPresets, defaultHostedPreset, matchHostedPreset } from '../hostedPresets'
import { Refresh } from '@element-plus/icons-vue'
const props = defineProps<{ initialApi?: boolean }>()
const visible = defineModel<boolean>({ default: false })
const runtime = useEngineShop(),
  task = useChore()
const provider = ref<ModelPresetId | 'custom'>('deepseek'),
  apiKey = ref(''),
  baseUrl = ref<string>(modelPresets.deepseek.baseUrl),
  modelName = ref<string>(modelPresets.deepseek.model),
  availableModels = ref<string[]>([]),
  loadingModels = ref(false)
/** 本机运行时（Ollama / vLLM / LM Studio）通常不校验密钥，允许留空。 */
const localEndpoint = computed(() => isLocalEndpoint(baseUrl.value))
/** 已保存的 Key 只在同一接口地址上可以沿用；换地址必须重填（后端同样是这条规则）。 */
const savedBaseUrl = computed(() =>
  runtime.snapshot.capabilities.apiKeyConfigured
    ? runtime.snapshot.config.ai.baseUrl.trim().replace(/\/+$/, '')
    : '',
)
const keySaved = computed(() => runtime.snapshot.capabilities.apiKeyConfigured)
const reusingSavedKey = computed(
  () =>
    Boolean(savedBaseUrl.value) &&
    savedBaseUrl.value === baseUrl.value.trim().replace(/\/+$/, '') &&
    !apiKey.value.trim(),
)
/** 表单是否具备提交条件：地址、模型名齐全，且非本机端点时有 Key（或可沿用已保存的 Key）。 */
const formReady = computed(
  () =>
    runtime.available &&
    Boolean(baseUrl.value.trim()) &&
    Boolean(modelName.value.trim()) &&
    (Boolean(apiKey.value.trim()) || localEndpoint.value || reusingSavedKey.value),
)
const awaitingSignin = ref(false),
  activating = ref(false)
/** 连接测试与保存回执分开保存：测试不写配置，保存才切换来源，界面必须能区分这两件事。 */
const probing = ref(false)
/** 只有成功回执放在这里；失败统一走上方 task.error，避免同一条错误出现两遍。 */
const probeNotice = ref('')
const saveNotice = ref('')
const managed = computed(() => runtime.snapshot.managed)
const session = computed(() => managed.value.session)
/** 当前真实生效的模型来源；界面不再只靠"能点保存"暗示已配置。 */
const currentModelSummary = computed(() => {
  const snapshot = runtime.snapshot
  if (snapshot.capabilities.modelMode === 'managed')
    return '当前生效：托管账号（模型与额度由托管服务提供）'
  const ai = snapshot.config.ai
  const keyState = snapshot.capabilities.apiKeyConfigured ? 'Key 已保存' : 'Key 未保存'
  if (!ai.baseUrl) return `当前生效：本机 Key，接口地址为空（${keyState}）`
  return `当前生效：本机 Key · ${ai.baseUrl} · ${ai.model} · ${keyState}`
})
const showLocalKey = computed(() => session.value.status !== 'signed_in')
const apiPage = ref(Boolean(props.initialApi))
const showingApi = computed(() => showLocalKey.value && apiPage.value)
function showOfficialLogin() {
  apiPage.value = false
  apiKey.value = ''
  task.error.value = ''
}
watch(showLocalKey, (show) => {
  if (!show) showOfficialLogin()
})
const quotaExpiry = computed(() => {
  const expires = session.value.account?.trial.expiresAt
  if (expires === permanentAccountExpiry) return '含永久额度'
  return expires ? new Date(expires * 1000).toLocaleString('zh-CN') : '未提供'
})
watch(provider, (next) => {
  apiKey.value = ''
  availableModels.value = []
  if (next === 'custom') {
    baseUrl.value = ''
    modelName.value = ''
    return
  }
  baseUrl.value = modelPresets[next].baseUrl
  modelName.value = modelPresets[next].model
})
/**
 * 每次打开按调用方意图决定首屏：带 `initial-api` 时直接落到「自有 API 设置」，
 * 关闭时统一回到托管登录页并清空 Key 草稿。
 */
watch(visible, (open) => {
  if (!open) {
    showOfficialLogin()
    return
  }
  apiPage.value = Boolean(props.initialApi)
})
onBeforeUnmount(() => {
  apiKey.value = ''
})
async function activate(mode: 'local' | 'managed') {
  await runtime.run({ action: 'activate-model-source', values: { mode } })
  if (managed.value.restartRequired || managed.value.active.mode !== mode)
    throw new Error('工作区切换未完成，请重试')
}
/** 表单校验只做一次，保存与测试连接共用同一套规则，避免「测试能过、保存报别的错」。 */
function formValues(): { baseUrl: string; model: string; key: string } {
  const resolvedBaseUrl = baseUrl.value.trim().replace(/\/+$/, ''),
    resolvedModel = modelName.value.trim(),
    key = apiKey.value.trim()
  if (!resolvedBaseUrl) throw new Error('请填写 API 地址')
  if (!resolvedModel) throw new Error('请填写模型名称')
  if (!key && !isLocalEndpoint(resolvedBaseUrl) && !reusingSavedKey.value)
    throw new Error('请填写 API Key；本机端点可留空；同地址可留空沿用已保存的 Key')
  let endpoint: URL
  try {
    endpoint = new URL(resolvedBaseUrl)
  } catch {
    throw new Error('API 地址格式无效，请填写完整的 http(s) 地址')
  }
  if (endpoint.protocol !== 'https:' && endpoint.protocol !== 'http:')
    throw new Error('API 地址必须使用 http 或 https')
  return { baseUrl: resolvedBaseUrl, model: resolvedModel, key }
}
/**
 * 保存前先真连一次：只发一条最小 chat 请求，不写配置、不写密钥、不切换来源，
 * 让用户在按下「保存并使用」之前就知道地址、模型名和 Key 是否可用。
 */
async function testConnection() {
  probeNotice.value = ''
  saveNotice.value = ''
  probing.value = true
  try {
    await task.run(async () => {
      const values = formValues()
      const usedSavedKey = !values.key && reusingSavedKey.value
      const result = await runtime.run({
        action: 'test-model-settings',
        values: {
          baseUrl: values.baseUrl,
          model: values.model,
          apiKey: values.key,
          ...(usedSavedKey ? { useSavedKey: true } : {}),
        },
      })
      const latency = result.data.latencyMs
      const keySource = result.data.keySource
      probeNotice.value = `连接成功：模型 ${values.model} 已返回内容${
        typeof latency === 'number' ? `（${latency}ms）` : ''
      }${usedSavedKey ? '（沿用已保存的 Key）' : ''}${
        keySource === 'local-placeholder' ? '；本机端点未使用 Key' : ''
      }。可以保存并使用了。`
    })
  } finally {
    probing.value = false
  }
}
/** 删除本机保存的模型 Key：换 Key、换厂商或回到托管前都能清干净，不用去翻文件。 */
async function clearSavedKey() {
  probeNotice.value = ''
  await task.run(async () => {
    const result = await runtime.run({ action: 'clear-model-key' })
    const cleared = result.data.cleared === true
    probeNotice.value = cleared
      ? '已清除本机保存的 API Key；填写新 Key 后点「测试连接」再保存即可。'
      : '本机没有保存中的 API Key。'
  })
}
async function saveKey() {
  probeNotice.value = ''
  saveNotice.value = ''
  const originalMode = managed.value.active.mode
  await task.run(async () => {
    const values = formValues()
    if (managed.value.active.mode !== 'local' || managed.value.restartRequired)
      await activate('local')
    try {
      await runtime.run({
        action: 'save-model-settings',
        values: {
          baseUrl: values.baseUrl,
          model: values.model,
          apiKey: values.key,
          testConnection: true,
        },
      })
    } catch (confirmationFault) {
      // 验证失败不能把原服务端账号留在本机工作区；恢复也失败时保留两项事实。
      if (originalMode === 'managed') {
        try {
          await activate(originalMode)
        } catch (reinstateFault) {
          const detail = (error: unknown) =>
            error instanceof Error ? error.message : String(error)
          throw new Error(
            `${detail(confirmationFault)}；原账号工作区恢复失败：${detail(reinstateFault)}`,
          )
        }
      }
      throw confirmationFault
    }
    apiKey.value = ''
    saveNotice.value = `已保存并通过连接测试：${values.baseUrl} · ${values.model}。本机 Key 在重启软件后接管模型调用。`
  })
}
async function fetchModels() {
  const candidateBaseUrl = baseUrl.value.trim().replace(/\/+$/, '')
  const key = apiKey.value.trim()
  await task.run(async () => {
    if (!candidateBaseUrl) throw new Error('请填写 API 地址')
    if (!key && !isLocalEndpoint(candidateBaseUrl))
      throw new Error('请先填写 API Key；本机端点可留空')
    let endpoint: URL
    try {
      endpoint = new URL(candidateBaseUrl)
    } catch {
      throw new Error('API 地址格式无效，请填写完整的 http(s) 地址')
    }
    if (endpoint.protocol !== 'http:' && endpoint.protocol !== 'https:')
      throw new Error('API 地址必须使用 http 或 https')
    loadingModels.value = true
    try {
      const result = await runtime.run({
        action: 'list-custom-models',
        values: { baseUrl: candidateBaseUrl, apiKey: key },
      })
      const models = result.data.models
      if (!Array.isArray(models) || !models.every((model) => typeof model === 'string'))
        throw new Error('服务返回的模型列表格式无效')
      availableModels.value = models
      if (!models.includes(modelName.value)) modelName.value = ''
      if (!models.length) throw new Error('该 API 未返回可用模型')
    } finally {
      loadingModels.value = false
    }
  })
}
async function finishSignin() {
  if (
    task.pending.value ||
    !awaitingSignin.value ||
    activating.value ||
    session.value.status !== 'signed_in'
  )
    return
  activating.value = true
  const success = await task.run(async () => {
    await activate('managed')
    if (session.value.status !== 'signed_in') throw new Error('登录状态尚未就绪，请重试')
    awaitingSignin.value = false
    visible.value = false
  })
  activating.value = false
  if (!success) awaitingSignin.value = false
}
watch(
  () => session.value.status,
  () => {
    void finishSignin()
  },
)
async function enterAccount() {
  awaitingSignin.value = true
  await finishSignin()
}
async function login() {
  const success = await task.run(async () => {
    if (managed.value.restartRequired) await activate(managed.value.configured.mode)
    awaitingSignin.value = true
    await runtime.run({ action: 'managed-login' })
  })
  if (!success) awaitingSignin.value = false
  else await finishSignin()
}
async function accountAction(action: 'managed-cancel-login' | 'managed-logout') {
  awaitingSignin.value = false
  await task.run(async () => {
    await runtime.run({ action })
  })
}

// ---- 第三方托管服务商切换（选即生效，无需额外按钮）----
const hostedChoice = ref<string>(defaultHostedPreset().id)
const customApiOrigin = ref('')
const customPortalOrigin = ref('')
const configuredOrigin = computed(() => managed.value.configured)
const currentPreset = computed(() =>
  matchHostedPreset(configuredOrigin.value.apiOrigin, configuredOrigin.value.portalOrigin),
)
/** 显式「其他托管」才需要手填地址；预设都自带地址。 */
const needsCustomOrigin = computed(() => hostedChoice.value === 'custom')
function syncHostedChoice() {
  const preset = currentPreset.value
  hostedChoice.value = preset?.id ?? 'custom'
  customApiOrigin.value = configuredOrigin.value.apiOrigin
  customPortalOrigin.value = configuredOrigin.value.portalOrigin
}
watch(visible, (open) => {
  if (open) syncHostedChoice()
})
function targetOrigin(): { apiOrigin: string; portalOrigin: string } | null {
  if (!needsCustomOrigin.value) {
    const preset = hostedPresets.find((item) => item.id === hostedChoice.value)
    if (preset) return { apiOrigin: preset.apiOrigin, portalOrigin: preset.portalOrigin }
  }
  const apiOrigin = customApiOrigin.value.trim().replace(/\/+$/, '')
  const portalOrigin = customPortalOrigin.value.trim().replace(/\/+$/, '')
  return apiOrigin && portalOrigin ? { apiOrigin, portalOrigin } : null
}
async function applyHosted() {
  const target = targetOrigin()
  await task.run(async () => {
    if (!target) throw new Error('请填写该托管服务的接口地址与登录页地址')
    for (const value of [target.apiOrigin, target.portalOrigin]) {
      let endpoint: URL
      try {
        endpoint = new URL(value)
      } catch {
        throw new Error('托管服务地址格式无效，请填写完整的 https 地址')
      }
      if (endpoint.protocol !== 'https:')
        throw new Error('托管服务地址必须使用 https，避免账号凭据明文传输')
    }
    const unchanged =
      target.apiOrigin === configuredOrigin.value.apiOrigin.replace(/\/+$/, '') &&
      target.portalOrigin === configuredOrigin.value.portalOrigin.replace(/\/+$/, '')
    if (unchanged) throw new Error('当前已经是该托管服务，无需切换')
    // 换服务商等于换账号体系：先停 AI 并写新来源，再重建工作区，之后必须重新登录。
    await runtime.run({
      action: 'save-model-source',
      values: { mode: 'managed', apiOrigin: target.apiOrigin, portalOrigin: target.portalOrigin },
    })
    await activate('managed')
    awaitingSignin.value = false
  })
}
async function onHostedChange(value: string) {
  if (value === 'custom') {
    customApiOrigin.value = configuredOrigin.value.apiOrigin
    customPortalOrigin.value = configuredOrigin.value.portalOrigin
    return
  }
  await applyHosted()
}
</script>
<template>
  <el-dialog
    v-model="visible"
    :title="showingApi ? '自有 API 设置' : '接入 AI 模型服务'"
    :width="showingApi ? '520px' : '420px'"
    class="simpleLoginDialog"
    append-to-body
    :z-index="6200"
    :close-on-click-modal="false"
  >
    <el-alert v-if="task.error.value" :title="task.error.value" type="error" :closable="false" />
    <div class="loginOptions">
      <section v-if="showingApi" class="loginOption key-option">
        <el-button text size="small" :disabled="task.pending.value" @click="showOfficialLogin">
          返回 TOK 登录
        </el-button>
        <h2>使用自己的 Key</h2>
        <p class="modelState" aria-live="polite">{{ currentModelSummary }}</p>
        <form @submit.prevent="saveKey">
          <label
            >接口预设<el-select
              v-model="provider"
              aria-label="登录模型"
              popper-class="loginDialogSelectPopper"
              :disabled="task.pending.value"
            >
              <el-option
                v-for="(preset, id) in modelPresets"
                :key="id"
                :value="id"
                :label="preset.label"
              />
              <el-option value="custom" label="自定义 API（任意 OpenAI 兼容）" /> </el-select
          ></label>
          <label
            >API 地址<el-input
              v-model="baseUrl"
              aria-label="API 地址"
              placeholder="https://api.example.com/v1 或 http://127.0.0.1:11434/v1"
              autocomplete="url"
              :disabled="task.pending.value"
          /></label>
          <label>模型名称</label>
          <div class="modelPicker">
            <el-select
              v-model="modelName"
              aria-label="模型名称"
              popper-class="loginDialogSelectPopper"
              filterable
              allow-create
              default-first-option
              placeholder="获取列表后选择，也可手动输入"
              :disabled="task.pending.value"
            >
              <el-option
                v-for="model in availableModels"
                :key="model"
                :value="model"
                :label="model"
              />
            </el-select>
            <el-button
              aria-label="获取模型列表"
              title="获取可用模型"
              :loading="loadingModels"
              :disabled="task.pending.value || !baseUrl.trim()"
              @click="fetchModels"
            >
              <el-icon><Refresh /></el-icon>
            </el-button>
          </div>
          <label
            >API Key<span v-if="localEndpoint" class="keyHint">（本机端点可留空）</span
            ><span v-else-if="reusingSavedKey" class="keyHint">（已保存，可留空沿用）</span>
            <div class="keyField">
              <el-input
                v-model="apiKey"
                aria-label="登录 API Key"
                type="password"
                show-password
                autocomplete="off"
                :placeholder="
                  localEndpoint
                    ? '本机服务通常无需密钥'
                    : reusingSavedKey
                      ? '留空则沿用已保存的 Key'
                      : ''
                "
                :disabled="task.pending.value"
              />
              <el-button
                v-if="keySaved"
                native-type="button"
                size="small"
                aria-label="清除已保存的 API Key"
                :disabled="task.pending.value"
                @click="clearSavedKey"
                >清除已保存</el-button
              >
            </div></label
          >
          <p v-if="provider !== 'custom' && modelPresets[provider].hint" class="presetHint">
            {{ modelPresets[provider].hint }}
          </p>
          <div class="keyActions">
            <el-button
              native-type="submit"
              :loading="task.pending.value && !probing"
              :disabled="!formReady || task.pending.value || session.status === 'authorizing'"
              >保存并使用</el-button
            >
            <el-button
              native-type="button"
              aria-label="测试连接"
              :loading="probing"
              :disabled="!formReady || task.pending.value || session.status === 'authorizing'"
              @click="testConnection"
              >测试连接</el-button
            >
          </div>
          <p v-if="probeNotice" class="probeNotice" role="status">{{ probeNotice }}</p>
          <p v-if="saveNotice" class="saveNotice" role="status">{{ saveNotice }}</p>
        </form>
      </section>
      <section v-else class="loginOption serviceOption">
        <div class="serviceHeading">
          <h2>第三方托管服务</h2>
          <el-select
            v-model="hostedChoice"
            class="hostedSelect"
            aria-label="托管服务商"
            popper-class="loginDialogSelectPopper"
            :disabled="task.pending.value || session.status === 'authorizing'"
            @change="onHostedChange"
          >
            <el-option
              v-for="preset in hostedPresets"
              :key="preset.id"
              :value="preset.id"
              :label="preset.label"
            />
            <el-option value="custom" label="其他托管" />
          </el-select>
        </div>
        <template v-if="needsCustomOrigin">
          <div class="hostedPicker">
            <label
              >接口地址<el-input
                v-model="customApiOrigin"
                aria-label="托管接口地址"
                placeholder="https://api.example.com"
                :disabled="task.pending.value"
            /></label>
            <label
              >登录页地址<el-input
                v-model="customPortalOrigin"
                aria-label="托管登录页地址"
                placeholder="https://account.example.com"
                :disabled="task.pending.value"
            /></label>
            <el-button :disabled="task.pending.value" @click="applyHosted">使用该地址</el-button>
          </div>
        </template>
        <template v-if="session.status === 'authorizing'">
          <p>请在浏览器中完成 TOK 登录和授权</p>
          <p v-if="session.login">
            确认码 <strong>{{ session.login.userCode }}</strong>
          </p>
          <el-button :disabled="task.pending.value" @click="accountAction('managed-cancel-login')"
            >取消授权</el-button
          >
        </template>
        <template v-else-if="session.status === 'signed_in' && session.account">
          <p>{{ session.account.displayName }}</p>
          <dl class="accountQuota" aria-label="TOK 服务额度">
            <dt>总额度</dt>
            <dd>{{ session.account.trial.limit }} 次</dd>
            <dt>剩余额度</dt>
            <dd>{{ session.account.trial.remaining }} 次</dd>
            <dt>到期时间</dt>
            <dd>{{ quotaExpiry }}</dd>
          </dl>
          <div class="accountActions">
            <el-button
              v-if="managed.active.mode !== 'managed' || managed.restartRequired"
              type="primary"
              :disabled="task.pending.value"
              @click="enterAccount"
              >启用 TOK 服务</el-button
            >
            <el-button :disabled="task.pending.value" @click="accountAction('managed-logout')"
              >退出登录</el-button
            >
          </div>
        </template>
        <template v-else>
          <p class="officialCopy">
            授权后即可使用 AI 功能，无需配置 API。模型调用和 TOK 积分由第三方 TOK 平台提供和管理。
          </p>
          <el-alert
            v-if="session.message"
            :title="session.message"
            type="warning"
            :closable="false"
          />
          <el-button
            type="primary"
            :loading="task.pending.value"
            :disabled="!runtime.available"
            class="officialLoginButton"
            aria-label="在浏览器中登录 TOK"
            @click="login"
            >{{
              ['offline', 'expired', 'disabled'].includes(session.status)
                ? '重新登录 TOK'
                : '登录 TOK'
            }}</el-button
          >
        </template>
      </section>
    </div>
    <div v-if="showLocalKey && !showingApi && session.status !== 'authorizing'" class="apiEntry">
      <el-button size="small" :disabled="task.pending.value" @click="apiPage = true">
        自有 API 设置
      </el-button>
    </div>
  </el-dialog>
</template>
<style scoped>
:global(.simpleLoginDialog) {
  max-width: calc(100vw - 32px);
}
/**
 * 登录弹窗为了压过原生店铺页与工作台弹层，强制 `:z-index="6200"`；
 * Element Plus 下拉默认从 2000 级自增，会被 6200 的遮罩整个盖住，
 * 表现为「接口预设只有当前一项、点开看不到其它 API」。这里只抬高本弹窗内的下拉层。
 */
:global(.loginDialogSelectPopper) {
  z-index: 6300 !important;
}
.loginOptions {
  color: #25334d;
}
.loginOption {
  padding: 24px;
  border: 1px solid #e5e7ef;
  border-radius: 12px;
  min-width: 0;
}
.loginOption h2 {
  font-size: 18px;
  margin: 0 0 24px;
}
.loginOption form,
.loginOption label {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.loginOption form {
  gap: 20px;
}
.modelPicker {
  display: flex;
  gap: 8px;
}
/* 当前生效配置必须常驻可见：只靠按钮可用状态暗示"已配置"会让用户以为没生效。 */
.modelState {
  margin: -12px 0 0;
  padding: 8px 12px;
  border-radius: 8px;
  background: #f2f5fb;
  color: #4a5a72;
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.keyActions {
  display: flex;
  gap: 12px;
}
.keyActions .el-button {
  flex: 1;
  margin-left: 0;
}
.probeNotice,
.saveNotice {
  margin: -8px 0 0;
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 12px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.probeNotice {
  background: #edf7ee;
  color: #1f6b34;
}
.saveNotice {
  background: #eef3ff;
  color: #274b9f;
}
.keyHint {
  margin-left: 4px;
  color: #8a94a6;
  font-size: 12px;
  font-weight: 400;
}
/* Key 输入与「清除已保存」同一行：清空、换 Key、换厂商都不必去翻本机文件。 */
.keyField {
  display: flex;
  gap: 8px;
  align-items: center;
}
.keyField :deep(.el-input) {
  flex: 1;
}
.keyField .el-button {
  flex: 0 0 auto;
  margin-left: 0;
}
.presetHint {
  margin: -8px 0 0;
  color: #6b7789;
  font-size: 12px;
  line-height: 1.5;
}
.hostedPicker {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 20px;
  padding-bottom: 16px;
  border-bottom: 1px dashed #dfe7f5;
}
.hostedPicker label {
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 13px;
  color: #4a5a72;
}
.hostedPicker .el-button {
  align-self: flex-start;
}
.modelPicker :deep(.el-select) {
  flex: 1;
}
.serviceOption {
  background: #f5f8ff;
  border-color: #e3ebff;
}
.serviceHeading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 20px;
}
.serviceHeading h2 {
  margin: 0;
  white-space: nowrap;
}
.hostedSelect {
  width: 168px;
  flex: 0 0 auto;
}
.officialCopy {
  color: #53647b;
  line-height: 1.6;
  margin: 0 0 16px;
}
.loginOption .officialLoginButton {
  width: 100%;
  height: 44px;
  margin: 12px 0 0;
  border-radius: 8px;
  font-size: 15px;
  font-weight: 600;
  --el-button-bg-color: #3366ff;
  --el-button-border-color: #3366ff;
  --el-button-hover-bg-color: #2453e8;
  --el-button-hover-border-color: #2453e8;
}
.apiEntry {
  display: flex;
  justify-content: center;
  padding-top: 16px;
}
.apiEntry .el-button {
  min-height: 30px;
  border-radius: 7px;
}
.accountActions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.accountQuota {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 10px 16px;
  margin: 20px 0;
  font-size: 13px;
}
.accountQuota dt {
  color: #66718a;
}
.accountQuota dd {
  margin: 0;
  text-align: right;
  overflow-wrap: anywhere;
}
.accountActions .el-button {
  margin-left: 0;
}
</style>
