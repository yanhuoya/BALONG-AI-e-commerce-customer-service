import { z } from 'zod'
import { platformMerchandiseParticularSchema } from './platformMerchandise'

const id = z.string().trim().min(1).max(200)
const momentMark = z.number().finite().nonnegative()
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (value) =>
      !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value,
  )
export const platformStudyIdentityMarkSchema = z
  .object({
    storeId: z.string().trim().min(1).max(64),
    platform: id,
    accountId: id,
    platformStoreId: id,
  })
  .strict()
export type PlatformStudyIdentityMark = z.infer<typeof platformStudyIdentityMarkSchema>
export const platformStudyRangeSchema = z
  .object({
    from: date.optional(),
    to: date.optional(),
    maxPages: z.number().int().min(1).max(1000),
    maxRecords: z.number().int().min(1).max(10000),
    productStatus: z.enum(['all', 'on-sale', 'off-sale']),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      Boolean(value.from) !== Boolean(value.to) ||
      (value.from && value.to && value.from > value.to)
    )
      context.addIssue({ code: 'custom', message: '起止日期必须成对填写且顺序正确' })
  })
export type PlatformStudyRange = z.infer<typeof platformStudyRangeSchema>
export const platformStudyOriginSchema = z.enum(['products', 'chats'])
export type PlatformStudyOrigin = z.infer<typeof platformStudyOriginSchema>
export const platformStudyMerchandiseSchema = z
  .object({
    id: z.string().trim().min(1).max(100),
    title: z.string().trim().min(1).max(500),
    description: z.string().max(20000),
    specifications: z.string().max(20000),
    sourceUrl: z.string().url().max(2000).optional(),
    merchantCode: z.string().max(200).optional(),
    thumbnailUrl: z.string().url().max(4000).optional(),
    updatedAt: momentMark.optional(),
    platformDetail: platformMerchandiseParticularSchema.optional(),
  })
  .strict()
export type PlatformStudyMerchandise = z.infer<typeof platformStudyMerchandiseSchema>
export const platformStudyChatSchema = z
  .object({
    id,
    uid: id,
    messages: z
      .array(
        z
          .object({
            id,
            from: z.enum(['buyer', 'seller']),
            text: z.string().max(20000),
            at: momentMark,
            type: z.enum(['text', 'image', 'video', 'other']),
          })
          .strict(),
      )
      .max(10000),
  })
  .strict()
export type PlatformStudyChat = z.infer<typeof platformStudyChatSchema>
export interface PlatformStudySheet<T> {
  identity: PlatformStudyIdentityMark
  items: T[]
  nextCursor: string | null
  exhausted: boolean
  total?: number
  /** Provider-confirmed accessible range. Exhausting it never implies all platform history. */
  scope: string
  capturedAt: number
  /** False when the provider can read only a bounded subset of the requested business range. */
  rangeComplete?: boolean
}
export interface PlatformStudyHarvestEntry {
  identity: PlatformStudyIdentityMark
  range: PlatformStudyRange
  cursor: string | null
  signal: AbortSignal
}
export const platformStudySheetSchema = z
  .object({
    identity: platformStudyIdentityMarkSchema,
    items: z.array(z.unknown()).max(10000),
    nextCursor: z.string().min(1).max(4000).nullable(),
    exhausted: z.boolean(),
    total: z.number().int().nonnegative().optional(),
    scope: z.string().trim().min(1).max(2000),
    capturedAt: momentMark,
    rangeComplete: z.boolean().optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.exhausted !== (value.nextCursor === null))
      context.addIssue({ code: 'custom', message: '分页范围与下一页游标不一致' })
  })
export const platformStudyQaSchema = z
  .object({
    question: z.string().trim().min(1).max(1000),
    answer: z.string().trim().min(1).max(4000),
  })
  .strict()
const proofSchema = z
  .object({
    recordId: id,
    uid: id.optional(),
    messageIds: z.array(id).max(2),
    capturedAt: momentMark,
    sourceUrl: z.string().url().max(2000).optional(),
    sourceUpdatedAt: momentMark.optional(),
    scope: z.string().max(2000).optional(),
  })
  .strict()
