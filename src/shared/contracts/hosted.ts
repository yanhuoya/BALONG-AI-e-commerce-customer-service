import { z } from 'zod'

export const modelOriginSchema = z
  .object({
    mode: z.enum(['local', 'managed']),
    apiOrigin: z.string().max(2048),
    portalOrigin: z.string().max(2048),
  })
  .strict()
export type ModelOrigin = z.infer<typeof modelOriginSchema>
export const fallbackDefaultModelOrigin: ModelOrigin = {
  mode: 'local',
  apiOrigin: 'https://api-kefu.4444520.xyz',
  portalOrigin: 'https://account-kefu.4444520.xyz',
}
// Server marker for an aggregate containing usable permanent credits.
export const permanentAccountExpiry = 253402300799

export const hostedSessionSchema = z.object({
  status: z.enum(['signed_out', 'authorizing', 'signed_in', 'offline', 'expired', 'disabled']),
  account: z
    .object({
      userId: z.union([z.number().int().positive(), z.string().min(1).max(512)]),
      displayName: z.string().max(512),
      capabilities: z
        .object({
          vision: z.boolean(),
          model: z.string().max(128),
          maxImages: z.number(),
          productTools: z.boolean().optional(),
          productStock: z.boolean().optional(),
        })
        .optional(),
      trial: z.object({
        limit: z.number().int().nonnegative(),
        used: z.number().int().nonnegative(),
        reserved: z.number().int().nonnegative(),
        remaining: z.number().int().nonnegative(),
        expiresAt: z.number().int().nonnegative(),
      }),
    })
    .nullable(),
  expiresAt: z.number().nullable(),
  login: z.object({ userCode: z.string().max(64), expiresAt: z.number() }).nullable(),
  message: z.string().nullable(),
})
export type HostedSessionMode = z.infer<typeof hostedSessionSchema>
export const emptyHostedSession = (): HostedSessionMode => ({
  status: 'signed_out',
  account: null,
  expiresAt: null,
  login: null,
  message: null,
})
export const hostedModeSchema = z.object({
  active: modelOriginSchema,
  configured: modelOriginSchema,
  restartRequired: z.boolean(),
  session: hostedSessionSchema,
})
export type HostedMode = z.infer<typeof hostedModeSchema>
export const emptyHostedMode = (): HostedMode => ({
  active: { ...fallbackDefaultModelOrigin },
  configured: { ...fallbackDefaultModelOrigin },
  restartRequired: false,
  session: emptyHostedSession(),
})
