import { z } from 'zod'
import { autopilotActionSchema, platformActionRunSchema } from './platformAction'
export { autopilotActionSchema } from './platformAction'

const id = z.string().trim().min(1).max(128)
export const timetableSchema = z.discriminatedUnion('type', [
  z
    .object({ type: z.literal('once'), at: z.number().int().nonnegative().max(8640000000000000) })
    .strict(),
  z.object({ type: z.literal('interval'), minutes: z.number().int().min(1).max(525600) }).strict(),
  z
    .object({
      type: z.literal('daily'),
      time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      timezone: z
        .string()
        .max(80)
        .refine((zone) => {
          try {
            new Intl.DateTimeFormat('en', { timeZone: zone }).format()
            return true
          } catch {
            return false
          }
        }, '请选择有效的 IANA 时区'),
    })
    .strict(),
])
export const timerChoreEntrySchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    storeId: id,
    uid: id,
    enabled: z.boolean(),
    action: autopilotActionSchema,
    schedule: timetableSchema,
  })
  .strict()
export const timerChoreSchema = timerChoreEntrySchema.extend({
  id,
  nextAt: z.number().int().nonnegative(),
  revision: z.number().int().positive(),
})
export const timerRunSchema = platformActionRunSchema
export const timerModeSchema = z
  .object({
    version: z.literal(1),
    tasks: z.array(timerChoreSchema).max(100),
    runs: z.array(timerRunSchema).max(500),
    receipts: z
      .array(z.object({ key: id, expiresAt: z.number().int().nonnegative() }).strict())
      .max(10000)
      .default([]),
  })
  .strict()
export type AutopilotAction = z.infer<typeof autopilotActionSchema>
export type TimerChoreEntry = z.infer<typeof timerChoreEntrySchema>
export type TimerChore = z.infer<typeof timerChoreSchema>
export type TimerRun = z.infer<typeof timerRunSchema>
export type TimerMode = z.infer<typeof timerModeSchema>
export interface TimerStill extends TimerMode {
  workspaceId: string
  running: boolean
  error?: string
}
export const timerCommandSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('save'),
      workspaceId: id,
      id: id.optional(),
      revision: z.number().int().positive().optional(),
      task: timerChoreEntrySchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('enable'),
      workspaceId: id,
      id,
      enabled: z.boolean(),
      revision: z.number().int().positive(),
    })
    .strict(),
  z
    .object({
      type: z.literal('remove'),
      workspaceId: id,
      id,
      revision: z.number().int().positive(),
    })
    .strict(),
  z.object({ type: z.literal('cancel'), workspaceId: id, id }).strict(),
])
export type TimerCommand = z.infer<typeof timerCommandSchema>
export interface TimerRelay {
  schedulerSnapshot(workspaceId: string): Promise<TimerStill>
  schedulerExecute(command: TimerCommand): Promise<TimerStill>
}
