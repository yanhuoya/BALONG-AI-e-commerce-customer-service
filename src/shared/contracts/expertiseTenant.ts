import { z } from 'zod'
import { expertiseAssemblyEntrySchema } from './expertiseAssembly'
import { merchandiseBundleAskSchema } from './merchandiseExpertise'
import { expertiseMerchandiseRecordPersistSchema } from './expertiseMerchandiseRecord'
import type { AnswerPhotoCondition } from './assess'
import {
  expertiseCommandSchema,
  expertiseSketchSchema,
  expertiseAskQuerySchema,
  expertiseResolveSchema,
  expertiseSheetSchema,
  type CanonicalMerchandise,
  type ExpertiseRecord,
  type ExpertiseErrand,
  type ExpertiseMiss,
  type ExpertiseSheet,
  type ExpertiseMerchandiseCard,
  type ExpertiseResolution,
  type ExpertisePreference,
  type ExpertiseOrigin,
  type MerchandiseTie,
  type ExpertiseCommand,
  type ExpertiseAskQuery,
} from './expertise'

export interface MerchandiseAnswerAskPreview {
  id: number
  at: number
  source: 'local' | 'managed'
  endpoint?: string
  buyerName: string
  model: string
  body: string
  truncated: boolean
  photos?: AnswerPhotoCondition[]
  notSubmitted?: boolean
}

export interface LibraryArtifact {
  id: string
  name: string
  mimeType: string
  size: number
  uses: string[]
}
export interface ExpertiseSummary {
  revision: number
  products: number
  entries: number
  generalEntries: number
  pending: number
  jobs: number
  misses: number
  readOnly: boolean
  migration: { status: string; error: string }
}
export interface ExpertiseParticular {
  canonical: CanonicalMerchandise | null
  bindings: MerchandiseTie[]
  entries: ExpertiseRecord[]
  sources: ExpertiseOrigin[]
}
export interface ExpertiseAskQueryOutcome {
  summary: ExpertiseSummary
  canonicals: ExpertiseSheet<CanonicalMerchandise>
  products: ExpertiseSheet<ExpertiseMerchandiseCard>
  detail: ExpertiseParticular
  entries: ExpertiseSheet<ExpertiseRecord>
  resolve: ExpertiseResolution
  jobs: ExpertiseSheet<ExpertiseErrand>
  misses: ExpertiseSheet<ExpertiseMiss>
  'miss-answer-target': MerchandiseTie | null
  settings: ExpertisePreference
}
export const expertiseDumpStyleTextSchema = z.enum([
  'csv',
  'json',
  'image-training-jsonl',
  'source-current-json',
  'source-materials-json',
])
export type ExpertiseDumpStyleText = z.infer<typeof expertiseDumpStyleTextSchema>
export const expertiseReassociateSchema = z
  .object({
    rootBindingId: z.string().min(1).max(200),
    canonicalId: z.string().min(1).max(200),
    expectedCanonicalRevision: z.number().int().positive(),
    bindings: z
      .array(
        z
          .object({ id: z.string().min(1).max(200), expectedRevision: z.number().int().positive() })
          .strict(),
      )
      .min(1)
      .max(1001),
  })
  .strict()
export type ExpertiseReassociateEntry = z.input<typeof expertiseReassociateSchema>
const headingPairSchema = expertiseReassociateSchema.extend({
  targetBindingId: z.string().min(1).max(200),
  targetBindingRevision: z.number().int().positive(),
})
export type HeadingPairEntry = z.input<typeof headingPairSchema>
export const expertiseWipeReachSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('store'), storeId: z.string().min(1).max(200) }).strict(),
  z.object({ kind: z.literal('account') }).strict(),
])
export type ExpertiseWipeReach = z.infer<typeof expertiseWipeReachSchema>
export interface ExpertiseWipePreview {
  token: string
  scope: ExpertiseWipeReach
  label: string
  confirmation: string
  products: number
  entries: number
  jobs: number
  misses: number
  message: string
}
export const expertiseQuestionSuggestionsSchema = expertiseSketchSchema
  .pick({ id: true, scope: true, question: true, answer: true, keywords: true })
  .extend({ storeId: z.string().trim().min(1).max(200) })

const expertiseAnswerSuggestionSchema = expertiseQuestionSuggestionsSchema
  .omit({ keywords: true })
  .extend({ answer: z.string().trim().max(30000) })

