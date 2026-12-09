import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { confirmHostedServiceAsk } from './hostedServiceAsk'
import { managedIssueMessage } from '../src/shared/hostedIssue'
import {
  hostedFramePolicyTtlMs,
  hostedFramePolicySchema,
  type HostedFramePolicy,
} from './hostedFramePolicy'
import type { HostedSummaryEntry } from './hostedFrame'
import { merchandiseAskSchema, type MerchandiseAsk } from './merchandiseAnswerContract'
import {
  fallbackDefaultModelOrigin,
  emptyHostedSession,
  hostedSessionSchema,
  modelOriginSchema,
  type ModelOrigin,
} from '../src/shared/contracts/hosted'

interface SafeDepot {
  isEncryptionAvailable(): boolean
  encryptString(value: string): Buffer
  decryptString(value: Buffer): string
}
export interface HostedSession {
  serviceRequest?(
    endpoint: string,
    options: { method: string; body?: unknown; signal?: AbortSignal },
  ): Promise<unknown>
  /** Fixed authenticated POST /api/client/chat/summaries; free auxiliary request bound to one reply. */
  summarize?(payload: HostedSummaryEntry, options: { signal?: AbortSignal }): Promise<unknown>
  /** Fixed authenticated GET /api/client/config; never a caller-selected URL. */
  config(options?: { signal?: AbortSignal }): Promise<unknown>
  productReply?(payload: MerchandiseAsk, options: { signal?: AbortSignal }): Promise<unknown>
  init(): Promise<unknown>
  snapshot(): unknown
  beginLogin(): Promise<unknown>
  cancelLogin(): Promise<unknown>
  logout(): Promise<unknown>
  refresh(): Promise<unknown>
  chat(
    payload: {
      client_request_id: string
      messages: unknown
      purpose?: 'reply' | 'learning' | 'question_suggest'
      policy_version?: number
      learning_source?: 'pdd_detail_text' | 'pdd_detail_image'
    },
    options: { signal?: AbortSignal },
  ): Promise<unknown>
  dispose(): void
}
export interface HostedSessionMaker {
  createManagedSession(options: Record<string, unknown>): HostedSession
  ManagedSessionError: new (code: string) => Error
}
export interface HostedTransport {
  fetchImpl?: typeof fetch
  openExternal?: (url: string) => Promise<void>
  setTimeout?: typeof setTimeout
  clearTimeout?: typeof clearTimeout
}

function skimOptional(file: string): unknown {
  if (!fs.existsSync(file)) return undefined
  if (fs.statSync(file).size > 65536) throw new Error('模型来源配置过大，请检查本机配置文件')
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}
function inscribeAtomic(file: string, value: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = file + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(temporary, JSON.stringify(value), { mode: 0o600, flag: 'wx' })
    fs.renameSync(temporary, file)
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary)
  }
}
function origin(raw: string) {
  const url = new URL(raw)
  // Explicit loopback configuration supports the user's certificate-free local server.
  const onsiteHttp = url.protocol === 'http:' && url.hostname === '127.0.0.1' && !!url.port
  if (
    (url.protocol !== 'https:' && !onsiteHttp) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw new Error('托管地址须为 HTTPS 来源；本机调试仅允许带端口的 http://127.0.0.1')
  return url.origin
}
export function confirmModelOrigin(value: unknown): ModelOrigin {
  const source = modelOriginSchema.parse(value)
  return {
    mode: source.mode,
    apiOrigin: origin(source.apiOrigin),
    portalOrigin: origin(source.portalOrigin),
  }
}
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const identityMarkSchema = z
  .object({ userId: z.union([z.number().int().positive(), z.string().min(1).max(512)]) })
  .strict()
// Unknown transport fields (for example a client max_tokens claim) are stripped;
// only the typed purpose/revision/source may accompany the legacy chat body.
const hostedChatCargoSchema = z
  .object({
    client_request_id: z.string().min(1).max(128),
    messages: z.unknown(),
    purpose: z.enum(['reply', 'learning', 'question_suggest']).optional(),
    policy_version: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
    learning_source: z.enum(['pdd_detail_text', 'pdd_detail_image']).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.learning_source !== undefined && value.purpose !== 'learning')
      ctx.addIssue({ code: 'custom', message: '学习来源只能用于学习请求' })
    if (value.policy_version !== undefined && value.purpose === undefined)
      ctx.addIssue({ code: 'custom', message: '策略版本必须随用途一起发送' })
  })
