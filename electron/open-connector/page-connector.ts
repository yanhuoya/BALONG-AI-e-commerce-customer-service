import { z } from 'zod'
import {
  BCP_HOOK_VERSION,
  failFromReason,
  isAdapterFailureReason,
  ltcpMessageSchema,
  ltcpPendingRowSchema,
  ltcpSentRowSchema,
  type AccessMode,
  type AdapterFailureReason,
  type LtcpEvent,
  type LtcpMessage,
  type LtcpPendingRow,
  type LtcpSentRow,
} from './protocol'
import { PAGE_HOOK_GLOBAL } from './hook-source'
import type { PageSession } from './page-session'

export type AdapterOk<T extends object = object> = { ok: true } & T
export type AdapterFail = { ok: false; reason: AdapterFailureReason; detail?: string }
export type AdapterResult<T extends object = object> = AdapterOk<T> | AdapterFail

function ok<T extends object>(extra: T): AdapterOk<T> {
  return { ok: true, ...extra }
}

function fail(reason: AdapterFailureReason, detail?: string): AdapterFail {
  return detail ? { ok: false, reason, detail: detail.slice(0, 300) } : { ok: false, reason }
}

function recordOf(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.slice(0, 300) : ''
}

function jsLiteral(value: unknown): string {
  const json = JSON.stringify(value === undefined ? null : value) ?? 'null'
  return json.replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
}

const hookReplySchema = z.object({
  ok: z.boolean(),
  reason: z.string().optional(),
  detail: z.string().optional(),
  msgId: z.string().optional(),
})

const sweepSchema = z.object({
  ok: z.boolean(),
  reason: z.string().optional(),
  rows: z.array(ltcpPendingRowSchema).default([]),
})

const snapshotSchema = z.object({
  ready: z.boolean(),
  currentUid: z.string().default(''),
  conversations: z
    .array(
      z.object({
        uid: z.string(),
        title: z.string().default(''),
        unread: z.number().default(0),
      }),
    )
    .default([]),
})

const selfTestSchema = z.object({
  ok: z.boolean(),
  profileId: z.string().default(''),
  checks: z.record(z.string(), z.number()).default({}),
})

const drainSchema = z.array(
  z.object({
    seq: z.number(),
    name: z.string(),
    data: z.unknown(),
    ts: z.number(),
  }),
)

/**
 * 开放页面适配器：用 Adapter Contract v2 的方法表把 `window.__ltHook` 包装成适配器。
 *
 * 与私有加载项的区别只在"怎么拿到页面"：这里一律走 CDP + DOM 标准；
 * 业务语义（认领、释放、丢弃、发送确认、自发送台账）与 v2 契约逐条对齐。
 */
export class OpenPageConnector {
  readonly id: string
  readonly accessMode: AccessMode
  readonly platformId: string
  readonly #session: PageSession
  readonly #hookVersion: number
  readonly #history = new Map<string, LtcpMessage[]>()
  readonly #rows = new Map<string, LtcpPendingRow>()
  readonly #claimed = new Set<string>()
  readonly #listeners = new Set<(event: LtcpEvent) => void>()
  #pump: ReturnType<typeof setInterval> | undefined
  #sequence = 0
  #lastError = ''

  constructor(options: {
    id: string
    platformId: string
    accessMode: AccessMode
    session: PageSession
    hookVersion?: number
  }) {
    this.id = options.id
    this.platformId = options.platformId
    this.accessMode = options.accessMode
    this.#session = options.session
    this.#hookVersion = options.hookVersion ?? BCP_HOOK_VERSION
  }

  get session(): PageSession {
    return this.#session
  }

  onEvent(listener: (event: LtcpEvent) => void): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  supports(platformId: string): boolean {
    return platformId === this.platformId
  }

