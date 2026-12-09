import { z } from 'zod'
import { OpenPageConnector } from './page-connector'
import { buildPageHook } from './hook-source'
import {
  BCP_HOOK_VERSION,
  BCP_PROTOCOL,
  failFromReason,
  okReply,
  type LtcpInfo,
  type LtcpReply,
  type LtcpRequest,
} from './protocol'
import { LtcpServer } from './transport'
import type { PlatformProfile } from './platforms'
import type { PageSession } from './page-session'

const sendTextSchema = z.object({
  uid: z.string().min(1).max(200),
  text: z.string().min(1).max(2000),
  timeoutMs: z.number().int().positive().max(30_000).optional(),
})

const mediaSchema = z.object({
  uid: z.string().min(1).max(200),
  url: z.string().url().optional(),
  base64: z
    .string()
    .min(1)
    .max(8 * 1024 * 1024)
    .optional(),
  filename: z.string().max(200).optional(),
  timeoutMs: z.number().int().positive().max(30_000).optional(),
})

const historySchema = z.object({
  uid: z.string().min(1).max(200),
  limit: z.number().int().positive().max(200).optional(),
})

const uidSchema = z.object({ uid: z.string().min(1).max(200) })

const discardSchema = z.object({
  uid: z.string().min(1).max(200),
  beforeTs: z.number().finite().nonnegative().optional(),
})

const aiSchema = z.object({ enabled: z.boolean() })

const focusSchema = z.object({
  uid: z.string().min(1).max(200),
  raise: z.boolean().optional(),
})

/**
 * 连接器宿主：把"一个平台页面 + 开放适配器 + BCP 服务"装成一套可被任意客户端接入的东西。
 *
 * 三种用法：
 * 1. Electron 主进程内直接拿 `adapter` 注册给平台工厂（替换原私有加载项）；
 * 2. 同机其他进程通过 `url + token` 说 BCP/1（开放协议，可跨语言）；
 * 3. 测试里注入假的 PageSession，不连真实平台。
 */
export class OpenConnectorHost {
  readonly connector: OpenPageConnector
  readonly #server: LtcpServer
  readonly #profile: PlatformProfile
  readonly #startedAt = Date.now()
  #detach: (() => void) | undefined
  #session: PageSession | undefined

