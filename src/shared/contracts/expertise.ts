import { z } from 'zod'
import { expertiseVisualProofSchema, type KnowledgeVisualEvidence } from './expertiseProof'

const id = z.string().trim().min(1).max(200)
const revision = z.number().int().positive()
export const expertiseReachSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('canonical'), canonicalId: id }).strict(),
  z.object({ kind: z.literal('binding'), bindingId: id }).strict(),
  z.object({ kind: z.literal('template'), storeIds: z.array(id).max(1000) }).strict(),
  z.object({ kind: z.literal('store'), storeId: id }).strict(),
])
export type ExpertiseReach = z.infer<typeof expertiseReachSchema>
export const originRefSchema = z.object({ sourceId: id, revision }).strict()
export type ExpertiseOriginRef = z.infer<typeof originRefSchema>
export const expertiseFieldSchema = z.enum(['fact', 'price', 'stock', 'activity'])
export type ExpertiseField = z.infer<typeof expertiseFieldSchema>
/** Miss disposition is a processing state only; it never creates or publishes an answer. */
export const expertiseMissConditionSchema = z.enum(['open', 'resolved', 'ignored'])
export type ExpertiseMissCondition = z.infer<typeof expertiseMissConditionSchema>
export const ceilingExpertiseQuestionVariants = 100
export const maxKnowledgeQuestionVariantLength = 200
export const expertiseSketchSchema = z
  .object({
    id: id.optional(),
    expectedRevision: revision.optional(),
    scope: expertiseReachSchema,
    question: z.string().trim().min(1).max(4000),
    answer: z.string().trim().min(1).max(30000),
    keywords: z
      .array(z.string().trim().min(1).max(maxKnowledgeQuestionVariantLength))
      .max(ceilingExpertiseQuestionVariants)
      .default([]),
    category: z.string().trim().max(200).optional(),
    matchEnabled: z.boolean().optional(),
    answerImageIds: z.array(id).max(20).optional(),
    field: expertiseFieldSchema.default('fact'),
    conflictKey: z.string().trim().max(300).optional(),
    origin: z.enum(['manual', 'model', 'import', 'migration', 'setup']).default('manual'),
    sourceRefs: z.array(originRefSchema).max(1000).default([]),
    modelEvidence: expertiseVisualProofSchema.optional(),
    expiresAt: z.number().int().nonnegative().nullable().optional(),
  })
  .strict()
export type KnowledgeDraftInput = z.input<typeof expertiseSketchSchema>
export interface ExpertiseRevision {
  id: string
  revision: number
  scope: ExpertiseReach
  question: string
  answer: string
  keywords: string[]
  category?: string
  matchEnabled?: boolean
  answerImageIds?: string[]
  field: ExpertiseField
  conflictKey: string
  origin: 'manual' | 'model' | 'import' | 'migration' | 'setup'
  sourceRefs: ExpertiseOriginRef[]
  modelEvidence?: KnowledgeVisualEvidence
  expiresAt: number | null
  updatedAt: number
}
export interface ExpertiseRecord {
  /** Current-store product associations supplied by the review list only. */
  reviewProducts?: (Pick<MerchandiseTie, 'id' | 'title' | 'productId' | 'skuId'> & {
    thumbnailAssetId?: string
  })[]
  id: string
  revision: number
  status: 'draft' | 'approved' | 'withdrawn' | 'stale'
  draft: ExpertiseRevision
  approved: ExpertiseRevision | null
}
export function isShopPolicyEntry(entry: ExpertiseRecord) {
  return entry.draft.origin === 'setup' || entry.approved?.origin === 'setup'
}
export function generalMoldRevision(entry: ExpertiseRecord, storeId: string) {
  if (entry.status === 'withdrawn') return undefined
  return [entry.draft, entry.approved].find(
    (version) => version?.scope.kind === 'template' && version.scope.storeIds.includes(storeId),
  )
}
export interface CanonicalMerchandise {
  /** List projection, resolved from a current platform image. */
  thumbnailAssetId?: string
  id: string
  title: string
  code: string
  revision: number
  updatedAt: number
}
export const canonicalMerchandiseEntrySchema = z
  .object({
    id: id.optional(),
    expectedRevision: revision.optional(),
    title: z.string().trim().min(1).max(1000),
    code: z.string().max(200).default(''),
  })
  .strict()
