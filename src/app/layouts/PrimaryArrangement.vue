<script setup lang="ts">
import { isMerchantWebPlatform } from '@/shared/contracts/merchantWeb'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { isNavigationFailure, useRoute, useRouter } from 'vue-router'
import { Check, ZoomIn } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox, type InputInstance } from 'element-plus'
import BrandMark from '../../shared/ui/LabelMark.vue'
import TopComputeCapsule from '@/app/components/TopComputeCapsule.vue'
import GlassSelection from '@/shared/ui/GlassSelection.vue'
import SidebarFooter from '@/app/components/SidebarFooter.vue'
import IconHomeFilled from '../../UI/icons/GlyphHomeFilled.vue'
import IconArrowDown from '../../UI/icons/GlyphArrowDown.vue'
import IconShop from '../../UI/icons/GlyphOutlet.vue'
import AlertTicketIcon from '../../UI/icons/AlertTicketGlyph.vue'
import balongLogo from '@/UI/images/balong-logo.png'
import { alertTicketsName, receptionCenterName } from '../../shared/label'
import { workbenchTitlebarHeight } from '../../shared/workbenchViewport'
import IconSearch from '../../UI/icons/GlyphHunt.vue'
import IconMinus from '../../UI/icons/GlyphMinus.vue'
import IconFullScreen from '../../UI/icons/GlyphFullScreen.vue'
import IconClose from '../../UI/icons/GlyphShut.vue'
import { openKnowledgeManager } from '@/modules/knowledge'
import { LoginDialog, ManagedPauseDialog } from '@/modules/settings'
import { AddShopDialog, StoreSidebarCard, useOutletSetupShop } from '@/modules/shops'
import { getDesktop } from '@/shared/platform/desktop'
import { managedIssueMessage } from '../../shared/hostedIssue'
import { notifyUnavailable } from '@/shared/ui/feedback'
import { useEngineShop } from '../../shared/state/engine'
import { useChore } from '../../shared/ui/useChore'
import type { OnsiteShop } from '@/shared/contracts/backend'
import type { OutletPreferenceAction } from '../../shared/contracts/configurationPane'
import { useAssistLocation } from '@/app/useAssistLocation'
const router = useRouter(),
  route = useRoute(),
  desktop = getDesktop(),
  runtime = useEngineShop(),
  setup = useOutletSetupShop(),
  task = useChore()
const standaloneConfiguration = desktop.isConfigurationWindow === true
const useWindowsCaptionIcons =
  desktop.isElectron && !standaloneConfiguration && /^Win/.test(navigator.platform)
const windowMaximized = ref(false)
const maximizeLabel = computed(() =>
  useWindowsCaptionIcons ? (windowMaximized.value ? '还原' : '最大化') : '最大化或还原',
)
const configurationTip = computed(() =>
  desktop.showConfigurationWindowMenu && !standaloneConfiguration
    ? '管理店铺、知识库和接待设置。右键可在新窗口打开。'
    : '管理店铺、知识库和接待设置。',
)
const pendingReplyCount = computed(
  () => runtime.snapshot.review.replies.filter((reply) => reply.status === 'pending').length,
)
const handoffCount = computed(
  () =>
    runtime.snapshot.conversations.filter(
      (c) => c.handoffAlert === 'pending' || (!c.handoffAlert && c.status === 'handoff'),
    ).length,
)
const alertTicketsPath = '/float/assist'
const alertTicketsTip = '打开预警工单并靠右排列。'
const alertTicketsLabel = computed(() =>
  handoffCount.value
    ? `${alertTicketsName}，转人工待回复 ${handoffCount.value} 条`
    : alertTicketsName,
)
const zoomOptions = [75, 100, 125, 150, 175, 200]
const zoomPercent = ref(100)
const zoomMenuOpen = ref(false)
watch(
  () => runtime.platformStoreId,
  () => {
    zoomMenuOpen.value = false
    zoomPercent.value = 100
    if (runtime.platformStoreId && desktop.setStoreZoom) {
      void desktop
        .setStoreZoom({
          workspaceId: runtime.snapshot.workspaceId,
          storeId: runtime.platformStoreId,
          percent: 100,
        })
        .catch(() => {})
    }
  },
)
async function changeZoom(percent: unknown) {
  const storeId = runtime.platformStoreId
  if (!storeId || typeof percent !== 'number' || !zoomOptions.includes(percent)) return
  const workspaceId = runtime.snapshot.workspaceId
  await task.run(async () => {
    if (!desktop.setStoreZoom) throw Error('当前环境不支持网页缩放')
    const applied = await desktop.setStoreZoom({ workspaceId, storeId, percent })
    if (storeId === runtime.platformStoreId && workspaceId === runtime.snapshot.workspaceId)
      zoomPercent.value = applied
  })
}
const inConfigurationCenter = computed(
  () =>
    route.matched.some((record) => record.name === 'shopManage') ||
    route.name === 'knowledgeManager',
)
const showShopSidebar = computed(
  () => !standaloneConfiguration && !inConfigurationCenter.value && route.name !== 'shopRecharge',
)
watch(task.error, (message) => {
  if (message && !showShopSidebar.value) ElMessage.error(message)
})
const navigation = computed(() => [
  {
    label: receptionCenterName,
    path: '/',
    icon: IconHomeFilled,
    tip: `返回${receptionCenterName}。`,
  },
  { label: '配置中心', path: '/shop/manage', icon: IconShop, tip: configurationTip.value },
])
const activeNavigationPath = computed(() =>
  inConfigurationCenter.value ? '/shop/manage' : route.path,
)
useAssistLocation(route, router, runtime, (message) => {
  task.error.value = message
})
const sidebarCollapsed = ref(false),
  shopQuery = ref(''),
  shopSearchOpen = ref(false),
  shopStatus = ref('offline'),
  confirmingStoreLogout = ref(false),
  addShopVisible = ref(false),
  loginVisible = ref(false),
  loginApiVisible = ref(false),
  managedPauseVisible = ref(false),
  computeDetailsOpen = ref(false),
  rechargeNavigationWaiting = ref(false)
