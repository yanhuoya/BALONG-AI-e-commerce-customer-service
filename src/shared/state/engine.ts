import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { getBackendRelay } from '../platform/backend'
import { emptyStill, type DesktopCommandEntry } from '../contracts/backend'
import type {
  ConfigurationWorkbenchAsk,
  OutletPreferenceAction,
} from '../contracts/configurationPane'

/** 跨页面只共享真实快照与店铺选择，表单草稿属于各业务模块。 */
export const useEngineShop = defineStore('local-runtime', () => {
  const snapshot = ref(emptyStill()),
    loading = ref(false),
    error = ref(''),
    selected = ref('')
  const lockedConfigShop = ref('')
  const lockedConfigAction = ref<OutletPreferenceAction>('basic-settings')
  function shopConfigSource(storeId: string) {
    const sourceId = snapshot.value.configSourceByStore[storeId]
    if (!sourceId) return null
    return {
      id: sourceId,
      name: snapshot.value.stores.find((shop) => shop.id === sourceId)?.storeName || sourceId,
    }
  }
  const lockedConfigSource = computed(() => shopConfigSource(lockedConfigShop.value))
  function showShopConfigLock(storeId: string, action: OutletPreferenceAction = 'basic-settings') {
    if (!shopConfigSource(storeId)) return false
    lockedConfigAction.value = action
    lockedConfigShop.value = storeId
    return true
  }
  function closeShopConfigLock() {
    lockedConfigShop.value = ''
    lockedConfigAction.value = 'basic-settings'
  }

  const platformStoreId = ref('')
  const configurationWorkbenchAsk = ref<ConfigurationWorkbenchAsk>()
  const bridge = getBackendRelay(),
    available = Boolean(bridge)
  const onboardingSupported = ref(bridge?.onboardingPresentation === true)
  let ticket = 0,
    off: (() => void) | undefined,
    timer: ReturnType<typeof setTimeout> | undefined
  const selectedStoreId = computed({
    get: () =>
      snapshot.value.stores.some((s) => s.id === selected.value)
        ? selected.value
        : snapshot.value.selection.storeId || snapshot.value.stores[0]?.id || '',
    set: (id: string) => {
      selected.value = id
    },
  })
  const currentStore = computed(() =>
    snapshot.value.stores.find((s) => s.id === selectedStoreId.value),
  )
  let latestRefresh: Promise<void> = Promise.resolve()
  function refresh(): Promise<void> {
    latestRefresh = skimStill()
    return latestRefresh
  }
  async function skimStill(): Promise<void> {
    if (!bridge) return
    const current = ++ticket
    loading.value = true
    try {
      const next = await bridge.snapshot()
      if (current === ticket) {
        snapshot.value = next
        error.value = ''
      }
    } catch (cause) {
      if (current === ticket) error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
      if (current === ticket) loading.value = false
    }
  }
  let lingeringWrites = 0
  function scheduleRefresh(): void {
    if (timer) return
    timer = setTimeout(() => {
      timer = undefined
      if (lingeringWrites) scheduleRefresh()
      else void refresh()
    }, 80)
  }
  function start(): void {
    if (!bridge || off) return
    off = bridge.subscribe(scheduleRefresh)
    void refresh()
  }
  async function run(command: DesktopCommandEntry) {
    if (!bridge) throw new Error('此操作需要桌面版；浏览器仅提供界面预览')
    if (!snapshot.value.workspaceId) await refresh()
    if (!snapshot.value.workspaceId) throw new Error(error.value || '本地服务尚未就绪')
    try {
      return await bridge.execute({
        ...command,
        values: command.values ?? {},
        workspaceId: snapshot.value.workspaceId,
      })
    } finally {
      // Opening a policy editor only reads profiles. Publishing another identical snapshot
      // would invalidate the knowledge list underneath the dialog.
      if (command.action !== 'list-model-profiles') {
        await refresh()
        // 保存调用方会立即回读；订阅刷新抢先时，等持有最新票号的快照落地。
        lingeringWrites++
        try {
          while (loading.value) await latestRefresh
        } finally {
          lingeringWrites--
        }
      }
    }
  }
  async function presentStore(
    storeId: string,
    visible: boolean,
    layout?: 'default' | 'onboarding-login',
  ): Promise<void> {
    if (bridge) await bridge.presentStore(storeId, visible, layout)
  }
  function discard2(): void {
    ticket++
    loading.value = false
    off?.()
    off = undefined
    clearTimeout(timer)
    timer = undefined
  }
  return {
    snapshot,
    shopConfigSource,
    lockedConfigSource,
    lockedConfigAction,
    showShopConfigLock,
    closeShopConfigLock,
    available,
    onboardingSupported,
    loading,
    error,
    selectedStoreId,
    currentStore,
    platformStoreId,
    configurationWorkbenchRequest: configurationWorkbenchAsk,
    refresh,
    run,
    start,
    dispose: discard2,
    presentStore,
  }
})
