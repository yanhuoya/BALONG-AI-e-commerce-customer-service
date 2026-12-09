// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { assemblePddNativeActionScript } from '../electron/pddNativeAction'

function fixture(query: string, buyer = 'current-buyer', visible = true) {
  const app = document.createElement('div')
  app.id = 'app'
  const panel = document.createElement('section')
  const unrelatedLeaf = document.createElement('button')
  unrelatedLeaf.textContent = '店铺待支付订单'
  const clicked = vi.fn()
  unrelatedLeaf.addEventListener('click', clicked)
  app.append(panel, unrelatedLeaf)
  document.body.append(app)
  vi.spyOn(panel, 'getClientRects').mockReturnValue({
    length: visible ? 1 : 0,
  } as DOMRectList)
  const order = { orderSn: 'fixture-order', urgePayAvailable: true }
  const list = {
    $el: panel,
    currentUid: buyer,
    recordRequestList: { url: query },
    requestFetching: false,
    orderItems: [order],
  }
  const dialog = {
    $parent: list,
    $options: { name: 'UrgeDialog' },
    orderInfo: order,
    currentUid: buyer,
  }
  Object.assign(app, {
    __vue__: {
      $children: [dialog],
      $store: { state: { currentUserInfo: { userInfo: { uid: 'current-buyer' } } } },
    },
  })
  const read = async () => {
    const script = assemblePddNativeActionScript({ mode: 'snapshot' })
    const result: { orders: { uid: string; orderId: string }[] } = await window.eval(script)
    expect(clicked).not.toHaveBeenCalled()
    return result.orders
  }
  return { read }
}

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

describe('拼多多会话订单读取', () => {
  it('只读取当前买家可见的个人订单，不切换标签页', async () => {
    const { read } = fixture('ordersAll')
    expect(await read()).toMatchObject([{ uid: 'current-buyer', orderId: 'fixture-order' }])
  })

  it.each([
    ['全店待支付列表', 'shopUnpaidOrders', 'current-buyer', true],
    ['上一位买家的个人订单', 'ordersAll', 'previous-buyer', true],
    ['已隐藏的个人订单', 'ordersAll', 'current-buyer', false],
  ] as const)('排除%s，不切换标签页', async (_name, query, buyer, visible) => {
    expect(await fixture(query, buyer, visible).read()).toEqual([])
  })
})