const shopSearchButton = ref<HTMLButtonElement>()
const shopSearchInput = ref<InputInstance>()

/**
 * 顶栏算力胶囊的账号入口：本机 Key 模式直接落在「自有 API 设置」，
 * 其余（未登录/需登录）仍从托管登录页开始。
 */
function openAccountDialog(api = false) {
  loginApiVisible.value = api
  loginVisible.value = true
}

async function toggleShopSearch() {
  shopSearchOpen.value = !shopSearchOpen.value
  if (!shopSearchOpen.value) {
    shopQuery.value = ''
    shopSearchButton.value?.focus()
    return
  }
  await nextTick()
  shopSearchInput.value?.focus()
}

watch(
  () => route.path,
  () => {
    computeDetailsOpen.value = false
  },
)
// 只跟随当前打开的店铺；其他店铺的心跳不应切换用户正在浏览的分组。
const onlinePlatformShop = computed(() => {
  const id = runtime.platformStoreId || runtime.selectedStoreId
  const shop = runtime.snapshot.stores.find((item) => item.id === id)
  return shop?.runtime.online ? shop.id : ''
})
watch(
  onlinePlatformShop,
  (id) => {
    if (id) shopStatus.value = 'online'
  },
  { immediate: true },
)
const offlineShops = computed(() => runtime.snapshot.stores.filter((shop) => !shop.runtime.online))
const shops = computed(() =>
  (shopStatus.value === 'online'
    ? runtime.snapshot.stores.filter((shop) => shop.runtime.online)
    : offlineShops.value
  ).filter((shop) =>
    [shop.storeName, shop.platformStoreName || '', shop.platform].some((value) =>
      value.includes(shopQuery.value),
    ),
  ),
)
const platformScreenShown = computed(
  () =>
    route.path === '/' &&
    Boolean(runtime.platformStoreId) &&
    runtime.snapshot.stores.some((s) => s.id === runtime.platformStoreId) &&
    !addShopVisible.value &&
    !loginVisible.value &&
    !managedPauseVisible.value &&
    !confirmingStoreLogout.value &&
    // The native WebContentsView would cover the renderer's quota dialog regardless of its CSS.
    !computeDetailsOpen.value &&
    !zoomMenuOpen.value &&
    !rechargeNavigationWaiting.value &&
    !setup.visible,
)
const canReturnHome = computed(() => !setup.onboardingPhase || setup.returnAvailable)
// 原生店铺网页会覆盖渲染层弹层，此时使用系统悬停提示。
const useNativeNavigationTip = computed(
  () => desktop.isElectron && !standaloneConfiguration && platformScreenShown.value,
)
watch(
  [
    () => runtime.platformStoreId,
    platformScreenShown,
    () => setup.onboardingPhase,
    () => setup.returnAvailable,
  ],
  ([storeId, visible]) => {
    if (standaloneConfiguration) return
    const presentation =
      setup.onboardingPhase === 'login' && !setup.returnAvailable
        ? runtime.presentStore(storeId, visible, 'onboarding-login')
        : runtime.presentStore(storeId, visible)
    void presentation.catch((error) => {
      task.error.value = error instanceof Error ? error.message : String(error)
    })
  },
  { immediate: true },
)
async function syncPaneMaximized() {
  try {
    windowMaximized.value = await desktop.isMaximized()
  } catch {
    // 窗口关闭期间桌面桥可能已断开。
  }
}
onMounted(() => {
  if (!useWindowsCaptionIcons) return
  void syncPaneMaximized()
  window.addEventListener('resize', syncPaneMaximized)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', syncPaneMaximized)
  if (!standaloneConfiguration) void runtime.presentStore('', false).catch(() => {})
})
async function windowAction(action: 'minimize' | 'toggleMaximize' | 'close') {
  if (standaloneConfiguration) return
  if (!desktop.isElectron) {
    notifyUnavailable('浏览器预览不支持窗口控制')
    return
  }
  try {
    if (action === 'toggleMaximize') {
      windowMaximized.value = await desktop.toggleMaximize()
    } else {
      await desktop[action]()
    }
  } catch {
    notifyUnavailable('窗口操作失败')
  }
}
async function openShop(shop: OnsiteShop) {
  sidebarCollapsed.value = false
  if (setup.visible && setup.onboardingPhase && setup.storeId === shop.id) return
  if (setup.visible || (setup.storeId && setup.storeId !== shop.id)) setup.dismiss()
  const workspace = runtime.snapshot.workspaceId
  await task.run(async () => {
    // 知识库可能因草稿未保存而阻止离开；取消导航时不能打开原生店铺页覆盖编辑器。
    const navigation = await router.push('/')
    if (isNavigationFailure(navigation) && route.path !== '/') return
    if (route.path !== '/' || workspace !== runtime.snapshot.workspaceId) return
    runtime.selectedStoreId = shop.id
    const firstUnlock = !shop.runtime.open
    await runtime.run({ action: 'open-store', storeId: shop.id })
    if (
      workspace !== runtime.snapshot.workspaceId ||
      runtime.selectedStoreId !== shop.id ||
      !runtime.snapshot.stores.some((item) => item.id === shop.id)
    )
      return
    if (isMerchantWebPlatform(shop.platform)) {
      runtime.platformStoreId = ''
      return
    }
    // 仅首次点击源码 GM 创建的模拟验收店时进入正常新店引导；真实店铺不受影响。
    if (firstUnlock && shop.developerSimulation && !setup.visible) setup.queueAfterLogin(shop.id)
    if (route.path !== '/') {
      await runtime.presentStore(shop.id, false)
      return
    }
    if (workspace !== runtime.snapshot.workspaceId || runtime.selectedStoreId !== shop.id) return
    runtime.platformStoreId = shop.id
    await runtime.presentStore(shop.id, platformScreenShown.value)
  })
}
async function openOnboarding(shop: OnsiteShop, action?: OutletPreferenceAction) {
  const workspace = runtime.snapshot.workspaceId
  await openShop(shop)
  if (
    route.path === '/' &&
    runtime.selectedStoreId === shop.id &&
    runtime.snapshot.workspaceId === workspace
  ) {
    if (action) setup.openBasicSettings(shop.id, action)
    else setup.resumeOnboarding(shop.id)
  }
}
function openBasicSettings(shop: OnsiteShop, action: OutletPreferenceAction = 'basic-settings') {
  if (runtime.onboardingSupported) return openOnboarding(shop, action)
  setup.openBasicSettings(shop.id, action)
}
async function closeShop(shop: OnsiteShop) {
  if (setup.storeId === shop.id) setup.dismiss()
  const workspace = runtime.snapshot.workspaceId
  await task.run(async () => {
    if (runtime.platformStoreId === shop.id) runtime.platformStoreId = ''
    const result = await runtime.run({ action: 'close-store', storeId: shop.id })
    if (workspace === runtime.snapshot.workspaceId) task.message.value = result.message
  })
}
async function loginAllStores() {
  await task.run(async () => {
    const workspaceId = runtime.snapshot.workspaceId
    const targets = offlineShops.value.map(({ id }) => id)
    const ready = new Set<string>()
    const failures: string[] = []
    for (const id of targets) {
      if (workspaceId !== runtime.snapshot.workspaceId) return
      const shop = runtime.snapshot.stores.find((item) => item.id === id)
      if (!shop) continue
      try {
        if (!shop.runtime.open && !shop.runtime.online)
          await runtime.run({ action: 'open-store', storeId: id })
        ready.add(id)
      } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error))
      }
    }
    if (workspaceId !== runtime.snapshot.workspaceId) return
    // Show one login page at a time in the main pane; users can switch stores from the list.
    const pendingLogin = offlineShops.value.find(
      (shop) => ready.has(shop.id) && shop.runtime.open && !isMerchantWebPlatform(shop.platform),
    )
    if (pendingLogin && route.path === '/' && !setup.visible) {
      runtime.selectedStoreId = pendingLogin.id
      runtime.platformStoreId = pendingLogin.id
    }
    if (ready.size)
      task.message.value = `已打开 ${ready.size}/${targets.length} 家店铺，请完成需要的登录验证`
    if (failures.length) task.error.value = `${failures.length} 家店铺打开失败：${failures[0]}`
  })
}

