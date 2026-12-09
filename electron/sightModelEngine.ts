import type { ExpertiseModelPort } from './expertiseEngine'
import type { ModelNotice } from './frameShrink'
import { rosterCustomModels } from './rosterCustomModels'
import {
  sightVerificationCue,
  sightVerificationSuiteRevision,
  sightVerificationAnswerFits,
  sightVerificationPicturePayloadLink,
} from './sightModelVerification'
import type { SightCustomRoute, SightVerificationTicket } from './sightModelPreference'
import type { SightModelPreferenceShop } from './sightModelPreference'
import type {
  SightModelProbeOutcome,
  SightModelConfirmOutcome,
} from '../src/shared/contracts/sight'

type WholeEntry = Parameters<ExpertiseModelPort['complete']>[0]
type SightOutcome = ReturnType<ExpertiseModelPort['vision']>

export interface SightTraceUsage {
  promptTokens?: number
  completionTokens?: number
  totalTokens?: number
}

/** 可供现有日志/诊断端口消费的安全投影；不包含请求头、Key、图片或响应原文。 */
export interface SightTraceOccasion {
  traceId?: string
  model: string
  usage?: SightTraceUsage
}

interface ChatCompletionReplyBack {
  text: string
  usage?: SightTraceUsage
}

interface CombinedBeacon {
  signal: AbortSignal
  cleanup(): void
  timedOut(): boolean
  externalAborted(): boolean
}

class SightAskFault extends Error {
  constructor(
    message: string,
    readonly kind: 'aborted' | 'timeout' | 'network' | 'http' | 'invalid',
  ) {
    super(message)
  }
}

const fallbackDefaultDeadlineMs = 60_000
const ceilingDeadlineMs = 120_000

function combineBeacon(beacon: AbortSignal | undefined, deadlineMs: number): CombinedBeacon {
  const canceller = new AbortController()
  let timedOut = false
  const externalAborted = () => beacon?.aborted === true
  const abort = () => canceller.abort()
  if (externalAborted()) canceller.abort()
  else beacon?.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(() => {
    timedOut = true
    canceller.abort()
  }, deadlineMs)
  return {
    signal: canceller.signal,
    cleanup() {
      clearTimeout(timer)
      beacon?.removeEventListener('abort', abort)
    },
    timedOut: () => timedOut,
    externalAborted,
  }
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new SightAskFault('视觉模型响应格式无效', 'invalid')
  return value as Record<string, unknown>
}

function rows(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new SightAskFault('视觉模型响应格式无效', 'invalid')
  return value
}

function numeric(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function usageOf(value: unknown): SightTraceUsage | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const usage = value as Record<string, unknown>
  const cueToken = numeric(usage.prompt_tokens)
  const completionToken = numeric(usage.completion_tokens)
  const sumToken = numeric(usage.total_tokens)
  if (cueToken === undefined && completionToken === undefined && sumToken === undefined)
    return undefined
  return {
    ...(cueToken === undefined ? {} : { promptTokens: cueToken }),
    ...(completionToken === undefined ? {} : { completionTokens: completionToken }),
    ...(sumToken === undefined ? {} : { totalTokens: sumToken }),
  }
}

function contentWordingText(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) {
    const parts: string[] = []
    for (const part of value) {
      if (part && typeof part === 'object' && !Array.isArray(part)) {
        const text = (part as Record<string, unknown>).text
        if (typeof text === 'string') parts.push(text)
      }
    }
    if (parts.length) return parts.join('')
  }
  throw new SightAskFault('视觉模型没有返回可核对文本', 'invalid')
}

function hasPicture(messages: ModelNotice): boolean {
  return messages.some(
    (message) =>
      typeof message.content !== 'string' &&
      message.content.some((part) => part.type === 'image_url'),
  )
}

function failureNotice(error: unknown): string {
  return error instanceof Error ? error.message : '图片模型操作失败'
}

/**
 * 知识模型端口包装器。本类只用于现有 knowledge model 注入点：
 * - 图片请求仅在 local + custom + 当前验证有效时去独立端点；
 * - 文本、inherit 和 managed 始终委托原端口；
 * - 不按模型名称推断、不静默回退，且返回前复核代次、workspace 与 isCurrent。
 */
export class SightModelEngine {
  private readonly store: SightModelPreferenceShop
  private readonly base: ExpertiseModelPort
  private readonly modelSource: () => 'local' | 'managed'
  private readonly assertActive: () => void
  private readonly request: typeof fetch
  private readonly timeoutMs: number
  private readonly onTrace?: (event: SightTraceOccasion) => void

  constructor(options: {
    store: SightModelPreferenceShop
    base: ExpertiseModelPort
    modelSource?: () => 'local' | 'managed'
    assertActive?: () => void
    request?: typeof fetch
    timeoutMs?: number
    onTrace?: (event: SightTraceOccasion) => void
  }) {
    this.store = options.store
    this.base = options.base
    this.modelSource = options.modelSource ?? (() => 'local')
    this.assertActive = options.assertActive ?? (() => {})
    this.request = options.request ?? fetch
    this.timeoutMs = Math.max(
      1,
      Math.min(ceilingDeadlineMs, options.timeoutMs ?? fallbackDefaultDeadlineMs),
    )
    this.onTrace = options.onTrace
  }