  /** 会话就绪后开始拉取页面事件；重复调用是幂等的。 */
  start(): void {
    if (this.#pump) return
    this.#pump = setInterval(() => {
      void this.#poll()
    }, 800)
  }

  dispose(): void {
    if (this.#pump) clearInterval(this.#pump)
    this.#pump = undefined
    this.#session.close()
  }

  async status(): Promise<
    AdapterResult<{ hookVersion: number; hooks: boolean; lastError: string }>
  > {
    try {
      const snapshot = snapshotSchema.parse(await this.#invoke('snapshot', {}))
      return ok({
        hookVersion: this.#hookVersion,
        hooks: snapshot.ready,
        lastError: this.#lastError,
      })
    } catch (error) {
      return fail(this.#reasonOf(error), this.#messageOf(error))
    }
  }

  async ensure(): Promise<AdapterResult> {
    try {
      const snapshot = snapshotSchema.parse(await this.#invoke('snapshot', {}))
      if (!snapshot.ready) return fail('hook_not_ready', 'page_not_ready')
      this.start()
      return ok({})
    } catch (error) {
      return fail(this.#reasonOf(error), this.#messageOf(error))
    }
  }

  async preparePending(): Promise<AdapterResult<{ count: number }>> {
    try {
      const swept = sweepSchema.parse(await this.#invoke('sweep', { max: 6 }))
      this.#absorb(swept.rows)
      return ok({ count: this.#rows.size })
    } catch (error) {
      return fail(this.#reasonOf(error), this.#messageOf(error))
    }
  }

  async popPending(): Promise<LtcpPendingRow | null> {
    await this.#poll()
    for (const [uid, row] of this.#rows) {
      if (this.#claimed.has(uid)) continue
      this.#claimed.add(uid)
      const claimed: LtcpPendingRow = { ...row, claimedAt: Date.now() }
      this.#rows.set(uid, claimed)
      return claimed
    }
    return null
  }

  async pendingSnapshot(): Promise<AdapterResult<{ count: number; uids: string[] }>> {
    const uids = [...this.#rows.keys()].filter((uid) => !this.#claimed.has(uid))
    return ok({ count: uids.length, uids })
  }

  async conversationHistory(
    uid: string,
    options: { limit?: number } = {},
  ): Promise<AdapterResult<{ messages: LtcpMessage[] }>> {
    try {
      const limit = Math.max(1, Math.min(options.limit ?? 50, 200))
      await this.#poll()
      const local = this.#history.get(uid) ?? []
      if (local.length >= limit) return ok({ messages: local.slice(-limit) })
      const reply = await this.#invoke('history', { uid, limit })
      const parsed = z
        .object({ ok: z.boolean(), messages: z.array(ltcpMessageSchema).default([]) })
        .parse(reply)
      if (!parsed.ok) return fail('hook_not_ready', 'history_unavailable')
      const merged = [...parsed.messages]
      this.#history.set(uid, merged.slice(-200))
      return ok({ messages: merged.slice(-limit) })
    } catch (error) {
      return fail(this.#reasonOf(error), this.#messageOf(error))
    }
  }

  async sendText(
    uid: string,
    text: string,
    options: { timeoutMs?: number } = {},
  ): Promise<AdapterResult<{ msgId?: string }>> {
    return this.#send('sendText', uid, { text: text.slice(0, 2000), timeoutMs: options.timeoutMs })
  }

  async sendImage(
    uid: string,
    payload: { url?: string; base64?: string; filename?: string },
    options: { timeoutMs?: number } = {},
  ): Promise<AdapterResult<{ msgId?: string }>> {
    return this.#send('sendImage', uid, {
      url: payload.url,
      base64: payload.base64,
      filename: payload.filename,
      timeoutMs: options.timeoutMs,
    })
  }

  async sendVideo(
    uid: string,
    payload: { url?: string; base64?: string; filename?: string },
    options: { timeoutMs?: number } = {},
  ): Promise<AdapterResult<{ msgId?: string }>> {
    return this.#send('sendVideo', uid, {
      url: payload.url,
      base64: payload.base64,
      filename: payload.filename,
      timeoutMs: options.timeoutMs,
    })
  }

  async release(uid: string): Promise<AdapterResult> {
    this.#claimed.delete(uid)
    return ok({})
  }

  async discard(uid: string, options: { beforeTs?: number } = {}): Promise<AdapterResult> {
    this.#claimed.delete(uid)
    const row = this.#rows.get(uid)
    if (!row) return ok({})
    const before = options.beforeTs ?? Number.POSITIVE_INFINITY
    const kept = row.messages.filter((message) => message.ts > before)
    if (!kept.length) this.#rows.delete(uid)
    else this.#rows.set(uid, { ...row, messages: kept })
    return ok({})
  }

  async popMerchantSent(): Promise<LtcpSentRow[]> {
    try {
      const parsed = z.array(ltcpSentRowSchema).parse(await this.#invoke('sent', {}))
      return parsed
    } catch {
      return []
    }
  }

  async syncAiEnabled(enabled: boolean): Promise<AdapterResult<{ enabled: boolean }>> {
    try {
      const parsed = z
        .object({ ok: z.boolean(), enabled: z.boolean().default(enabled) })
        .parse(await this.#invoke('aiEnabled', { enabled }))
      return parsed.ok ? ok({ enabled: parsed.enabled }) : fail('hook_not_ready', 'ai_sync_failed')
    } catch (error) {
      return fail(this.#reasonOf(error), this.#messageOf(error))
    }
  }

  async focusConversation(uid: string, options: { raise?: boolean } = {}): Promise<AdapterResult> {
    void options
    try {
      const parsed = hookReplySchema.parse(await this.#invoke('open', { uid }))
      return parsed.ok ? ok({}) : fail(this.#reasonFrom(parsed.reason), parsed.detail)
    } catch (error) {
      return fail(this.#reasonOf(error), this.#messageOf(error))
    }
  }

  async readIdentity(): Promise<{ ok: boolean; title?: string; uid?: string }> {
    try {
      const snapshot = snapshotSchema.parse(await this.#invoke('snapshot', {}))
      const current = snapshot.conversations.find((row) => row.uid === snapshot.currentUid)
      return { ok: snapshot.ready, uid: snapshot.currentUid, title: current?.title ?? '' }
    } catch {
      return { ok: false }
    }
  }

  async selfTest(): Promise<AdapterResult<{ checks: Record<string, number> }>> {
    try {
      const parsed = selfTestSchema.parse(await this.#invoke('selfTest', {}))
      return ok({ checks: parsed.checks })
    } catch (error) {
      return fail(this.#reasonOf(error), this.#messageOf(error))
    }
  }

  async #send(
    method: 'sendText' | 'sendImage' | 'sendVideo',
    uid: string,
    args: Record<string, unknown>,
  ): Promise<AdapterResult<{ msgId?: string }>> {
    if (!uid) return fail('input_not_found', 'uid_required')
    try {
      const parsed = hookReplySchema.parse(await this.#invoke(method, { uid, ...args }))
      if (!parsed.ok) return fail(this.#reasonFrom(parsed.reason), parsed.detail)
      this.#claimed.delete(uid)
      return parsed.msgId ? ok({ msgId: parsed.msgId }) : ok({})
    } catch (error) {
      return fail(this.#reasonOf(error), this.#messageOf(error))
    }
  }

  async #poll(): Promise<void> {
    try {
      const events = drainSchema.parse(await this.#invoke('drain', {}))
      for (const event of events) {
        if (event.name === 'message' || event.name === 'sent') {
          const data = recordOf(event.data)
          const uid = textOf(data?.uid)
          const message = data?.message
          if (uid && message) this.#absorbMessages(uid, [message])
        }
        this.#emit(event.name, event.data)
      }
    } catch (error) {
      this.#lastError = this.#messageOf(error)
    }
  }

  #absorb(rows: LtcpPendingRow[]): void {
    for (const row of rows) {
      this.#absorbMessages(row.uid, row.messages)
      const existing = this.#rows.get(row.uid)
      if (!existing) {
        this.#rows.set(row.uid, row)
        this.#emit('pending', { uid: row.uid, title: row.username ?? '' })
        continue
      }
      const seen = new Set(existing.messages.map((message) => message.msgId))
      const merged = [...existing.messages]
      for (const message of row.messages) {
        if (!seen.has(message.msgId)) merged.push(message)
      }
      this.#rows.set(row.uid, { ...existing, messages: merged.slice(-50), claimedAt: undefined })
    }
  }

  #absorbMessages(uid: string, raw: unknown[]): void {
    const known = new Set((this.#history.get(uid) ?? []).map((message) => message.msgId))
    const list = [...(this.#history.get(uid) ?? [])]
    for (const item of raw) {
      const parsed = ltcpMessageSchema.safeParse(item)
      if (!parsed.success) continue
      if (known.has(parsed.data.msgId)) continue
      known.add(parsed.data.msgId)
      list.push(parsed.data)
    }
    this.#history.set(uid, list.slice(-200))
  }

  #emit(name: string, data: unknown): void {
    const event: LtcpEvent = {
      id: `e${++this.#sequence}`,
      name: name === 'sent' ? 'sent' : name === 'pending' ? 'pending' : 'message',
      data,
      ts: Date.now(),
    }
    for (const listener of this.#listeners) listener(event)
  }

  async #invoke(method: string, args: Record<string, unknown>): Promise<unknown> {
    const expression = [
      '(function(){',
      `var h=window.${PAGE_HOOK_GLOBAL};`,
      `if(!h||h.version!==${this.#hookVersion})return {missing:true};`,
      `var fn=h[${jsLiteral(method)}];`,
      'if(typeof fn!=="function")return {missing:true};',
      `return fn(${jsLiteral(args)});`,
      '})()',
    ].join('')
    const value = await this.#session.evaluate(expression, { awaitPromise: true })
    const record = recordOf(value)
    if (record?.missing) throw new Error('hook_not_ready')
    return value
  }

  #reasonFrom(reason: string | undefined): AdapterFailureReason {
    if (reason && isAdapterFailureReason(reason)) return reason
    return 'hook_not_ready'
  }

  #reasonOf(error: unknown): AdapterFailureReason {
    const message = this.#messageOf(error)
    if (isAdapterFailureReason(message)) return message
    if (message.startsWith('cdp_error') || message === 'hook_not_ready') return 'hook_not_ready'
    return 'hook_not_ready'
  }

  #messageOf(error: unknown): string {
    return error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300)
  }
}

/** 协议层失败到适配器失败的转换，供宿主统一使用。 */
export function toAdapterFailure(reply: ReturnType<typeof failFromReason>): AdapterFail {
  if (reply.ok) return fail('hook_not_ready', 'unexpected_ok')
  return fail(isAdapterFailureReason(reply.error.code) ? reply.error.code : 'hook_not_ready')
}