async function logoutAllStores() {
  await task.run(async () => {
    const workspaceId = runtime.snapshot.workspaceId
    confirmingStoreLogout.value = true
    try {
      const confirmed = await ElMessageBox.confirm(
        '所有店铺将关闭并退出登录，AI 接待会停止。下次打开店铺时需要重新登录。',
        '全部退出',
        { confirmButtonText: '全部退出', cancelButtonText: '取消', type: 'warning' },
      ).then(
        () => true,
        () => false,
      )
      if (!confirmed || workspaceId !== runtime.snapshot.workspaceId) return
      runtime.platformStoreId = ''
      if (setup.visible) setup.dismiss()
      const result = await runtime.run({ action: 'batch', values: { operation: 'close' } })
      if (workspaceId !== runtime.snapshot.workspaceId) return
      shopStatus.value = 'offline'
      task.message.value = result.message
      const data = result.data as { results?: { ok: boolean; message?: string }[] }
      const failed = data.results?.filter((row) => !row.ok) ?? []
      if (failed.length)
        task.error.value = `${failed.length} 家店铺退出失败：${failed[0].message || '请重试'}`
    } finally {
      confirmingStoreLogout.value = false
    }
  })
}

async function setAi(shop: OnsiteShop) {
  const abortReinstate =
    shop.aiRestore?.desiredEnabled && ['waiting', 'restoring'].includes(shop.aiRestore.status)
  const enabled = !shop.aiEnabled && !abortReinstate
  if (enabled && runtime.snapshot.modelIssue) {
    managedPauseVisible.value = true
    return
  }
  await task.run(async () => {
    const r = await runtime.run({
      action: 'set-ai',
      storeId: shop.id,
      values: { enabled },
    })
    task.message.value = r.message
  })
}
const aiEnabledCount = computed(
  () => runtime.snapshot.stores.filter((shop) => shop.aiEnabled).length,
)
const canEnableAi = (shop: OnsiteShop) =>
  !shop.aiEnabled &&
  shop.runtime.open &&
  shop.runtime.online &&
  shop.runtime.authenticated === true &&
  !shop.runtime.identityError