export type CanonicalMerchandiseEntry = z.input<typeof canonicalMerchandiseEntrySchema>
export const merchandiseTieEntrySchema = z
  .object({
    id: id.optional(),
    expectedRevision: revision.optional(),
    canonicalId: id,
    storeId: id,
    productId: id,
    skuId: z.string().max(200).default(''),
    title: z.string().max(1000).default(''),
  })
  .strict()
export type MerchandiseTieEntry = z.input<typeof merchandiseTieEntrySchema>
export interface MerchandiseTie {
  id: string
  canonicalId: string
  storeId: string
  productId: string
  skuId: string
  title: string
  revision: number
  active: boolean
  updatedAt: number
}
export const originLocatorSchema = z
  .object({
    imageAssetId: id.optional(),
    image: z.number().int().positive().optional(),
    column: z.number().int().positive().optional(),
    tile: z.number().int().positive().optional(),
    page: z.number().int().positive().optional(),
    sheet: z.string().max(200).optional(),
    row: z.number().int().positive().optional(),
    line: z.number().int().positive().optional(),
    messageId: z.string().max(200).optional(),
    assetId: id.optional(),
    url: z.string().url().max(4000).optional(),
  })
  .strict()
export type ExpertiseOriginLocator = z.infer<typeof originLocatorSchema>
export const expertiseOriginEntrySchema = z
  .object({
    id: id.optional(),
    expectedRevision: revision.optional(),
    kind: z.enum(['platform', 'document', 'image', 'chat', 'manual', 'legacy-audit']),
    storeId: id,
    bindingId: id.optional(),
    label: z.string().max(1000),
    removed: z.boolean().optional(),
    text: z.string().max(5_000_000),
    locator: originLocatorSchema.default({}),
    assetIds: z.array(id).default([]),
  })
  .strict()
export type ExpertiseOriginEntry = z.input<typeof expertiseOriginEntrySchema>
export interface ExpertiseOrigin
  extends Omit<z.output<typeof expertiseOriginEntrySchema>, 'id' | 'expectedRevision'> {
  id: string
  revision: number
  hash: string
  updatedAt: number
}
export interface ExpertiseArtifact {
  id: string
  sha256: string
  mimeType: string
  name: string
  size: number
}
export interface ExpertisePublishEntry {
  entryId: string
  expectedDraftRevision: number
  expectedSourceRevisions: Record<string, number>
}
export const expertisePublishSchema = z
  .object({
    entryId: id,
    expectedDraftRevision: revision,
    expectedSourceRevisions: z.record(id, revision),
  })
  .strict()
export const expertiseResolveSchema = z
  .object({
    storeId: id,
    productId: z.string().max(200).default(''),
    skuId: z.string().max(200).default(''),
    query: z.string().max(10000),
    limit: z.number().int().min(1).max(50).default(10),
    maxCharacters: z.number().int().min(100).max(60000).default(12000),
  })
  .strict()
export type ExpertiseResolveEntry = z.input<typeof expertiseResolveSchema>
export interface ExpertiseQuotation {
  entryId: string
  entryRevision: number
  question: string
  answer: string
  field: ExpertiseField
  scope: ExpertiseReach
  bindingId: string | null
  bindingRevision: number | null
  sourceRefs: ExpertiseOriginRef[]
  expiresAt: number | null
  context: { storeId: string; productId: string; skuId: string }
  scopeVersion: string
}
export interface ExpertiseResolution {
  citations: ExpertiseQuotation[]
  characters: number
  omitted: number
  productStatus: 'matched' | 'unknown' | 'ambiguous' | 'unspecified'
  expiredFields: ExpertiseField[]
}
export const expertiseSheetSchema = z
  .object({
    storeId: id.optional(),
    search: z.string().max(1000).optional(),
    offset: z.number().int().min(0).default(0),
    limit: z.number().int().min(1).max(100).default(50),
  })
  .strict()
