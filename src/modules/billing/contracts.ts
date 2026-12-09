import { z } from 'zod'

/** 订单号/套餐号由服务端生成；只允许固定端点可安全拼接的字符集。 */
export const chargingIdentifier = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/)
const identifier = chargingIdentifier
/** 官方扫码渠道。USDT、对公转账等未获批渠道不在此枚举内。 */
export const chargingDuctSchema = z.enum(['alipay', 'wechat'])
export type ChargingDuct = z.infer<typeof chargingDuctSchema>
/** 服务端分开返回试用、有期限的付费和永久额度。 */
const quotaBucket = z.object({
  provenance: z.string().max(64).optional(),
  limit: z.number().int().nonnegative(),
  used: z.number().int().nonnegative(),
  reserved: z.number().int().nonnegative(),
  remaining: z.number().int().nonnegative(),
  expires_at: z.number().int().nonnegative(),
})
export const chargingPlanSchema = z.object({
  id: identifier,
  name: z.string().min(1).max(128),
  currency: z.literal('cny'),
  amount: z.number().int().positive().max(100000000),
  // 划线原价只用于展示，支付金额仍以 amount 为准。
  list_amount: z.number().int().positive().max(100000000).optional(),
  calls: z.number().int().positive().max(1000000),
  valid_days: z.number().int().positive().max(365),
  permanent: z.boolean().optional(),
})
export const chargingListingSchema = z.object({
  daily_compute: z
    .array(
      z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        points: z.number().int().nonnegative(),
      }),
    )
    .max(30)
    .nullish(),
  ready: z.boolean(),
  reason: z.string().max(128),
  plans: z.array(chargingPlanSchema).max(20),
  // 旧服务端不含渠道/额度投影：缺省时仍按历史 stripe 与账号快照展示，不虚构渠道。
  channels: z
    .array(z.object({ id: chargingDuctSchema, ready: z.boolean(), reason: z.string().max(256) }))
    .max(2)
    .optional(),
  quota: z
    .object({
      trial: quotaBucket,
      paid: quotaBucket,
      permanent: quotaBucket.optional(),
      remaining: z.number().int().nonnegative(),
    })
    .optional(),
  service: z
    .object({
      version: z.string().max(128),
      billing_protocol: z.literal(2),
      capabilities: z.array(z.string().max(64)).max(20),
    })
    .optional(),
})
/** closed 表示已关单，reconciling 表示渠道结果未确认；两者都不能再次付款。 */
export const chargingPurchaseSchema = z.object({
  id: identifier,
  plan: chargingPlanSchema,
  state: z.enum(['pending', 'paid', 'closed', 'reconciling']),
  channel: z.enum(['stripe', 'alipay', 'wechat']).optional(),
  credited_at: z.number().int().nonnegative().optional(),
  expires_at: z.number().int().nonnegative().optional(),
  created_at: z.number().int().nonnegative(),
  paid_at: z.number().int().nonnegative(),
})
export const chargingPurchaseSchema2 = z.object({
  orders: z.array(chargingPurchaseSchema).max(100),
})
export function isChargingCheckoutLink(value: string): boolean {
  try {
    const url = new URL(value)
    return (
      url.protocol === 'https:' &&
      url.host === 'checkout.stripe.com' &&
      !url.username &&
      !url.password
    )
  } catch {
    return false
  }
}
export const chargingCheckoutSchema = z.object({
  order: chargingPurchaseSchema,
  checkout_url: z
    .string()
    .max(4096)
    .refine((value) => !value || isChargingCheckoutLink(value)),
  // 扫码渠道的二维码内容只在本机渲染成图片；客户端不会打开该串或上传到第三方。
  qr_code: z.string().max(4096).optional(),
  expires_at: z.number().int().nonnegative().optional(),
})
export type ChargingPlan = z.infer<typeof chargingPlanSchema>
export type ChargingListing = z.infer<typeof chargingListingSchema>
export type ChargingPurchase = z.infer<typeof chargingPurchaseSchema>
export type ChargingPayment = z.infer<typeof chargingCheckoutSchema>
