<script setup lang="ts">
import AppActionButton from '@/shared/ui/AppActionButton.vue'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useEngineShop } from '../../../shared/state/engine'
import { useOutletSetupShop } from '../setupShop'
import { useChore } from '../../../shared/ui/useChore'
import { simPlatformId } from '@/shared/contracts/simulation'
import { isMerchantWebPlatform, merchantWebEntries } from '@/shared/contracts/merchantWeb'
import { platformBrand } from '../../../shared/ui/platformLabel'
import { getDesktop } from '@/shared/platform/desktop'
const props = withDefaults(defineProps<{ modelValue?: boolean }>(), { modelValue: false })
const emit = defineEmits<{ 'update:modelValue': [visible: boolean] }>()
const runtime = useEngineShop()
const task = useChore()
const router = useRouter()
const setup = useOutletSetupShop()

const platform = ref('')
const createdId = ref('')
const showOptions = ref(false)
const storeName = ref('')
const simulated = computed(() => platform.value === simPlatformId)
const simAvailable = computed(() =>
  runtime.snapshot.capabilities.platforms.some((item) => item.id === simPlatformId),
)
const platformListing: { id: string; label: string; mode: string; addon?: string }[] = [
  { id: 'pdd-web', label: '多多店铺', mode: '网页' },
  ...merchantWebEntries.map((entry) => ({ ...entry, mode: '网页' })),
  { id: 'qianniu', label: '淘宝店铺', mode: '千牛客户端', addon: 'qianniu' },
  { id: 'xianyu', label: '闲鱼店铺', mode: '网页' },
]
const platforms = computed(() =>
  platformListing.map((item) => {
    const capability = runtime.snapshot.capabilities.platforms.find(
      (entry) => entry.id === (item.addon || item.id),
    )
    const availability =
      capability?.availability ?? (item.addon ? 'addon-missing' : capability ? 'ready' : 'disabled')
    const available = availability === 'ready'
    return {
      ...item,
      icon: platformBrand(item.id).icon,
      available,
      selectable: available || runtime.snapshot.capabilities.sourcePlatformDevelopment === true,
      fullyIntegrated: available && !isMerchantWebPlatform(item.id),
      availability,
      reason: capability?.reason ?? '',
    }
  }),
)
function statusText(item: (typeof platforms.value)[number]): string {
  if (item.fullyIntegrated) return '已开通'
  if (item.available) return '网页后台'
  // 千牛/京麦改为开源接入：不再有"加载项"，缺的是客户端本体或尚未开启 AI 接待。
  if (item.availability === 'addon-missing') return '未检测到客户端'
  if (item.availability === 'not-ready') return '待开启'
  return '未开通'
}
const selected = computed(() => platforms.value.find((item) => item.id === platform.value))
const usesMerchantWeb = computed(() => isMerchantWebPlatform(platform.value))
const acceptsStoreName = computed(
  () => simulated.value || platform.value === 'xianyu' || usesMerchantWeb.value,
)
const selectionLocked = computed(() => task.pending.value || Boolean(createdId.value))
const selectionLabel = computed(() =>
  simulated.value ? '本机模拟店铺' : (selected.value?.label ?? '请选择店铺平台'),
)
const storeNamePlaceholder = computed(() => {
  if (simulated.value) return '输入模拟店铺名称'
  if (platform.value === 'xianyu') return '留空后将从登录账号识别'
  return '输入店铺简称'
})
const canSubmit = computed(
  () =>
    runtime.available &&
    Boolean(runtime.snapshot.workspaceId) &&
    (Boolean(createdId.value) ||
      (simulated.value
        ? simAvailable.value && Boolean(storeName.value.trim())
        : Boolean(selected.value?.selectable))),
)