export const platformStudyNomineeSchema = z
  .object({
    id: z.string().uuid(),
    taskId: z.string().uuid(),
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    source: platformStudyOriginSchema,
    identity: platformStudyIdentityMarkSchema,
    question: platformStudyQaSchema.shape.question,
    answer: platformStudyQaSchema.shape.answer,
    original: platformStudyQaSchema,
    productIds: z.array(z.string().min(1).max(100)).max(100),
    evidence: proofSchema,
    status: z.enum(['pending', 'saving', 'saved', 'rejected']),
    reviewed: platformStudyQaSchema.optional(),
    packId: z.string().uuid().optional(),
    error: z.string().max(2000),
    audit: z
      .array(
        z
          .object({
            at: momentMark,
            event: z.enum(['collected', 'saving', 'saved', 'failed', 'rejected', 'recovered']),
            reason: z.string().max(2000).optional(),
            packId: z.string().uuid().optional(),
            reviewed: platformStudyQaSchema.optional(),
          })
          .strict(),
      )
      .max(100),
  })
  .strict()
export type PlatformStudyNominee = z.infer<typeof platformStudyNomineeSchema>
export const platformStudyChoreSchema = z
  .object({
    id: z.string().uuid(),
    identity: platformStudyIdentityMarkSchema,
    source: platformStudyOriginSchema,
    range: platformStudyRangeSchema,
    status: z.enum(['running', 'paused', 'completed', 'failed', 'cancelled']),
    cursor: z.string().max(4000).nullable(),
    pages: z.number().int().nonnegative(),
    records: z.number().int().nonnegative(),
    candidates: z.number().int().nonnegative(),
    duplicates: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
    total: z.number().int().nonnegative().optional(),
    coverage: z.enum(['partial', 'range-complete']),
    sourceLimited: z.boolean().optional(),
    scope: z.string().max(2000),
    reason: z.string().max(2000),
    error: z.string().max(2000),
    createdAt: momentMark,
    updatedAt: momentMark,
  })
  .strict()
export type PlatformStudyChore = z.infer<typeof platformStudyChoreSchema>
export const platformStudyModeSchema = z
  .object({
    version: z.literal(1),
    tasks: z.array(platformStudyChoreSchema).max(100),
    candidates: z.array(platformStudyNomineeSchema).max(10000),
  })
  .strict()
export type PlatformStudyMode = z.infer<typeof platformStudyModeSchema>
export const platformStudyStillSchema = platformStudyModeSchema.extend({
  workspaceId: z.string().uuid(),
})
export type PlatformStudyStill = z.infer<typeof platformStudyStillSchema>
export const platformStudyStillAskSchema = z
  .object({
    workspaceId: z.string().uuid(),
    storeId: z.string().trim().min(1).max(64).optional(),
  })
  .strict()
export const platformStudyBeginSchema = z
  .object({
    workspaceId: z.string().uuid(),
    storeId: z.string().trim().min(1).max(64),
    source: platformStudyOriginSchema,
    range: platformStudyRangeSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.source === 'chats' && (!value.range.from || !value.range.to))
      context.addIssue({ code: 'custom', message: '平台聊天必须明确选择起止日期' })
  })
export const platformStudyChoreAskSchema = z
  .object({
    workspaceId: z.string().uuid(),
    taskId: z.string().uuid(),
  })
  .strict()
export const platformStudyAssessSchema = z
  .object({
    workspaceId: z.string().uuid(),
    candidateId: z.string().uuid(),
    question: platformStudyQaSchema.shape.question,
    answer: platformStudyQaSchema.shape.answer,
    confirmed: z.boolean(),
  })
  .strict()
export type PlatformStudyStillAsk = z.infer<typeof platformStudyStillAskSchema>
export type PlatformStudyBegin = z.infer<typeof platformStudyBeginSchema>
export type PlatformStudyChoreAsk = z.infer<typeof platformStudyChoreAskSchema>
export type PlatformStudyAssess = z.infer<typeof platformStudyAssessSchema>
export const platformStudyUnlockOriginSchema = z
  .object({
    workspaceId: z.string().uuid(),
    storeId: z.string().trim().min(1).max(64),
    source: platformStudyOriginSchema,
  })
  .strict()
export type PlatformStudyUnlockOrigin = z.infer<typeof platformStudyUnlockOriginSchema>
/** Narrow IPC/client surface. Collection sources and filesystem paths cannot be supplied by the renderer. */
export interface PlatformStudyTransport {
  openSource?(input: PlatformStudyUnlockOrigin): Promise<void>
  snapshot(input: PlatformStudyStillAsk): Promise<PlatformStudyStill>
  start(input: PlatformStudyBegin): Promise<PlatformStudyStill>
  pause(input: PlatformStudyChoreAsk): Promise<PlatformStudyStill>
  resume(input: PlatformStudyChoreAsk): Promise<PlatformStudyStill>
  cancel(input: PlatformStudyChoreAsk): Promise<PlatformStudyStill>
  review(input: PlatformStudyAssess): Promise<PlatformStudyStill>
  subscribe?(ear: () => void): () => void
}