const canEnableAllAi = computed(() => runtime.snapshot.stores.some(canEnableAi))

async function setAllAi(enabled: boolean) {
  if (enabled && runtime.snapshot.modelIssue) {
    managedPauseVisible.value = true
    return
  }
  await task.run(async () => {
    if (!enabled) {
      const result = await runtime.run({ action: 'batch', values: { operation: 'disable' } })
      task.message.value = result.message
      return
    }
    const workspace = runtime.snapshot.workspaceId
    const targets = runtime.snapshot.stores.filter(canEnableAi)
    let succeeded = 0
    let firstFault = ''
    for (const { id } of targets) {
      if (workspace !== runtime.snapshot.workspaceId) return
      const shop = runtime.snapshot.stores.find((item) => item.id === id)
      if (!shop || !canEnableAi(shop)) continue
      try {
        await runtime.run({ action: 'set-ai', storeId: id, values: { enabled: true } })
        succeeded++
      } catch (error) {
        firstFault ||= error instanceof Error ? error.message : String(error)
      }
    }
    if (workspace === runtime.snapshot.workspaceId)
      task.message.value =
        succeeded === targets.length
          ? `已开启 ${succeeded} 家店铺的 AI`
          : `已开启 ${succeeded}/${targets.length} 家店铺的 AI${firstFault ? `：${firstFault}` : ''}`
  })
}
async function openLogs() {
  await task.run(async () => {
    await runtime.run({ action: 'open-reply-monitor' })
  })
}
async function setSendMode(shop: OnsiteShop, mode: 'review' | 'auto') {
  await task.run(async () => {
    const result = await runtime.run({
      action: 'set-store-send-mode',
      values: { storeId: shop.id, mode },
    })
    task.message.value = result.message
  })
}
async function openBackend(shop: OnsiteShop) {
  await task.run(async () => {
    const result = await runtime.run({ action: 'open-store-backend', storeId: shop.id })
    task.message.value = result.message
  })
}
async function openRecharge() {
  rechargeNavigationWaiting.value = true
  try {
    await navigate('/shop/recharge')
  } finally {
    rechargeNavigationWaiting.value = false
  }
}
async function navigate(path: string) {
  if (standaloneConfiguration && path === '/') {
    await task.run(async () => {
      if (!desktop.openConfigurationWorkbench) throw Error('主工作台尚未就绪')
      await desktop.openConfigurationWorkbench({
        action: 'home',
        workspaceId: runtime.snapshot.workspaceId,
      })
    })
    return
  }
  if (path === '/' && (!canReturnHome.value || task.pending.value)) return
  if (setup.visible) {
    if (path === '/') setup.dismiss()
    else setup.pauseForConfiguration()
  }
  if (path !== alertTicketsPath || !desktop.isElectron) {
    await router.push(path)
    // 首页和店铺工作台共用路由，清除展示目标即可保留店铺连接和接待状态。
    if (path === '/' && route.path === '/') runtime.platformStoreId = ''
    return
  }
  await task.run(async () => {
    if (!desktop.openAssist) throw new Error('辅助中心窗口尚未接入，请更新桌面程序')
    await desktop.openAssist()
  })
}
function configurationMenu(event: MouseEvent, path: string) {
  if (path !== '/shop/manage' || standaloneConfiguration || !desktop.showConfigurationWindowMenu)
    return
  event.preventDefault()
  event.stopPropagation()
  void desktop.showConfigurationWindowMenu().catch(() => {
    task.error.value = '无法打开配置中心菜单，请重试'
  })
}

