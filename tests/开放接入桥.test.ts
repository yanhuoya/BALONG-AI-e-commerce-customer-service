import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { OpenPlatformBridge } from '../electron/open-connector/platform-bridge'
import type {
  ClientConnector,
  ClientConnectorOptions,
} from '../electron/open-connector/connect-platform'
import type { OpenPageConnector } from '../electron/open-connector/page-connector'

function clientRoot(withExecutable: boolean): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'ltcp-bridge-'))
  if (withExecutable) writeFileSync(path.join(dir, 'AliWorkbench.exe'), '')
  return dir
}

interface ConnectCall {
  cdpPort: number
  token: string
  executable: string
}

function fakeConnectorFactory() {
  const calls: ConnectCall[] = []
  let closed = 0
  const adapter = {
    platformId: 'qianniu',
    ensure: async () => ({ ok: true as const }),
    syncAiEnabled: async (enabled: boolean) => ({ ok: true as const, enabled }),
  } as unknown as OpenPageConnector
  const connector: ClientConnector = {
    host: {} as ClientConnector['host'],
    adapter,
    url: 'http://127.0.0.1:10000',
    token: 'token',
    port: 10000,
    cdpPort: 0,
    target: { id: 't', type: 'page', title: 'x', url: 'qianniu' },
    close: async () => {
      closed += 1
    },
  }
  return {
    calls,
    get closed(): number {
      return closed
    },
    connect: async (options: ClientConnectorOptions): Promise<ClientConnector> => {
      calls.push({
        cdpPort: options.cdpPort ?? 0,
        token: options.token ?? '',
        executable: options.executable ?? '',
      })
      return connector
    },
  }
}

describe('平台接入桥（端口策略 B）', () => {
  const bridges: OpenPlatformBridge[] = []
  afterEach(async () => {
    for (const bridge of bridges.splice(0)) await bridge.dispose()
  })

  it('没装客户端时报告 addon-missing；没开 AI 时适配器不假装就绪', async () => {
    const bridge = new OpenPlatformBridge({
      dataDir: clientRoot(false),
      installRoots: [clientRoot(false)],
      includeDefaultRoots: false,
    })
    bridges.push(bridge)
    const entries = bridge.entries()
    expect(entries.map((entry) => entry.id)).toEqual(['qianniu', 'jingmai'])
    expect(entries.every((entry) => entry.availability === 'addon-missing')).toBe(true)

    const adapter = bridge.adapterFor({ id: 'store-1', platform: 'qianniu' })
    const ensured = await adapter.ensure()
    expect(ensured.ok).toBe(false)
    if (!ensured.ok) {
      expect(ensured.reason).toBe('hook_not_ready')
      expect(ensured.detail).toBe('awaiting_ai_enable')
    }
    expect(await adapter.popPending()).toBeNull()
    expect(await adapter.popMerchantSent()).toEqual([])
  })

  it('装了客户端但未开启 AI：报告 not-ready，且不启动任何进程', async () => {
    const root = clientRoot(true)
    let connects = 0
    const bridge = new OpenPlatformBridge({
      dataDir: root,
      installRoots: [root],
      connect: async () => {
        connects += 1
        throw new Error('should_not_launch')
      },
    })
    bridges.push(bridge)
    expect(bridge.availabilityOf('qianniu')).toBe('not-ready')
    const adapter = bridge.adapterFor({ id: 'store-1', platform: 'qianniu' })
    const ensured = await adapter.ensure()
    expect(ensured.ok).toBe(false)
    expect(connects).toBe(0)
  })

  it('开启 AI 才接入：随机回环端口 + 一次性 token；关闭 AI 断开并重启干净实例', async () => {
    const root = clientRoot(true)
    const fake = fakeConnectorFactory()
    const bridge = new OpenPlatformBridge({
      dataDir: root,
      installRoots: [root],
      restartCleanOnStop: false,
      connect: fake.connect,
    })
    bridges.push(bridge)
    const adapter = bridge.adapterFor({ id: 'store-9', platform: 'qianniu' })

    const enabled = await adapter.syncAiEnabled(true)
    expect(enabled.ok).toBe(true)
    expect(fake.calls).toHaveLength(1)
    const call = fake.calls[0]!
    expect(call.cdpPort).toBeGreaterThanOrEqual(20_000)
    expect(call.cdpPort).toBeLessThan(60_000)
    expect(call.token).toMatch(/^[0-9a-f]{32}$/)
    expect(call.executable).toBe(path.join(root, 'AliWorkbench.exe'))
    expect(bridge.availabilityOf('qianniu')).toBe('ready')
    expect(bridge.connectorOf('store-9')).toBeDefined()

    const disabled = await adapter.syncAiEnabled(false)
    expect(disabled.ok).toBe(true)
    expect(fake.closed).toBe(1)
    expect(bridge.connectorOf('store-9')).toBeUndefined()
  })
})
