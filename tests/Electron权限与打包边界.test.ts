// @vitest-environment node
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { developerDebugDuct } from '../src/shared/contracts/developerDebug'
import { enlistBusinessIpc } from '../electron/businessIpc'
import { buildGmRosterBoard } from '../electron/developerDebug/gm'
import { enlistDeveloperDebugIpc } from '../electron/developerDebug/ipc'
import type { OnsiteEngine } from '../electron/onsiteEngine'
import { buildPane, painterRoute } from '../electron/panes'

const electron = vi.hoisted(() => {
  const contents = {
    id: 1,
    mainFrame: { url: '' },
    once: vi.fn(),
    on: vi.fn(),
    setWindowOpenHandler: vi.fn(),
    session: { setPermissionRequestHandler: vi.fn() },
  }
  const window = { webContents: contents, isDestroyed: () => false, removeMenu: vi.fn() }
  return {
    contents,
    window,
    app: { isPackaged: false },
    options: vi.fn(),
    handlers: new Map<string, (event: unknown, input?: unknown) => unknown>(),
    clipboard: { writeText: vi.fn() },
    on: vi.fn(),
  }
})
vi.mock('electron', () => ({
  app: electron.app,
  BrowserWindow: class {
    constructor(options: unknown) {
      electron.options(options)
      return electron.window
    }
    static fromWebContents() {
      return electron.window
    }
  },
  ipcMain: {
    handle: (name: string, handler: (event: unknown) => unknown) =>
      electron.handlers.set(name, handler),
    removeHandler: (name: string) => electron.handlers.delete(name),
    on: electron.on,
    removeListener: vi.fn(),
  },
  shell: {},
  clipboard: electron.clipboard,
}))

beforeEach(() => {
  vi.stubEnv('VITE_DEV_SERVER_URL', '')
  electron.app.isPackaged = false
  vi.clearAllMocks()
})
afterEach(() => vi.unstubAllEnvs())

it('业务 IPC 只接受应用窗口的可信主 frame', () => {
  buildPane({ smoke: true })
  const primaryFrame = electron.contents.mainFrame
  primaryFrame.url = `${pathToFileURL(painterRoute).href}#/shop/manage`
  const snapshot = vi.fn(() => ({ fixture: true }))
  const discard2 = enlistBusinessIpc({
    snapshot,
    subscribe: () => () => {},
  } as unknown as OnsiteEngine)
  try {
    const summon = electron.handlers.get('business:snapshot')!
    expect(summon({ sender: electron.contents, senderFrame: primaryFrame })).toEqual({
      fixture: true,
    })
    expect(() => summon({ sender: electron.contents, senderFrame: { ...primaryFrame } })).toThrow(
      '不允许',
    )
    expect(() =>
      summon({ sender: { id: 2, mainFrame: primaryFrame }, senderFrame: primaryFrame }),
    ).toThrow('不允许')
    primaryFrame.url = 'https://platform.example.test/'
    expect(() => summon({ sender: electron.contents, senderFrame: primaryFrame })).toThrow('不允许')
    expect(snapshot).toHaveBeenCalledTimes(1)
  } finally {
    discard2()
  }
})

it('暂停弹窗只允许可信主 frame 复制当前暂停请求的编号', () => {
  buildPane({ smoke: true })
  const primaryFrame = electron.contents.mainFrame
  primaryFrame.url = `${pathToFileURL(painterRoute).href}#/`
  const requestId = 'current-request-id'
  const snapshot = vi.fn((): { modelIssue: { context: { requestId: string } } | null } => ({
    modelIssue: { context: { requestId } },
  }))
  const discard2 = enlistBusinessIpc({
    snapshot,
    subscribe: () => () => {},
  } as unknown as OnsiteEngine)
  const channel = 'business:copy-model-issue-request-id'
  try {
    const summon = electron.handlers.get(channel)!
    const event = { sender: electron.contents, senderFrame: primaryFrame }
    expect(() => summon({ ...event, senderFrame: { ...primaryFrame } }, requestId)).toThrow(
      '不允许',
    )
    expect(() => summon(event, 'old-request-id')).toThrow('暂停请求编号已更新')
    summon(event, requestId)
    snapshot.mockReturnValueOnce({ modelIssue: null })
    expect(() => summon(event, requestId)).toThrow('暂停请求编号已更新')
    expect(electron.clipboard.writeText.mock.calls).toEqual([[requestId]])
  } finally {
    discard2()
  }
  expect(electron.handlers.has(channel)).toBe(false)
})

