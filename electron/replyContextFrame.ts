import {
  mergeReplyContext,
  replyContextField,
  type ReplyContext,
  type ReplyContextField,
} from '../src/shared/contracts/replyContext'

/**
 * 把现有的一次回复入参折成 ReplyContext。
 *
 * 这里是**唯一**的组装点。上游（vendor 的 reply-engine）传给 aiClient.reply 的
 * reviewContext 只是一袋裸字段，谁都能往里塞、没人记时间；下游的商品解析、
 * 发送前复核和质检又各自按需直接读。集中到一处的好处是：来源与时刻只在这里
 * 判定一次，消费方拿到的每个值都自带出处，不用再回头查"这个是页面抓的还是库里的"。
 *
 * 可信度口径：
 * - pending-row 是平台页面读到的，可能已被买家或客服的后续操作改过 —— 一律 low。
 *   报价、库存、规格因此不能直接当依据，仍须走 get_product_detail / get_product_stock
 *   或发送前复核；这条规则让"页面值当事实"的旧路径显式降级。
 * - 只有来自本机归档、店铺注册表、已审核知识的字段才标 high，由调用方在补充
 *   mergeReplyContext 时自行声明。
 */

export interface ReplyContextFromReplyInput {
  /** vendor 传入的 reviewContext；非 reply 用途（training / trial）不参与业务上下文。 */
  reviewContext: unknown
  /** 工作线程单独给出的商品标题，可能与 reviewContext 内的值不同。 */
  goodsTitle?: string
  /** 工作线程给出的订单号。 */
  orderId?: string
  /** 采集时刻，由调用方注入，便于测试固定时钟。 */
  now: number
  /** 平台会话历史是否可用；未知时不当作"没有历史"。 */
  platformHistoryKnown?: boolean
  /** 合并进 thread 的归档消息条数。 */
  archiveMessages?: number
}

const trimmed = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : ''

export function replyContextFromReply(input: ReplyContextFromReplyInput): ReplyContext | undefined {
  const context = input.reviewContext
  if (!context || typeof context !== 'object') return undefined
  if (Reflect.get(context, 'purpose') !== 'reply') return undefined

  const at = input.now
  const buyerMessage = trimmed(Reflect.get(context, 'buyerMessage'))
  const triggerIsImage = buyerMessage === '[图片]'

  const entries: [string, ReplyContextField | undefined][] = [
    ['buyerName', replyContextField(trimmed(Reflect.get(context, 'buyerName')), 'pending-row', at)],
    [
      'buyerMessage',
      // 图片消息没有正文，用占位文本标记；消费方据此判断要不要走识图路径。
      replyContextField(buyerMessage, 'pending-row', at),
    ],
    [
      'currentGoods',
      replyContextField(
        trimmed(Reflect.get(context, 'goodsTitle')) || trimmed(input.goodsTitle),
        'pending-row',
        at,
      ),
    ],
    ['currentGoodsId', replyContextField(trimmed(Reflect.get(context, 'productId')), 'pending-row', at)],
    ['goodsSpec', replyContextField(trimmed(Reflect.get(context, 'specification')), 'pending-row', at)],
    ['skuId', replyContextField(trimmed(Reflect.get(context, 'skuId')), 'pending-row', at)],
    ['orderId', replyContextField(trimmed(input.orderId), 'pending-row', at)],
    ['orderStatus', replyContextField(trimmed(Reflect.get(context, 'orderStatus')), 'pending-row', at)],
    ['orderAmount', replyContextField(trimmed(Reflect.get(context, 'orderAmount')), 'pending-row', at)],
    [
      'logisticsStatus',
      replyContextField(trimmed(Reflect.get(context, 'logisticsStatus')), 'pending-row', at),
    ],
    ['memberTag', replyContextField(trimmed(Reflect.get(context, 'memberTag')), 'pending-row', at)],
    ['fanTag', replyContextField(trimmed(Reflect.get(context, 'fanTag')), 'pending-row', at)],
    [
      'newCustomerTag',
      replyContextField(trimmed(Reflect.get(context, 'newCustomerTag')), 'pending-row', at),
    ],
    [
      'hasGroupMessage',
      replyContextField(trimmed(Reflect.get(context, 'hasGroupMessage')), 'pending-row', at),
    ],
  ]

  const output: ReplyContext = {}
  for (const [key, field] of entries) {
    if (!field) continue
    Reflect.set(output, key, field)
  }

  const observed = {
    archiveMessages: Math.max(0, Math.trunc(input.archiveMessages ?? 0)),
    platformHistoryKnown: input.platformHistoryKnown !== false,
    ...(triggerIsImage ? { triggerIsImage: true } : {}),
  }
  if (observed.archiveMessages > 0 || !observed.platformHistoryKnown || triggerIsImage)
    output.observed = observed

  return Object.keys(output).length > 1 ? output : undefined
}

/**
 * 在已有上下文上补高可信字段。调用点知道数据来自本机归档或店铺注册表时用它，
 * 由调用点声明 source 与 confidence——本模块不替调用点猜来源。
 */
export function withReplyContext(
  base: ReplyContext | undefined,
  extra: ReplyContext | undefined,
): ReplyContext | undefined {
  if (!base && !extra) return undefined
  return mergeReplyContext(base, extra)
}
