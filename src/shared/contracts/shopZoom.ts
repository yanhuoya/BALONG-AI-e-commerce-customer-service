import { z } from 'zod'
export const shopZoomSchema = z
  .object({
    workspaceId: z.string().uuid(),
    storeId: z.string().min(1).max(64),
    percent: z.number().int().min(75).max(200),
  })
  .strict()
export type ShopZoomAsk = z.infer<typeof shopZoomSchema>
