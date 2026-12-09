<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import type { ConfigurationWorkbenchAsk } from '../shared/contracts/configurationPane'
import { getDesktop } from '@/shared/platform/desktop'
import { useEngineShop } from '../shared/state/engine'
import { ShopSetupGuide, ShopOnboardingGuide, useOutletSetupShop } from '@/modules/shops'
const runtime = useEngineShop()
const setup = useOutletSetupShop()
const router = useRouter()
const desktop = getDesktop()
const openingSource = ref(false)
const sourceSettingsLabel = {
  'basic-settings': '前往来源店铺的基础设置',
  'reception-settings': '前往来源店铺的基础设置',
  'transfer-settings': '前往来源店铺的转人工设置',
  'welcome-settings': '前往来源店铺的进店欢迎',
}
const sourceShop = computed(() =>
  runtime.snapshot.stores.find((shop) => shop.id === runtime.lockedConfigSource?.id),
)

async function openSourceSettings() {
  const sourceId = sourceShop.value?.id
  const workspaceId = runtime.snapshot.workspaceId
  const action = runtime.lockedConfigAction
  if (!sourceId || !workspaceId || openingSource.value || setup.settingsNavigationBusy) return
  openingSource.value = true
  try {
    if (
      !desktop.isConfigurationWindow &&
      !router.currentRoute.value.matched.some((record) => record.path === '/')
    )
      await router.push('/')
    if (
      runtime.snapshot.workspaceId !== workspaceId ||
      sourceShop.value?.id !== sourceId ||
      setup.settingsNavigationBusy
    )
      return
    const request: ConfigurationWorkbenchAsk = {
      action,
      workspaceId,
      storeId: sourceId,
    }
    // 延续触发复用提示时的设置入口，来源店铺仍由用户确认后打开。
    if (desktop.isConfigurationWindow) {
      if (!desktop.openConfigurationWorkbench) throw Error('主工作台尚未就绪')
      await desktop.openConfigurationWorkbench(request)
    } else {
      if (!router.currentRoute.value.matched.some((record) => record.path === '/')) return
      runtime.configurationWorkbenchRequest = request
    }
    runtime.closeShopConfigLock()
  } catch {
    ElMessage.error('无法打开来源店铺的基础设置，请重试')
  } finally {
    openingSource.value = false
  }
}
</script>
<template>
  <div class="applicationPage"><router-view /></div>
  <ShopSetupGuide />
  <ShopOnboardingGuide />
  <el-dialog
    append-to-body
    destroy-on-close
    :z-index="5300"
    :model-value="!!runtime.lockedConfigSource"
    title="无法修改店铺配置"
    width="min(480px, 92vw)"
    @close="runtime.closeShopConfigLock()"
  >
    <p>本店正在复用「{{ runtime.lockedConfigSource?.name }}」的基础设置。</p>
    <p>
      如果要单独修改本店，请在「开始配置」点击「取消复用」。取消后会保留当前配置，之后可在本店独立修改。
    </p>
    <p v-if="!sourceShop">找不到来源店铺，请刷新店铺列表后重试。</p>
    <template #footer>
      <el-button @click="runtime.closeShopConfigLock()">我知道了</el-button>
      <el-button
        v-if="sourceShop"
        type="primary"
        :disabled="setup.settingsNavigationBusy"
        :loading="openingSource"
        @click="openSourceSettings"
        >{{ sourceSettingsLabel[runtime.lockedConfigAction] }}</el-button
      >
    </template>
  </el-dialog>
</template>
<style scoped>
.applicationPage {
  height: 100%;
  min-height: 0;
}
</style>