  knowledgePort(): ExpertiseModelPort {
    return {
      complete: (input) => this.complete(input),
      vision: () => this.vision(),
      identity: () => this.identity(),
      minimumIntervalMs: () => this.base.minimumIntervalMs?.() ?? 0,
    }
  }

  private assertReturnAllowed(
    generation: number,
    isCurrent?: () => boolean,
    beacon?: AbortSignal,
  ): void {
    if (beacon?.aborted || isCurrent?.() === false) throw new Error('知识任务已取消')
    this.assertActive()
    if (this.store.generation() !== generation)
      throw new Error('图片模型配置已变化，请重新估算学习计划后重试')
  }

  private trace(event: SightTraceOccasion): void {
    try {
      this.onTrace?.(event)
    } catch {
      // 诊断端口不能改变实际模型结果或把已付费响应变成可重试失败。
    }
  }

  private async chatCompletion(
    route: SightCustomRoute,
    input: WholeEntry,
    ceilingToken: number,
    deadlineMs: number,
    traceId?: string,
  ): Promise<ChatCompletionReplyBack> {
    if (input.signal?.aborted) throw new Error('视觉模型请求已取消')
    const combined = combineBeacon(input.signal, deadlineMs)
    try {
      const endpoint = new URL(`${route.baseUrl}/chat/completions`)
      let response: Response
      try {
        response = await this.request(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${route.apiKey}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: route.model,
            messages: input.messages,
            max_tokens: ceilingToken,
            stream: false,
          }),
          redirect: 'error',
          signal: combined.signal,
        })
      } catch {
        if (combined.externalAborted()) throw new Error('视觉模型请求已取消')
        if (combined.timedOut()) throw new Error('视觉模型请求超时')
        throw new Error('视觉模型请求失败，请检查端点、网络或服务状态')
      }
      if (!response.ok) throw new Error(`视觉模型请求失败（HTTP ${response.status}）`)
      let body: unknown
      try {
        body = await response.json()
      } catch {
        if (combined.externalAborted()) throw new Error('视觉模型请求已取消')
        if (combined.timedOut()) throw new Error('视觉模型请求超时')
        throw new Error('视觉模型响应不是有效 JSON')
      }
      const payload = record(body)
      const choice = rows(payload.choices)[0]
      const message = record(record(choice).message)
      const text = contentWordingText(message.content)
      const usage = usageOf(payload.usage)
      this.trace({
        ...(traceId ? { traceId } : {}),
        model: route.model,
        ...(usage ? { usage } : {}),
      })
      return { text, ...(usage ? { usage } : {}) }
    } finally {
      combined.cleanup()
    }
  }

  async complete(input: WholeEntry): Promise<string> {
    this.assertActive()
    if (input.signal?.aborted) throw new Error('知识任务已取消')
    if (input.isCurrent?.() === false) throw new Error('知识任务已取消')
    // Managed learning keeps its account identity and pace; local vision generation
    // must never invalidate an in-flight managed request.
    if (this.modelSource() === 'managed') return this.base.complete(input)
    const generation = this.store.generation()
    const independent = this.store.snapshot().mode === 'custom' && hasPicture(input.messages)
    if (!independent) {
      const result = await this.base.complete(input)
      this.assertReturnAllowed(generation, input.isCurrent, input.signal)
      return result
    }
    const route = this.store.resolveCustomRoute(true)
    const timeout = Math.max(1, Math.min(ceilingDeadlineMs, input.timeoutMs ?? this.timeoutMs))
    const response = await this.chatCompletion(
      route,
      input,
      Math.max(1, Math.min(32_000, input.maxTokens ?? 4096)),
      timeout,
      input.traceId,
    )
    this.assertReturnAllowed(generation, input.isCurrent, input.signal)
    return response.text
  }

  vision(): SightOutcome {
    this.assertActive()
    if (this.modelSource() === 'managed') return this.base.vision()
    const snapshot = this.store.snapshot()
    if (snapshot.mode === 'inherit') {
      const inherited = this.base.vision()
      return {
        ...inherited,
        reason: `${inherited.reason || '沿用文字模型'}（未独立验证）`,
      }
    }
    if (snapshot.status === 'verified')
      return {
        supported: true,
        maxImages: 4,
        reason: '使用已通过固定合成图验证的独立图片模型。',
      }
    return { supported: false, maxImages: 4, reason: snapshot.reason }
  }

  identity(): string {
    this.assertActive()
    const baseIdentityMark = this.base.identity?.() ?? 'configured'
    if (this.modelSource() === 'managed') return baseIdentityMark
    // 代次只进入主进程学习计划 identity，不进入渲染快照；配置改变会让旧估算失效。
    return `${baseIdentityMark}|vision:${this.store.snapshot().mode}:${this.store.generation()}`
  }

  async probe(
    options: {
      signal?: AbortSignal
      isCurrent?: () => boolean
      expected?: import('../src/shared/contracts/sight').SightModelExpected
    } = {},
  ): Promise<SightModelProbeOutcome> {
    this.assertActive()
    if (options.expected) this.store.assertExpected(options.expected)
    let route: SightCustomRoute
    try {
      route = this.store.resolveCustomRoute(false)
    } catch (error) {
      return { ok: false, message: failureNotice(error) }
    }
    const generation = this.store.generation()
    if (options.signal?.aborted) throw new Error('图片模型连接测试已取消')
    if (options.isCurrent?.() === false) throw new Error('图片模型连接测试已取消')
    const outer = options.signal
    const askWithOuter: typeof fetch = (input, seed2) => {
      // listCustomModels 还会读取 /models 响应体；合并信号必须活到 body 消费结束。
      const signals = [seed2?.signal, outer].filter(
        (beacon): beacon is AbortSignal => beacon !== null && beacon !== undefined,
      )
      const beacon =
        signals.length > 1
          ? AbortSignal.any(signals)
          : signals.length === 1
            ? signals[0]
            : undefined
      return this.request(input, { ...seed2, ...(beacon ? { signal: beacon } : {}) })
    }
    try {
      const models = await rosterCustomModels(
        { baseUrl: route.baseUrl, apiKey: route.apiKey },
        askWithOuter,
      )
      if (outer?.aborted) throw new Error('图片模型连接测试已取消')
      if (options.isCurrent?.() === false) throw new Error('图片模型连接测试已取消')
      this.assertActive()
      if (this.store.generation() !== generation)
        throw new Error('图片模型配置已变化，请重新测试连接')
      return {
        ok: true,
        message: models.length
          ? `连接成功，模型目录返回 ${models.length} 项；普通连接不代表图片能力已验证。`
          : '连接成功；普通连接不代表图片能力已验证。',
      }
    } catch (error) {
      if (outer?.aborted || options.isCurrent?.() === false)
        throw new Error('图片模型连接测试已取消')
      if (
        error instanceof Error &&
        (error.message.includes('已变化') || error.message.includes('连接测试已取消'))
      )
        throw error
      return { ok: false, message: failureNotice(error) }
    }
  }

  async verify(
    options: {
      signal?: AbortSignal
      isCurrent?: () => boolean
      expected?: import('../src/shared/contracts/sight').SightModelExpected
    } = {},
  ): Promise<SightModelConfirmOutcome> {
    this.assertActive()
    if (options.expected) this.store.assertExpected(options.expected)
    const route = this.store.resolveCustomRoute(false)
    const ticket: SightVerificationTicket = this.store.captureVerificationTicket()
    const generation = this.store.generation()
    if (options.signal?.aborted) throw new Error('图片验证已取消')
    if (options.isCurrent?.() === false) throw new Error('图片验证已取消')
    const messages: ModelNotice = [
      {
        role: 'user',
        content: [
          { type: 'text', text: sightVerificationCue },
          {
            type: 'image_url',
            image_url: { url: sightVerificationPicturePayloadLink() },
          },
        ],
      },
    ]
    const timeout = this.timeoutMs
    let response: ChatCompletionReplyBack
    try {
      response = await this.chatCompletion(
        route,
        {
          messages,
          maxTokens: 8,
          timeoutMs: timeout,
          signal: options.signal,
        },
        Math.max(8, Math.min(32, 8)),
        timeout,
      )
    } catch (error) {
      if (options.signal?.aborted) throw new Error('图片验证已取消')
      if (options.isCurrent?.() === false) throw new Error('图片验证已取消')
      this.assertActive()
      if (this.store.generation() !== generation)
        throw new Error('图片模型配置已变化，请重新执行固定合成图验证')
      const recorded = this.store.recordVerification(ticket, {
        ok: false,
        reason: '固定合成图验证请求失败，请检查端点、网络、模型和 Key 后重试。',
      })
      return {
        ok: false,
        status: recorded.snapshot.status,
        revision: recorded.revision,
        message: failureNotice(error),
      }
    }
    if (options.signal?.aborted) throw new Error('图片验证已取消')
    if (options.isCurrent?.() === false) throw new Error('图片验证已取消')
    this.assertActive()
    if (this.store.generation() !== generation)
      throw new Error('图片模型配置已变化，请重新执行固定合成图验证')
    if (!sightVerificationAnswerFits(response.text)) {
      const recorded = this.store.recordVerification(ticket, {
        ok: false,
        reason: '固定合成图验证失败：模型没有按从上到下的顺序返回两个可核对颜色。',
      })
      return {
        ok: false,
        status: recorded.snapshot.status,
        revision: recorded.revision,
        message: '固定合成图验证失败：模型未返回可核对的答案。',
      }
    }
    const recorded = this.store.recordVerification(ticket, { ok: true })
    return {
      ok: true,
      status: recorded.snapshot.status,
      revision: recorded.revision,
      message: `图片识别验证通过（验证套件 v${sightVerificationSuiteRevision}）。`,
    }
  }
}
