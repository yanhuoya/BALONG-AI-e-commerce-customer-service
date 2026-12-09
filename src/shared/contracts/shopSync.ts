import { z } from 'zod'

export const syncBlockSchema = z.enum(['products', 'welcome', 'vision', 'handoff'])
export type SyncBlock = z.infer<typeof syncBlockSchema>
export const syncEnvelopeSchema = z
  .object({ workspaceId: z.string().uuid(), input: z.unknown().optional() })
  .strict()
export const syncAskSchema = z
  .object({
    sourceStoreId: z.string().min(1).max(64),
    targetStoreIds: z.array(z.string().min(1).max(64)).min(1).max(20),
    sections: z.array(syncBlockSchema).min(1).max(4),
    productIds: z.array(z.string().min(1).max(100)).max(1000).default([]),
    conflict: z.enum(['skip', 'replace']),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.targetStoreIds.includes(value.sourceStoreId) ||
      new Set(value.targetStoreIds).size !== value.targetStoreIds.length
    )
      context.addIssue({ code: 'custom', message: '源店与目标店必须不同，目标不可重复' })
    if (new Set(value.sections).size !== value.sections.length)
      context.addIssue({ code: 'custom', message: '同步范围不可重复' })
    if (
      value.sections.includes('products') &&
      (!value.productIds.length || new Set(value.productIds).size !== value.productIds.length)
    )
      context.addIssue({ code: 'custom', message: '请明确选择不重复的商品编号' })
  })
export type SyncAsk = z.infer<typeof syncAskSchema>
export const syncAdoptSchema = z
  .object({ planId: z.string().uuid(), confirmed: z.literal(true) })
  .strict()
export const syncRollbackSchema = z
  .object({ backupId: z.string().uuid(), confirmed: z.literal(true) })
  .strict()
export const syncPreviewSchema = z.object({
  planId: z.string().uuid(),
  expiresAt: z.number(),
  rows: z.array(
    z.object({
      storeId: z.string(),
      section: syncBlockSchema,
      key: z.string(),
      action: z.enum(['add', 'replace', 'skip', 'unchanged']),
    }),
  ),
  warnings: z.array(z.string()),
})
export type SyncPreview = z.infer<typeof syncPreviewSchema>
export const syncOutcomeSchema = z.object({
  backupId: z.string().uuid(),
  status: z.enum(['completed', 'failed', 'rolled-back', 'rollback-blocked']),
  applied: z.number(),
  restored: z.number(),
  error: z.string().optional(),
})
export type SyncOutcome = z.infer<typeof syncOutcomeSchema>
export const syncReserveRosterSchema = z.array(
  z.object({
    backupId: z.string().uuid(),
    createdAt: z.number(),
    sourceStoreId: z.string(),
    targetStoreIds: z.array(z.string()),
    status: syncOutcomeSchema.shape.status,
    applied: z.number(),
    restored: z.number(),
    error: z.string().optional(),
  }),
)
export type SyncReserve = z.infer<typeof syncReserveRosterSchema>[number]
export interface ShopSyncTenant {
  preview(input: SyncAsk): Promise<SyncPreview>
  apply(input: z.infer<typeof syncAdoptSchema>): Promise<SyncOutcome>
  rollback(input: z.infer<typeof syncRollbackSchema>): Promise<SyncOutcome>
  backups(): Promise<SyncReserve[]>
}