if (!standaloneConfiguration) {
  watch(
    () => runtime.configurationWorkbenchRequest,
    (request) => {
      if (!request) return
      runtime.configurationWorkbenchRequest = undefined
      if (request.workspaceId !== runtime.snapshot.workspaceId) {
        task.error.value = '工作区已切换，请重新操作'
        return
      }
      if ('storeId' in request) {
        const shop = runtime.snapshot.stores.find((store) => store.id === request.storeId)
        if (!shop) {
          task.error.value = '店铺已移除，请刷新后重试'
        } else if (request.action === 'connect') void openShop(shop)
        else if (request.action === 'resume-onboarding') void openOnboarding(shop)
        else void openBasicSettings(shop, request.action)
      } else if (request.action === 'add-shop') addShopVisible.value = true
      else void navigate('/')
    },
    { immediate: true },
  )
}
</script>
<template>
  <div
    class="workbenchShell"
    :style="{ '--workbenchDesktopTitlebarHeight': workbenchTitlebarHeight + 'px' }"
    :class="{
      sidebarCollapsed: sidebarCollapsed,
      setupIntroView:
        setup.visible &&
        setup.onboardingPhase === 'settings' &&
        setup.step === 0 &&
        !setup.viewingOnboardingProducts,
    }"
  >
    <header class="workbenchTitlebar">
      <div class="topBrandBlock">
        <button
          type="button"
          class="brandHomeButton"
          aria-label="巴龙AI电商客服，返回主界面"
          title="返回主界面"
          :disabled="!standaloneConfiguration && (!canReturnHome || task.pending.value)"
          data-no-drag
          @click="navigate('/')"
        >
          <BrandMark size="md" />
        </button>
      </div>
      <div
        class="titlebarDragRegion"
        :class="{ nativeDrag: !standaloneConfiguration }"
        aria-hidden="true"
      ></div>
      <div class="topHeaderCapsule workbenchGlassMaterial">
        <nav class="topNavigation workbenchGlassTrack">
          <GlassSelection :active-key="activeNavigationPath" />
          <el-tooltip
            v-for="item in navigation"
            :key="item.path"
            :content="item.tip"
            :disabled="useNativeNavigationTip"
            :trigger="['hover', 'focus']"
            :trigger-keys="[]"
            :show-after="300"
            :hide-after="0"
            :enterable="false"
            placement="bottom"
          >
            <button
              type="button"
              :class="{ active: activeNavigationPath === item.path }"
              :aria-current="activeNavigationPath === item.path ? 'page' : undefined"
              :aria-label="item.label"
              :title="useNativeNavigationTip ? item.tip : undefined"
              :aria-haspopup="
                item.path === '/shop/manage' &&
                !standaloneConfiguration &&
                desktop.showConfigurationWindowMenu
                  ? 'menu'
                  : undefined
              "
              @click="navigate(item.path)"
              @contextmenu="configurationMenu($event, item.path)"
            >
              <el-icon class="navIcon"><component :is="item.icon" /></el-icon>
              <span>{{ item.label }}</span>
            </button>
          </el-tooltip>
        </nav>
        <TopComputeCapsule
          v-model:open="computeDetailsOpen"
          @recharge="openRecharge"
          @login="openAccountDialog"
        />
      </div>
      <div class="topActions">
        <el-tooltip
          :content="alertTicketsTip"
          :disabled="useNativeNavigationTip"
          :trigger="['hover', 'focus']"
          :trigger-keys="[]"
          :show-after="300"
          :hide-after="0"
          :enterable="false"
          placement="bottom"
        >
          <button
            type="button"
            class="titlebarAlertButton"
            :aria-current="route.path === alertTicketsPath ? 'page' : undefined"
            :aria-label="alertTicketsLabel"
            :title="useNativeNavigationTip ? alertTicketsTip : undefined"
            data-no-drag
            @click="navigate(alertTicketsPath)"
          >
            <AlertTicketIcon class="titlebarAlertIcon" />
            <span>{{ alertTicketsName }}</span>
            <strong v-if="handoffCount" class="handoffCount" aria-hidden="true">
              {{ handoffCount > 99 ? '99+' : handoffCount }}
            </strong>
          </button>
        </el-tooltip>
        <el-dropdown
          v-if="runtime.platformStoreId"
          trigger="click"
          placement="bottom-end"
          popper-class="platformZoomMenu"
          :disabled="task.pending.value"
          @command="changeZoom"
          @visible-change="zoomMenuOpen = $event"
        >
          <button
            type="button"
            class="platformZoomTrigger"
            :class="{ 'is-open': zoomMenuOpen }"
            :aria-label="`平台网页缩放，当前 ${zoomPercent}%`"
            :disabled="task.pending.value"
            title="平台网页缩放"
            data-no-drag
          >
            <ZoomIn class="platformZoomIcon" aria-hidden="true" />
            <span class="platformZoomLabel">网页缩放</span>
            <span>{{ zoomPercent }}%</span>
            <IconArrowDown class="platformZoomChevron" aria-hidden="true" />
          </button>
          <template #dropdown>
            <el-dropdown-menu aria-label="网页缩放选项">
              <el-dropdown-item
                v-for="percent in zoomOptions"
                :key="percent"
                :command="percent"
                :class="{ platformZoomSelected: percent === zoomPercent }"
                :aria-label="percent === zoomPercent ? `当前缩放 ${percent}%` : undefined"
              >
                <span>{{ percent }}%</span>
                <span v-if="percent === 100" class="platformZoomDefault">原始</span>
                <Check
                  v-if="percent === zoomPercent"
                  class="platformZoomCheck"
                  aria-hidden="true"
                />
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <div v-if="!standaloneConfiguration" class="windowControls" data-no-drag>
          <button aria-label="最小化" title="最小化" @click="windowAction('minimize')">
            <span v-if="useWindowsCaptionIcons" class="windowsCaptionIcon" aria-hidden="true"
              >&#xE921;</span
            >
            <el-icon v-else><IconMinus /></el-icon></button
          ><button
            :aria-label="maximizeLabel"
            :title="maximizeLabel"
            @click="windowAction('toggleMaximize')"
          >
            <span v-if="useWindowsCaptionIcons" class="windowsCaptionIcon" aria-hidden="true">{{
              windowMaximized ? '\uE923' : '\uE922'
            }}</span>
            <el-icon v-else><IconFullScreen /></el-icon></button
          ><button class="close" aria-label="关闭" title="关闭" @click="windowAction('close')">
            <span v-if="useWindowsCaptionIcons" class="windowsCaptionIcon" aria-hidden="true"
              >&#xE8BB;</span
            >
            <el-icon v-else><IconClose /></el-icon>
          </button>
        </div>
      </div>
    </header>
    <div class="workbenchBody">
      <aside
        v-show="showShopSidebar"
        :class="['storeSidebar myPlatform', { 'is-collapsed': sidebarCollapsed }]"
      >
        <el-alert
          v-if="runtime.snapshot.modelIssue"
          title="AI 接待已暂停"
          type="error"
          show-icon
          :closable="false"
        >
          <p>{{ managedIssueMessage(runtime.snapshot.modelIssue) }}</p>
          <el-button size="small" @click="managedPauseVisible = true">查看原因</el-button>
        </el-alert>
        <el-alert
          v-if="task.error.value || runtime.error"
          :title="task.error.value || runtime.error"
          type="error"
          :closable="true"
          @close="task.error.value = ''"
        />
        <el-alert
          v-if="task.message.value"
          :title="task.message.value"
          type="success"
          show-icon
          @close="task.message.value = ''"
        />
        <div v-show="!sidebarCollapsed" class="sidebarShopToolbar">
          <div
            class="storeTabs platformTabs workbenchGlassMaterial workbenchGlassTrack"
            role="tablist"
            aria-label="店铺状态筛选"
          >
            <GlassSelection :active-key="shopStatus" />
            <button
              v-for="status in ['online', 'offline']"
              :key="status"
              role="tab"
              :aria-selected="shopStatus === status"
              :class="{ active: shopStatus === status }"
              @click="shopStatus = status"
            >
              <span class="storeTabLabel">{{ status === 'online' ? '在线' : '未登录' }}</span
              ><span class="storeTabCount">{{
                runtime.snapshot.stores.filter((s) =>
                  status === 'online' ? s.runtime.online : !s.runtime.online,
                ).length
              }}</span>
            </button>
          </div>
          <button
            ref="shopSearchButton"
            type="button"
            class="sidebarShopSearchToggle"
            aria-label="搜索店铺"
            title="搜索店铺"
            aria-controls="sidebar-shop-search"
            :aria-expanded="shopSearchOpen"
            @click="toggleShopSearch"
          >
            <IconSearch />
          </button>
        </div>
        <div
          v-show="!sidebarCollapsed && shopSearchOpen"
          id="sidebar-shop-search"
          class="sidebarShopSearch"
          @keydown.esc.stop.prevent="toggleShopSearch"
        >
          <el-input
            ref="shopSearchInput"
            v-model="shopQuery"
            aria-label="搜索账号或平台"
            clearable
            placeholder="搜索账号 / 平台"
            :prefix-icon="IconSearch"
          />
        </div>
        <div
          v-if="!sidebarCollapsed && shopStatus === 'online'"
          class="sidebarAiControls"
          role="group"
          aria-label="店铺 AI 批量操作"
        >
          <span role="status">{{ aiEnabledCount }} 家店铺 AI 已开启</span>
          <button
            type="button"
            :disabled="task.pending.value || !canEnableAllAi"
            title="开启已登录在线店铺的 AI"
            @click="setAllAi(true)"
          >
            全部开启 AI
          </button>
          <button
            type="button"
            class="stopAi"
            :disabled="task.pending.value || !runtime.snapshot.stores.length"
            @click="setAllAi(false)"
          >
            全部关闭 AI
          </button>
        </div>
        <div
          v-else-if="!sidebarCollapsed"
          class="sidebarAiControls"
          role="group"
          aria-label="店铺批量登录与退出"
        >
          <span role="status">{{ offlineShops.length }} 家店铺未登录</span>
          <button
            type="button"
            :disabled="task.pending.value || !offlineShops.length"
            @click="loginAllStores"
          >
            全部登录
          </button>
          <button
            type="button"
            class="stopAi"
            :disabled="task.pending.value || !runtime.snapshot.stores.length"
            @click="logoutAllStores"
          >
            全部退出
          </button>
        </div>
        <div v-show="!sidebarCollapsed" class="storeList">
          <div v-if="!shops.length" class="storeListEmpty">
            <img
              v-if="shopStatus === 'online'"
              class="storeListEmptyLogo"
              :src="balongLogo"
              alt=""
              width="44"
              height="44"
            />
            <p>{{ shopStatus === 'online' ? '暂无在线店铺' : '暂无未登录店铺' }}</p>
            <button @click="addShopVisible = true">添加店铺</button>
          </div>
          <StoreSidebarCard
            v-for="shop in shops"
            :key="shop.id"
            :shop="shop"
            :onboarding-pending="
              setup.hasPendingOnboarding(shop.id) &&
              !(setup.storeId === shop.id && setup.onboardingPhase && !setup.returnAvailable)
            "
            :pause-reason="managedIssueMessage(runtime.snapshot.modelIssue)"
            :selected="runtime.platformStoreId === shop.id"
            :busy="task.pending.value"
            @open="openShop(shop)"
            @toggle-ai="setAi(shop)"
            @show-pause-reason="managedPauseVisible = true"
            @send-mode="setSendMode(shop, $event)"
            @onboarding="openOnboarding(shop)"
            @setup="openBasicSettings(shop)"
            @import-knowledge="task.run(() => openKnowledgeManager(shop.id))"
            @settings="notifyUnavailable('店铺设置入口已预留，功能暂未接入')"
            @backend="openBackend(shop)"
            @close="closeShop(shop)"
          />
        </div>
        <button
          class="sidebarCollapse"
          :disabled="Boolean(runtime.platformStoreId) || setup.visible"
          :aria-expanded="!sidebarCollapsed"
          title="折叠或展开店铺栏"
          @click="sidebarCollapsed = !sidebarCollapsed"
        >
          {{ sidebarCollapsed ? '›' : '‹' }}
        </button>
        <SidebarFooter
          :pending-count="pendingReplyCount"
          :monitor-busy="task.pending.value"
          @reply-monitor="openLogs"
        />
      </aside>
      <main class="workbenchMain" :inert="setup.visible">
        <router-view />
      </main>
    </div>
    <LoginDialog v-model="loginVisible" :initial-api="loginApiVisible" />
    <ManagedPauseDialog v-model="managedPauseVisible" />
    <AddShopDialog v-model="addShopVisible" />
  </div>
