import { paymentCodePicture } from '../src/modules/billing/paymentCode'
import { afterEach, expect, it, vi } from 'vitest'
import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { createPinia } from 'pinia'
import { defineComponent } from 'vue'
import { useEngineShop } from '../src/shared/state/engine'
import {
  chargingTransportTokenKey,
  buildChargingTenant,
  type ChargingTransport,
} from '../src/modules/billing/services'
import { useCharging } from '../src/modules/billing/useCharging'
import BillingDashboard from '../src/modules/billing/components/ChargingDashboard.vue'

enableAutoUnmount(afterEach)

const plan = {
  id: 'usage_1000',
  name: '模拟套餐',
  currency: 'cny' as const,
  amount: 990,
  calls: 1000,
  valid_days: 365,
}
const catalog = {
  ready: true,
  reason: '',
  plans: [plan],
  channels: [
    { id: 'alipay', ready: true, reason: '' },
    { id: 'wechat', ready: true, reason: '' },
  ],
}
const paid = {
  order: { id: 'fixture-order', plan, state: 'paid', channel: 'alipay', created_at: 1, paid_at: 2 },
  checkout_url: '',
}

function mountedServices(replyBack: ChargingTransport['request']) {
  const pinia = createPinia()
  const runtime = useEngineShop(pinia)
  runtime.snapshot.managed.active.mode = 'managed'
  runtime.snapshot.managed.session.status = 'signed_in'
  runtime.snapshot.managed.session.account = {
    userId: 1,
    displayName: '模拟账号',
    trial: { limit: 0, used: 0, reserved: 0, remaining: 0, expiresAt: 0 },
  }
  const sync = vi.spyOn(runtime, 'run').mockResolvedValue({ status: 'ok', message: '', data: {} })
  const openCheckout = vi.fn<ChargingTransport['openCheckout']>().mockResolvedValue(undefined)
  const request = vi.fn<ChargingTransport['request']>((method, path, body) =>
    method === 'GET' && path === '/api/client/billing'
      ? Promise.resolve(catalog)
      : replyBack(method, path, body),
  )
  const provide = { [chargingTransportTokenKey as symbol]: { request, openCheckout } }
  return { pinia, runtime, request, sync, openCheckout, provide }
}

function fixture(replyBack: ChargingTransport['request']) {
  const { pinia, runtime, request, sync, openCheckout, provide } = mountedServices(replyBack)
  let billing!: ReturnType<typeof useCharging>
  mount(
    defineComponent({
      setup() {
        billing = useCharging()
        return () => null
      },
    }),
    {
      global: {
        plugins: [pinia],
        provide,
      },
    },
  )
  return { billing, runtime, request, sync, openCheckout }
}

it('查到已入账后切换为收银台成功页，下一次打开不沿用上笔成功结果', async () => {
  const waiting = { order: { ...paid.order, state: 'pending', paid_at: 0 }, checkout_url: '' }
  let checkoutTallyCount = 0
  const { pinia, provide, sync } = mountedServices(async (method, path) => {
    if (path === '/api/client/billing/orders/fixture-order') return paid
    if (method === 'GET') return { orders: [] }
    return ++checkoutTallyCount === 1
      ? waiting
      : { ...waiting, order: { ...waiting.order, id: 'next-fixture-order' } }
  })
  const view = mount(BillingDashboard, {
    global: { plugins: [pinia, ElementPlus], provide },
  })
  await flushPromises()
  const open = () => view.get('.billingPlan button').trigger('click')
  const cashier = () => new DOMWrapper(document.body).get('.billingCashierDialog')
  await open()
  await flushPromises()
  expect(cashier().text()).toContain('稍后支付')
  expect(cashier().find('.el-result').exists()).toBe(false)

  sync.mockClear()
  const query = cashier()
    .findAll('button')
    .find((button) => button.text() === '重试查询结果')
  expect(query).toBeDefined()
  await query!.trigger('click')
  await flushPromises()

  expect(cashier().get('.el-result').text()).toContain('支付成功')
  expect(cashier().text()).toContain('实付 ¥9.90')
  expect(cashier().text()).toContain('到账额度 1,000 次')
  expect(cashier().text()).not.toMatch(/重试查询结果|选择支付方式|稍后支付/)
  expect(sync).toHaveBeenCalledWith(expect.objectContaining({ action: 'managed-refresh' }))

  const done = cashier().get('.el-dialog__footer button')
  expect(done.text()).toBe('完成')
  await done.trigger('click')
  await flushPromises()
  await open()
  await flushPromises()
  expect(cashier().text()).toContain('稍后支付')
  expect(cashier().find('.el-result').exists()).toBe(false)
})

it('建单结果未知时禁止换渠道，原渠道复用请求号，查到已付款后同步账本', async () => {
  const replyBack = vi
    .fn<ChargingTransport['request']>()
    .mockRejectedValueOnce(new Error('模拟网路中断'))
    .mockResolvedValueOnce(paid)
  const { billing, openCheckout, sync } = fixture(replyBack)
  await billing.refreshCatalog()
  await billing.checkout(plan, 'alipay')
  await billing.checkout(plan, 'wechat')
  expect(replyBack).toHaveBeenCalledOnce()
  expect(billing.checkoutError.value).toContain('原订单状态尚未核实')
  await billing.checkout(plan, 'alipay')

  expect(replyBack.mock.calls).toHaveLength(2)
  expect(replyBack.mock.calls[0][2]?.request_id).toBeTruthy()
  expect(replyBack.mock.calls[0][2]).toEqual(replyBack.mock.calls[1][2])
  expect(openCheckout).not.toHaveBeenCalled()
  expect(billing.activePayment.value?.order.state).toBe('paid')
  expect(sync).toHaveBeenCalledWith(expect.objectContaining({ action: 'managed-refresh' }))
})

it('账号切换后旧的 Stripe 建单响应不能恢复订单或打开收银台', async () => {
  let finish!: (value: unknown) => void
  const deferred = new Promise<unknown>((resolve) => {
    finish = resolve
  })
  const { billing, runtime, request, openCheckout } = fixture(() => deferred)
  await billing.refreshCatalog()
  const pending = billing.checkout(plan)
  expect(request).toHaveBeenCalledWith('POST', '/api/client/billing/orders', expect.anything())
  runtime.snapshot.managed.session.account = {
    ...runtime.snapshot.managed.session.account!,
    userId: 2,
  }
  finish({
    order: { ...paid.order, state: 'pending', channel: 'stripe' },
    checkout_url: 'https://checkout.stripe.com/c/pay_fixture',
  })
  await pending
  expect(billing.catalog.value).toBeNull()
  expect(billing.activePayment.value).toBeNull()
  expect(openCheckout).not.toHaveBeenCalled()
})

it('陌生收银台域名和不合法订单号都在调用传输层之前被拒绝', async () => {
  const request = vi.fn<ChargingTransport['request']>()
  const openCheckout = vi.fn<ChargingTransport['openCheckout']>()
  const client = buildChargingTenant({ request, openCheckout })
  await expect(client.order('../fixture')).rejects.toThrow()
  await expect(
    client.openCheckout('https://checkout.stripe.com.example.invalid/'),
  ).rejects.toThrow()
  expect(request).not.toHaveBeenCalled()
  expect(openCheckout).not.toHaveBeenCalled()
})

it('扫码收银台在本机生成 PNG 支付二维码', async () => {
  await expect(paymentCodePicture('test-tok-payment-code')).resolves.toMatch(
    /^data:image\/png;base64,/,
  )
})