export const expertiseAskSchema = z
  .discriminatedUnion('operation', [
    z
      .object({
        workspaceId: z.string().min(1),
        operation: z.literal('product-package'),
        input: merchandiseBundleAskSchema,
      })
      .strict(),
    z
      .object({
        workspaceId: z.string().min(1),
        operation: z.literal('clear-preview'),
        scope: expertiseWipeReachSchema,
      })
      .strict(),
    z
      .object({
        workspaceId: z.string().min(1),
        operation: z.literal('clear'),
        token: z.string().min(1).max(200),
        confirmation: z.string().max(30),
      })
      .strict(),
    z
      .object({
        workspaceId: z.string().min(1),
        operation: z.literal('recommendations'),
        bindingId: z.string().min(1).max(200),
      })
      .strict(),
    z
      .object({
        workspaceId: z.string().min(1),
        operation: z.literal('delete-family'),
        canonicalId: z.string().min(1).max(200),
        expectedRevision: z.number().int().positive(),
        bindings: expertiseReassociateSchema.shape.bindings,
      })
      .strict(),
    z
      .object({
        workspaceId: z.string().min(1),
        operation: z.literal('restore-preview'),
        storeId: z.string().min(1).max(200).optional(),
      })
      .strict(),
    z
      .object({
        workspaceId: z.string().min(1),
        operation: z.literal('restore'),
        token: z.string().min(1).max(200),
      })
      .strict(),
    z
      .object({
        workspaceId: z.string().min(1),
        operation: z.literal('associate-title-pairs'),
        storeId: z.string().min(1),
        targetStoreId: z.string().min(1),
        pairs: z.array(headingPairSchema).min(1),
      })
      .strict(),
    z
      .object({
        workspaceId: z.string().min(1),
        operation: z.literal('reassociate-product'),
        input: expertiseReassociateSchema,
      })
      .strict(),
    z
      .object({
        workspaceId: z.string().min(1),
        operation: z.literal('general-entries'),
        page: expertiseSheetSchema,
        kind: z.enum(['setup', 'custom', 'all-stores', 'library']).optional(),
      })
      .strict(),
    z
      .object({
        workspaceId: z.string().min(1),
        operation: z.literal('pipeline'),
        input: expertiseAssemblyEntrySchema,
      })
      .strict(),
    z
      .object({
        workspaceId: z.string().min(1),
        operation: z.literal('query'),
        query: expertiseAskQuerySchema,
      })
      .strict(),
    z
      .object({
        workspaceId: z.string().min(1),
        operation: z.literal('command'),
        command: expertiseCommandSchema,
      })
      .strict(),
    z
      .object({
        workspaceId: z.string().min(1),
        operation: z.literal('trial'),
        input: expertiseResolveSchema,
      })
      .strict(),
    z
      .object({
        workspaceId: z.string().min(1),
        operation: z.literal('question-suggestions'),
        input: expertiseQuestionSuggestionsSchema,
      })
      .strict(),
    z
      .object({
        workspaceId: z.string().min(1),
        operation: z.literal('answer-suggestion'),
        input: expertiseAnswerSuggestionSchema,
      })
      .strict(),
    z.object({ workspaceId: z.string().min(1), operation: z.literal('library-list') }).strict(),
    z.object({ workspaceId: z.string().min(1), operation: z.literal('library-import') }).strict(),
    z.object({ workspaceId: z.string().min(1), operation: z.literal('library-folder') }).strict(),
    z
      .object({
        workspaceId: z.string().min(1),
        operation: z.literal('library-export'),
        assetId: z.string().min(1).max(200),
      })
      .strict(),
    z
      .object({
        workspaceId: z.string().min(1),
        operation: z.literal('asset'),
        assetId: z.string().min(1).max(200),
      })
      .strict(),
    z
      .object({
        workspaceId: z.string().min(1),
        operation: z.literal('backup'),
        bindingId: z.string().min(1).max(200).optional(),
        canonicalId: z.string().min(1).max(200).optional(),
        storeId: z.string().min(1).max(200).optional(),
      })
      .strict(),
    z
      .object({
        workspaceId: z.string().min(1),
        operation: z.literal('product-profile'),
        storeId: z.string().trim().min(1).max(200),
        bindingId: z.string().trim().min(1).max(200),
      })
      .strict(),
    z
      .object({
        workspaceId: z.string().min(1),
        operation: z.literal('product-profile-save'),
        input: expertiseMerchandiseRecordPersistSchema,
      })
      .strict(),
  ])
  .refine(
    (request) => request.operation !== 'backup' || !(request.canonicalId && request.storeId),
    '不能同时选择店铺和共享商品',
  )
export interface ExpertiseReinstatePreview {
  token: string
  targetStoreId?: string
  scope: string
  stores: string[]
  bindings: string[]
  originalFiles: string[]
  message: string
}
export const expertiseKeeperLeafSchema = z
  .enum(['products', 'general', 'custom', 'training'])
  .transform((tab) => (tab === 'custom' ? 'general' : tab))
export type ExpertiseKeeperLeaf = z.infer<typeof expertiseKeeperLeafSchema>
/** The owner may request a tab and product preset; the renderer still resolves both against the shop. */
export const expertiseUnlockSchema = z
  .object({
    workspaceId: z.string().min(1),
    storeId: z.string().max(200).default(''),
    tab: expertiseKeeperLeafSchema.default('products'),
    productId: z.string().max(200).default(''),
  })
  .strict()
export interface ExpertisePaneFrame {
  workspaceId: string
  storeId: string
  tab: ExpertiseKeeperLeaf
  productId: string
  revision: number
}
export interface ExpertiseTrial {
  answer: string
  resolution: ExpertiseResolution
}
export interface ExpertiseRelay {
  /** 主进程仅向主工作台发送固定内容区导航，不接受任意页面地址。 */
  onNavigate?(
    ear: (input: { workspaceId: string; target: 'library' | 'training' | 'home' }) => void,
  ): () => void
  request(input: z.input<typeof expertiseAskSchema>): Promise<unknown>
  open(input: z.input<typeof expertiseUnlockSchema>): Promise<void>
  hide(workspaceId: string): Promise<void>
  onCloseRequest(ear: () => void): () => void
  context(): Promise<ExpertisePaneFrame>
  onContext(ear: (context: ExpertisePaneFrame) => void): () => void
}
export type { ExpertiseCommand, ExpertiseAskQuery }