export type ExpertiseSheetEntry = z.input<typeof expertiseSheetSchema>
export const expertiseMerchandiseSheetSchema = expertiseSheetSchema.extend({
  storeId: id,
  productId: id.optional(),
})
export type ExpertiseMerchandiseSheetEntry = z.input<typeof expertiseMerchandiseSheetSchema>
/** Optional status keeps old callers (and runtime history lookup) seeing every miss. */
export const expertiseMissSheetSchema = expertiseSheetSchema.extend({
  status: expertiseMissConditionSchema.optional(),
})
export type ExpertiseMissSheetEntry = z.input<typeof expertiseMissSheetSchema>
export interface ExpertiseSheet<T> {
  total: number
  items: T[]
  revision: number
}
export interface ExpertiseMerchandiseCard {
  sharedAcrossStores?: boolean
  /** Store-local title from the dedicated manual source; binding/canonical stay unchanged. */
  displayTitle?: string
  /** List-only bounded projection; full copy stays in the dedicated editor read. */
  summary?: string
  /** Number of Unicode code points in the full store-local copy, including whitespace. */
  copyLength?: number
  /** Up to six distinct previewable images, with manual and platform sources first. */
  imageAssetIds?: string[]
  productSummary?: {
    skuCount: number
    price?: string
    priceMax?: string
    priceExpired?: boolean
    specifications: string[]
    capturedAt: number | null
    expiresAt: number | null
    expired: boolean
    code: string
  }
  canonical: CanonicalMerchandise
  binding: MerchandiseTie
  sources: number
  approved: number
  drafts: number
  sourceSummary: {
    count: number
    kinds: ExpertiseOrigin['kind'][]
    thumbnailAssetId: string | null
    /** Lightweight status projection for each platform image; bytes stay in the asset service. */
    imageTraining?: Array<{
      sourceId: string
      sourceRevision: number
      assetId: string | null
      imagePath: string | null
      status: '暂未进行AI训练' | '待审核' | '已审核' | '下载失败' | '分组未知'
      description: string
      group: string
      position: number
      skuId?: string
    }>
  }
}
export const expertisePreferenceSchema = z
  .object({
    // 旧设置可以省略新字段；执行器仍以标准策略、单并发及有界修订作为默认值。
    learningDefaults: z
      .object({
        mode: z.enum(['quick', 'standard', 'high']).default('standard'),
        maxRepairs: z.literal(1).default(1),
        maxConcurrency: z.number().int().min(1).max(4).default(1),
        maxImageRechecks: z.number().int().min(0).max(2).default(2),
      })
      .strict()
      .optional(),
    // 容量按用户核对/明确指定值绑定完整模型身份；记录来源，不把用户配置冒充供应商核验。
    verifiedModelWindows: z
      .array(
        z
          .object({
            modelIdentity: z.string().min(1).max(2000),
            contextWindowTokens: z.number().int().min(8192).max(2097152),
            source: z.enum(['user', 'provider']).optional(),
          })
          .strict(),
      )
      .max(100)
      .optional(),
    dynamicTtlMinutes: z.number().int().min(1).max(10080).default(60),
    dailyCheckTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .default('09:00'),
    timezone: z.literal('Asia/Shanghai').default('Asia/Shanghai'),
    dailyCheckEnabled: z.boolean().default(false),
    lastDailyCheckAt: z.number().int().min(0).default(0),
  })
  .strict()
export type ExpertisePreference = z.infer<typeof expertisePreferenceSchema>
export type ExpertiseErrandCondition =
  | 'queued'
  | 'running'
  | 'paused'
  | 'needs-confirmation'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
