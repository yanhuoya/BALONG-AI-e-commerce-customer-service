import { z } from 'zod'

const outletPreferenceActions = [
  'basic-settings',
  'reception-settings',
  'transfer-settings',
  'welcome-settings',
] as const
export type OutletPreferenceAction = (typeof outletPreferenceActions)[number]

export const configurationWorkbenchSchema = z.discriminatedUnion('action', [
  z
    .object({ action: z.enum(['home', 'add-shop']), workspaceId: z.string().min(1).max(128) })
    .strict(),
  z
    .object({
      action: z.enum(['connect', 'resume-onboarding', ...outletPreferenceActions]),
      workspaceId: z.string().min(1).max(128),
      storeId: z.string().min(1).max(64),
    })
    .strict(),
])

export type ConfigurationWorkbenchAsk = z.infer<typeof configurationWorkbenchSchema>
