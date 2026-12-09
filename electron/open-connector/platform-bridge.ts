import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { connectClientPlatform, findExecutable, type ClientConnector } from './connect-platform'
import { platformProfile, withCdpPort } from './platforms'
import type { AdapterFail, AdapterResult, OpenPageConnector } from './page-connector'
import type { AccessMode, LtcpMessage, LtcpPendingRow, LtcpSentRow } from './protocol'

/**
 * 平台接入桥（端口策略 B：按需开）。
 *
 * 生命周期与 AI 接待绑定，而不是与软件启动绑定：
 * - `syncAiEnabled(true)` → 用**随机回环端口**带 `--remote-debugging-port` 启动客户端，
 *   注入页面 hook，建立 BCP 服务；此时才存在控制面。
 * - `syncAiEnabled(false)` → 关闭连接器并结束本次带调试参数的客户端进程，再用**不带参数**
 *   的方式重新启动客户端，调试端口随之消失。
 * - 未开启 AI 时适配器一律返回 `hook_not_ready`，不落任何"假就绪"。
 *
 * 原来由 `message-addons/` + 私有依赖提供的注入器、边车、DLL 与 19995 私有 TCP
 * 已删除；本文件是唯一的平台接入入口。
 */
export type PlatformAvailability = 'ready' | 'not-ready' | 'addon-missing'

export interface PlatformEntry {
  id: string
  label: string
  availability: PlatformAvailability
  reason: string
}

export interface OpenPlatformBridgeOptions {
  dataDir: string
  /** 客户端安装根目录；缺省用环境变量与常见安装位置。 */
  installRoots?: string[]
  /** 是否附加环境变量与常见安装位置；测试里关掉以保证结果确定。 */
  includeDefaultRoots?: boolean
  log?: (message: string) => void
  /** 关闭 AI 后是否用干净参数重启客户端；默认 true（不重启则调试端口会留到用户手动重启）。 */
  restartCleanOnStop?: boolean
  /** 测试注入点。 */
  connect?: (options: Parameters<typeof connectClientPlatform>[0]) => Promise<ClientConnector>
}

const PLATFORM_LABELS: Record<string, string> = {
  qianniu: '千牛客户端',
  jingmai: '京麦客户端',
}

const MIN_PORT = 20_000
const MAX_PORT = 60_000

function randomPort(): number {
  return MIN_PORT + Math.floor(Math.random() * (MAX_PORT - MIN_PORT))
}

function awaitingEnable(): AdapterFail {
  return { ok: false, reason: 'hook_not_ready', detail: 'awaiting_ai_enable' }
}

