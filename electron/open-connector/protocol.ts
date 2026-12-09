import { z } from 'zod'

/**
 * BCP/1（Balong Connector Protocol，开源客服对接协议）。
 *
 * 目的：把原先分散在私有加载项里的三条私有通道（京麦 19995 原生 TCP、千牛 qnpy
 * 边车私有路由、各平台注入 DLL/exe）统一成一套公开、可自实现的协议。协议本体
 * 只用 HTTP + JSON + SSE（全部为公开标准），页面侧一律走 W3C DOM 与
 * Chrome DevTools Protocol（公开规范），不再依赖厂商注入件。
 *
 * 规格见 docs/开源客服对接协议.md。本文件只定义类型与校验，不建连接。
 */
export const BCP_PROTOCOL = 'ltcp/1'

/** 页面 hook 的版本；hook 与宿主不匹配时连接方必须拒绝工作而不是猜。 */
export const BCP_HOOK_VERSION = 1

/** 接入方式沿用 Adapter Contract v2，避免协议层再造一套术语。 */
export type AccessMode = 'webview' | 'client-inject' | 'dual-hook'

/**
 * 方法表与 Adapter Contract v2 的 14 个方法一一对应，另加 3 个诊断方法。
 * 名字、入参、返回形状必须保持兼容：外部实现只替换传输层，不重写业务语义。
 */
export const BCP_METHODS = [
  'status',
  'ensure',
  'preparePending',
  'popPending',
  'pendingSnapshot',
  'conversationHistory',
  'sendText',
  'sendImage',
  'sendVideo',
  'release',
  'discard',
  'popMerchantSent',
  'syncAiEnabled',
  'focusConversation',
  'readIdentity',
  'selfTest',
] as const

export type LtcpMethod = (typeof BCP_METHODS)[number]

const methodSet: ReadonlySet<string> = new Set(BCP_METHODS)

export function isLtcpMethod(value: string): value is LtcpMethod {
  return methodSet.has(value)
}

/**
 * 错误码。前四个与 Adapter Contract v2 的失败枚举逐字相同，宿主可以直接透传；
 * 后四个只描述协议层问题，不得被翻译成业务失败。
 */
export const BCP_ERROR_CODES = [
  'hook_not_ready',
  'input_not_found',
  'input_busy',
  'send_unconfirmed',
  'method_not_found',
  'invalid_params',
  'unauthorized',
  'internal',
] as const

export type LtcpErrorCode = (typeof BCP_ERROR_CODES)[number]

export const ADAPTER_FAILURE_REASONS = [
  'hook_not_ready',
  'input_not_found',
  'input_busy',
  'send_unconfirmed',
] as const

export type AdapterFailureReason = (typeof ADAPTER_FAILURE_REASONS)[number]

const adapterReasonSet: ReadonlySet<string> = new Set(ADAPTER_FAILURE_REASONS)

export function isAdapterFailureReason(value: string): value is AdapterFailureReason {
  return adapterReasonSet.has(value)
}

export const ltcpErrorCodeSchema = z.enum(BCP_ERROR_CODES)

export interface LtcpError {
  code: LtcpErrorCode
  message: string
  /** 仅当 code 属于四个业务失败枚举时出现，供宿主直接透传。 */
  reason?: AdapterFailureReason
  detail?: string
}

export type LtcpReply = { ok: true; result: unknown } | { ok: false; error: LtcpError }

export const ltcpRequestSchema = z.object({
  id: z.string().min(1).max(120),
  method: z.string().min(1).max(60),
  params: z.record(z.string(), z.unknown()).default({}),
  /** 调用方期望的最长等待毫秒数；服务端可以更早返回，但不得超过自己的上限。 */
  deadlineMs: z.number().int().positive().max(120_000).optional(),
})

export type LtcpRequest = z.infer<typeof ltcpRequestSchema>

export const ltcpMessageSchema = z.object({
  msgId: z.string().min(1).max(200),
  from: z.enum(['buyer', 'seller', 'system']),
  type: z.string().min(1).max(40),
  content: z.string().max(20000),
  ts: z.number().finite().nonnegative(),
})

export type LtcpMessage = z.infer<typeof ltcpMessageSchema>

export const ltcpPendingRowSchema = z.object({
  uid: z.string().min(1).max(200),
  messages: z.array(ltcpMessageSchema).min(1).max(50),
  username: z.string().max(200).optional(),
  goodsTitle: z.string().max(500).optional(),
  orderId: z.string().max(120).optional(),
  claimedAt: z.number().finite().nonnegative().optional(),
})

export type LtcpPendingRow = z.infer<typeof ltcpPendingRowSchema>

export const ltcpSentRowSchema = z.object({
  uid: z.string().min(1).max(200),
  message: ltcpMessageSchema,
})

export type LtcpSentRow = z.infer<typeof ltcpSentRowSchema>

export interface LtcpInfo {
  protocol: string
  hookVersion: number
  connector: { id: string; name: string; version: string }
  platform: { id: string; name: string; accessMode: AccessMode }
  capabilities: string[]
  startedAt: number
}

export const ltcpEventSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.enum(['message', 'pending', 'state', 'sent']),
  data: z.unknown(),
  ts: z.number().finite().nonnegative(),
})

export type LtcpEvent = z.infer<typeof ltcpEventSchema>

export function okReply(result: unknown): LtcpReply {
  return { ok: true, result }
}

export function failReply(
  code: LtcpErrorCode,
  message: string,
  extra: { detail?: string } = {},
): LtcpReply {
  const error: LtcpError = { code, message: message.slice(0, 300) }
  if (isAdapterFailureReason(code)) error.reason = code
  if (extra.detail) error.detail = extra.detail.slice(0, 300)
  return { ok: false, error }
}

/** 业务失败统一入口：只接受四个枚举，其他原因一律按 internal 上报。 */
export function failFromReason(reason: string, detail = ''): LtcpReply {
  if (!isAdapterFailureReason(reason)) {
    return failReply('internal', `unexpected_reason:${reason}`, { detail })
  }
  const message = detail || reason
  return failReply(reason, message, detail ? { detail } : {})
}