// 摘要正文只允许不可信历史 JSON；父请求 ID 与 token 预算按服务端口径预先核对。
const hostedSummarySchema = z
  .object({
    parent_request_id: z
      .string()
      .regex(/^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$/),
    history: z
      .string()
      .min(1)
      .refine((value) => Buffer.byteLength(value) <= 96 * 1024, '摘要资料超过上限'),
    max_tokens: z.number().int().min(1).max(7000),
  })
  .strict()
const hostedSummaryReplyBackSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().min(1) }) }).strict()).min(1),
})

/** Reuse the pinned encrypted device/session protocol. No bearer or refresh token enters the DTO. */
export function buildHostedDriver(options: {
  rootDir: string
  factory: HostedSessionMaker
  safeStorage: SafeDepot
  openExternal(url: string): Promise<void>
  stopAi(): void
  changed(): void
  submitted?(traceId: string, endpoint: string, body: string): void
  transport?: HostedTransport
}) {
  const originBlob = path.join(options.rootDir, 'model-source.json')
  const initial = skimOptional(originBlob)
  const active =
    initial === undefined ? { ...fallbackDefaultModelOrigin } : confirmModelOrigin(initial)
  let configured = { ...active }
  const credentialDir = path.join(options.rootDir, 'managed-auth', hash(active.apiOrigin))
  const identityMarkBlob = path.join(credentialDir, 'last-account.json')
  const identity = identityMarkSchema.optional().parse(skimOptional(identityMarkBlob))
  const workspaceUser = identity?.userId ?? null
  // 用户明确要求取消本机/托管账号的工作区隔离：所有模式和账号共用同一本机业务目录。
  // 旧 managed-workspaces/<来源>/<账号>/ 保留在磁盘上但不再读取或自动合并。
  const payloadDir = options.rootDir
  let state = emptyHostedSession()
  let identityError = ''
  let closed = false
  const submissions = new Map<string, string>()
  // 摘要属于当前账号的生成流程：登出、换账号、改来源或换店时立刻取消。
  const summaries = new Set<AbortController>()
  const abortSummaries = () => {
    for (const canceller of summaries) canceller.abort()
    summaries.clear()
  }
  const requiresRestart = () =>
    JSON.stringify(active) !== JSON.stringify(configured) ||
    (active.mode === 'managed' && state.account !== null && state.account.userId !== workspaceUser)
  // The policy is account/source scoped and short-lived. A logout, account
  // switch, source change or restart state invalidates it immediately.
  let policyCache: { key: string; expiresAt: number; value: HostedFramePolicy } | null = null
  const wipePolicyCache = () => {
    policyCache = null
  }
  const policyIdentityMark = () => {
    if (active.mode !== 'managed' || state.status !== 'signed_in' || !state.account) return null
    if (identityError || requiresRestart()) return null
    return active.apiOrigin + '\n' + String(state.account.userId)
  }
  // 摘要与策略同属账号/来源：身份一变就取消进行中的摘要，不把旧账号摘要交给新账号。
  const summaryIdentityMark = () =>
    `${active.mode}\n${active.apiOrigin}\n${
      state.status === 'signed_in' && state.account ? String(state.account.userId) : ''
    }`
  let summaryTokenKey = summaryIdentityMark()
  const syncSummaryIdentityMark = () => {
    const next = summaryIdentityMark()
    if (next === summaryTokenKey) return
    summaryTokenKey = next
    abortSummaries()
  }
  const session = options.factory.createManagedSession({
    origin: active.apiOrigin,
    portalOrigin: active.portalOrigin,
    credentialFile: path.join(credentialDir, 'session.enc'),
    safeStorage: options.safeStorage,
    openExternal: options.transport?.openExternal ?? options.openExternal,
    fetchImpl: (url: string | URL | Request, seed2?: RequestInit) => {
      // Emit submission evidence only immediately before the real chat fetch, not token refresh.
      if (
        [
          '/api/client/chat/completions',
          '/api/client/chat/summaries',
          '/api/client/chat/product-replies',
        ].some((path) => String(url) === active.apiOrigin + path) &&
        typeof seed2?.body === 'string'
      ) {
        const request = JSON.parse(seed2.body) as {
          client_request_id?: string
          parent_request_id?: string
        }
        const requestId = request.client_request_id ?? request.parent_request_id
        const traceId = requestId ? submissions.get(requestId) : undefined
        if (traceId) options.submitted?.(traceId, new URL(String(url)).pathname, seed2.body)
      }
      return (options.transport?.fetchImpl ?? globalThis.fetch)(url, seed2)
    },
    ...(options.transport?.setTimeout ? { setTimeout: options.transport.setTimeout } : {}),
    ...(options.transport?.clearTimeout ? { clearTimeout: options.transport.clearTimeout } : {}),
    onChange(value: unknown) {
      if (closed) return
      state = hostedSessionSchema.parse(value)
      if (state.status === 'signed_in' && state.account) {
        try {
          inscribeAtomic(identityMarkBlob, { userId: state.account.userId })
          identityError = ''
        } catch {
          identityError = '无法保存托管账号工作区标识，请检查本机目录权限后重试'
        }
      }
      if (policyCache && policyCache.key !== policyIdentityMark()) wipePolicyCache()
      syncSummaryIdentityMark()
      if (
        active.mode === 'managed' &&
        (state.status !== 'signed_in' || requiresRestart() || identityError)
      )
        options.stopAi()
      options.changed()
    },
  })
  const snapshot = () => ({
    active,
    configured,
    restartRequired: requiresRestart(),
    session: { ...state, message: identityError || state.message },
  })
  function requireProfileAccount() {
    if (closed) throw new Error('托管连接已关闭')
    if (requiresRestart()) throw new Error('模型来源或账号已更改，请重启软件后使用 AI')
    if (identityError) throw new Error(identityError)
    if (state.status !== 'signed_in' || !state.account || workspaceUser !== state.account.userId)
      throw new options.factory.ManagedSessionError('session_expired')
  }
  function ready() {
    requireProfileAccount()
    if (!state.account) throw new options.factory.ManagedSessionError('session_expired')
    if (state.account.trial.expiresAt <= Date.now() / 1000)
      throw new options.factory.ManagedSessionError('trial_expired')
    if (state.account.trial.remaining < 1) {
      const error = new options.factory.ManagedSessionError('trial_exhausted')
      error.message = managedIssueMessage({ code: 'trial_exhausted', message: error.message })
      throw error
    }
  }
  /**
   * Policy reads stay optional for the legacy reception path. Learning passes
   * strict=true so an old server, malformed projection or account switch fails
   * before the learning job can mark a paid request as submitted.
   */
  async function haulFramePolicy(
    strict: boolean,
    beacon?: AbortSignal,
  ): Promise<HostedFramePolicy | null> {
    if (closed) {
      if (!strict) return null
      throw new Error('托管连接已关闭；学习请求未发送')
    }
    if (beacon?.aborted) throw new Error('知识任务已取消')
    const key = policyIdentityMark()
    if (!key) {
      wipePolicyCache()
      if (!strict) return null
      if (active.mode !== 'managed') throw new Error('当前不是托管模式；学习请求未发送')
      if (requiresRestart())
        throw new Error('模型来源或账号已更改，请重启软件后使用；学习请求未发送')
      if (identityError) throw new Error(`${identityError}；学习请求未发送`)
      throw new options.factory.ManagedSessionError('session_expired')
    }
    // Reception may reuse the short projection cache, but learning must read the
    // current revision immediately before its pre-submit checkpoint.
    if (!strict && policyCache?.key === key && policyCache.expiresAt > Date.now())
      return policyCache.value
    const canceller = new AbortController()
    const timer = setTimeout(() => canceller.abort(), 60_000)
    const askBeacon = beacon ? AbortSignal.any([canceller.signal, beacon]) : canceller.signal
    try {
      requireProfileAccount()
      const raw = await session.config({ signal: askBeacon })
      // The account and source may change while the config request is in
      // flight; recheck both and discard any late projection.
      requireProfileAccount()
      if (closed || policyIdentityMark() !== key || requiresRestart()) {
        wipePolicyCache()
        if (strict) throw new Error('托管账号或模型来源已变化；学习请求未发送，请重新读取策略')
        return null
      }
      const parsed = hostedFramePolicySchema.safeParse(raw)
      if (!parsed.success) {
        // Old servers omit the policy fields; a damaged projection is never
        // replaced by an invented enabled policy.
        wipePolicyCache()
        if (strict)
          throw new Error(
            '当前托管服务未提供可校验的商品详情学习策略（可能为旧版服务端）；学习请求未发送，需要服务端支持后再试。',
          )
        return null
      }
      policyCache = {
        key,
        expiresAt: Date.now() + hostedFramePolicyTtlMs,
        value: parsed.data,
      }
      return parsed.data
    } catch (cause) {
      wipePolicyCache()
      if (!strict) return null
      if (beacon?.aborted) throw new Error('知识任务已取消')
      if (
        cause instanceof Error &&
        (cause.message.startsWith('当前托管服务未提供') ||
          cause.message.includes('账号或模型来源已变化') ||
          cause.message.includes('账号已更改') ||
          cause.message.includes('托管连接已关闭'))
      )
        throw cause
      const message = cause instanceof Error ? cause.message : String(cause)
      const code = cause instanceof Error ? Reflect.get(cause, 'code') : undefined
      const error = new Error(
        code === 'canceled'
          ? '托管账号已切换或登出；学习请求未发送'
          : `托管学习策略读取失败：${message}；学习请求未发送，不会改用普通回复。`,
      )
      if (typeof code === 'string') Object.assign(error, { code })
      throw error
    } finally {
      clearTimeout(timer)
    }
  }
  return {
    active,
    dataDir: payloadDir,
    // 单一分区命名保留已有本机店铺的登录态；托管登录不再创建另一套平台会话。
    partitionNamespace: 'local',
    snapshot,
    ready,
    canAccessWorkspace() {
      // 业务数据属于本机工作区，登录只决定托管 AI、团队与计费资格，不再隐藏店铺。
      return !closed
    },
    async init() {
      if (active.mode === 'managed') await session.init()
    },
    async execute(action: string, values: unknown) {
      if (closed) throw new Error('托管连接已关闭')
      // 登录/登出/改来源都会改变免费摘要的归属，先取消进行中的摘要请求。
      if (
        ['save-model-source', 'managed-login', 'managed-logout', 'managed-cancel-login'].includes(
          action,
        )
      )
        abortSummaries()
      if (action === 'save-model-source') {
        const next = confirmModelOrigin(values)
        options.stopAi()
        wipePolicyCache()
        inscribeAtomic(originBlob, next)
        configured = next
      } else {
        z.object({}).strict().parse(values)
        if (['managed-login', 'managed-logout', 'managed-cancel-login'].includes(action))
          options.stopAi()
        if (['managed-logout', 'managed-cancel-login'].includes(action)) wipePolicyCache()
        if (action === 'managed-logout') await session.logout()
        else if (action === 'managed-cancel-login') await session.cancelLogin()
        else {
          if (requiresRestart()) throw new Error('请先重启软件，使模型来源和账号工作区生效')
          if (action === 'managed-login') await session.beginLogin()
          else if (action === 'managed-refresh') {
            if (state.status === 'signed_out') await session.init()
            else await session.refresh()
          } else if (action === 'open-managed-admin')
            // 管理后台入口由服务端决定前缀（旧服务是 /balong/admin，新服务是 /balong/admin），
            // 打开门户首页让用户自己进，避免猜错路径给 404。
            await options.openExternal(active.portalOrigin)
          else throw new Error('不支持的托管操作')
        }
      }
      options.changed()
      return {
        status: 'ok' as const,
        message: requiresRestart()
          ? '设置或账号已保存，请重启软件后生效；AI 保持关闭。'
          : action === 'open-managed-admin'
            ? '管理后台已在浏览器打开。'
            : '托管状态已更新；不会自动开启 AI。',
        data: {},
      }
    },
    async chat(
      payload: {
        client_request_id: string
        messages: unknown
        purpose?: 'reply' | 'learning' | 'question_suggest'
        policy_version?: number
        learning_source?: 'pdd_detail_text' | 'pdd_detail_image'
      },
      askChoice: { signal?: AbortSignal; traceId?: string },
    ) {
      ready()
      const request = hostedChatCargoSchema.parse(payload)
      if (askChoice.traceId) submissions.set(request.client_request_id, askChoice.traceId)
      try {
        return await session.chat(request, askChoice)
      } finally {
        submissions.delete(request.client_request_id)
      }
    },
    async productReply(
      payload: MerchandiseAsk,
      askChoice: { signal?: AbortSignal; traceId?: string },
    ) {
      const request = merchandiseAskSchema.parse(payload)
      // A finish consumes the existing reservation even if available quota is now zero.
      if (request.stage === 'start') ready()
      else requireProfileAccount()
      if (!session.productReply || !state.account?.capabilities?.productTools)
        throw new options.factory.ManagedSessionError('model_not_ready')
      if (askChoice.traceId && request.stage !== 'cancel')
        submissions.set(request.client_request_id, askChoice.traceId)
      try {
        return await session.productReply(request, askChoice)
      } finally {
        submissions.delete(request.client_request_id)
      }
    },
    capabilities() {
      return state.account?.capabilities ?? {}
    },
    /**
     * 免费托管摘要：仅转发不可信历史 JSON 与 token 预算，不携带系统规则或客户端 max_tokens
     * 之外的声明。请求受 60 秒上限、外部取消信号与账号/来源变化约束。
     */
    async summarize(
      payload: HostedSummaryEntry,
      traceId?: string,
      beacon?: AbortSignal,
    ): Promise<string> {
      ready()
      if (!session.summarize) throw new Error('托管服务暂不支持内部摘要，请更新服务端和客户端')
      const request = hostedSummarySchema.parse(payload)
      const canceller = new AbortController()
      summaries.add(canceller)
      const timer = setTimeout(() => canceller.abort(), 60000)
      if (traceId) submissions.set(request.parent_request_id, traceId)
      try {
        const raw = await session.summarize(request, {
          signal: beacon ? AbortSignal.any([canceller.signal, beacon]) : canceller.signal,
        })
        // 账号或来源可能在请求期间变化：迟到的摘要不再交给压缩器复用。
        requireProfileAccount()
        return hostedSummaryReplyBackSchema.parse(raw).choices[0]!.message.content
      } finally {
        clearTimeout(timer)
        summaries.delete(canceller)
        submissions.delete(request.parent_request_id)
      }
    },
    async learningPolicy(input: {
      learningSource: 'pdd_detail_text' | 'pdd_detail_image'
      withImages: boolean
      signal?: AbortSignal
    }): Promise<{
      policyVersion: number
      maxTokens: number
      maxCallsPerProduct: number
      maxConcurrency: number
    }> {
      ready()
      const policy = await haulFramePolicy(true, input.signal)
      if (!policy)
        throw new Error(
          '当前托管服务未提供商品详情学习策略；学习请求未发送，需要服务端支持后再试。',
        )
      if (!policy.learning.enabled)
        throw new Error('当前托管账号未开通商品详情学习；学习请求未发送')
      if (!policy.learning.allowed_sources.includes(input.learningSource))
        throw new Error('当前学习策略未允许该商品详情来源；学习请求未发送')
      if (input.withImages && !policy.learning.vision_enabled)
        throw new Error('当前学习策略未允许图片学习；学习请求未发送')
      if (input.withImages && state.account?.capabilities?.vision !== true)
        throw new Error('当前托管账号未提供图片学习能力；学习请求未发送')
      requireProfileAccount()
      return {
        policyVersion: policy.policy_version,
        maxTokens: policy.learning.max_output_tokens,
        maxCallsPerProduct: policy.learning.max_calls_per_product,
        maxConcurrency: policy.learning.max_concurrency,
      }
    },
    async contextPolicy(): Promise<HostedFramePolicy | null> {
      return haulFramePolicy(false)
    },
    async serviceRequest(
      endpoint: string,
      input: { method?: string; body?: unknown; signal?: AbortSignal } = {},
    ) {
      const { signal: beacon, ...parameters } = input
      const request = confirmHostedServiceAsk(endpoint, parameters)
      requireProfileAccount()
      if (!session.serviceRequest) throw new Error('当前托管会话不支持团队或计费业务，请更新客户端')
      const result = await session.serviceRequest(request.endpoint, {
        method: request.method,
        body: request.body,
        signal: beacon,
      })
      requireProfileAccount()
      return result
    },
    dispose() {
      closed = true
      abortSummaries()
      wipePolicyCache()
      session.dispose()
    },
  }
}
