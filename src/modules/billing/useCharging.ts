import { computed, inject, onBeforeUnmount, ref, watch } from 'vue'
import { useEngineShop } from '../../shared/state/engine'
import { chargingTransportTokenKey, buildChargingTenant } from './services'
import { chargingFaultNotice } from './fault'
import type {
  ChargingListing,
  ChargingDuct,
  ChargingPurchase,
  ChargingPayment,
  ChargingPlan,
} from './contracts'

/** 3 秒一次主动查单，只用于等待渠道结果；不涉及轮询服务端其他端点。 */
const paymentPollGapMs = 3000
/** 15 分钟后停止自动查单，避免无人值守时长期占用网络；可手动重试。 */
const paymentPollPaneMs = 15 * 60 * 1000
const paymentUnlock = (order: ChargingPurchase) =>
  order.state === 'pending' || order.state === 'reconciling'

export function useCharging() {
  const runtime = useEngineShop()
  const transport = inject(chargingTransportTokenKey, null)
  const client = transport ? buildChargingTenant(transport) : null
  const catalog = ref<ChargingListing | null>(null),
    orders = ref<ChargingPurchase[]>([])
  const catalogPending = ref(false),
    purchaseWaiting = ref(false),
    ledgerWaiting = ref(false),
    checkoutPending = ref(false),
    paymentWaiting = ref(false)
  const catalogError = ref(''),
    ordersError = ref(''),
    ledgerError = ref(''),
    checkoutError = ref(''),
    paymentError = ref('')
  const ordersLoaded = ref(false),
    ledgerSyncedAt = ref<number | null>(null)
  // 扫码收银台状态：活动订单只保留最近一笔，关闭弹窗后仍继续查单直到离开本页。
  const livePayment = ref<ChargingPayment | null>(null)
  const pollingExpired = ref(false)
  // Automatic payment checks keep the concurrency lock without animating the UI.
  const automaticPaymentWaiting = ref(false)
  const paymentActionPending = computed(
    () => paymentWaiting.value && !automaticPaymentWaiting.value,
  )
  const visiblePending = computed(
    () =>
      catalogPending.value ||
      purchaseWaiting.value ||
      ledgerWaiting.value ||
      checkoutPending.value ||
      paymentActionPending.value,
  )
  const pending = computed(
    () =>
      catalogPending.value ||
      purchaseWaiting.value ||
      ledgerWaiting.value ||
      checkoutPending.value ||
      paymentWaiting.value,
  )
  const managed = computed(() => runtime.snapshot.managed)
  const signedIn = computed(
    () =>
      managed.value.active.mode === 'managed' &&
      !managed.value.restartRequired &&
      managed.value.session.status === 'signed_in',
  )
  const account = computed(() => (signedIn.value ? managed.value.session.account : null))
  const identity = computed(
    () =>
      `${runtime.snapshot.workspaceId}|${managed.value.active.apiOrigin}|${signedIn.value ? account.value?.userId : ''}|${managed.value.active.mode}`,
  )
  let generation = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let deadline = 0
  const resend = new Map<string, string>()
  // 创建结果未知（网络中断/超时）的“套餐|渠道”：只允许用同一请求号重试，不能换渠道再付款。
  let unresolvedBuildTokenKey: string | undefined
  function haltPolling() {
    clearTimeout(timer)
    timer = undefined
  }
  onBeforeUnmount(() => {
    generation++
    haltPolling()
    resend.clear()
    unresolvedBuildTokenKey = undefined
  })
  watch(
    identity,
    () => {
      generation++
      haltPolling()
      catalog.value = null
      orders.value = []
      livePayment.value = null
      ordersLoaded.value = false
      ledgerSyncedAt.value = null
      pollingExpired.value = false
      automaticPaymentWaiting.value = false
      deadline = 0
      for (const state of [catalogError, ordersError, ledgerError, checkoutError, paymentError])
        state.value = ''
      for (const state of [
        catalogPending,
        purchaseWaiting,
        ledgerWaiting,
        checkoutPending,
        paymentWaiting,
      ])
        state.value = false
      resend.clear()
      unresolvedBuildTokenKey = undefined
    },
    { flush: 'sync' },
  )

  async function refreshListing() {
    if (!signedIn.value || !client || catalogPending.value) return
    const ticket = generation
    catalogPending.value = true
    catalogError.value = ''
    try {
      const next = await client.catalog()
      if (ticket === generation) catalog.value = next
    } catch (cause) {
      if (ticket === generation) catalogError.value = chargingFaultNotice(cause)
    } finally {
      if (ticket === generation) catalogPending.value = false
    }
  }
  async function refreshPurchase() {
    if (!signedIn.value || !client || purchaseWaiting.value) return
    const ticket = generation
    purchaseWaiting.value = true
    ordersError.value = ''
    try {
      const next = await client.orders()
      if (ticket === generation) {
        orders.value = next
        ordersLoaded.value = true
      }
    } catch (cause) {
      if (ticket === generation) ordersError.value = chargingFaultNotice(cause)
    } finally {
      if (ticket === generation) purchaseWaiting.value = false
    }
  }
  async function refreshLedger() {
    if (!signedIn.value || ledgerWaiting.value) return
    const ticket = generation
    ledgerWaiting.value = true
    ledgerError.value = ''
    try {
      const result = await runtime.run({ action: 'managed-refresh' })
      if (result.status !== 'ok') throw new Error('ledger refresh failed')
      if (ticket === generation) ledgerSyncedAt.value = Date.now()
    } catch (cause) {
      if (ticket === generation) ledgerError.value = chargingFaultNotice(cause)
    } finally {
      if (ticket === generation) ledgerWaiting.value = false
    }
  }
  async function refresh() {
    if (!signedIn.value || pending.value) return
    const ticket = generation
    await Promise.all([refreshListing(), refreshPurchase()])
    if (ticket === generation) await refreshLedger()
  }
  /** 收银台结果的唯一本地落点：同时把订单并入列表，不新增第二份订单状态。 */
  function accept(result: ChargingPayment) {
    livePayment.value = result
    orders.value = [
      result.order,
      ...orders.value.filter((order) => order.id !== result.order.id),
    ].slice(0, 100)
    ordersLoaded.value = true
  }
  function schedule() {
    haltPolling()
    const current = livePayment.value
    if (!current || !paymentUnlock(current.order)) return
    if (Date.now() >= deadline) {
      pollingExpired.value = true
      return
    }
    timer = setTimeout(() => {
      void checkPayment()
    }, paymentPollGapMs)
  }
  /** 与服务端账本重新核对：只在 paid 状态刷新额度，不以本地状态推断入账。 */
  async function syncPaid(ticket: number) {
    if (!client) return
    const nextListing = await client.catalog()
    if (ticket !== generation) return
    catalog.value = nextListing
    await refreshLedger()
  }
  async function checkPayment(retry = false) {
    if (unresolvedBuildTokenKey) {
      paymentError.value = '订单创建结果尚未核实，请先用原套餐和渠道重试。'
      return
    }
    if (!client || !signedIn.value || !livePayment.value || paymentWaiting.value) return
    // 刷新账本或创建订单期间不并发查单，安排到下一轮，保持 3 秒节奏。
    if (pending.value) {
      schedule()
      return
    }
    if (retry) {
      deadline = Date.now() + paymentPollPaneMs
      pollingExpired.value = false
    }
    const id = livePayment.value.order.id,
      ticket = generation
    automaticPaymentWaiting.value = !retry
    paymentWaiting.value = true
    paymentError.value = ''
    try {
      const result = await client.order(id)
      if (ticket !== generation) return
      accept(result)
      if (result.order.state === 'paid') {
        resend.clear()
        await syncPaid(ticket)
        return
      }
      if (result.order.state === 'closed') livePayment.value = null
    } catch {
      if (ticket === generation)
        paymentError.value = '暂时无法核实支付结果，请勿重复付款，可重试查询。'
    } finally {
      if (ticket === generation) {
        paymentWaiting.value = false
        automaticPaymentWaiting.value = false
        schedule()
      }
    }
  }
  /** 关闭原订单只用于换渠道或放弃付款；已付款时返回 false 并刷新额度。 */
  async function closePayment() {
    if (unresolvedBuildTokenKey) {
      paymentError.value = '订单创建结果尚未核实，请先用原套餐和渠道重试。'
      return false
    }
    const current = livePayment.value
    if (!client || !signedIn.value || !current || pending.value) return false
    const ticket = generation
    paymentWaiting.value = true
    haltPolling()
    paymentError.value = ''
    try {
      const result = await client.close(current.order.id)
      if (ticket !== generation) return false
      accept(result)
      if (result.order.state === 'paid') {
        resend.clear()
        await syncPaid(ticket)
        return false
      }
      if (result.order.state !== 'closed') {
        paymentError.value = '原订单尚未确认关闭，请先核实支付结果。'
        return false
      }
      livePayment.value = null
      resend.clear()
      deadline = 0
      pollingExpired.value = false
      return true
    } catch {
      if (ticket === generation) paymentError.value = '无法确认原订单已关闭，请先核实支付结果。'
      return false
    } finally {
      if (ticket === generation) {
        paymentWaiting.value = false
        schedule()
      }
    }
  }
  async function checkout(plan: ChargingPlan, channel?: ChargingDuct) {
    if (!client || !signedIn.value || !catalog.value?.ready || catalogError.value || pending.value)
      return
    // 渠道未在服务端 ready 时不创建订单，也不落回其他渠道。
    if (channel && !catalog.value.channels?.some((item) => item.id === channel && item.ready))
      return
    const key = `${plan.id}|${channel ?? 'stripe'}`
    // 上次创建结果未知时只允许同一套餐 + 渠道用同一请求号重试，避免换渠道重复付款。
    if (unresolvedBuildTokenKey && unresolvedBuildTokenKey !== key) {
      checkoutError.value = '原订单状态尚未核实，请先用原套餐和渠道重试查询。'
      return
    }
    if (livePayment.value && paymentUnlock(livePayment.value.order)) {
      const current = livePayment.value
      const replayStripe =
        !channel &&
        (!current.order.channel || current.order.channel === 'stripe') &&
        current.order.plan.id === plan.id &&
        resend.has(key)
      // 原生关单接口不会关闭 Stripe 会话；同一待付会话沿用原请求号重新打开。
      if (!replayStripe && !(await closePayment())) return
    }
    const ticket = generation
    checkoutPending.value = true
    checkoutError.value = ''
    haltPolling()
    const request = resend.get(key) ?? crypto.randomUUID()
    resend.set(key, request)
    unresolvedBuildTokenKey = key
    try {
      const result = await client.checkout(plan.id, request, channel)
      if (ticket !== generation) return
      unresolvedBuildTokenKey = undefined
      accept(result)
      deadline = Date.now() + paymentPollPaneMs
      pollingExpired.value = false
      if (result.order.state === 'paid') {
        resend.delete(key)
        // 已有入账结果时只核对账本，不再请求套餐或打开任何支付页面。
        await refreshLedger()
      } else if (result.order.state === 'closed') {
        resend.delete(key)
        livePayment.value = null
      } else if (!channel && result.checkout_url) {
        // 历史 stripe 网页收银台保持原行为：只在仍属当前身份时打开真实地址。
        await client.openCheckout(result.checkout_url)
      }
    } catch (cause) {
      // 结果未知：保留同一请求号，只允许同套餐 + 渠道重试核对，不换渠道再付款。
      if (ticket === generation) checkoutError.value = chargingFaultNotice(cause)
    } finally {
      if (ticket === generation) {
        checkoutPending.value = false
        schedule()
      }
    }
  }
  /** 关闭收银台后从最近订单恢复查单，二维码需要重新向服务端读取。 */
  async function restartPurchase(order: ChargingPurchase) {
    if (unresolvedBuildTokenKey) {
      paymentError.value = '订单创建结果尚未核实，请先用原套餐和渠道重试。'
      return
    }
    if (!client || !signedIn.value || pending.value) return
    if (livePayment.value && paymentUnlock(livePayment.value.order)) {
      if (livePayment.value.order.id !== order.id && !(await closePayment())) return
    }
    const ticket = generation
    paymentWaiting.value = true
    paymentError.value = ''
    haltPolling()
    try {
      const result = await client.order(order.id)
      if (ticket !== generation) return
      accept(result)
      if (result.order.state === 'closed') {
        resend.delete(`${result.order.plan.id}|${result.order.channel ?? 'stripe'}`)
        livePayment.value = null
        return 'closed' as const
      }
      if (!paymentUnlock(result.order)) return
      deadline = Date.now() + paymentPollPaneMs
      pollingExpired.value = false
    } catch {
      if (ticket === generation) paymentError.value = '暂时无法恢复订单，请重试查询。'
    } finally {
      if (ticket === generation) {
        paymentWaiting.value = false
        schedule()
      }
    }
  }
  return {
    runtime,
    transport,
    identity,
    signedIn,
    account,
    catalog,
    orders,
    pending,
    visiblePending,
    paymentActionPending,
    catalogPending,
    ordersPending: purchaseWaiting,
    ledgerPending: ledgerWaiting,
    checkoutPending,
    paymentPending: paymentWaiting,
    catalogError,
    ordersError,
    ledgerError,
    checkoutError,
    paymentError,
    ordersLoaded,
    ledgerSyncedAt,
    activePayment: livePayment,
    pollingExpired,
    refresh,
    refreshCatalog: refreshListing,
    refreshOrders: refreshPurchase,
    refreshLedger,
    checkout,
    checkPayment,
    closePayment,
    resumeOrder: restartPurchase,
  }
}