  constructor(options: {
    profile: PlatformProfile
    session: PageSession
    connectorId?: string
    version?: string
    token?: string
    port?: number
  }) {
    this.#profile = options.profile
    this.#session = options.session
    this.connector = new OpenPageConnector({
      id: options.connectorId ?? `open-${options.profile.id}`,
      platformId: options.profile.id,
      accessMode: options.profile.accessMode,
      session: options.session,
    })
    this.#server = new LtcpServer({
      token: options.token,
      port: options.port,
      handler: {
        info: () => this.info(options.version ?? '1.0.0'),
        call: (request) => this.#call(request),
      },
    })
  }

  info(version = '1.0.0'): LtcpInfo {
    return {
      protocol: BCP_PROTOCOL,
      hookVersion: BCP_HOOK_VERSION,
      connector: {
        id: this.connector.id,
        name: `open-connector:${this.#profile.name}`,
        version,
      },
      platform: {
        id: this.#profile.id,
        name: this.#profile.name,
        accessMode: this.#profile.accessMode,
      },
      capabilities: [
        'dom-hook',
        'sse-events',
        'send.text',
        'send.image',
        'send.video',
        'pending.sweep',
        'ai-sync',
      ],
      startedAt: this.#startedAt,
    }
  }

  async start(): Promise<{ url: string; token: string; port: number; adapter: OpenPageConnector }> {
    const started = await this.#server.start()
    this.#detach = this.connector.onEvent((event) => this.#server.publish(event))
    this.connector.start()
    return { ...started, adapter: this.connector }
  }

  async close(): Promise<void> {
    this.#detach?.()
    this.#detach = undefined
    this.connector.dispose()
    await this.#server.close()
  }

  /**
   * 把页面 hook 装进当前页面：新文档走 `Page.addScriptToEvaluateOnNewDocument`，
   * 已加载页面立刻补一次 `Runtime.evaluate`，随后校验版本。
   */
  async injectHook(): Promise<void> {
    const session = this.#session
    if (!session) throw new Error('session_closed')
    const source = buildPageHook(this.#profile.page)
    await session.send('Page.enable')
    await session.send('Page.addScriptToEvaluateOnNewDocument', { source })
    for (let attempt = 0; attempt < 5; attempt++) {
      await session.evaluate(source)
      const present = z
        .boolean()
        .parse(
          await session.evaluate(
            `!!(window.__ltHook && window.__ltHook.version===${BCP_HOOK_VERSION})`,
          ),
        )
      if (present) return
      await new Promise((resolve) => setTimeout(resolve, 150))
    }
    throw new Error('hook_injection_failed')
  }

  async #call(request: LtcpRequest): Promise<LtcpReply> {
    switch (request.method) {
      case 'status':
        return toReply(await this.connector.status())
      case 'ensure':
        return toReply(await this.connector.ensure())
      case 'preparePending':
        return toReply(await this.connector.preparePending())
      case 'popPending':
        return okReply(await this.connector.popPending())
      case 'pendingSnapshot':
        return toReply(await this.connector.pendingSnapshot())
      case 'popMerchantSent':
        return okReply(await this.connector.popMerchantSent())
      case 'selfTest':
        return toReply(await this.connector.selfTest())
      case 'readIdentity':
        return okReply(await this.connector.readIdentity())
      case 'conversationHistory': {
        const params = historySchema.safeParse(request.params)
        if (!params.success) return failFromReason('input_not_found', 'invalid_params')
        return toReply(
          await this.connector.conversationHistory(params.data.uid, { limit: params.data.limit }),
        )
      }
      case 'sendText': {
        const params = sendTextSchema.safeParse(request.params)
        if (!params.success) return failFromReason('input_not_found', 'invalid_params')
        return toReply(
          await this.connector.sendText(params.data.uid, params.data.text, {
            timeoutMs: params.data.timeoutMs,
          }),
        )
      }
      case 'sendImage':
      case 'sendVideo': {
        const params = mediaSchema.safeParse(request.params)
        if (!params.success) return failFromReason('input_not_found', 'invalid_params')
        const payload = {
          url: params.data.url,
          base64: params.data.base64,
          filename: params.data.filename,
        }
        const options = { timeoutMs: params.data.timeoutMs }
        const reply =
          request.method === 'sendImage'
            ? await this.connector.sendImage(params.data.uid, payload, options)
            : await this.connector.sendVideo(params.data.uid, payload, options)
        return toReply(reply)
      }
      case 'release': {
        const params = uidSchema.safeParse(request.params)
        if (!params.success) return failFromReason('input_not_found', 'invalid_params')
        return toReply(await this.connector.release(params.data.uid))
      }
      case 'discard': {
        const params = discardSchema.safeParse(request.params)
        if (!params.success) return failFromReason('input_not_found', 'invalid_params')
        return toReply(
          await this.connector.discard(params.data.uid, { beforeTs: params.data.beforeTs }),
        )
      }
      case 'syncAiEnabled': {
        const params = aiSchema.safeParse(request.params)
        if (!params.success) return failFromReason('hook_not_ready', 'invalid_params')
        return toReply(await this.connector.syncAiEnabled(params.data.enabled))
      }
      case 'focusConversation': {
        const params = focusSchema.safeParse(request.params)
        if (!params.success) return failFromReason('input_not_found', 'invalid_params')
        return toReply(
          await this.connector.focusConversation(params.data.uid, { raise: params.data.raise }),
        )
      }
      default:
        return failFromReason('hook_not_ready', 'method_not_found')
    }
  }
}

function toReply(result: { ok: true } | { ok: false; reason: string; detail?: string }): LtcpReply {
  if (result.ok) return okReply({ ok: true })
  return failFromReason(result.reason, result.detail ?? '')
}
