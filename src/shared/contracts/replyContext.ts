import { z } from 'zod'

/**
 * 回复上下文协议表。
 *
 * 解决的问题：一次回复要用到的业务信息（当前商品、规格、订单、物流、买家标签）
 * 原先散在 PendingRow、reviewContext、thread 和本机归档里，各自是裸字符串，
 * 无法回答三个问题——这个值是谁给的、什么时候给的、还能不能当报价依据。
 *
 * 因此这里把「平台能提供什么」固化成一张封闭的键表，每个值必须带来源、采集时刻与
 * 可信度；消费方（商品解析、发送前复核、质检、接待分析）按同一套规则判断是否可用，
 * 而不是各自猜。键集合封闭：新增键要同时改本文件、平台画像和消费点。
 *
 * 设计边界：
 * - 只描述业务上下文，不承载对话正文（对话在 thread 里，走 16K/8K 压缩器）。
 * - 不引入新采集通道：组装的输入仍是现有 PendingRow / 归档 / 店铺注册表。
 * - 值一律转成字符串，避免 Map 里混入对象导致留档不可比。
 * - 时效从严：超过 60 秒的值不得作为报价、库存或规格依据。
 */

/** 值是谁给的。可信度与过期判断都从这里派生，不靠调用方自觉。 */
export const REPLY_CONTEXT_SOURCES = [
  /** 适配器 popPending 返回，来自平台页面 DOM/CDP。 */
  'pending-row',
  /** 本机对话归档（storeId + uid 匹配）。 */
  'local-archive',
  /** 平台会话历史接口。 */
  'platform-history',
  /** 店铺注册表与配置。 */
  'shop-registry',
  /** 已审核的商品知识库。 */
  'knowledge',
] as const

export type ReplyContextSource = (typeof REPLY_CONTEXT_SOURCES)[number]

/**
 * 封闭键表。命名对齐电商客服的业务概念，不从某个平台的字段名直接照搬，
 * 这样拼多多、闲鱼、千牛、京麦、抖店给的字段能在同一张表里比较。
 */
export const REPLY_CONTEXT_KEYS = [
  /** 买家昵称。 */
  'buyerName',
  /** 触发本次回复的那条买家消息正文。 */
  'buyerMessage',
  /** 当前商品标题。 */
  'currentGoods',
  /** 当前商品编号。 */
  'currentGoodsId',
  /** 买家提到的规格或本店已解析的规格描述。 */
  'goodsSpec',
  /** 已解析的 SKU 编号。 */
  'skuId',
  /** 订单编号。 */
  'orderId',
  /** 订单状态（平台原始文案）。 */
  'orderStatus',
  /** 订单金额（平台原始文案，含币种或单位说明）。 */
  'orderAmount',
  /** 物流状态（平台原始文案）。 */
  'logisticsStatus',
  /** 会员标签。 */
  'memberTag',
  /** 粉丝标签。 */
  'fanTag',
  /** 新客标签。 */
  'newCustomerTag',
  /** 群消息标记（'true' / 'false'）。 */
  'hasGroupMessage',
] as const

export type ReplyContextKey = (typeof REPLY_CONTEXT_KEYS)[number]

const replyContextKeySet: ReadonlySet<string> = new Set(REPLY_CONTEXT_KEYS)

export function isReplyContextKey(value: string): value is ReplyContextKey {
  return replyContextKeySet.has(value)
}

/**
 * 上下文值的默认最长可用时间。与商品发送上下文的 60 秒口径一致：
 * 库存、价格、规格在发送前复核时同样按这个窗口判断，避免两套时效互相打架。
 */
export const REPLY_CONTEXT_MAX_AGE_MS = 60_000

/**
 * 必须保持新鲜才能当依据的键。标签类信息变化慢，不在此列，
 * 但它们仍然受同一条 TTL 约束——只不过过期只降级为背景资料，不阻断回复。
 */
export const REPLY_CONTEXT_QUOTING_KEYS: readonly ReplyContextKey[] = [
  'buyerMessage',
  'currentGoods',
  'currentGoodsId',
  'goodsSpec',
  'skuId',
  'orderId',
  'orderAmount',
  'logisticsStatus',
]

const quotingKeySet: ReadonlySet<string> = new Set(REPLY_CONTEXT_QUOTING_KEYS)

export const replyContextConfidenceSchema = z.enum(['high', 'low'])

export type ReplyContextConfidence = z.infer<typeof replyContextConfidenceSchema>

export const replyContextSourceSchema = z.enum(REPLY_CONTEXT_SOURCES)

export const replyContextFieldSchema = z
  .object({
    /** 业务值。空字符串表示"平台给得出这个字段，但当前确实为空"。 */
    value: z.string().max(2000),
    source: replyContextSourceSchema,
    /** 采集时刻（毫秒时间戳），由组装方填，不信任外部传入。 */
    capturedAt: z.number().finite().nonnegative(),
    /**
     * high：由已核对的渠道取得（本机归档、店铺注册表、已审核知识）。
     * low：页面读取或适配器透传，可能已被后续操作改过。
     */
    confidence: replyContextConfidenceSchema,
  })
  .strict()

export type ReplyContextField = z.infer<typeof replyContextFieldSchema>

