import { z } from 'zod'

export const assistTabs = ['consult', 'handoff', 'ticket', 'aftersale'] as const
export type AssistLeaf = (typeof assistTabs)[number]
export const assistAlertKinds = assistTabs
export const assistUnlockTargetSchema = z
  .object({
    tab: z.enum(assistTabs),
    ticketMode: z.enum(['platform', 'local']).optional(),
  })
  .strict()
export type AssistUnlockTarget = z.infer<typeof assistUnlockTargetSchema>
const assistSoundModeSchema = z.enum(['voice', 'effect'])
export type AssistSoundMode = z.infer<typeof assistSoundModeSchema>
export const assistPreferencesSchema = z
  .object({
    pinned: z.boolean(),
    docked: z.boolean(),
    soundEnabled: z.boolean(),
    handoffSound: assistSoundModeSchema,
    ticketSound: assistSoundModeSchema,
    aftersaleSound: assistSoundModeSchema,
    volume: z.number().min(0).max(1),
    sort: z.enum(['newest', 'oldest']),
    alertKinds: z.array(z.enum(assistAlertKinds)).max(4),
  })
  .strict()
export const assistPreferencesPatchSchema = assistPreferencesSchema.partial().strict()
export type AssistPreferences = z.infer<typeof assistPreferencesSchema>
export type AssistPreferencesPatch = z.infer<typeof assistPreferencesPatchSchema>
export interface AssistPaneMode extends AssistPreferences {
  workspaceId: string
  open: boolean
  isAssistWindow: boolean
}
export const fallbackDefaultAssistPreferences = (): AssistPreferences => ({
  pinned: true,
  docked: true,
  soundEnabled: false,
  handoffSound: 'voice',
  ticketSound: 'effect',
  aftersaleSound: 'effect',
  volume: 1,
  sort: 'newest',
  alertKinds: [...assistAlertKinds],
})
export type AssistPrimaryBlock = 'settings'
export const unlockAssistDialogSchema = z
  .object({
    workspaceId: z.string().uuid(),
    storeId: z.string().min(1).max(64),
    conversationId: z.string().min(1).max(200),
  })
  .strict()
export type UnlockAssistDialogEntry = z.infer<typeof unlockAssistDialogSchema>