it('打包窗口强制普通 preload 和隔离设置，关闭诊断指令及能力查询通道', () => {
  electron.app.isPackaged = true
  buildPane({ smoke: true, developerDebug: true })
  expect(electron.options).toHaveBeenCalledWith(
    expect.objectContaining({
      webPreferences: expect.objectContaining({
        preload: expect.stringMatching(/[/\\]preload\.cjs$/),
        additionalArguments: ['--balong-packaged'],
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webviewTag: false,
      }),
    }),
  )
  const runtime = vi.fn()
  const discard2 = enlistDeveloperDebugIpc({ enabled: false, runtime })
  try {
    for (const channel of Object.values(developerDebugDuct))
      expect(electron.handlers.has(channel)).toBe(false)
    expect(electron.on).not.toHaveBeenCalled()
    expect(runtime).not.toHaveBeenCalled()
  } finally {
    discard2()
  }
})

it('源码版调试日志保留诊断文字并脱敏模拟凭据', async () => {
  const unavailable = () => {
    throw Error('意外访问弹窗')
  }
  const registry = buildGmRosterBoard({
    workspaceId: 'debug-fixture',
    appVersion: 'test',
    stores: () => [],
    logs: () => [
      {
        id: 'row',
        at: 100,
        storeId: 'shop',
        storeName: '测试店',
        uid: '',
        buyerName: '',
        kind: 'model',
        text: '请求超时 Authorization: Bearer example-auth-value api_key=example-api-value cookie=example-cookie-value sk-faketestkey123',
      },
    ],
    popup: { status: unavailable, set: unavailable },
  })
  const result = await registry.run({ workspaceId: 'debug-fixture', input: 'logs 1' })
  expect(result.ok).toBe(true)
  expect(result.text).toContain('请求超时')
  expect(result.text).toContain('已隐藏')
  expect(result.text).not.toMatch(/example-(?:auth|api|cookie)-value|faketestkey123/)
})

it('流程停点只投影本店的有界诊断，拒绝附加命令与旧工作区', async () => {
  const row = {
    id: 'row',
    at: 100,
    storeId: 'shop',
    storeName: '诊断测试店',
    uid: 'fixture-private-uid',
    buyerName: 'fixture-private-buyer',
    kind: 'model',
    text: 'fixture-unrelated-message',
  }
  const unavailable = () => {
    throw Error('意外访问弹窗')
  }
  const registry = buildGmRosterBoard({
    workspaceId: 'debug-fixture',
    appVersion: 'test',
    stores: () => [
      {
        id: 'shop',
        storeName: '诊断测试店',
        platform: 'pdd-web',
        open: true,
        online: true,
        aiEnabled: true,
        sendMode: 'review',
      },
    ],
    logs: () => [
      {
        ...row,
        ai: { stage: 'sent', submitted: true, code: 'sent', reason: '已发送', updatedAt: 100 },
      },
      {
        ...row,
        storeId: 'another',
        reviewFailure: { code: 'another_store', stage: 'confirm', rule: '别的店' },
      },
      ...Array.from({ length: 30 }, (_, index) => ({
        ...row,
        id: 'point-' + index,
        at: 500 + index,
        reviewFailure: {
          code: 'review_hold',
          stage: 'confirm',
          rule: '等待人工确认 api_key=fixture-secret-' + index,
        },
      })),
    ],
    popup: { status: unavailable, set: unavailable },
  })
  const request = { workspaceId: 'debug-fixture', storeId: 'shop', input: 'breakpoints' }
  const result = await registry.run(request)
  expect(result.ok).toBe(true)
  expect(result.text).toContain('等待人工确认')
  expect(result.text).toContain('已隐藏')
  expect(result.text.match(/review_hold/g)).toHaveLength(20)
  expect(result.text).not.toMatch(
    /fixture-private|fixture-unrelated|fixture-secret|another_store|已发送/,
  )
  expect((await registry.run({ ...request, input: 'breakpoints && whoami' })).ok).toBe(false)
  expect((await registry.run({ ...request, workspaceId: 'old' })).ok).toBe(false)
  expect((await registry.run({ ...request, storeId: 'removed' })).ok).toBe(false)
})