export class OpenPlatformBridge {
  readonly #options: OpenPlatformBridgeOptions
  readonly #connect: (
    options: Parameters<typeof connectClientPlatform>[0],
  ) => Promise<ClientConnector>
  readonly #active = new Map<string, ClientConnector>()
  readonly #launching = new Map<string, Promise<ClientConnector>>()

  constructor(options: OpenPlatformBridgeOptions) {
    this.#options = options
    this.#connect = options.connect ?? connectClientPlatform
  }

  /** 给平台工厂用的适配器；调用时才决定要不要真的启动客户端。 */
  adapterFor(store: { id: string; platform: string }): OpenLazyAdapter {
    return new OpenLazyAdapter(this, store.id, store.platform)
  }

  connectorOf(storeId: string): OpenPageConnector | undefined {
    return this.#active.get(storeId)?.adapter
  }

  availabilityOf(platformId: string): PlatformAvailability {
    if ([...this.#active.values()].some((item) => item.adapter.platformId === platformId)) {
      return 'ready'
    }
    const profile = platformProfile(platformId)
    if (!profile) return 'addon-missing'
    const executable = findExecutable(profile.executableNames, this.#roots())
    return executable ? 'not-ready' : 'addon-missing'
  }

  entries(): PlatformEntry[] {
    return ['qianniu', 'jingmai'].map((id) => {
      const availability = this.availabilityOf(id)
      const label = PLATFORM_LABELS[id] ?? id
      const reason =
        availability === 'ready'
          ? `${label}已接入，AI 接待期间保持连接`
          : availability === 'not-ready'
            ? `已安装${label}；开启 AI 接待时自动接入，关闭后断开`
            : `未检测到${label}安装，无法添加店铺`
      return { id, label, availability, reason }
    })
  }

  /** 开启接入：随机端口启动客户端 + 注入 hook + 起 BCP 服务。 */
  async activate(storeId: string, platform: string): Promise<OpenPageConnector> {
    const current = this.#active.get(storeId)
    if (current) return current.adapter
    const pending = this.#launching.get(storeId)
    if (pending) return (await pending).adapter
    const task = this.#launch(storeId, platform)
    this.#launching.set(storeId, task)
    try {
      const connector = await task
      this.#active.set(storeId, connector)
      return connector.adapter
    } finally {
      this.#launching.delete(storeId)
    }
  }

  /** 关闭接入：断开连接器 → 结束本次带调试参数的客户端 → 用干净参数重启。 */
  async deactivate(storeId: string, platform: string): Promise<void> {
    const pending = this.#launching.get(storeId)
    const connector =
      this.#active.get(storeId) ?? (pending ? await pending.catch(() => undefined) : undefined)
    this.#active.delete(storeId)
    if (connector) {
      try {
        await connector.close()
      } catch (error) {
        this.#log(`断开 ${platform} 失败：${describe(error)}`)
      }
    }
    if (this.#options.restartCleanOnStop !== false) this.#restartClean(platform)
  }

  async dispose(): Promise<void> {
    const connectors = [...this.#active.values()]
    this.#active.clear()
    for (const connector of connectors) {
      try {
        await connector.close()
      } catch (error) {
        this.#log(`关闭连接器失败：${describe(error)}`)
      }
    }
  }

  async #launch(storeId: string, platform: string): Promise<ClientConnector> {
    const profile = platformProfile(platform)
    if (!profile) throw new Error(`platform_unsupported:${platform}`)
    const executable = findExecutable(profile.executableNames, this.#roots())
    if (!executable) throw new Error('client_executable_not_found')
    let lastError: unknown
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const connector = await this.#connect({
          profile,
          executable,
          cdpPort: randomPort(),
          token: randomBytes(16).toString('hex'),
        })
        this.#log(`${profile.name} 已接入（店铺 ${storeId}，仅 AI 接待期间开放调试通道）`)
        return connector
      } catch (error) {
        lastError = error
      }
    }
    throw lastError instanceof Error ? lastError : new Error('connector_launch_failed')
  }

  /** 关掉带调试参数的实例后，用普通参数重新拉起客户端，避免端口残留。 */
  #restartClean(platform: string): void {
    const profile = platformProfile(platform)
    if (!profile) return
    const executable = findExecutable(profile.executableNames, this.#roots())
    if (!executable) return
    try {
      const args = withCdpPort(profile, 0).filter(
        (arg) => !arg.startsWith('--remote-debugging-port'),
      )
      const child = spawn(executable, args, { detached: true, stdio: 'ignore', windowsHide: false })
      // 打不开时只记日志，不让一个后台重启失败影响关闭 AI 的流程。
      child.on('error', (error) => this.#log(`重启 ${profile.name} 失败：${describe(error)}`))
      child.unref()
      this.#log(`${profile.name} 已用普通参数重新启动，调试端口已关闭`)
    } catch (error) {
      this.#log(`重启 ${profile.name} 失败：${describe(error)}`)
    }
  }

  #roots(): string[] {
    const configured = this.#options.installRoots ?? []
    if (this.#options.includeDefaultRoots === false) {
      return [...configured].filter((item, index, all) => item && all.indexOf(item) === index)
    }
    const env = process.env.BALONG_CLIENT_INSTALL_ROOTS?.split(';').filter(Boolean) ?? []
    const systemDrive = process.env.SystemDrive || 'C:'
    const defaults = [
      `${systemDrive}\\QN`,
      `${process.env.ProgramFiles || `${systemDrive}\\Program Files`}`,
      `${process.env['ProgramFiles(x86)'] || `${systemDrive}\\Program Files (x86)`}`,
      'D:\\Program Files',
      'D:\\QN',
    ]
    return [...configured, ...env, ...defaults].filter(
      (item, index, all) => item && all.indexOf(item) === index,
    )
  }

  #log(message: string): void {
    this.#options.log?.(message)
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200)
}

/**
 * 延迟适配器：在不启动客户端的前提下满足 Adapter Contract v2 的成员要求。
 * 未开启 AI 时所有方法返回 `hook_not_ready`，绝不假装成功。
 */
