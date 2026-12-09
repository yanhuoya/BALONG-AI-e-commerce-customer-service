import { z } from 'zod'
import { merchandiseSchema } from './backend'
import { platformMerchandiseParticularSchema } from './platformMerchandise'

export const merchandiseListingRowSchema = merchandiseSchema.extend({
  merchantCode: z.string().max(200).default(''),
  platformDetail: platformMerchandiseParticularSchema.nullable().default(null),
})
export type MerchandiseListingRow = z.infer<typeof merchandiseListingRowSchema>
export const merchandiseListingAskQuerySchema = z
  .object({
    offset: z.number().int().min(0).max(10000).default(0),
    limit: z.number().int().min(1).max(200).default(20),
    query: z.string().trim().max(200).default(''),
    merchantCode: z.string().trim().max(200).default(''),
  })
  .strict()
export type MerchandiseListingAskQuery = z.input<typeof merchandiseListingAskQuerySchema>
export const merchandiseListingSheetSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    codesRevision: z.number().int().nonnegative(),
    total: z.number().int().nonnegative().max(10000),
    items: z.array(merchandiseListingRowSchema).max(200),
  })
  .strict()
export type MerchandiseListingSheet = z.infer<typeof merchandiseListingSheetSchema>
export const setMerchandiseCodesSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    rows: z
      .array(
        z
          .object({
            id: z.string().min(1).max(128),
            version: z.number().int().positive(),
            merchantCode: z.string().trim().max(100),
          })
          .strict(),
      )
      .min(1)
      .max(200),
    confirmed: z.literal(true),
  })
  .strict()
  .refine(
    (value) => new Set(value.rows.map((row) => row.id)).size === value.rows.length,
    '商品重复',
  )
export type SetMerchandiseCodesEntry = z.infer<typeof setMerchandiseCodesSchema>
export const setMerchandiseCodesOutcomeSchema = z
  .object({ revision: z.number().int().nonnegative() })
  .strict()