async function openGuide(id: string, event: MouseEvent) {
  const desktop = getDesktop()
  if (!desktop.isElectron) return
  event.preventDefault()
  try {
    await desktop.openExternal(guideUrl(id))
  } catch {
    task.error.value = '无法打开教程，请检查默认浏览器后重试'
  }
}
function guideUrl(id: string) {
  return 'https://balong.top/guides/store/' + encodeURIComponent(id) + '/'
}
let sketchRevision = 0
function reset() {
  sketchRevision++
  platform.value = ''
  showOptions.value = false
  storeName.value = ''
  createdId.value = ''
  task.error.value = ''
}
watch(
  () => props.modelValue,
  (visible) => {
    if (visible) reset()
  },
)
watch(() => runtime.snapshot.workspaceId, reset)
function choose(id: string) {
  const selectable =
    id === simPlatformId
      ? simAvailable.value
      : platforms.value.some((item) => item.id === id && item.selectable)
  if (selectionLocked.value || !selectable) return
  if (platform.value !== id) storeName.value = ''
  platform.value = id
  task.error.value = ''
}
function close() {
  if (!task.pending.value) emit('update:modelValue', false)
}
async function save() {
  if (!canSubmit.value || task.pending.value) return
  const version = sketchRevision
  const workspace = runtime.snapshot.workspaceId
  const current = () => version === sketchRevision && workspace === runtime.snapshot.workspaceId
  const ok = await task.run(async () => {
    if (!createdId.value) {
      const result = await runtime.run({
        action: 'addStore',
        values: {
          platform: platform.value,
          // 注册表要求闲鱼有非空名称；登录后由身份同步替换该占位名。
          ...(acceptsStoreName.value
            ? { storeName: storeName.value.trim() || selected.value?.label }
            : {}),
        },
      })
      if (!current()) throw new Error('工作区已切换，请重新选择平台')
      if (typeof result.data.id !== 'string' || !result.data.id)
        throw new Error('添加店铺未返回有效店铺编号')
      // 创建成功后保留编号，打开失败只重试打开，不重复建立店铺记录。
      createdId.value = result.data.id
      setup.registerOnboarding(createdId.value)
    }
    runtime.selectedStoreId = createdId.value
    try {
      await runtime.run({ action: 'openStore', storeId: createdId.value })
    } catch (error) {
      throw new Error(
        `店铺已添加，登录界面打开失败：${error instanceof Error ? error.message : String(error)}。可重试或从左侧店铺继续打开。`,
      )
    }
    if (!current()) throw new Error('工作区已切换，请在当前工作区重新打开店铺')
    await router.push('/')
    if (!current()) return
    // 先收起弹窗，再让主布局的呈现监听器显示平台，避免登录页覆盖弹窗。
    emit('update:modelValue', false)
    runtime.platformStoreId = usesMerchantWeb.value ? '' : createdId.value
  })
  if (ok && current() && (runtime.onboardingSupported || !usesMerchantWeb.value))
    setup.queueAfterLogin(createdId.value)
}
</script>
<template>
  <el-dialog
    :model-value="modelValue"
    class="addShopDialog"
    title="添加店铺"
    width="720px"
    align-center
    append-to-body
    :show-close="!task.pending.value"
    :close-on-click-modal="!task.pending.value"
    :close-on-press-escape="!task.pending.value"
    @update:model-value="close"
  >
    <form class="addShopForm" @submit.prevent="save">
      <div class="addShopBody">
        <h3>选择店铺平台</h3>
        <div class="addShopPlatformGrid" role="group" aria-label="店铺平台选择">
          <div v-for="item in platforms" :key="item.id" class="addShopPlatformOption">
            <button
              type="button"
              class="addShopPlatformCard"
              :data-platform="item.id"
              :aria-pressed="platform === item.id"
              :title="item.reason || undefined"
              :disabled="!item.selectable || selectionLocked"
              @click="choose(item.id)"
            >
              <img :src="item.icon" alt="" />
              <span class="addShopPlatformInfo">
                <strong>{{ item.label }}</strong>
                <span>{{ item.mode }}</span>
                <span class="addShopPlatformStatus" :class="{ isReady: item.fullyIntegrated }">
                  {{ statusText(item) }}
                </span>
              </span>
              <span class="addShopSelectionMark" aria-hidden="true"></span>
            </button>
            <a
              v-if="item.id === 'qianniu'"
              :href="guideUrl(item.id)"
              target="_blank"
              rel="noopener noreferrer"
              :aria-label="item.label + item.mode + '设置教程'"
              @click="openGuide(item.id, $event)"
              >设置教程 ↗</a
            >
          </div>
        </div>
        <p v-if="selected?.reason || usesMerchantWeb" class="addShopHint">
          {{ selected?.reason }}
          <span v-if="usesMerchantWeb">在独立网页登录，当前支持手动接待。</span>
        </p>
        <div v-if="simAvailable || acceptsStoreName" class="addShopOptions">
          <button
            type="button"
            class="addShopOptionsToggle"
            :disabled="selectionLocked"
            :aria-expanded="showOptions"
            @click="showOptions = !showOptions"
          >
            更多选项
          </button>
          <div v-if="showOptions" class="addShopOptionsPanel">
            <button
              v-if="simAvailable"
              type="button"
              class="addShopSimulator"
              aria-label="本机模拟店铺入口"
              :aria-pressed="simulated"
              :disabled="selectionLocked"
              @click="choose(simPlatformId)"
            >
              本机模拟店铺
            </button>
            <p v-if="simulated">模拟店铺仅用于本机演练。</p>
            <label v-if="acceptsStoreName">
              {{ simulated ? '模拟店铺名称' : '店铺名称（可选）' }}
              <el-input
                v-model="storeName"
                aria-label="店铺名称"
                maxlength="40"
                :disabled="selectionLocked"
                :placeholder="storeNamePlaceholder"
              />
            </label>
          </div>
        </div>
      </div>
      <div class="addShopFooter">
        <el-alert
          v-if="task.error.value"
          :title="task.error.value"
          type="error"
          :closable="false"
        />
        <div class="addShopActions">
          <span class="addShopSelection" aria-live="polite">{{ selectionLabel }}</span>
          <el-button aria-label="取消添加店铺" :disabled="task.pending.value" @click="close">
            取消
          </el-button>
          <AppActionButton
            native-type="submit"
            :loading="task.pending.value"
            :disabled="!canSubmit"
          >
            {{ createdId ? '重试打开' : '添加店铺' }}
          </AppActionButton>
        </div>
      </div>
    </form>
  </el-dialog>
</template>
<style src="../addShopDialog.css"></style>
