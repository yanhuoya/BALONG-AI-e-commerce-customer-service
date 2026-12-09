import type { MerchandiseAnswerAskPreview } from '../src/shared/contracts/expertiseTenant'
import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { BackendStill } from '../src/shared/contracts/backend'
import { simPlatformId } from '../src/shared/contracts/simulation'
import { sheetAssessFingerprint, sheetAssessSchema } from './dialogAssess'
import { skimShopAnswerMode, shopAnswerIssue } from './shopAnswerMode'
import { unobservedDialogNotice } from './dialogFrame'
import { NoticeProbe, aiMode, type HandObservation } from './noticeProbe'
import {
  assessDecisionSchema,
  shrinkParticularSchema,
  merchandiseRawTraceSchema,
  answerPhotoSchema,
  merchandiseRawTraceCap,
  type LogRecord,
  type ModelTrace,
  type AnswerMerchandise,
  type AnswerAssess,
  type AssessLogFailure,
  type ShopSendModeMode,
} from '../src/shared/contracts/assess'

const chainSchema = z.array(
  z.object({
    from: z.string(),
    content: z.string().default(''),
    ts: z.number().optional(),
    msgId: z.union([z.string(), z.number()]).optional(),
    type: z.string().optional(),
  }),
)
type Chain = z.infer<typeof chainSchema>
export interface SendProposal {
  storeId: string
  uid: string
  text: string
  thread: unknown
  traceId?: string
  invalidReason?(): string
  isCurrent(): boolean
  getHistory(): Promise<{ known: boolean; messages: unknown }>
  pageReview?: unknown
  getPageReview?: (focus?: boolean) => Promise<unknown>
  retryNewMessage?: boolean
  reviewExpired?: boolean
  productReply?: boolean
  answerImages?: {
    count: number
    read(index: number): { base64: string; filename: string; mimeType: string }
  }
  /**
   * 厂商在装饰最终正文时确认“欢迎文字确实出现在本次发送开头”才附加；
   * 版本用于实际发送前核对欢迎配置未被改写。普通回复没有该字段。
   */
  welcome?: { version: number }
}
type Waiting = {
  sendMode: ShopSendModeMode
  row: AnswerAssess
  resolve: (approved: boolean) => void
  proposal: SendProposal
  baseline: string
  timer: ReturnType<typeof setInterval>
  checking?: boolean
}
const text = (value: unknown) => (typeof value === 'string' ? value : '')
// 发送 detail 只允许已知分类码，避免页面/适配器错误原文、买家文本、Key 或 HTTP body
// 经日志持久化。新增发送分类时必须先在这里登记，未登记内容统一显示 unclassified。
export const sendProbeCodes = Object.freeze([
  'approved_page_changed',
  'conversation_changed_while_filling',
  'conversation_changed_while_typing',
  'dom_send_failed',
  'duplicate_reply_warning',
  'editor_changed_before_send',
  'editor_changed_while_typing',
  'editor_still_has_text',
  'focus_failed',
  'invalid_button_preparation',
  'invalid_dom_result',
  'native_input_unavailable',
  'no_dom_or_stream_echo',
  'no_media_echo',
  'no_native_send_echo',
  'page_review_unavailable',
  'send_button_not_found',
  'send_button_obscured',
  'send_click_failed',
  'send_in_progress',
  'typing_cancelled',
  'answer_image_unconfirmed',
])
const sendProbeCodeSet = new Set(sendProbeCodes)
const sendProbeCode = (value: unknown) => {
  if (value === undefined || value === null || value === '') return ''
  if (typeof value !== 'string') return 'unclassified'
  const code = value.trim()
  if (!/^[a-z][a-z0-9_]{0,63}$/.test(code)) return 'unclassified'
  return sendProbeCodeSet.has(code) ? code : 'unclassified'
}
const httpsPicture = (value: unknown) => {
  if (typeof value !== 'string' || !value || value.length > 2000) return undefined
  try {
    return new URL(value).protocol === 'https:' ? value : undefined
  } catch {
    return undefined
  }
}
// 仅输出请求正文；不接收 HTTP 头、Key 或完整错误响应，避免凭证流入调试窗口。
const redact = (value: string) =>
  value
    .replace(/Bearer\s+[^\s"']+/gi, 'Bearer [已隐藏]')
    .replace(/\bsk-[a-zA-Z0-9_-]{12,}/g, '[密钥已隐藏]')
const json = (value: unknown, limit = 120000) => {
  const encoded = redact(JSON.stringify(value, null, 2) || '')
  return encoded.length > limit ? encoded.slice(0, limit) + '\n[内容超出调试上限，已截断]' : encoded
}

const preparedPhotoSchema = answerPhotoSchema.extend({
  digest: z.string().regex(/^[a-f0-9]{64}$/u),
})

/** 候选确认留在主进程，重启不恢复批准状态；所有实际发送继续经过原引擎。 */
export class AssessConsole {
  private logs: LogRecord[] = []
  private traces: ModelTrace[] = []
  private productReplyTraceIds = new Set<string>()
  private preparedLocalProductRequests = new Map<string, string>()
  private preparedPhotos = new Map<string, z.infer<typeof preparedPhotoSchema>[]>()
  private productRequests: (MerchandiseAnswerAskPreview & {
    traceId: string
  })[] = []
  private nextProductRequest = 0
  private traceStarted = new Map<string, number>()
  private replies: AnswerAssess[] = []
  private pending = new Map<string, Waiting>()
  private seen = new Set<string>()
  private closed = false
  private messageLogFrom = Date.now()
  private messageDiagnostics: NoticeProbe
  constructor(
    private read: () => BackendStill,
    private changed: () => void,
    worker: (storeId: string) => HandObservation | undefined = () => undefined,
    private options: {
      readMode?: (storeId: string) => ShopSendModeMode
      /** 同店精确商品资料；不查询商品目录、推荐或跨店同名标题。 */
      resolveProduct?: (
        storeId: string,
        productId: string,
      ) => { title?: string; imageUrl?: string } | undefined
    } = {},
  ) {
    this.messageDiagnostics = new NoticeProbe(read, worker)
  }
  snapshot() {
    return { logs: this.logs, traces: this.traces, replies: this.replies }
  }
  captureProductReplyRequest(traceId: string, endpoint: string, body: string) {
    if (this.closed || endpoint.endsWith('/summaries')) return
    const trace = this.traces.find((row) => row.id === traceId)
    if (!trace || (!trace.photos && !this.productReplyTraceIds.has(traceId))) return
    try {
      const wire = JSON.parse(body)
      if (endpoint.endsWith('/completions') && trace.photos) {
        const messages: { content?: unknown }[] = Array.isArray(wire?.messages) ? wire.messages : []
        const digests = messages.flatMap((message) =>
          Array.isArray(message?.content)
            ? message.content.flatMap((part) =>
                part?.type === 'image_url' && typeof part.image_url?.url === 'string'
                  ? [createHash('sha256').update(part.image_url.url).digest('hex')]
                  : [],
              )
            : [],
        )
        this.markPhotoSubmission(trace, digests)
      }
      if (!this.productReplyTraceIds.has(traceId)) return
      const styled = redact(
        JSON.stringify(
          wire,
          (key, value: unknown) => {
            if (
              /^(authorization|api[_-]?key|access[_-]?token|refresh[_-]?token|cookie)$/i.test(key)
            )
              return '[凭证已隐藏]'
            if (typeof value === 'string' && /^data:[^,]*;base64,/i.test(value))
              return '[内嵌附件数据已隐藏]'
            if (key === 'image_url' && typeof value === 'string')
              return value.replace(/[?#].*$/, '')
            if (
              key === 'image_url' &&
              value &&
              typeof value === 'object' &&
              'url' in value &&
              typeof value.url === 'string' &&
              /^https?:/i.test(value.url)
            )
              return { ...value, url: value.url.replace(/[?#].*$/, '') }
            return value
          },
          2,
        ),
      )
      this.recordProductReplyRequest(trace, 'managed', styled, endpoint)
    } catch {
      // Preview must never interrupt an admitted model request.
    }
  }
  private markPhotoSubmission(trace: ModelTrace, digests?: string[]) {
    const prepared = (this.preparedPhotos.get(trace.id) ?? []).filter(({ digest }) => {
      if (!digests) return true
      const index = digests.indexOf(digest)
      if (index < 0) return false
      digests.splice(index, 1)
      return true
    })
    trace.photos = trace.photos?.map((photo) => ({
      ...photo,
      status: prepared.some(
        (sent) =>
          sent.kind === photo.kind &&
          sent.label === photo.label &&
          sent.at === photo.at &&
          JSON.stringify(sent.locations) === JSON.stringify(photo.locations),
      )
        ? 'sent'
        : 'not-sent',
    }))
    this.changed()
  }
  private recordProductReplyRequest(
    trace: ModelTrace,
    source: MerchandiseAnswerAskPreview['source'],
    body: string,
    endpoint?: string,
    notSubmitted?: boolean,
  ) {
    const limit = 256000
    this.productRequests.push({
      id: ++this.nextProductRequest,
      traceId: trace.id,
      at: trace.submittedAt ?? Date.now(),
      source,
      endpoint,
      buyerName: trace.buyerName,
      model: trace.model,
      body: body.slice(0, limit),
      truncated: body.length > limit || body.endsWith('\n[内容超出调试上限，已截断]'),
      ...(trace.photos?.length && { photos: trace.photos }),
      ...(notSubmitted && { notSubmitted }),
    })
    this.productRequests = this.productRequests.slice(-40)
    if (trace.photos?.length) this.changed()
  }
  productReplyRequests(storeId: string, productId: string): MerchandiseAnswerAskPreview[] {
    const ids = new Set(
      this.traces
        .filter((trace) => trace.storeId === storeId && trace.product?.productId === productId)
        .map((trace) => trace.id),
    )
    return this.productRequests
      .filter((request) => ids.has(request.traceId))
      .slice(-12)
      .reverse()
      .map(({ traceId: _id, ...request }) => request)
  }
  private pruneProductReplyRequests() {
    const retained = new Set(this.traces.map((row) => row.id))
    this.productReplyTraceIds = new Set(
      [...this.productReplyTraceIds].filter((id) => retained.has(id)),
    )
    this.productRequests = this.productRequests.filter((row) => retained.has(row.traceId))
    for (const id of this.preparedLocalProductRequests.keys())
      if (!retained.has(id)) this.preparedLocalProductRequests.delete(id)
    for (const id of this.preparedPhotos.keys())
      if (!retained.has(id)) this.preparedPhotos.delete(id)
  }
  removeStore(storeId: string) {
    const traceIds = new Set(
      this.traces.filter((row) => row.storeId === storeId).map((row) => row.id),
    )
    for (const id of traceIds) this.traceStarted.delete(id)
    this.logs = this.logs.filter((row) => row.storeId !== storeId)
    this.traces = this.traces.filter((row) => row.storeId !== storeId)
    this.pruneProductReplyRequests()
    this.replies = this.replies.filter((row) => row.storeId !== storeId)
    for (const [key, row] of this.pending) if (row.row.storeId === storeId) this.pending.delete(key)
    this.seen = new Set([...this.seen].filter((key) => !key.startsWith(`${storeId}:`)))
    this.messageDiagnostics.removeStore(storeId)
    this.changed()
  }
  clearLogs() {
    this.messageLogFrom = Date.now()
    const before = {
      logs: this.logs.length,
      traces: this.traces.length,
      replies: this.replies.length,
    }
    this.logs = []
    this.messageDiagnostics.clear()
    this.replies = this.replies.filter(
      (row) => row.status === 'pending' || row.status === 'sending',
    )
    const retained = new Set([
      ...this.traceStarted.keys(),
      ...this.replies.map((row) => row.traceId),
    ])
    this.traces = this.traces.filter((row) => retained.has(row.id))
    this.pruneProductReplyRequests()
    // Keep seen-message fingerprints: the next snapshot must not replay cleared archive history.
    this.changed()
    return {
      logs: before.logs,
      traces: before.traces - this.traces.length,
      replies: before.replies - this.replies.length,
    }
  }
  private identity(storeId: string, uid: string) {
    const snap = this.read()
    return {
      storeId,
      uid,
      storeName: snap.stores.find((s) => s.id === storeId)?.storeName || storeId || '全局',
      buyerName:
        snap.conversations.find((c) => c.storeId === storeId && c.uid === uid)?.name ||
        uid ||
        '训练/测试',
    }
  }
  private isSimulationStore(storeId: string) {
    return this.read().stores.some(
      (store) => store.id === storeId && store.platform === simPlatformId,
    )
  }
  private fingerprint(proposal: SendProposal) {
    const { storeId, uid } = proposal
    const archive =
      this.read().conversations.find((c) => c.storeId === storeId && c.uid === uid)?.messages ?? []
    // Product generation has already consumed these messages through platform history.
    // Their later archival must not expire the resulting paid candidate.
    const captured = proposal.productReply ? chainSchema.safeParse(proposal.thread) : undefined
    if (captured?.success) return JSON.stringify(unobservedDialogNotice(archive, captured.data))
    return JSON.stringify(
      archive.map((m) => ({
        from: m.from,
        type: m.type,
        content: m.content.replace(/\r\n?/g, '\n').normalize('NFC'),
      })),
    )
  }
  /**
   * 只沿真实生成事件中的 reviewContext 最小投影商品；标题/图片仍需同店精确编号解析，
   * 没有现成资料时保留页面标题或只显示编号，绝不从模型正文/推荐商品补全。
   */
  private product(context: Record<string, unknown>): AnswerMerchandise | undefined {
    const storeId = text(context.storeId).trim()
    if (!storeId) return undefined
    const productId = text(context.productId).trim().slice(0, 100)
    const goodsHeading = text(context.goodsTitle).trim().slice(0, 500)
    if (!productId && !goodsHeading) return undefined
    let resolved: { title?: string; imageUrl?: string } | undefined
    if (productId) {
      try {
        resolved = this.options.resolveProduct?.(storeId, productId)
      } catch {
        // 商品资料读取失败只影响摘要，不阻断生成、候选或发送确认。
      }
    }
    const title = text(resolved?.title).trim().slice(0, 500) || goodsHeading
    const imageUrl = httpsPicture(resolved?.imageUrl)
    return { productId, title, ...(imageUrl ? { imageUrl } : {}) }
  }
  private log(
    kind: string,
    body: string,
    storeId = '',
    uid = '',
    at = Date.now(),
    traceId?: string,
    reviewFailure?: AssessLogFailure,
  ) {
    const entry: LogRecord = {
      id: randomUUID(),
      at,
      ...this.identity(storeId, uid),
      kind,
      ...(traceId ? { traceId } : {}),
      ...(reviewFailure ? { reviewFailure } : {}),
      text: redact(body).slice(0, 12000),
    }
    this.logs.push(entry)
    this.logs = this.logs.sort((a, b) => a.at - b.at).slice(-500)
    this.changed()
    return entry
  }
  sync() {
    if (this.closed) return
    const snap = this.read()
    for (const c of snap.conversations)
      for (const m of c.messages) {
        // Archives can arrive on a later sync after reconnecting a shop.
        if (m.ts < this.messageLogFrom) continue
        const key = `${c.storeId}:${c.uid}:${m.from}:${m.ts}:${m.content}`
        if (this.seen.has(key)) continue
        this.seen.add(key)
        const entry = this.log(
          m.from === 'buyer' ? '买家消息' : '客服消息',
          m.content,
          c.storeId,
          c.uid,
          m.ts,
        )
        if (m.from === 'buyer') this.messageDiagnostics.register(entry, m, false)
      }
    // 去重集合有界；归档本身最多 200 个会话，每个 100 条消息。
    if (this.seen.size > 25000) this.seen = new Set([...this.seen].slice(-20000))
    this.messageDiagnostics.refresh(this.logs)
    for (const item of this.pending.values()) {
      if (item.row.status !== 'pending') continue
      const issue = this.currentIssue(
        item,
        '等待确认时无法继续核对这条回复，未发送。请查看该买家的最新消息。',
      )
      if (issue && !issue.retryable) this.finish(item, 'expired', issue.message, issue.failure)
    }
  }
  event(input: unknown) {
    if (!input || typeof input !== 'object' || this.closed) return
    const event = input as Record<string, unknown>,
      type = text(event.type),
      storeId = text(event.storeId),
      uid = text(event.uid)
    if (type === 'reply:decision') {
      const stage = text(event.stage)
      const allowed = ['waiting', 'blocked', 'preparing', 'skipped', 'failed'] as const
      if (allowed.includes(stage as (typeof allowed)[number]))
        this.messageDiagnostics.record(
          storeId,
          uid,
          this.messageDiagnostics.refs(event),
          aiMode(stage as (typeof allowed)[number], text(event.code), text(event.reason)),
        )
      this.changed()
      return
    }
    // 轮询节流是正常调度，不进入用户日志缓冲，避免挤掉实际消息和异常。
    if (type === 'reply:throttled') return
    if (type === 'reply:sent' || type === 'reply:review-result' || type === 'reply:transfer') {
      const row = [...this.replies]
        .reverse()
        .find((r) => r.storeId === storeId && r.uid === uid && r.status === 'sending')
      if (row) {
        const success = type === 'reply:sent' || event.ok === true || event.sent === true
        row.status = success ? 'sent' : 'failed'
        // A local simulation can prove only that its own buyer received the reply.
        if (this.isSimulationStore(storeId))
          row.reason = success
            ? '本机模拟已收到回复，未向真实买家发送。'
            : '模拟发送失败或结果不确定，请核对本机模拟记录，不自动重发。'
        else
          row.reason = success
            ? '平台已确认发送'
            : '发送失败、会话已改变或结果不确定，请在平台核对，不自动重发。'
        // The worker can stop before it reaches the proposal callback after focusing the buyer.
        if (type === 'reply:review-result' && !success && event.reason === 'cancelled') {
          const issue = shopAnswerIssue(skimShopAnswerMode(this.read(), storeId))
          if (issue?.code === 'paused') row.reason = issue.message
        }
        if (!success && event.detail === 'answer_image_unconfirmed')
          row.reason = '文字已发送，配图未全部确认，请核对会话。'
        if (!success && event.detail === 'duplicate_reply_warning')
          row.reason = '拼多多提示内容重复。请点「去修改」，按买家当前需求改写回复。'
        if (row.traceId)
          this.messageDiagnostics.byTrace(
            row.traceId,
            aiMode(
              success ? 'sent' : 'failed',
              success ? 'sent' : 'delivery_failed',
              row.reason,
              true,
              row.traceId,
            ),
          )
      }
    }
    if (type === 'reply:failed' || type === 'reply:error') {
      for (const row of this.replies.filter(
        (r) => r.storeId === storeId && r.uid === uid && r.status === 'sending',
      )) {
        row.status = 'failed'
        row.reason = '发送失败或结果不确定，请在平台核对，不自动重发。'
      }
    }
    if (/^(shop:|collection:|reply:)/.test(type)) {
      const detail =
        type === 'reply:failed' || (type === 'reply:review-result' && event.ok === false)
          ? sendProbeCode(event.detail)
          : ''
      const trace = this.traces.find(
        (row) => row.id === event.traceId && row.storeId === storeId && row.uid === uid,
      )
      this.log(
        type,
        [
          text(event.text),
          text(event.reason),
          detail ? `发送分类: ${detail}` : '',
          type === 'reply:error' ? '处理失败，请检查模型配置或平台状态' : '',
        ]
          .filter(Boolean)
          .join('\n') || type,
        storeId,
        uid,
        undefined,
        trace?.id,
      )
    }
  }
  trace(input: unknown, source?: 'local'): string | undefined {
    if (!input || typeof input !== 'object' || this.closed) return
    const event = input as Record<string, unknown>
    const context =
      event.reviewContext && typeof event.reviewContext === 'object'
        ? (event.reviewContext as Record<string, unknown>)
        : {}
    const storeId = text(context.storeId),
      uid = text(context.uid)
    if (event.type === 'compression-failed') {
      this.log('上下文压缩失败', text(event.reason), storeId, uid)
      return
    }
    if (event.type === 'started') {
      const id = randomUUID()
      const product = this.product(context)
      if (context.purpose === 'reply' && uid && product?.productId)
        this.productReplyTraceIds.add(id)
      this.traces.push({
        id,
        at: Date.now(),
        startedAt:
          typeof event.startedAt === 'number' && Number.isFinite(event.startedAt)
            ? event.startedAt
            : Date.now(),
        ...this.identity(storeId, uid),
        ...(product ? { product } : {}),
        model: text(event.model),
        messages: '尚未构造正式模型 messages。',
        thread: json(event.thread),
        reply: '',
        error: '',
        purpose: 'reply',
      })
      this.traces = this.traces.slice(-40)
      this.pruneProductReplyRequests()
      this.traceStarted.set(id, performance.now())
      this.messageDiagnostics.record(
        storeId,
        uid,
        this.messageDiagnostics.refs(context),
        aiMode(
          'preparing',
          'context_preparing',
          '正在准备上下文，尚未发起正式模型请求。',
          false,
          id,
        ),
      )
      this.log(
        'AI 上下文准备',
        '开始准备本次回复；尚未发起正式模型请求。',
        storeId,
        uid,
        undefined,
        id,
      )
      const retained = new Set(this.traces.map((row) => row.id))
      for (const key of this.traceStarted.keys())
        if (!retained.has(key)) this.traceStarted.delete(key)
      return id
    }
    if (event.type === 'prepared') {
      const row = this.traces.find((trace) => trace.id === event.traceId)
      if (row) {
        const compression = shrinkParticularSchema.safeParse(event.compression)
        row.messages = json(event.messages)
        const photos = preparedPhotoSchema.array().max(4).safeParse(event.sentPhotos)
        if (row.photos && photos.success) this.preparedPhotos.set(row.id, photos.data)
        // 普通回复的 trace 已隐藏买家图片地址。
        if (source === 'local' && this.productReplyTraceIds.has(row.id))
          this.preparedLocalProductRequests.set(row.id, row.messages)
        row.thread = json(event.thread)
        row.model = text(event.model)
        if (compression.success)
          row.compression = { ...compression.data, summary: redact(compression.data.summary) }
        this.log(
          'AI 上下文已准备',
          '已构造正式模型 messages，尚未发起模型请求。',
          storeId,
          uid,
          undefined,
          row.id,
        )
        this.changed()
        return row.id
      }
      return
    }
    if (event.type === 'request') {
      const id = randomUUID()
      const compression = shrinkParticularSchema.safeParse(event.compression)
      const product = event.purpose === 'compression' ? undefined : this.product(context)
      this.traces.push({
        id,
        at: Date.now(),
        startedAt:
          typeof event.startedAt === 'number' && Number.isFinite(event.startedAt)
            ? event.startedAt
            : Date.now(),
        ...this.identity(storeId, uid),
        ...(product ? { product } : {}),
        model: text(event.model),
        messages: json(event.messages),
        thread: json(event.thread),
        reply: '',
        error: '',
        purpose: event.purpose === 'compression' ? 'compression' : 'reply',
        ...(compression.success
          ? { compression: { ...compression.data, summary: redact(compression.data.summary) } }
          : {}),
      })
      this.traces = this.traces.slice(-40)
      this.pruneProductReplyRequests()
      this.traceStarted.set(id, performance.now())
      this.messageDiagnostics.record(
        storeId,
        uid,
        this.messageDiagnostics.refs(context),
        aiMode(
          'preparing',
          event.purpose === 'compression' ? 'context_compressing' : 'model_prepared',
          event.purpose === 'compression'
            ? '正在压缩上下文，正式回复请求尚未提交。'
            : '上下文已构造，尚未发起正式模型请求。',
          false,
          id,
        ),
      )
      const retained = new Set(this.traces.map((row) => row.id))
      for (const key of this.traceStarted.keys())
        if (!retained.has(key)) this.traceStarted.delete(key)
      this.log(
        event.purpose === 'compression' ? '上下文摘要请求' : 'AI 请求',
        compression.success && compression.data.triggered
          ? `上下文压缩：${compression.data.beforeTokens} → ${compression.data.afterTokens} 估算 token（16K 触发，目标 8K）。`
          : '已按时间合并本机已采集聊天、可读的平台历史及当前消息；展开请求查看实际上下文。',
        storeId,
        uid,
        undefined,
        id,
      )
      return id
    }
    const row = this.traces.find((t) => t.id === event.traceId)
    if (row) {
      if (event.type === 'reply-photos') {
        const photos = answerPhotoSchema.array().max(5).safeParse(event.photos)
        if (photos.success)
          row.photos = photos.data.map((photo) => ({ ...photo, status: 'pending' }))
        return row.id
      }
      if (
        source === 'local' &&
        this.productReplyTraceIds.has(row.id) &&
        event.type === 'product-round' &&
        event.status === 'prepared'
      ) {
        // 商品专用轮只处理文本。提交前缓存本轮，独立于高级日志的轮次上限。
        this.preparedLocalProductRequests.set(row.id, json(event.wire))
      }
      if (
        event.type === 'product-round' &&
        typeof event.round === 'number' &&
        event.round >= 1 &&
        event.round <= 8
      ) {
        const rounds = (row.productRounds ??= [])
        const round = rounds.find((item) => item.round === event.round)
        if (event.status === 'prepared' && !round) {
          const materials = merchandiseRawTraceSchema.safeParse(event.productMaterials)
          rounds.push({
            round: event.round,
            wire: json(event.wire),
            ...(storeId === row.storeId &&
              materials.success && {
                // 保留模型请求原样，额外展示的采集文字同样遵守日志脱敏和长度上限。
                productMaterials: materials.data.map((item) => ({
                  ...item,
                  snapshot: item.snapshot && {
                    ...item.snapshot,
                    title: redact(item.snapshot.title).slice(0, 500),
                    body: redact(item.snapshot.body).slice(0, merchandiseRawTraceCap),
                  },
                })),
              }),
          })
        }
        if (event.status === 'failed' && round) round.error = text(event.error)
      }
      if (event.type === 'submitted') {
        if (
          row.photos &&
          typeof event.endpoint === 'string' &&
          event.endpoint.endsWith('/summaries')
        )
          return row.id
        const round = row.productRounds?.at(-1)
        if (round) round.submittedAt = Date.now()
        row.submittedAt = Date.now()
        if (source === 'local') {
          if (row.photos) this.markPhotoSubmission(row)
          const body = this.preparedLocalProductRequests.get(row.id)
          this.preparedLocalProductRequests.delete(row.id)
          if (body) this.recordProductReplyRequest(row, 'local', body)
        }
        this.messageDiagnostics.byTrace(
          row.id,
          aiMode(
            row.purpose === 'compression' ? 'preparing' : 'requesting',
            row.purpose === 'compression' ? 'context_compressing' : 'model_submitted',
            row.purpose === 'compression'
              ? '正在压缩上下文：摘要请求已发起，正式回复尚未提交。'
              : '已发起正式 AI 请求，等待模型生成正文。',
            row.purpose === 'compression' ? false : true,
            row.id,
          ),
        )
      }
      if ((event.type === 'result' || event.type === 'error') && row.completedAt === undefined) {
        this.preparedLocalProductRequests.delete(row.id)
        this.preparedPhotos.delete(row.id)
        if (row.photos?.some((photo) => photo.status === 'pending')) {
          row.photos = row.photos.map((photo) => ({
            ...photo,
            status: photo.status === 'pending' ? 'not-sent' : photo.status,
          }))
          if (!row.submittedAt && this.productReplyTraceIds.has(row.id))
            this.recordProductReplyRequest(
              row,
              source === 'local' ? 'local' : 'managed',
              '',
              undefined,
              true,
            )
        }
        row.completedAt = Date.now()
        // 正式回复由 AiClient 提供完整生成耗时（含上下文准备/压缩）；摘要回合从请求记录开始。
        row.durationMs =
          typeof event.durationMs === 'number' &&
          Number.isFinite(event.durationMs) &&
          event.durationMs >= 0
            ? Math.round(event.durationMs)
            : Math.max(
                0,
                Math.round(
                  performance.now() - (this.traceStarted.get(row.id) ?? performance.now()),
                ),
              )
        this.traceStarted.delete(row.id)
      }
      if (event.type === 'result') {
        row.reply = redact(text(event.reply))
        if (row.purpose === 'reply')
          this.messageDiagnostics.byTrace(
            row.id,
            aiMode(
              'generated',
              'generated',
              '正文已生成，等待形成发送候选。',
              row.submittedAt !== undefined,
              row.id,
            ),
          )
        this.log(
          row.purpose === 'compression' ? '摘要结果' : 'AI 生成',
          row.reply,
          storeId,
          uid,
          undefined,
          row.id,
        )
      }
      if (event.type === 'error') {
        row.error = text(event.error)
        this.messageDiagnostics.byTrace(
          row.id,
          aiMode(
            'failed',
            'model_failed',
            '模型处理失败：' + row.error,
            row.submittedAt !== undefined && row.purpose === 'reply',
            row.id,
          ),
        )
        this.log('AI 失败', row.error, storeId, uid, undefined, row.id)
      }
    }
    this.changed()
  }
  private currentIssue(item: Waiting, fallback: string, phase = '等待确认时') {
    const blocked = (
      message: string,
      code: string,
      rule: string,
      observed?: AssessLogFailure['observed'],
      retryable = false,
    ) => ({
      message,
      retryable,
      failure: { code, stage: phase, rule, ...(observed ? { observed } : {}) },
    })
    const mode = this.mode(item.row.storeId)
    const state = skimShopAnswerMode(this.read(), item.row.storeId)
    const issue = shopAnswerIssue(state, phase)
    const connectionRechecking =
      issue?.detail === 'platform_chat_not_ready' &&
      state?.connectionRechecking === true &&
      state.open === true &&
      state.authenticated === true &&
      state.aiEnabled
    if (issue && !connectionRechecking) {
      // 保留本次复核所见的布尔状态，不在展开时读取已变化的店铺状态。
      const observed = state && {
        online: state.online,
        aiEnabled: state.aiEnabled,
        paused: state.paused,
        open: state.open,
        authenticated: state.authenticated,
        awaitingClient: state.awaitingClient,
      }
      return blocked(issue.message, issue.detail, issue.rule, observed)
    }
    if (this.closed)
      return blocked('巴龙已关闭，回复未发送。', 'runtime_closed', '当前审核服务已关闭。')
    if (Date.now() - item.row.at > 10 * 60 * 1000)
      return blocked(
        '候选回复等待已超过 10 分钟，未发送。请核对该买家的最新消息。',
        'review_timeout',
        '当前时间距创建候选已超过 10 分钟。',
      )
    if (
      item.sendMode.mode === 'auto' &&
      (mode.mode !== 'auto' || mode.revision !== item.sendMode.revision)
    )
      return blocked(
        '店铺的自动发送设置已变更，回复未发送。请核对当前会话。',
        'send_mode_changed',
        '当前发送模式或模式版本与候选创建时不一致。',
      )
    if (!item.proposal.isCurrent())
      return blocked(
        item.proposal.invalidReason?.() || fallback,
        'proposal_not_current',
        '发送任务的当前性检查未通过。',
      )
    if (this.fingerprint(item.proposal) !== item.baseline)
      return blocked(
        item.proposal.invalidReason?.() ||
          '这位买家的聊天记录在复核时已更新，旧回复未发送。请查看最新消息。',
        'conversation_changed',
        '当前会话的消息指纹与候选创建时的基线不一致。',
      )
    if (connectionRechecking)
      return blocked(
        '正在复检平台聊天连接，回复已保留。请在连接恢复后再次确认。',
        'platform_connection_rechecking',
        '已登录店铺正在例行复检，等待结果期间保留候选并暂停放行。',
        undefined,
        true,
      )
  }
  private mode(storeId: string): ShopSendModeMode {
    return this.options.readMode?.(storeId) ?? { mode: 'review', revision: 0 }
  }
  /** 复核平台最新历史，防止确认期间刚到的新消息尚未来得及写入本机归档。 */
  private newPageBuyer(before: unknown, after: unknown) {
    const a = sheetAssessSchema.safeParse(before),
      b = sheetAssessSchema.safeParse(after)
    return (
      a.success &&
      b.success &&
      a.data.known &&
      b.data.known &&
      a.data.page === b.data.page &&
      a.data.uid === b.data.uid &&
      b.data.messages.at(-1)?.from === 'buyer' &&
      sheetAssessFingerprint(before) !== sheetAssessFingerprint(after)
    )
  }
  private async historyCurrent(
    proposal: SendProposal,
  ): Promise<
    { ok: true } | { ok: false; retryable: boolean; reason: string; retryNewMessage?: boolean }
  > {
    if (proposal.getPageReview) {
      const baseline = sheetAssessFingerprint(proposal.pageReview)
      if (!baseline)
        return {
          ok: false,
          retryable: false,
          reason: '生成前未能取得这位买家的网页消息基线，请恢复本会话 AI 重新生成。',
        }
      let latest: unknown
      try {
        latest = await proposal.getPageReview(true)
      } catch {
        return {
          ok: false,
          retryable: true,
          reason: '网页消息读取暂时失败，未发送。请打开该买家会话后再次确认。',
        }
      }
      const current = sheetAssessFingerprint(latest)
      if (!current)
        return {
          ok: false,
          retryable: true,
          reason: '暂时无法核对这位买家的网页消息，未发送。请打开该会话，等待消息加载后再次确认。',
        }
      return current === baseline
        ? { ok: true }
        : {
            ok: false,
            retryable: false,
            reason: '检测到该买家网页消息已变化，旧候选已失效，请重新生成。',
            retryNewMessage: this.newPageBuyer(proposal.pageReview, latest),
          }
    }
    const baseline = chainSchema.safeParse(proposal.thread)
    const latest = await proposal.getHistory()
    if (!latest.known)
      return {
        ok: false,
        retryable: true,
        reason: '平台历史暂时读取失败，未发送。候选已保留，请稍后再次确认。',
      }
    const current = chainSchema.safeParse(latest.messages)
    if (!baseline.success || !current.success)
      return {
        ok: false,
        retryable: true,
        reason: '平台历史格式暂时无法核对，未发送，请稍后重试。',
      }
    const signature = (m: Chain[number]) => `${m.from}:${m.msgId || ''}:${m.ts || 0}:${m.content}`
    const keys = new Set(baseline.data.map(signature))
    const last = Math.max(0, ...baseline.data.map((m) => m.ts || 0))
    return current.data.some((m) => !keys.has(signature(m)) && (m.ts || 0) >= last)
      ? { ok: false, retryable: false, reason: '平台会话已有新消息，请重新生成。' }
      : { ok: true }
  }
  async propose(proposal: SendProposal): Promise<boolean> {
    // 在任何异步读取前固定授权版本；之后开启自动模式不会追认旧审核候选。
    const sendMode = { ...this.mode(proposal.storeId) }
    if (this.closed || !proposal.isCurrent()) return false
    if (this.pending.size >= 100) {
      this.log(
        '候选未放行',
        '待确认候选已达 100 条，请先处理已有候选。',
        proposal.storeId,
        proposal.uid,
      )
      return false
    }
    if (redact(proposal.text) !== proposal.text) {
      this.log(
        '候选未放行',
        '回复包含疑似密钥，已阻止发送，请人工核对。',
        proposal.storeId,
        proposal.uid,
      )
      return false
    }
    if (
      (!Array.isArray(proposal.thread) || !proposal.thread.length) &&
      !sheetAssessFingerprint(proposal.pageReview)
    ) {
      const history = await proposal.getHistory()
      if (!history.known) {
        this.log('候选未放行', '无法读取会话历史，未允许发送。', proposal.storeId, proposal.uid)
        return false
      }
      proposal.thread = history.messages
    }
    const previous = [...this.pending.values()].find(
      (p) => p.row.storeId === proposal.storeId && p.row.uid === proposal.uid,
    )
    if (previous)
      this.finish(previous, 'expired', '已被新的候选替代', {
        code: 'proposal_replaced',
        stage: '等待确认时',
        rule: '同一店铺、同一买家已有新的待确认回复。',
      })
    const related = this.traces.filter(
      (t) => t.storeId === proposal.storeId && t.uid === proposal.uid && t.purpose === 'reply',
    )
    const trace = related.find((t) => t.id === proposal.traceId) ?? related.at(-1)
    const product = trace?.product
    const row: AnswerAssess = {
      sendMode: sendMode.mode,
      id: randomUUID(),
      at: Date.now(),
      ...this.identity(proposal.storeId, proposal.uid),
      ...(product ? { product } : {}),
      text: redact(proposal.text),
      traceId: proposal.traceId || trace?.id || '',
      status: 'pending',
      reason:
        sendMode.mode === 'auto'
          ? '本店已显式开启自动发送，正在复核会话；平台尚未确认发送。'
          : '等待你确认后才发送；关闭日志窗不会发送。',
    }
    if (proposal.answerImages?.count)
      row.reason += ` 本条回答附带 ${proposal.answerImages.count} 张图片。`
    if (row.traceId)
      this.messageDiagnostics.byTrace(
        row.traceId,
        aiMode(
          'confirming',
          sendMode.mode === 'auto' ? 'auto_verifying' : 'awaiting_confirmation',
          row.reason,
          null,
          row.traceId,
        ),
      )
    return new Promise<boolean>((resolve) => {
      const item: Waiting = {
        sendMode,
        row,
        resolve,
        proposal,
        baseline: this.fingerprint(proposal),
        timer: setInterval(() => {
          const issue = this.currentIssue(
            item,
            '等待确认时无法继续核对这条回复，未发送。请查看该买家的最新消息。',
          )
          if (issue) {
            if (!issue.retryable) this.finish(item, 'expired', issue.message, issue.failure)
          } else if (proposal.getPageReview && !item.checking) {
            item.checking = true
            void proposal
              .getPageReview(false)
              .then((snapshot) => {
                const before = sheetAssessFingerprint(proposal.pageReview),
                  after = sheetAssessFingerprint(snapshot)
                if (before && after && before !== after && this.pending.get(row.id) === item) {
                  item.proposal.retryNewMessage = this.newPageBuyer(proposal.pageReview, snapshot)
                  this.finish(item, 'expired', '检测到该买家网页消息已变化，旧候选已作废。', {
                    code: 'page_history_changed',
                    stage: '等待确认时',
                    rule: '网页当前消息序列与生成回复时的基线不一致。',
                  })
                }
              })
              .catch(() => {})
              .finally(() => {
                item.checking = false
              })
          }
        }, 500),
      }
      item.timer.unref?.()
      this.replies.push(row)
      this.replies = this.replies
        .filter((r) => r.status === 'pending' || r.status === 'sending')
        .concat(
          this.replies.filter((r) => r.status !== 'pending' && r.status !== 'sending').slice(-100),
        )
      this.pending.set(row.id, item)
      this.log(
        sendMode.mode === 'auto' ? '自动发送复核' : '待确认发送',
        proposal.text,
        proposal.storeId,
        proposal.uid,
        undefined,
        row.traceId,
      )
      if (sendMode.mode === 'auto')
        void this.approve(item, true).catch(() => {
          // 临时不可读只保留候选供人工核对，不自动循环批准或重试发送。
        })
    })
  }
  private finish(
    item: Waiting,
    status: 'rejected' | 'expired',
    reason: string,
    failure?: AssessLogFailure,
  ) {
    if (status === 'expired') {
      item.proposal.reviewExpired = true
      const current = this.read().conversations.find(
        (c) => c.storeId === item.row.storeId && c.uid === item.row.uid,
      )
      item.proposal.retryNewMessage =
        item.proposal.retryNewMessage === true ||
        (!!current?.messages.length &&
          current.messages.at(-1)?.from === 'buyer' &&
          this.fingerprint(item.proposal) !== item.baseline)
    }
    clearInterval(item.timer)
    this.pending.delete(item.row.id)
    item.row.status = status
    item.row.reason = reason
    item.resolve(false)
    if (item.row.traceId)
      this.messageDiagnostics.byTrace(
        item.row.traceId,
        aiMode('canceled', status, reason, null, item.row.traceId),
      )
    this.log(
      status === 'rejected' ? '已拒绝发送' : '候选失效',
      reason,
      item.row.storeId,
      item.row.uid,
      undefined,
      item.row.traceId,
      failure,
    )
  }
  async decide(input: unknown) {
    const value = assessDecisionSchema.parse(input),
      item = this.pending.get(value.id)
    if (!item || item.row.status !== 'pending') throw new Error('候选已处理或失效，不能重复发送')
    if (!value.approve) {
      this.finish(item, 'rejected', '你已取消发送，本会话暂停 AI；可在辅助中心恢复。')
      return
    }
    await this.approve(item, false)
  }
  private blockApproval(
    item: Waiting,
    issue: NonNullable<ReturnType<AssessConsole['currentIssue']>>,
  ): never {
    if (issue.retryable) {
      item.row.status = 'pending'
      item.row.reason = issue.message
      if (item.row.traceId)
        this.messageDiagnostics.byTrace(
          item.row.traceId,
          aiMode('confirming', issue.failure.code, issue.message, null, item.row.traceId),
        )
      this.log(
        '确认暂未放行',
        issue.message,
        item.row.storeId,
        item.row.uid,
        undefined,
        item.row.traceId,
        issue.failure,
      )
    } else this.finish(item, 'expired', issue.message, issue.failure)
    throw new Error(issue.message)
  }
  /** 人工与显式自动模式共用当前性、历史、过期及一次性放行检查。 */
  private async approve(item: Waiting, automatic: boolean) {
    const id = item.row.id
    const initialIssue = this.currentIssue(
      item,
      '会话或店铺状态已变化，未发送，请重新生成。',
      '开始发送复核时',
    )
    if (initialIssue) this.blockApproval(item, initialIssue)
    let history: Awaited<ReturnType<AssessConsole['historyCurrent']>>
    try {
      history = await this.historyCurrent(item.proposal)
    } catch {
      history = {
        ok: false,
        retryable: true,
        reason: '平台历史暂时读取失败，未发送。候选已保留，请稍后再次确认。',
      }
    }
    if (this.pending.get(id) !== item || item.row.status !== 'pending')
      throw new Error('候选已在其他窗口处理或失效')
    const historyIssue = this.currentIssue(
      item,
      '复核期间会话或店铺状态已变化，未发送，请重新生成。',
      '核对平台聊天记录后',
    )
    if (historyIssue) this.blockApproval(item, historyIssue)
    if (!history.ok) {
      item.proposal.retryNewMessage = history.retryNewMessage === true
      const failure = {
        code: history.retryable ? 'platform_history_unverified' : 'platform_history_invalidated',
        stage: '核对平台聊天记录时',
        rule: history.retryable
          ? '暂时无法确认平台历史，保留候选等待人工再次确认。'
          : '平台历史复核不再支持放行本条候选。',
      }
      if (history.retryable) {
        item.row.reason = history.reason
        this.log(
          '确认暂未放行',
          history.reason,
          item.row.storeId,
          item.row.uid,
          undefined,
          item.row.traceId,
          failure,
        )
      } else this.finish(item, 'expired', history.reason, failure)
      throw new Error(history.reason)
    }
    // 先锁住确认入口。最终检查未结束前保留计时器，例行复检仍可退回待确认。
    item.row.status = 'sending'
    item.row.reason = automatic
      ? '本店自动模式复核通过，正在等待平台发送结果。'
      : '你已确认，正在等待平台发送结果。'
    if (item.row.traceId)
      this.messageDiagnostics.byTrace(
        item.row.traceId,
        aiMode('sending', 'sending', item.row.reason, true, item.row.traceId),
      )
    this.log(
      automatic ? '自动模式放行' : '确认发送',
      item.proposal.text,
      item.row.storeId,
      item.row.uid,
      undefined,
      item.row.traceId,
    )
    // 日志通知可同步更改店铺或会话状态，向 worker 放行前保留最后一次检查。
    if (this.pending.get(id) !== item) throw new Error('候选已在其他窗口处理或失效')
    const finalIssue = this.currentIssue(
      item,
      '放行前店铺、会话或发送模式已变化，未发送。',
      '放行发送前',
    )
    if (finalIssue) this.blockApproval(item, finalIssue)
    clearInterval(item.timer)
    this.pending.delete(id)
    item.resolve(true)
  }
  /** A final-text safety check can reject before creating or approving a candidate. */
  rejectFinalText(storeId: string, uid: string, reason: string) {
    this.log('候选未放行', reason, storeId, uid)
  }
  /** 已批准候选失效时结束“正在发送”显示；不产生发送结果，也不重发。 */
  cancelSending(storeId: string, uid: string, reason: string) {
    for (const row of this.replies)
      if (row.storeId === storeId && row.uid === uid && row.status === 'sending') {
        row.status = 'failed'
        row.reason = reason
        if (row.traceId)
          this.messageDiagnostics.byTrace(
            row.traceId,
            aiMode('canceled', 'welcome_delay_cancelled', reason, null, row.traceId),
          )
        this.log('发送前复核取消', reason, storeId, uid)
      }
    this.changed()
  }
  dispose() {
    this.productRequests = []
    this.productReplyTraceIds.clear()
    this.preparedLocalProductRequests.clear()
    this.preparedPhotos.clear()
    this.closed = true
    for (const item of this.pending.values())
      this.finish(item, 'expired', '本地服务已关闭，不会发送')
    this.logs = []
    this.traces = []
    this.traceStarted.clear()
    this.messageDiagnostics.clear()
    this.replies = []
  }
}