export class OpenLazyAdapter {
  readonly id: string
  readonly accessMode: AccessMode = 'client-inject'
  readonly #bridge: OpenPlatformBridge
  readonly #storeId: string
  readonly #platform: string

  constructor(bridge: OpenPlatformBridge, storeId: string, platform: string) {
    this.#bridge = bridge
    this.#storeId = storeId
    this.#platform = platform
    this.id = `open-${platform}`
  }

  supports(platformId: string): boolean {
    return platformId === this.#platform
  }

  async ensure(): Promise<AdapterResult> {
    const connector = this.#connector()
    return connector ? connector.ensure() : awaitingEnable()
  }

  async preparePending(): Promise<AdapterResult<{ count: number }>> {
    const connector = this.#connector()
    return connector ? connector.preparePending() : awaitingEnable()
  }

  async popPending(): Promise<LtcpPendingRow | null> {
    const connector = this.#connector()
    return connector ? connector.popPending() : null
  }

  async pendingSnapshot(): Promise<AdapterResult<{ count: number; uids: string[] }>> {
    const connector = this.#connector()
    return connector ? connector.pendingSnapshot() : { ok: true, count: 0, uids: [] }
  }

  async conversationHistory(
    uid: string,
    options: { limit?: number } = {},
  ): Promise<AdapterResult<{ messages: LtcpMessage[] }>> {
    const connector = this.#connector()
    return connector ? connector.conversationHistory(uid, options) : awaitingEnable()
  }

  async sendText(
    uid: string,
    text: string,
    options: { timeoutMs?: number } = {},
  ): Promise<AdapterResult<{ msgId?: string }>> {
    const connector = this.#connector()
    return connector ? connector.sendText(uid, text, options) : awaitingEnable()
  }

  async sendImage(
    uid: string,
    payload: { url?: string; base64?: string; filename?: string },
    options: { timeoutMs?: number } = {},
  ): Promise<AdapterResult<{ msgId?: string }>> {
    const connector = this.#connector()
    return connector ? connector.sendImage(uid, payload, options) : awaitingEnable()
  }

  async sendVideo(
    uid: string,
    payload: { url?: string; base64?: string; filename?: string },
    options: { timeoutMs?: number } = {},
  ): Promise<AdapterResult<{ msgId?: string }>> {
    const connector = this.#connector()
    return connector ? connector.sendVideo(uid, payload, options) : awaitingEnable()
  }

  async release(uid: string): Promise<AdapterResult> {
    const connector = this.#connector()
    return connector ? connector.release(uid) : { ok: true }
  }

  async discard(uid: string, options: { beforeTs?: number } = {}): Promise<AdapterResult> {
    const connector = this.#connector()
    return connector ? connector.discard(uid, options) : { ok: true }
  }

  async popMerchantSent(): Promise<LtcpSentRow[]> {
    const connector = this.#connector()
    return connector ? connector.popMerchantSent() : []
  }

  /**
   * AI 开关就是接入开关：开 → 启动客户端并接入；关 → 断开并重启干净实例。
   */
  async syncAiEnabled(enabled: boolean): Promise<AdapterResult<{ enabled: boolean }>> {
    if (!enabled) {
      const connector = this.#connector()
      const result = connector
        ? await connector.syncAiEnabled(false)
        : { ok: true as const, enabled: false }
      await this.#bridge.deactivate(this.#storeId, this.#platform)
      return result
    }
    await this.#bridge.activate(this.#storeId, this.#platform)
    const connector = this.#connector()
    if (!connector) return awaitingEnable()
    return connector.syncAiEnabled(true)
  }

  async focusConversation(uid: string, options: { raise?: boolean } = {}): Promise<AdapterResult> {
    const connector = this.#connector()
    return connector ? connector.focusConversation(uid, options) : awaitingEnable()
  }

  async readIdentity(): Promise<{ ok: boolean; title?: string; uid?: string }> {
    const connector = this.#connector()
    return connector ? connector.readIdentity() : { ok: false }
  }

  async selfTest(): Promise<AdapterResult<{ checks: Record<string, number> }>> {
    const connector = this.#connector()
    return connector ? connector.selfTest() : awaitingEnable()
  }

  #connector(): OpenPageConnector | undefined {
    return this.#bridge.connectorOf(this.#storeId)
  }
}
