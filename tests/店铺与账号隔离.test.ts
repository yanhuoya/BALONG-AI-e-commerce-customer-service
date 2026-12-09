// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { ShopSendModes } from '../electron/shopSendModes'
import { buildWorkspaceEngine } from '../electron/workspaceEngine'
import type { OnsiteEngine } from '../electron/onsiteEngine'
import { emptyStill } from '../src/shared/contracts/backend'

it('甲店开启自动发送后，乙店和同名店在独立配置目录中仍默认审核', () => {
  mkdirSync('.local/test', { recursive: true })
  const root = mkdtempSync(join('.local', 'test', 'store-isolation-'))
  try {
    const directory = join(root, 'profile-a')
    const modes = new ShopSendModes(directory)
    modes.set('shop-a', 'auto')
    expect(modes.read('shop-b').mode).toBe('review')
    expect(new ShopSendModes(directory).read('shop-a').mode).toBe('auto')
    expect(new ShopSendModes(join(root, 'profile-b')).read('shop-a').mode).toBe('review')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

it('重新装配账号会话后，拒绝旧工作区指令和旧账号的迟到服务结果', async () => {
  const unused = () => {
    throw new Error('该隔离用例未装配此端口')
  }
  let finishOldAsk!: (value: { owner: number }) => void
  const oldAsk = new Promise<{ owner: number }>((resolve) => {
    finishOldAsk = resolve
  })
  const oldHostDiscarded = vi.fn()
  const calls = vi.fn()
  let hostTallyCount = 0
  const runtime = buildWorkspaceEngine({
    factory(): OnsiteEngine {
      const owner = ++hostTallyCount
      const snapshot = emptyStill()
      snapshot.workspaceId = randomUUID()
      snapshot.managed.active.mode = 'managed'
      snapshot.managed.configured.mode = 'managed'
      snapshot.managed.session.status = 'signed_in'
      snapshot.managed.session.account = {
        userId: owner,
        displayName: `模拟账号 ${owner}`,
        trial: { limit: 0, used: 0, reserved: 0, remaining: 0, expiresAt: 0 },
      }
      return {
        snapshot: () => snapshot,
        subscribe: () => () => true,
        start: async () => {},
        async dispose() {
          if (owner === 1) oldHostDiscarded()
        },
        async execute(command) {
          calls(owner, command.action)
          if (command.action === 'managed-login') snapshot.managed.restartRequired = true
          return { status: 'ok', message: '', data: {} }
        },
        serviceRequest: async () => (owner === 1 ? oldAsk : { owner }),
        setAssistPlatformActive: () => {},
        knowledge: unused,
        dataDirectory: unused,
        storeSync: unused,
        scheduler: unused,
        platformLearning: unused,
        openPlatformLearningSource: unused,
        platformOrders: unused,
        receptionOperations: unused,
        developerDebug: () => undefined,
        setStoreZoom: unused,
        presentStore: unused,
        simulatorStatus: unused,
        assistPlatformSnapshot: unused,
        refreshAssistPlatform: unused,
        openAssistPlatformItem: unused,
        openSimulatorPage: unused,
      }
    },
  })

  try {
    const old = runtime.snapshot().workspaceId
    const stale = runtime.serviceRequest('/api/client/billing', { method: 'GET' })
    await runtime.execute({ workspaceId: old, action: 'managed-login', values: {} })
    await runtime.execute({
      workspaceId: old,
      action: 'activate-model-source',
      values: { mode: 'managed' },
    })
    expect(oldHostDiscarded).toHaveBeenCalledOnce()
    expect(runtime.snapshot().managed.session.account?.userId).toBe(2)
    await expect(
      runtime.execute({ workspaceId: old, action: 'refresh', values: {} }),
    ).rejects.toThrow(/已重启/)
    expect(calls.mock.calls).toEqual([
      [1, 'managed-login'],
      [1, 'save-model-source'],
    ])
    finishOldAsk({ owner: 1 })
    await expect(stale).rejects.toThrow(/已重启/)
    await expect(runtime.serviceRequest('/api/client/billing', { method: 'GET' })).resolves.toEqual(
      {
        owner: 2,
      },
    )
  } finally {
    await runtime.dispose()
  }
})