const fields = Object.fromEntries(
  REPLY_CONTEXT_KEYS.map((key) => [key, replyContextFieldSchema.optional()]),
) as Record<ReplyContextKey, z.ZodOptional<typeof replyContextFieldSchema>>

/** 观察到的外部事实，不含买家内容，可安全进入日志与质检快照。 */
export const replyContextObservationSchema = z
  .object({
    /** 本次请求合并进 thread 的归档消息条数。 */
    archiveMessages: z.number().int().nonnegative(),
    /** 平台会话历史是否可用；false 时必须保留归档，不得当作"没有历史"。 */
    platformHistoryKnown: z.boolean(),
    /** 触发表明本次回复的买家消息是否为图片。 */
    triggerIsImage: z.boolean().optional(),
  })
  .strict()

export type ReplyContextObservation = z.infer<typeof replyContextObservationSchema>

export const replyContextSchema = z
  .object({
    ...fields,
    observed: replyContextObservationSchema.optional(),
  })
  .strict()

export type ReplyContext = z.infer<typeof replyContextSchema>

/** 单字段构造入口：统一 capturedAt 与 confidence 的默认取值，避免各调用点各写一套。 */
export function replyContextField(
  value: string,
  source: ReplyContextSource,
  capturedAt: number,
  confidence: ReplyContextConfidence = 'low',
): ReplyContextField | undefined {
  const text = value.trim()
  if (!text) return undefined
  return { value: text.slice(0, 2000), source, capturedAt, confidence }
}

export function isQuotingKey(key: ReplyContextKey): boolean {
  return quotingKeySet.has(key)
}

/**
 * 取一个**当前可用**的值。返回 undefined 有三种情况，语义都是"不能当依据"：
 * 没有这个键、已超过 TTL、只有 low 可信度而调用方要求 high。
 */
export function freshReplyContextValue(
  context: ReplyContext | undefined,
  key: ReplyContextKey,
  now: number,
  options: { maxAgeMs?: number; requireHigh?: boolean } = {},
): string | undefined {
  const field = context?.[key]
  if (!field) return undefined
  // 比较式的时钟（NaN）会让所有大于/小于判断都变成 false，从而静默放行过期值；
  // 这里必须先拒绝，不能让"时钟坏了"退化成"数据是新的"。
  if (!Number.isFinite(now)) return undefined
  const maxAgeMs = options.maxAgeMs ?? REPLY_CONTEXT_MAX_AGE_MS
  if (!Number.isFinite(field.capturedAt) || field.capturedAt > now) return undefined
  if (now - field.capturedAt > maxAgeMs) return undefined
  if (options.requireHigh && field.confidence !== 'high') return undefined
  return field.value || undefined
}

/** 已过期的键，供发送前复核说明"哪一项需要重新读取"。 */
export function staleReplyContextKeys(
  context: ReplyContext | undefined,
  now: number,
  maxAgeMs: number = REPLY_CONTEXT_MAX_AGE_MS,
): ReplyContextKey[] {
  if (!context) return []
  const stale: ReplyContextKey[] = []
  for (const key of REPLY_CONTEXT_KEYS) {
    const field = context[key]
    if (!field) continue
    // 时钟不可比较时不能判断新鲜度，按"全部待复核"处理而不是当成没过期。
    if (!Number.isFinite(now) || !Number.isFinite(field.capturedAt) || field.capturedAt > now) {
      stale.push(key)
      continue
    }
    if (now - field.capturedAt > maxAgeMs) stale.push(key)
  }
  return stale
}

/**
 * 合并两批上下文。后者覆盖前者，但**不继承**前者的 capturedAt 与 confidence：
 * 新值必须由产出方声明自己的来源与时刻，否则会把旧时刻冒充新采集。
 */
export function mergeReplyContext(
  base: ReplyContext | undefined,
  patch: ReplyContext | undefined,
): ReplyContext {
  const output: ReplyContext = { ...(base ?? {}) }
  if (patch) {
    for (const key of REPLY_CONTEXT_KEYS) {
      const field = patch[key]
      if (field) output[key] = field
    }
    if (patch.observed) output.observed = patch.observed
  }
  return output
}

/**
 * 只保留元数据的摘要：键、来源、年龄、可信度，**不含值**。
 * 日志、质检快照和接待分析都用这个口径，避免把买家信息写进非必要的存储。
 */
export function summarizeReplyContext(
  context: ReplyContext | undefined,
  now: number,
): Record<string, { source: ReplyContextSource; ageMs: number; confidence: ReplyContextConfidence }> {
  const summary: Record<
    string,
    { source: ReplyContextSource; ageMs: number; confidence: ReplyContextConfidence }
  > = {}
  if (!context) return summary
  for (const key of REPLY_CONTEXT_KEYS) {
    const field = context[key]
    if (!field) continue
    summary[key] = {
      source: field.source,
      ageMs: Number.isFinite(field.capturedAt) ? Math.max(0, now - field.capturedAt) : -1,
      confidence: field.confidence,
    }
  }
  return summary
}

/**
 * 校验外部传来的上下文（例如远程连接器、旧归档回读）。
 * 未知键直接判不合法：协议表是封闭集合，多出来的键说明对端版本不一致。
 */
export function parseReplyContext(input: unknown): ReplyContext | undefined {
  const parsed = replyContextSchema.safeParse(input)
  return parsed.success ? parsed.data : undefined
}