export interface ExpertiseErrand {
  id: string
  kind: 'collect' | 'learn' | 'daily-check' | 'import'
  storeId: string
  revision: number
  status: ExpertiseErrandCondition
  payload: Record<string, unknown>
  checkpoint: Record<string, unknown>
  progress: { completed: number; total: number | null }
  error: string
  createdAt: number
  updatedAt: number
  /** 主进程按真实检查点与现有结果只读计算，不随任务持久化，也不是完成证书。 */
  productLearningProgress?: import('./merchandiseExpertise').MerchandiseStudyProgress
}
export interface ExpertiseMiss {
  id: string
  storeId: string
  productId: string
  skuId: string
  question: string
  reason?: 'unknown-product' | 'expired-field' | 'no-eligible-knowledge' | 'live-stock-unavailable'
  source?: 'reception'
  context?: { from: string; content: string }[]
  count: number
  conversationIds: string[]
  status: ExpertiseMissCondition
  firstSeenAt: number
  lastSeenAt: number
}
export interface ExpertiseReserveManifest {
  version: 1 | 2
  createdAt: number
  revision: number
  scope?: ({ kind: 'family'; canonicalId: string } | { kind: 'store'; storeId: string }) & {
    storeIds: string[]
    bindingIds: string[]
    dependencyBindingIds: string[]
    originalFiles: string[]
  }
  files: { path: string; sha256: string; size: number }[]
}
export interface ExpertiseRelocationMode {
  status: 'not-needed' | 'complete' | 'failed'
  error: string
  backupDirectory: string | null
  inputHashes: Record<string, string>
  idMap: Record<string, string>
}
export const setupAnswerEditSchema = expertiseSketchSchema
  .pick({
    question: true,
    keywords: true,
    category: true,
    answerImageIds: true,
    matchEnabled: true,
  })
  .extend({ entryId: id, storeId: id, expectedRevision: revision })
  .strict()
export type SetupAnswerEdit = z.input<typeof setupAnswerEditSchema>

/** No paths or reviewer identities are accepted from renderer/model data. */
export const expertiseCommandSchema = z.discriminatedUnion('type', [
  z
    .object({ type: z.literal('save-canonical'), canonical: canonicalMerchandiseEntrySchema })
    .strict(),
  z.object({ type: z.literal('bind-product'), binding: merchandiseTieEntrySchema }).strict(),
  z.object({ type: z.literal('edit-setup-answer'), edit: setupAnswerEditSchema }).strict(),
  z
    .object({
      type: z.literal('save-draft'),
      draft: expertiseSketchSchema,
      missId: id.optional(),
      checkQuestionVariants: z.boolean().optional(),
    })
    .strict(),
  z.object({ type: z.literal('publish'), review: expertisePublishSchema }).strict(),
  z.object({ type: z.literal('withdraw'), entryId: id, expectedRevision: revision }).strict(),
  z.object({ type: z.literal('delete-entry'), entryId: id, expectedRevision: revision }).strict(),
  z.object({ type: z.literal('unlink'), bindingId: id, expectedRevision: revision }).strict(),
  z
    .object({ type: z.literal('save-settings'), settings: expertisePreferenceSchema.partial() })
    .strict(),
  z.object({ type: z.literal('cancel-job'), jobId: id, expectedRevision: revision }).strict(),
  z
    .object({
      type: z.literal('update-miss'),
      missId: id,
      status: expertiseMissConditionSchema,
    })
    .strict(),
])
export type ExpertiseCommand = z.input<typeof expertiseCommandSchema>
export const expertiseAskQuerySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('canonicals'), page: expertiseSheetSchema }).strict(),
  z.object({ type: z.literal('summary'), storeId: id.optional() }).strict(),
  z.object({ type: z.literal('products'), page: expertiseMerchandiseSheetSchema }).strict(),
  z.object({ type: z.literal('detail'), canonicalId: id, storeId: id.optional() }).strict(),
  z
    .object({
      type: z.literal('entries'),
      page: expertiseSheetSchema,
      status: z.enum(['draft', 'approved', 'withdrawn', 'stale']).optional(),
    })
    .strict(),
  z.object({ type: z.literal('resolve'), input: expertiseResolveSchema }).strict(),
  z.object({ type: z.literal('jobs'), page: expertiseSheetSchema }).strict(),
  z.object({ type: z.literal('misses'), page: expertiseMissSheetSchema }).strict(),
  z.object({ type: z.literal('miss-answer-target'), missId: id }).strict(),
  z.object({ type: z.literal('settings') }).strict(),
])
export type ExpertiseAskQuery = z.input<typeof expertiseAskQuerySchema>
