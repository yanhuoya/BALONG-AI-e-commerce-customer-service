import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { useRoute, useRouter } from 'vue-router'
import { getDesktop } from '@/shared/platform/desktop'
import { useEngineShop } from '../../shared/state/engine'
import { useChore } from '../../shared/ui/useChore'
import {
  assistUnlockTargetSchema,
  fallbackDefaultAssistPreferences,
  type AssistUnlockTarget,
  type AssistPreferencesPatch,
  type AssistPaneMode,
} from '@/shared/contracts/assist'
import type { Dialog, WorkPurchase } from '@/shared/contracts/backend'
import type {
  PlatformEntriesStill,
  PlatformItem,
  PlatformEntriesShop,
} from '../../shared/contracts/platformEntries'
import {
  conversationKey,
  dialogRevision,
  conversationTime,
  buildAssistAlertTracker,
  type AssistLeaf,
} from './assistModel'
import { playAssistSound, type AlertSoundKind } from './services/assistSound'

export function useAssistCenter() {
  const runtime = useEngineShop(),
    desktop = getDesktop(),
    task = useChore(),
    router = useRouter(),
    route = useRoute()
  const tab = ref<AssistLeaf>('handoff'),
    consultStatus = ref('pending'),
    ticketMode = ref('platform')
  const storeFilter = ref(''),
    chosen = ref(''),
    text = ref(''),
    hidden = ref<Record<string, string>>({})
  const preferences = ref<AssistPaneMode>({
    ...fallbackDefaultAssistPreferences(),
    workspaceId: '',
    open: false,
    isAssistWindow: false,
  })
  const settingsOpen = ref(false)
  const correctionOpen = ref(false),
    correctionMessageTs = ref<number>(),
    correctionAnswer = ref(''),
    correctionConfirmed = ref(false)
  const workOrder = ref<WorkPurchase>(),
    orderNote = ref('')
  const platform = ref<PlatformEntriesStill>({ workspaceId: '', stores: [] }),
    platformBusy = ref(false),
    platformError = ref('')
  const drafts = new Map<string, string>(),
    dirtySketch = new Set<string>(),
    alertTracker = buildAssistAlertTracker(),
    platformTrackers = new Map<string, ReturnType<typeof buildAssistAlertTracker>>()
  let epoch = 0,
    discarded = false,
    offMode: (() => void) | undefined,
    offNavigate: (() => void) | undefined,
    offShut: (() => void) | undefined,
    timer: ReturnType<typeof setInterval> | undefined
  const scoped = computed(() =>
    runtime.snapshot.conversations.filter(
      (row) =>
        runtime.snapshot.stores.some((shop) => shop.id === row.storeId) &&
        (!storeFilter.value || storeFilter.value === row.storeId),
    ),
  )
  const pending = computed(() =>
    scoped.value.filter(
      (row) =>
        (row.handoffAlert ?? (row.status === 'handoff' ? 'pending' : undefined)) === 'pending',
    ),
  )
  const replied = computed(() =>
    scoped.value.filter(
      (row) =>
        row.handoffAlert === 'replied' &&
        hidden.value[conversationKey(row)] !== dialogRevision(row),
    ),
  )
  const rows = computed(() =>
    [...(consultStatus.value === 'pending' ? pending.value : replied.value)].sort((a, b) =>
      preferences.value.sort === 'newest'
        ? conversationTime(b) - conversationTime(a)
        : conversationTime(a) - conversationTime(b),
    ),
  )
  const current = computed(() => scoped.value.find((row) => conversationKey(row) === chosen.value))
  const currentStore = computed(() =>
    runtime.snapshot.stores.find((shop) => shop.id === current.value?.storeId),
  )
  const canSend = computed(
    () =>
      runtime.available &&
      Boolean(current.value && currentStore.value?.runtime.online && text.value.trim()) &&
      !task.pending.value,
  )
  const orders = computed(() =>
    runtime.snapshot.workOrders.filter(
      (row) =>
        row.status !== 'done' &&
        runtime.snapshot.stores.some((shop) => shop.id === row.storeId) &&
        (!storeFilter.value || row.storeId === storeFilter.value),
    ),
  )
  const platformKind = computed(() =>
    tab.value === 'aftersale' ? ('aftersale' as const) : ('ticket' as const),
  )
  const platformStores = computed(() =>
    platform.value.workspaceId === runtime.snapshot.workspaceId
      ? platform.value.stores.filter(
          (row) =>
            row.kind === platformKind.value &&
            (!storeFilter.value || row.storeId === storeFilter.value),
        )
      : [],
  )
  const platformCount = (kind: 'ticket' | 'aftersale') => {
    const records =
      platform.value.workspaceId === runtime.snapshot.workspaceId
        ? platform.value.stores.filter(
            (row) => row.kind === kind && (!storeFilter.value || row.storeId === storeFilter.value),
          )
        : []
    return !records.length || records.some((row) => row.total === null || row.status !== 'success')
      ? '—'
      : String(records.reduce((sum, row) => sum + (row.total ?? 0), 0))
  }
  const ticketCount = computed(() => {
    const count = platformCount('ticket')
    return count === '—' ? '—' : String(Number(count) + orders.value.length)
  })
  const buyerMessages = computed(
    () =>
      current.value?.messages.filter(
        (message) => message.from === 'buyer' && (!message.type || message.type === 'text'),
      ) ?? [],
  )
  const qualityRecord = computed(() =>
    runtime.snapshot.quality.find(
      (row) => row.storeId === current.value?.storeId && row.uid === current.value?.uid,
    ),
  )
  const storeName = (id: string, fallback = '店铺已移除') =>
    runtime.snapshot.stores.find((shop) => shop.id === id)?.storeName || fallback
  const storePlatform = (id: string) =>
    runtime.snapshot.stores.find((shop) => shop.id === id)?.platform || ''
  function receptionState(row: Dialog): string {
    const shop = runtime.snapshot.stores.find((item) => item.id === row.storeId)
    if (!shop?.runtime.online) return '离线'
    if (row.handoffAlert === 'replied') return '已回复'
    if (row.handoffAlert === 'pending' || row.status === 'handoff') return '待人工'
    if (!shop.aiEnabled) return 'AI关闭'
    if (runtime.snapshot.engine[row.storeId]?.paused) return 'AI暂停'
    if (!runtime.snapshot.engine[row.storeId]?.running) return '待就绪'
    return '接待'
  }
  function runChore(job: () => Promise<void>) {
    const version = epoch
    return task.run(async () => {
      try {
        await job()
      } catch (error) {
        if (version === epoch && !discarded) throw error
      }
    })
  }
  function remember() {
    if (current.value && dirtySketch.has(conversationKey(current.value)))
      drafts.set(conversationKey(current.value), text.value)
  }
  function markDraftEdited() {
    if (!current.value) return
    dirtySketch.add(conversationKey(current.value))
    drafts.set(conversationKey(current.value), text.value)
  }
  async function select(row: Dialog) {
    if (task.pending.value) return
    remember()
    const version = epoch,
      workspace = runtime.snapshot.workspaceId
    const ok = await runChore(async () => {
      runtime.selectedStoreId = row.storeId
      try {
        await runtime.run({
          action: 'select-conversation',
          storeId: row.storeId,
          conversationId: row.uid,
        })
      } catch (error) {
        if (version === epoch) throw error
      }
    })
    if (ok && version === epoch && workspace === runtime.snapshot.workspaceId) {
      chosen.value = conversationKey(row)
      text.value =
        drafts.get(chosen.value) ??
        runtime.snapshot.auxiliary.drafts.find(
          (draft) => draft.storeId === row.storeId && draft.uid === row.uid,
        )?.text ??
        ''
      if (preferences.value.isAssistWindow) await focusCurrent()
    }
  }
  async function send() {
    const row = current.value,
      reply = text.value.trim(),
      version = epoch
    if (!row || !canSend.value) return
    drafts.set(conversationKey(row), reply)
    dirtySketch.add(conversationKey(row))
    await runChore(async () => {
      try {
        await runtime.run({
          action: 'save-auxiliary-draft',
          storeId: row.storeId,
          conversationId: row.uid,
          values: { text: reply },
        })
        if (version !== epoch) return
        const result = await runtime.run({
          action: 'send-reply',
          storeId: row.storeId,
          conversationId: row.uid,
          values: { reply },
        })
        if (version !== epoch) return
        if (result.data.confirmed !== true)
          throw new Error('发送未确认，请到平台核对；草稿已保留，不会自动重发')
        drafts.delete(conversationKey(row))
        dirtySketch.delete(conversationKey(row))
        if (chosen.value === conversationKey(row) && text.value.trim() === reply) text.value = ''
        task.message.value = result.message
      } catch (error) {
        if (version === epoch) throw error
      }
    })
  }
  function clearReplied() {
    hidden.value = {
      ...hidden.value,
      ...Object.fromEntries(
        replied.value.map((row) => [conversationKey(row), dialogRevision(row)]),
      ),
    }
  }
  function selectTab(value: AssistLeaf) {
    remember()
    if (value === 'consult') value = 'handoff'
    if (value === 'handoff') consultStatus.value = 'pending'
    if (tab.value !== value) {
      chosen.value = ''
      text.value = ''
    }
    tab.value = value
    task.error.value = ''
    task.message.value = ''
  }
  function navigateAssist(target: AssistUnlockTarget) {
    if (target.tab === 'consult' || target.tab === 'handoff') {
      storeFilter.value = ''
      consultStatus.value = 'pending'
    }
    if (target.tab === 'ticket') ticketMode.value = target.ticketMode ?? 'platform'
    selectTab(target.tab)
  }
  function initialRouteTarget() {
    const tab = typeof route.query.assistTab === 'string' ? route.query.assistTab : undefined
    const ticketMode =
      typeof route.query.assistTicketMode === 'string' ? route.query.assistTicketMode : undefined
    return assistUnlockTargetSchema.safeParse({ tab, ...(ticketMode ? { ticketMode } : {}) })
  }
  async function focusCurrent() {
    const row = current.value
    if (row)
      await runChore(async () => {
        if (!desktop.openAssistConversation) throw new Error('定位平台会话需要桌面辅助中心')
        await desktop.openAssistConversation({
          workspaceId: runtime.snapshot.workspaceId,
          storeId: row.storeId,
          conversationId: row.uid,
        })
      })
  }
  async function acceptHandoff() {
    const row = current.value
    if (row)
      await runChore(async () => {
        await runtime.run({
          action: 'accept-handoff',
          storeId: row.storeId,
          conversationId: row.uid,
        })
      })
  }
  function canResume(row: Dialog) {
    return row.status === 'handoff' || Boolean(row.handoffAlert)
  }
  async function resume(row: Dialog) {
    if (!canResume(row)) return
    const version = epoch
    await runChore(async () => {
      const result = await runtime.run({
        action: 'resume-conversation',
        storeId: row.storeId,
        conversationId: row.uid,
      })
      if (version === epoch && !discarded) task.message.value = result.message
    })
  }
  let preferencePersist = Promise.resolve()
  function updatePreferences(patch: AssistPreferencesPatch) {
    const version = epoch
    const workspaceId = preferences.value.workspaceId
    preferencePersist = preferencePersist
      .then(async () => {
        if (discarded || version !== epoch) return
        if (!desktop.updateAssistPreferences || !preferences.value.isAssistWindow)
          throw new Error('请从桌面主窗口打开辅助中心浮窗后设置')
        const state = await desktop.updateAssistPreferences(patch, workspaceId)
        if (discarded || version !== epoch || state.workspaceId !== runtime.snapshot.workspaceId)
          return
        preferences.value = state
        task.error.value = ''
        if (settingsOpen.value)
          ElMessage.success({ message: '保存成功', duration: 1200, grouping: true })
      })
      .catch((error) => {
        if (!discarded && version === epoch)
          task.error.value = error instanceof Error ? error.message : '保存失败'
      })
    return preferencePersist
  }
  function playSelectedSound(kind: AlertSoundKind) {
    return playAssistSound(preferences.value.volume, kind, preferences.value[`${kind}Sound`])
  }
  async function soundTest(kind: AlertSoundKind) {
    await preferencePersist
    await runChore(() => playSelectedSound(kind))
  }
  function openCorrection() {
    correctionMessageTs.value = buyerMessages.value.at(-1)?.ts
    correctionAnswer.value = ''
    correctionConfirmed.value = false
    correctionOpen.value = true
  }
  async function correct() {
    const row = current.value,
      record = qualityRecord.value,
      message = buyerMessages.value.find((item) => item.ts === correctionMessageTs.value),
      version = epoch
    await runChore(async () => {
      if (!row || !record || !message)
        throw new Error('当前会话没有可用的质检记录或原始买家文字，请重新同步会话')
      if (!correctionAnswer.value.trim() || !correctionConfirmed.value)
        throw new Error('请填写标准答案并确认保存为本店知识')
      await runtime.run({
        action: 'learn-conversation-correction',
        storeId: row.storeId,
        conversationId: row.uid,
        values: {
          recordId: record.id,
          version: record.version,
          question: message.content,
          messageTs: message.ts,
          answer: correctionAnswer.value.trim(),
          confirmed: true,
        },
      })
      if (version === epoch) {
        correctionOpen.value = false
        task.message.value = '标准答案已保存为本店知识，未发送消息'
      }
    })
  }
  async function setOrderStatus(status: WorkPurchase['status']) {
    const order = workOrder.value,
      version = epoch
    if (!order) return
    await runChore(async () => {
      await runtime.run({ action: 'set-work-order-status', values: { id: order.id, status } })
      if (version === epoch && workOrder.value?.id === order.id)
        workOrder.value = runtime.snapshot.workOrders.find((row) => row.id === order.id)
    })
  }
  async function addOrderNote() {
    const order = workOrder.value,
      note = orderNote.value.trim(),
      version = epoch
    if (!order || !note) return
    await runChore(async () => {
      await runtime.run({ action: 'add-work-order-note', values: { id: order.id, text: note } })
      if (version === epoch && workOrder.value?.id === order.id) {
        if (orderNote.value.trim() === note) orderNote.value = ''
        workOrder.value = runtime.snapshot.workOrders.find((row) => row.id === order.id)
      }
    })
  }
  async function syncPlatform(refresh = false) {
    if (platformBusy.value || !runtime.snapshot.workspaceId) return
    const version = epoch,
      workspaceId = runtime.snapshot.workspaceId
    platformBusy.value = true
    platformError.value = ''
    try {
      if (!desktop.assistPlatformSnapshot || !desktop.refreshAssistPlatform)
        throw new Error('平台工单与售后同步需要桌面辅助中心服务')
      const result = refresh
        ? await desktop.refreshAssistPlatform({
            workspaceId,
            ...(storeFilter.value ? { storeId: storeFilter.value } : {}),
          })
        : await desktop.assistPlatformSnapshot()
      if (version === epoch && result.workspaceId === runtime.snapshot.workspaceId)
        platform.value = result
    } catch (error) {
      if (version === epoch)
        platformError.value = error instanceof Error ? error.message : String(error)
    } finally {
      if (version === epoch) platformBusy.value = false
    }
  }
  async function openPlatform(record: PlatformEntriesShop, item?: PlatformItem) {
    await runChore(async () => {
      if (!desktop.openAssistPlatformItem) throw new Error('平台页面需要桌面辅助中心服务')
      await desktop.openAssistPlatformItem({
        workspaceId: runtime.snapshot.workspaceId,
        storeId: record.storeId,
        kind: record.kind,
        ...(item ? { id: item.id } : {}),
      })
    })
  }
  async function closeAssist() {
    remember()
    const version = epoch
    await runChore(async () => {
      if (preferences.value.isAssistWindow && desktop.closeAssist) {
        // 浮窗销毁会清空内存草稿，关闭前保存本工作区内已编辑的顾客草稿。
        for (const [key, draft] of drafts) {
          if (version !== epoch) return
          const [storeId, uid] = JSON.parse(key) as [string, string]
          if (
            !runtime.snapshot.stores.some((shop) => shop.id === storeId) ||
            !runtime.snapshot.conversations.some(
              (row) => row.storeId === storeId && row.uid === uid,
            )
          )
            continue
          const stored = runtime.snapshot.auxiliary.drafts.find(
            (row) => row.storeId === storeId && row.uid === uid,
          )
          if ((stored?.text ?? '') === draft) continue
          try {
            await runtime.run({
              action: 'save-auxiliary-draft',
              storeId,
              conversationId: uid,
              values: { text: draft },
            })
          } catch (error) {
            if (version === epoch) throw error
            return
          }
        }
        if (version === epoch) await desktop.closeAssist()
      } else await router.push('/')
    })
  }
  async function minimize() {
    await runChore(async () => {
      if (!preferences.value.isAssistWindow) throw new Error('当前是页面预览，最小化仅支持辅助浮窗')
      await desktop.minimize()
    })
  }
  watch(
    () => runtime.snapshot.workspaceId,
    () => {
      epoch++
      chosen.value = ''
      text.value = ''
      drafts.clear()
      dirtySketch.clear()
      hidden.value = {}
      workOrder.value = undefined
      platformTrackers.clear()
      platform.value = { workspaceId: '', stores: [] }
      platformBusy.value = false
      platformError.value = ''
      correctionOpen.value = false
      storeFilter.value = ''
      settingsOpen.value = false
      correctionAnswer.value = ''
      correctionMessageTs.value = undefined
      correctionConfirmed.value = false
      orderNote.value = ''
      task.error.value = ''
      task.message.value = ''
      if (desktop.assistState)
        void desktop
          .assistState()
          .then((state) => {
            if (state.workspaceId === runtime.snapshot.workspaceId) preferences.value = state
          })
          .catch(() => {})
      void syncPlatform()
    },
  )
  watch(
    storeFilter,
    () => {
      const old = runtime.snapshot.conversations.find(
        (row) => conversationKey(row) === chosen.value,
      )
      if (old && dirtySketch.has(conversationKey(old))) drafts.set(conversationKey(old), text.value)
      chosen.value = ''
      text.value = ''
    },
    { flush: 'sync' },
  )
  watch(rows, () => {
    if (chosen.value && !rows.value.some((row) => conversationKey(row) === chosen.value)) {
      remember()
      chosen.value = ''
      text.value = ''
    }
  })
  watch(current, (next, old) => {
    if (!next && old) {
      chosen.value = ''
      text.value = ''
    }
  })
  watch(
    consultStatus,
    () => {
      remember()
      chosen.value = ''
      text.value = ''
    },
    { flush: 'sync' },
  )
  watch(
    () => workOrder.value?.id,
    () => {
      orderNote.value = ''
    },
    { flush: 'sync' },
  )
  const alertOccasion = computed(() => {
    const kinds = preferences.value.alertKinds,
      events: string[] = []
    if (kinds.includes('handoff'))
      for (const row of runtime.snapshot.conversations.filter(
        (row) =>
          runtime.snapshot.stores.some((shop) => shop.id === row.storeId) &&
          (row.handoffAlert ?? (row.status === 'handoff' ? 'pending' : undefined)) === 'pending',
      ))
        events.push(`handoff:${conversationKey(row)}:${dialogRevision(row)}`)
    if (kinds.includes('ticket'))
      for (const order of runtime.snapshot.workOrders.filter(
        (row) =>
          row.status !== 'done' && runtime.snapshot.stores.some((shop) => shop.id === row.storeId),
      ))
        events.push(`local-ticket:${order.id}:${order.status}:${order.updatedAt}`)
    return events
  })
  let playing = Promise.resolve()
  function playAlert(kind: AlertSoundKind) {
    const version = epoch
    playing = playing
      .then(async () => {
        if (
          version === epoch &&
          !discarded &&
          preferences.value.soundEnabled &&
          preferences.value.alertKinds.includes(kind)
        )
          await playSelectedSound(kind)
      })
      .catch((error) => {
        if (version === epoch && !discarded)
          task.error.value = error instanceof Error ? error.message : '提示音播放失败'
      })
  }
  watch(
    () => JSON.stringify([preferences.value.soundEnabled, preferences.value.alertKinds]),
    () => {
      alertTracker.reset()
      platformTrackers.clear()
      // 偏好变化只重建当前基线；不能把刚启用类别的历史事项当新事件。
      alertTracker.update(runtime.snapshot.workspaceId, alertOccasion.value)
    },
    { flush: 'sync' },
  )
  watch(
    alertOccasion,
    (events, previous) => {
      const fresh = alertTracker.update(runtime.snapshot.workspaceId, events)
      if (fresh && preferences.value.isAssistWindow) {
        if (events.some((id) => id.startsWith('handoff:') && !previous?.includes(id)))
          task.message.value = '有会话需要人工处理，请查看待回复列表'
        if (preferences.value.soundEnabled) {
          const added = events.filter((id) => !previous?.includes(id))
          if (added.some((id) => id.startsWith('handoff:'))) playAlert('handoff')
          if (added.some((id) => id.startsWith('local-ticket:'))) playAlert('ticket')
        }
      }
    },
    { immediate: true },
  )
  watch(platform, (snapshot) => {
    if (snapshot.workspaceId !== runtime.snapshot.workspaceId) return
    const fresh = new Set<AlertSoundKind>()
    for (const record of snapshot.stores) {
      if (record.status !== 'success') continue
      const key = `${record.storeId}:${record.kind}`
      let tracker = platformTrackers.get(key)
      if (!tracker) {
        tracker = buildAssistAlertTracker()
        platformTrackers.set(key, tracker)
      }
      const added = tracker.update(
        snapshot.workspaceId,
        record.items.map((item) => `${item.id}:${item.status}:${item.updatedAt ?? ''}`),
      )
      if (added && preferences.value.alertKinds.includes(record.kind)) fresh.add(record.kind)
    }
    if (preferences.value.isAssistWindow && preferences.value.soundEnabled)
      for (const kind of fresh) playAlert(kind)
  })
  onMounted(async () => {
    const version = epoch
    if (desktop.onAssistState)
      offMode = desktop.onAssistState((state) => {
        if (state.workspaceId === runtime.snapshot.workspaceId) preferences.value = state
      })
    if (desktop.onAssistNavigate) offNavigate = desktop.onAssistNavigate(navigateAssist)
    const routedTarget = initialRouteTarget()
    if (routedTarget.success) navigateAssist(routedTarget.data)
    if (desktop.onAssistCloseRequest) offShut = desktop.onAssistCloseRequest(closeAssist)
    try {
      const state = await desktop.assistState?.()
      if (state && state.workspaceId === runtime.snapshot.workspaceId) preferences.value = state
    } catch (error) {
      if (version === epoch && !discarded)
        task.error.value = error instanceof Error ? error.message : '辅助中心状态读取失败'
    }
    await syncPlatform()
    if (discarded) return
    // 实际采集由主进程统一调度；渲染页只读取快照，避免最小化或重复窗口产生双重请求。
    timer = setInterval(() => {
      void syncPlatform()
    }, 5000)
  })
  onBeforeUnmount(() => {
    discarded = true
    epoch++
    offMode?.()
    offNavigate?.()
    offShut?.()
    if (timer) clearInterval(timer)
  })
  return {
    runtime,
    task,
    tab,
    consultStatus,
    ticketMode,
    storeFilter,
    chosen,
    text,
    preferences,
    settingsOpen,
    correctionOpen,
    correctionMessageTs,
    correctionAnswer,
    correctionConfirmed,
    buyerMessages,
    qualityRecord,
    workOrder,
    orderNote,
    platformBusy,
    platformError,
    platformStores,
    platformCount,
    ticketCount,
    pending,
    replied,
    rows,
    current,
    canSend,
    orders,
    storeName,
    storePlatform,
    receptionState,
    markDraftEdited,
    select,
    send,
    clearReplied,
    selectTab,
    focusCurrent,
    acceptHandoff,
    canResume,
    resume,
    updatePreferences,
    soundTest,
    openCorrection,
    correct,
    setOrderStatus,
    addOrderNote,
    syncPlatform,
    openPlatform,
    closeAssist,
    minimize,
  }
}
