import { z } from 'zod'

export const ledgeringKinds = [
  'buyerMessage',
  'sellerMessage',
  'aiGenerated',
  'aiSent',
  'aiFailed',
  'workOrderCreated',
] as const
export const ledgeringCountsSchema = z.object({
  buyerMessage: z.number().int().nonnegative(),
  sellerMessage: z.number().int().nonnegative(),
  aiGenerated: z.number().int().nonnegative(),
  aiSent: z.number().int().nonnegative(),
  aiFailed: z.number().int().nonnegative(),
  workOrderCreated: z.number().int().nonnegative(),
})
export type LedgeringKind = (typeof ledgeringKinds)[number]
export const ledgeringLedgerSchema = z.object({
  start: z.number(),
  end: z.number(),
  observedSince: z.number(),
  persistence: z.enum(['ready', 'error']),
  truncated: z.boolean(),
  source: z.literal('local-observed-events'),
  complete: z.literal(false),
  real: ledgeringCountsSchema,
  simulated: ledgeringCountsSchema,
})
export type LedgeringLedger2 = z.infer<typeof ledgeringLedgerSchema>
export const ledgeringStillSchema = z.object({
  today: ledgeringLedgerSchema,
  yesterday: ledgeringLedgerSchema,
  week: ledgeringLedgerSchema,
  month: ledgeringLedgerSchema,
  aftersales: z
    .array(
      z.object({
        storeId: z.string(),
        platform: z.string(),
        status: z.string(),
        complete: z.boolean(),
        total: z.number().int().nonnegative().nullable(),
        observed: z.number().int().nonnegative(),
        lastSyncedAt: z.number().nullable(),
        scope: z.literal('current-merchant-pending'),
        queryWindow: z.enum(['last-3-months', 'unknown']).optional(),
      }),
    )
    .default([]),
})
export type LedgeringStill = z.infer<typeof ledgeringStillSchema>
export const emptyLedgeringCounts = () => ({
  buyerMessage: 0,
  sellerMessage: 0,
  aiGenerated: 0,
  aiSent: 0,
  aiFailed: 0,
  workOrderCreated: 0,
})
