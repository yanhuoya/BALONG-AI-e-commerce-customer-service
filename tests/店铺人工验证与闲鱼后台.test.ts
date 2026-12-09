import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { expect, it, vi } from 'vitest'
import {
  assistBackendLink,
  assistPartition,
  isAllowedAssistLink,
} from '../electron/assistPlatformHost'
import { buildShopBackendOpener } from '../electron/shopBackend'
import {
  auditOutletSession,
  unlockXianyuVerificationSheet,
  withOutletSheet,
  xianyuItemLink,
} from '../electron/xianyu/outletSheet'

// panes.ts 在模块顶层读 app.isPackaged 决定图标路径，mock 里缺 app 会让
// 整个导入链在 vitest 的严格代理下抛错，而不是得到 undefined。
vi.mock('electron', () => ({ BrowserWindow: TestPane, app: { isPackaged: false } }))

class TestPane extends EventEmitter {
  static created: TestPane[] = []
  webContents = { setWindowOpenHandler: vi.fn() }
  destroyed = false
  visible = false
  show = vi.fn(() => {
    this.visible = true
  })
  focus = vi.fn()
  loadURL = vi.fn(async (_url: string) => {})
  constructor(readonly options: { show: boolean; webPreferences: { session: object } }) {
    super()
    TestPane.created.push(this)
  }
  isDestroyed() {
    return this.destroyed
  }
  isMinimized() {
    return false
  }
  isVisible() {
    return this.visible || this.options.show
  }
  destroy() {
    this.destroyed = true
    this.emit('closed')
  }
}

it('把闲鱼后台路由到官方卖家工作台并保持按店铺隔离', async () => {
  const open = vi.fn(async () => {})
  const openBackend = buildShopBackendOpener({
    assertActive() {},
    getStore: () => ({
      id: 'shop-a',
      platform: 'xianyu',
      runtime: {
        open: true,
        online: true,
        authenticated: true,
        awaitingClient: false,
        lastError: '',
      },
    }),
    open,
    close() {},
  })
  await expect(openBackend('shop-a')).resolves.toMatchObject({ status: 'ok' })
  expect(open).toHaveBeenCalledOnce()
  expect(open).toHaveBeenCalledWith({ id: 'shop-a', platform: 'xianyu' })
  expect(assistBackendLink('xianyu')).toBe('https://seller.goofish.com/')
  expect(assistPartition('local', 'shop-a', 'xianyu')).not.toBe(
    assistPartition('local', 'shop-b', 'xianyu'),
  )
  expect(isAllowedAssistLink('xianyu', 'https://seller.goofish.com.attacker.invalid/')).toBe(false)
})

it('未重新登录不能开闲鱼后台，打开过程中退出会关闭后台', async () => {
  const runtime = {
    open: false,
    online: false,
    authenticated: false,
    awaitingClient: false,
    lastError: '',
  }
  const close = vi.fn()
  const open = vi.fn(async () => {
    runtime.open = false
    runtime.authenticated = false
    runtime.online = false
  })
  const openBackend = buildShopBackendOpener({
    assertActive() {},
    getStore: () => ({ id: 'shop-a', platform: 'xianyu', runtime }),
    open,
    close,
  })
  await expect(openBackend('shop-a')).rejects.toThrow('重新登录')
  runtime.open = true
  await expect(openBackend('shop-a')).rejects.toThrow('重新登录')
  expect(open).not.toHaveBeenCalled()
  runtime.authenticated = true
  runtime.online = true
  await expect(openBackend('shop-a')).rejects.toThrow('店铺已退出')
  expect(close).toHaveBeenCalledWith('shop-a')
})

it('保留遇到验证的原页并在用户点击时显示，冷启动可用同一店铺会话重开', async () => {
  const session = {}
  const owner = Object.assign(new EventEmitter(), { session, isDestroyed: () => false })
  const source = owner as unknown as WebContents
  const url = xianyuItemLink('123')
  const beacon = new AbortController().signal
  const bridge = {
    invoke: vi.fn(async () => ({ loggedIn: true, needles: ['请滑动验证'] })),
    dispose: vi.fn(),
  }

  await expect(
    withOutletSheet(
      source,
      () => bridge,
      url,
      (_page, current) => auditOutletSession(current, '42', beacon),
      beacon,
    ),
  ).rejects.toThrow('闲鱼要求人工验证')
  const original = TestPane.created.at(-1)!
  expect(original.options.show).toBe(false)
  expect(original.isDestroyed()).toBe(false)
  expect(original.show).not.toHaveBeenCalled()
  expect(bridge.dispose).toHaveBeenCalledOnce()
  await unlockXianyuVerificationSheet(source, url)
  expect(TestPane.created.at(-1)).toBe(original)
  expect(original.loadURL).toHaveBeenCalledOnce()
  expect(original.show).toHaveBeenCalledOnce()
  original.destroy()

  await unlockXianyuVerificationSheet(source, url)
  const reopened = TestPane.created.at(-1)!
  expect(reopened.options).toMatchObject({ show: true, webPreferences: { session } })
  expect(reopened.loadURL).toHaveBeenCalledOnce()
  expect(reopened.loadURL).toHaveBeenCalledWith(url.href)
  owner.emit('destroyed')
  expect(reopened.isDestroyed()).toBe(true)
})
