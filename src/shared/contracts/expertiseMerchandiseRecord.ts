import { z } from 'zod'
import type {
  CanonicalMerchandise,
  ExpertiseRecord,
  ExpertiseOrigin,
  MerchandiseTie,
} from './expertise'

/** A dedicated, structured manual source. Existing generic sources keep their old interpretation. */
export const expertiseMerchandiseRecordOriginTag = '商品手工资料'
export const expertiseMerchandiseRecordCeilingPicture = 8
export const expertiseMerchandiseRecordGalleryCap = 16
const assetId = z.string().trim().min(1).max(200)

export const expertiseMerchandiseRecordStoredSchema = z
  .object({
    version: z.literal(1),
    /** Optional for sources written before the store-local title moved out of the binding. */
    title: z.string().trim().min(1).max(500).optional(),
    price: z.string().max(60),
    specifications: z.string().max(4000).optional(),
    notes: z.string().max(4000),
    copy: z.string().max(20000),
    imageAssetIds: z.array(assetId).max(expertiseMerchandiseRecordCeilingPicture),
  })
  .strict()
export type ExpertiseMerchandiseRecordStored = z.infer<
  typeof expertiseMerchandiseRecordStoredSchema
>

export const expertiseMerchandiseRecordPersistSchema = z
  .object({
    storeId: z.string().trim().min(1).max(200),
    bindingId: z.string().trim().min(1).max(200),
    expectedBindingRevision: z.number().int().positive(),
    expectedManualSourceId: z.string().trim().min(1).max(200).nullable(),
    expectedManualSourceRevision: z.number().int().positive().nullable(),
    title: z.string().trim().min(1, '请填写商品标题').max(500),
    manualPrice: z.string().max(60),
    specifications: z.string().max(4000).optional(),
    notes: z.string().max(4000),
    copy: z.string().max(20000),
    imageTokens: z.array(z.never()).max(0).default([]),
  })
  .strict()
export type ExpertiseMerchandiseRecordPersistEntry = z.input<
  typeof expertiseMerchandiseRecordPersistSchema
>
export type ExpertiseMerchandiseRecordPersist = z.output<
  typeof expertiseMerchandiseRecordPersistSchema
>

export interface ExpertiseMerchandiseRecordPicture {
  assetId: string
  name: string
  locations: import('./expertiseAssembly').MerchandiseReferencePictureLocation[]
  mimeType: string
  size: number
}
export type ExpertiseMerchandiseRecordBoard = 'qa' | 'sources' | 'trial'
export interface ExpertiseMerchandiseRecord {
  canonical: CanonicalMerchandise
  binding: MerchandiseTie
  title: string
  productId: string
  storeId: string
  copy: string
  collectedFacts?: { label: string; value: string }[]
  copySource: 'manual' | 'platform' | 'empty'
  specifications?: string
  manualPrice: string
  notes: string
  manualSourceId: string | null
  manualSourceRevision: number | null
  images: ExpertiseMerchandiseRecordPicture[]
  knowledgePoints: Array<{
    id: string
    question: string
    answer: string
    status: ExpertiseRecord['status']
  }>
  knowledge: { approved: number; drafts: number }
  platformPrice: {
    rows?: { skuId: string; label: string; price: string }[]
    prices: string[]
    capturedAt: number | null
    expiresAt: number | null
    expired: boolean
  }
  sources: { count: number; kinds: ExpertiseOrigin['kind'][] }
}
export interface ExpertiseMerchandiseRecordSheetForm {
  title: string
  specifications?: string
  manualPrice: string
  notes: string
  copy: string
}

/** Shared read/write boundary for list projections, learning filters and the dedicated editor. */
export function isExpertiseMerchandiseRecordOrigin(
  source: Pick<ExpertiseOrigin, 'kind' | 'label'>,
): boolean {
  return source.kind === 'manual' && source.label === expertiseMerchandiseRecordOriginTag
}
