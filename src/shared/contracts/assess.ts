import { z } from 'zod'
import { merchandiseReferencePictureLocationSchema } from './expertiseAssembly'

export const shopSendModeSchema = z.enum(['review', 'auto'])
export type ShopSendMode = z.infer<typeof shopSendModeSchema>
export interface ShopSendModeMode {
  mode: ShopSendMode
  revision: number
}

export const shrinkParticularSchema = z.object({
  triggered: z.boolean(),
  beforeTokens: z.number(),
  afterTokens: z.number(),
  triggerTokens: z.number(),
  targetTokens: z.number(),
  tokenizer: z.string(),
  keptMessages: z.number(),
  summary: z.string(),
  clipped: z.boolean(),
})
export type ShrinkParticular = z.infer<typeof shrinkParticularSchema>
export const noticeAiSchema = z.object({
  stage: z.enum([
    'unknown',
    'waiting',
    'blocked',
    'preparing',
    'requesting',
    'generated',
    'confirming',
    'sending',
    'sent',
    'skipped',
    'failed',
    'canceled',
  ]),
  submitted: z.boolean().nullable(),
  code: z.string(),
  reason: z.string(),
  updatedAt: z.number(),
  traceId: z.string().optional(),
})
export type NoticeAiMode = z.infer<typeof noticeAiSchema>

export const assessConditionSchema = z.enum([
  'pending',
  'sending',
  'sent',
  'rejected',
  'expired',
  'failed',
])
const assessLogFailureSchema = z.object({
  code: z.string().max(80),
  stage: z.string().max(60),
  rule: z.string().max(180),
  observed: z
    .object({
      online: z.boolean(),
      aiEnabled: z.boolean(),
      paused: z.boolean().optional(),
      open: z.boolean().optional(),
      authenticated: z.boolean().nullable().optional(),
      awaitingClient: z.boolean().optional(),
    })
    .optional(),
})
export type AssessLogFailure = z.infer<typeof assessLogFailureSchema>
export const logRecordSchema = z.object({
  ai: noticeAiSchema.optional(),
  traceId: z.string().optional(),
  id: z.string(),
  at: z.number(),
  storeId: z.string(),
  storeName: z.string(),
  uid: z.string(),
  buyerName: z.string(),
  kind: z.string(),
  text: z.string(),
  reviewFailure: assessLogFailureSchema.optional(),
})
export const answerMerchandiseSchema = z.object({
  productId: z.string().max(100).default(''),
  title: z.string().max(500).default(''),
  // 只接受主进程按同店商品资料解析出的 HTTPS 缩略图；缺失时不伪造占位图。
  imageUrl: z.string().max(2000).optional(),
})
export type AnswerMerchandise = z.infer<typeof answerMerchandiseSchema>

// 商品资料只随现有有界日志传递。快照为空表示本次详情工具未取得可展示的原料。
export const merchandiseRawTraceCap = 16_000
export const merchandiseRawTraceSchema = z
  .array(
    z.object({
      callId: z.string().min(1).max(200),
      productId: z.string().min(1).max(200),
      snapshot: z
        .object({
          title: z.string().min(1).max(500),
          revision: z.number().int().positive(),
          body: z.string().max(merchandiseRawTraceCap),
        })
        .nullable(),
    }),
  )
  .max(2)
export type MerchandiseRawTrace = z.infer<typeof merchandiseRawTraceSchema>[number]

export const answerPhotoSchema = z.object({
  kind: z.enum(['buyer', 'product']),
  label: z.string().min(1).max(200),
  at: z.number().finite().optional(),
  locations: z.array(merchandiseReferencePictureLocationSchema).optional(),
})
const answerPhotoConditionSchema = answerPhotoSchema.extend({
  status: z.enum(['pending', 'sent', 'not-sent']),
})
export type AnswerPhotoCondition = z.infer<typeof answerPhotoConditionSchema>

export const modelTraceSchema = z.object({
  startedAt: z.number().optional(),
  completedAt: z.number().optional(),
  submittedAt: z.number().optional(),
  durationMs: z.number().nonnegative().optional(),
  purpose: z.enum(['reply', 'compression']).default('reply'),
  compression: shrinkParticularSchema.optional(),
  product: answerMerchandiseSchema.optional(),
  photos: z.array(answerPhotoConditionSchema).max(5).optional(),
  productRounds: z
    .array(
      z.object({
        round: z.number().int(),
        wire: z.string(),
        productMaterials: merchandiseRawTraceSchema.optional(),
        submittedAt: z.number().optional(),
        error: z.string().optional(),
      }),
    )
    .max(8)
    .optional(),
  id: z.string(),
  at: z.number(),
  storeId: z.string(),
  storeName: z.string(),
  uid: z.string(),
  buyerName: z.string(),
  model: z.string(),
  messages: z.string(),
  thread: z.string(),
  reply: z.string(),
  error: z.string(),
})
export const answerAssessSchema = z.object({
  sendMode: shopSendModeSchema.optional(),
  product: answerMerchandiseSchema.optional(),
  id: z.string(),
  at: z.number(),
  storeId: z.string(),
  storeName: z.string(),
  uid: z.string(),
  buyerName: z.string(),
  text: z.string(),
  traceId: z.string(),
  status: assessConditionSchema,
  reason: z.string(),
})
/** 调试只保留本次进程的有界内存；关闭窗口不会批准或丢弃候选。 */
export const assessStillSchema = z.object({
  logs: z.array(logRecordSchema),
  traces: z.array(modelTraceSchema),
  replies: z.array(answerAssessSchema),
})
export const assessDecisionSchema = z
  .object({ id: z.string().uuid(), approve: z.boolean() })
  .strict()
export type LogRecord = z.infer<typeof logRecordSchema>
export type ModelTrace = z.infer<typeof modelTraceSchema>
export type AnswerAssess = z.infer<typeof answerAssessSchema>
export const emptyAssess = () => ({ logs: [], traces: [], replies: [] })