</template>
<style scoped>
.windowsCaptionIcon {
  font:
    10px / 1 'Segoe Fluent Icons',
    'Segoe MDL2 Assets';
}

.titlebarDragRegion.nativeDrag {
  /* 原生标题栏移动保留窗口尺寸，避免 Windows 显示缩放下连续 setPosition 改变外框。 */
  -webkit-app-region: drag;
  app-region: drag;
}

.brandHomeButton {
  -webkit-app-region: no-drag;
  display: block;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  white-space: nowrap;
}
.brandHomeButton:enabled {
  cursor: pointer;
}

.titlebarAlertButton,
.platformZoomTrigger {
  -webkit-app-region: no-drag;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 9px;
  border: 1px solid #dbe4f0;
  border-radius: 8px;
  background: #f5f8fd;
  color: #344963;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}
.titlebarAlertButton {
  border-color: var(--consoleBorder);
  background: var(--desktopToolbar);
  color: var(--consoleText);
  white-space: nowrap;
}
.titlebarAlertIcon {
  font-size: 15px;
}

.platformZoomLabel {
  white-space: nowrap;
  font-weight: 500;
}
.titlebarAlertButton:hover,
.titlebarAlertButton[aria-current='page'],
.platformZoomTrigger:enabled:hover,
.platformZoomTrigger.is-open {
  border-color: #c8d9fa;
  background: #eaf2ff;
  color: #2456d8;
}
.brandHomeButton:focus-visible,
.titlebarAlertButton:focus-visible,
.platformZoomTrigger:focus-visible {
  outline: 2px solid #3e6cdb;
  outline-offset: 2px;
}
.platformZoomTrigger:disabled {
  opacity: 0.55;
  cursor: default;
}
.platformZoomIcon,
.platformZoomChevron,
.platformZoomCheck {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
}
@media (max-width: 1280px) {
  .platformZoomLabel {
    display: none;
  }
}
.platformZoomChevron {
  width: 11px;
  height: 11px;
  color: #647791;
}
:global(.platformZoomMenu.el-popper) {
  z-index: 5400 !important;
  border-color: #dce6f4;
  border-radius: 9px;
}
:global(.platformZoomMenu .el-dropdown-menu) {
  min-width: 112px;
  padding: 5px;
}
:global(.platformZoomMenu .el-dropdown-menu__item) {
  gap: 7px;
  height: 32px;
  padding: 0 9px;
  border-radius: 5px;
  font-variant-numeric: tabular-nums;
}
:global(.platformZoomMenu .platformZoomSelected) {
  background: #edf3ff;
  color: #2456d8;
  font-weight: 600;
}
.platformZoomDefault {
  color: #63748a;
  font-size: 11px;
}
.platformZoomCheck {
  margin-left: auto;
}

.sidebarShopToolbar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
  margin: 8px 8px 6px;
}
.sidebarShopToolbar .storeTabs {
  flex: 1;
  min-width: 0;
  margin: 0;
}
.sidebarShopSearchToggle {
  display: grid;
  flex: 0 0 34px;
  height: 34px;
  place-items: center;
  padding: 0;
  border: 1px solid var(--consoleBorder);
  border-radius: 50%;
  color: var(--workbenchSecondaryText, #53647b);
  background: #f8faff;
  box-shadow: inset 0 1px 0 #fff;
  cursor: pointer;
}
.sidebarShopSearchToggle:hover,
.sidebarShopSearchToggle[aria-expanded='true'] {
  color: var(--consoleBlueDeep);
  background: var(--consoleBlueSoft);
}
.sidebarShopSearchToggle:focus-visible {
  outline: 2px solid var(--consoleBlue);
  outline-offset: 2px;
}
.sidebarShopSearchToggle svg {
  width: 16px;
  height: 16px;
}
.sidebarShopSearch {
  flex: none;
  margin: 8px 8px 6px;
}
.sidebarShopSearch :deep(.el-input__wrapper) {
  min-height: 36px;
  padding: 0 10px;
  border-radius: 9px;
  background: #f7f8fa;
  box-shadow: 0 0 0 1px #e2e7f0 inset;
}
.sidebarShopSearch :deep(.el-input__wrapper.is-focus) {
  background: #fff;
  box-shadow: 0 0 0 1px #3366ff inset;
}

.storeListEmptyLogo {
  object-fit: contain;
}

.sidebarAiControls {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  font-size: 12px;
  color: #53647b;
}
.sidebarAiControls span {
  flex: 1 0 auto;
}
.sidebarAiControls button {
  padding: 4px 6px;
  border: 1px solid #cbd9ff;
  border-radius: 7px;
  background: #edf2ff;
  color: #2453e8;
  font-size: 11px;
  cursor: pointer;
}
.sidebarAiControls .stopAi {
  border-color: #e9c5c9;
  background: #fff6f7;
  color: #a72c3c;
}
.sidebarAiControls button:disabled {
  opacity: 0.55;
  cursor: default;
}

.setupIntroView .sidebarAiControls {
  gap: 10px;
  padding-block: 10px;
}
.setupIntroView .sidebarAiControls span {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
.setupIntroView .sidebarAiControls button {
  flex: 1;
  min-height: 30px;
}
.setupIntroView .sidebarAiControls .stopAi {
  border-color: #d6dfe9;
  background: #fff;
  color: #33445d;
}

/* 低窗口优先保证店铺列表可滚动，footer 在自身高度内滚动而不是压住列表。 */
.storeList {
  min-height: 64px;
}
.workbenchMain {
  flex: 1;
  min-width: 0;
  overflow: auto;
}
.sidebarCollapse {
  position: absolute;
  right: -8px;
  top: 48%;
  border: 0;
  border-radius: 6px;
  background: #edf5ff;
  color: #6698d9;
  z-index: 2;
}
.storeSidebar {
  position: relative;
}
</style>

<style scoped>
.handoffCount {
  border-radius: 10px;
  padding: 1px 6px;
  color: white;
  background: #bd372b;
  font-size: 12px;
  line-height: 16px;
}
</style>
