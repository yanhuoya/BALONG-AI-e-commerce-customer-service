import { z } from 'zod'
import { merchandiseHumanAssessPhaseSchema } from './merchandiseHumanAssess'

const id = z.string().trim().min(1).max(200)
const hash = z.string().min(1).max(256)
const ids = z.array(id).max(5000)
const text = z.string().trim().min(1).max(100000)

/** 来源版本用于审计；字段指纹及当前适用关系用于精确判断事实是否仍有效。 */
export const merchandiseExpertiseProofSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('package'),
      bindingId: id,
      versionId: id,
      factId: id,
      fingerprint: hash,
    })
    .strict(),
  z
    .object({
      kind: z.literal('source'),
      sourceId: id,
      revision: z.number().int().positive(),
      path: z
        .array(z.union([z.string().max(500), z.number().int().nonnegative()]))
        .max(30)
        .default([]),
      quote: z.string().min(1).max(100000).optional(),
      fingerprint: hash,
    })
    .strict(),
  z
    .object({
      kind: z.literal('image'),
      sourceId: id,
      revision: z.number().int().positive(),
      resultId: id,
      imageSha256: hash,
      bindingId: id,
    })
    .strict(),
  z
    .object({
      kind: z.literal('manual'),
      entryId: id,
      revision: z.number().int().positive(),
      fingerprint: hash,
    })
    .strict(),
])
export type MerchandiseExpertiseProof = z.infer<typeof merchandiseExpertiseProofSchema>

export const merchandiseEntryFactSchema = z
  .object({
    id,
    text,
    kind: z.enum(['image', 'static', 'sku', 'manual', 'service']),
    skuIds: ids.default([]),
    evidence: z.array(merchandiseExpertiseProofSchema).min(1).max(100),
    anchors: z.array(z.string().min(1).max(1000)).max(1000).default([]),
    protected: z.boolean().default(false),
    conditions: z.array(z.string().min(1).max(10000)).max(1000).optional(),
    exceptions: z.array(z.string().min(1).max(10000)).max(1000).optional(),
    steps: z.array(z.string().min(1).max(10000)).max(1000).optional(),
  })
  .strict()
export type MerchandiseEntryFact = z.infer<typeof merchandiseEntryFactSchema>

export const merchandiseExpertiseFactSchema = z
  .object({
    id,
    text,
    skuIds: ids.default([]),
    inputFactIds: ids.min(1),
    conditions: z.array(z.string().min(1).max(10000)).max(1000).default([]),
    exceptions: z.array(z.string().min(1).max(10000)).max(1000).default([]),
    steps: z.array(z.string().min(1).max(10000)).max(1000).default([]),
    risk: z.enum(['normal', 'high']).default('normal'),
    protected: z.boolean().default(false),
  })
  .strict()
export type MerchandiseExpertiseFact = z.infer<typeof merchandiseExpertiseFactSchema>
export const merchandiseExpertiseConflictSchema = z
  .object({
    id,
    scope: z.enum(['facts', 'section', 'package']),
    factIds: ids.default([]),
    sectionIds: ids.default([]),
    skuIds: ids.default([]),
    reason: text,
  })
  .strict()
export type MerchandiseExpertiseConflict = z.infer<typeof merchandiseExpertiseConflictSchema>
export const merchandiseExpertiseSpanSchema = z
  .object({
    inputFactId: id,
    disposition: z.enum(['used', 'duplicate', 'marketing', 'unclear', 'out-of-scope']),
    factIds: ids.default([]),
    reason: z.string().max(5000).default(''),
  })
  .strict()
export type MerchandiseExpertiseSpan = z.infer<typeof merchandiseExpertiseSpanSchema>

/** JSON 是唯一内容真源；章节允许商品自行组织，不绑定固定行业分类。 */
export const merchandiseExpertiseBundleSchema = z
  .object({
    schemaVersion: z.literal(1),
    title: z.string().min(1).max(1000),
    coveredSkuIds: ids.default([]),
    inputs: z.array(merchandiseEntryFactSchema).max(20000),
    sections: z
      .array(
        z
          .object({
            id,
            title: z.string().min(1).max(1000),
            facts: z.array(merchandiseExpertiseFactSchema).max(10000),
          })
          .strict(),
      )
      .max(200),
    conflicts: z.array(merchandiseExpertiseConflictSchema).max(1000).default([]),
    unknowns: z.array(z.string().min(1).max(10000)).max(1000).default([]),
    coverage: z.array(merchandiseExpertiseSpanSchema).max(20000).default([]),
  })
  .strict()
export type MerchandiseExpertiseBundle = z.infer<typeof merchandiseExpertiseBundleSchema>

export const merchandiseStudyStrategySchema = z.enum(['quick', 'standard', 'high'])
export type MerchandiseStudyStrategy = z.infer<typeof merchandiseStudyStrategySchema>
export const merchandiseExpertiseConfirmationSchema = z
  .object({
    status: z.enum(['pending', 'passed', 'failed']),
    strategy: merchandiseStudyStrategySchema,
    errors: z.array(z.string().max(10000)).max(1000).default([]),
    checkedInputFingerprint: hash.optional(),
    checkedContentHash: hash.optional(),
    // 逐批检查加全局检查可能超过10；次数不是策略预算，不得在整包保存时误拒绝正常多批任务。
    independentChecks: z.number().int().min(0).default(0),
    repairs: z.number().int().min(0).max(1).default(0),
    imageRevisits: z.number().int().min(0).max(2).default(0),
  })
  .strict()
export type MerchandiseExpertiseConfirmation = z.infer<
  typeof merchandiseExpertiseConfirmationSchema
>

/** 像素缓存不含店铺/SKU适用权限，商品层必须另行验证当前来源及绑定。 */
export const merchandisePictureAnglesFrameFingerprint = 'pixel-views-0-90-270-v3'
export const merchandisePictureScreenModeSchema = z.enum(['single', 'angles-0-90-270'])
export type MerchandisePictureScreenMode = z.infer<typeof merchandisePictureScreenModeSchema>
export const pictureStudyOutcomeSchema = z
  .object({
    schemaVersion: z.literal(1),
    id,
    cacheKey: hash,
    contentHash: hash,
    assetId: id,
    promptVersion: z.string().min(1).max(200),
    preprocessingVersion: z.string().min(1).max(200),
    modelFingerprint: z.string().min(1).max(2000),
    contextFingerprint: z.string().max(256).default(''),
    viewMode: merchandisePictureScreenModeSchema.optional(),
    tileAssetIds: z.array(id).min(1).max(500).optional(),
    tileViewAssetIds: z.array(z.array(id).length(2)).min(1).max(500).optional(),
    status: z.enum(['complete', 'partial', 'legacy']),
    rawResponse: z.string().max(2000000),
    result: z
      .object({
        facts: z
          .array(
            z
              .object({
                text,
                kind: z.enum(['visible', 'marketing', 'inference', 'dynamic']),
                anchors: z.array(z.string().min(1).max(1000)).max(1000).default([]),
              })
              .strict(),
          )
          .max(10000),
        unknowns: z.array(z.string().max(10000)).max(1000).default([]),
      })
      .strict(),
    createdAt: z.number().int().nonnegative(),
    finishReason: z.string().max(200).default(''),
    usage: z
      .object({
        inputTokens: z.number().int().nonnegative().optional(),
        outputTokens: z.number().int().nonnegative().optional(),
        estimated: z.boolean(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((value, context) => {
    // 旧v1/v2缺这些字段仍可读；三视图结果必须带足原tile及两张派生图，便于完整备份审计。
    if (value.viewMode === 'angles-0-90-270') {
      if (value.contextFingerprint !== merchandisePictureAnglesFrameFingerprint)
        context.addIssue({
          code: 'custom',
          path: ['contextFingerprint'],
          message: '三视图像素上下文不一致',
        })
      if (
        !value.tileAssetIds ||
        !value.tileViewAssetIds ||
        value.tileAssetIds.length !== value.tileViewAssetIds.length
      )
        context.addIssue({
          code: 'custom',
          path: ['tileViewAssetIds'],
          message: '三视图缺少完整区域及派生资产',
        })
    } else if (value.tileViewAssetIds)
      context.addIssue({
        code: 'custom',
        path: ['tileViewAssetIds'],
        message: '辅助视图资产缺少三视图模式声明',
      })
  })
export type PictureStudyOutcome = z.infer<typeof pictureStudyOutcomeSchema>

/** 来源位置只在当前商品的只读展示中附加，不能写入独立像素缓存或变成模型审核证据。 */
export interface MerchandisePictureStudyOrigin {
  sourceId: string
  imagePath: string
  label: string
  skuIds: string[]
}
export interface MerchandisePictureStudyScreen extends PictureStudyOutcome {
  displaySources?: MerchandisePictureStudyOrigin[]
}

const studyPhaseMode = z.enum(['pending', 'running', 'complete', 'blocked'])
const studyPictureLocation = z
  .object({
    sourceId: z.string().max(200),
    imagePath: z.string().max(1000),
    skuIds: z.array(z.string().max(200)).max(1000),
  })
  .strict()
/** 公开进度只含可复核计数和来源定位，不包含原始响应、缓存hash、内部逻辑调用键或模型资料。 */
export const merchandiseStudyProgressSchema = z
  .object({
    stage: z.string().max(50),
    status: z.string().max(50),
    images: z
      .object({
        total: z.number().int().nonnegative(),
        completed: z.number().int().nonnegative(),
        sourcePositionsTotal: z.number().int().nonnegative(),
        sourcePositionsCovered: z.number().int().nonnegative(),
        duplicateSourcePositions: z.number().int().nonnegative(),
        regionsTotal: z.number().int().nonnegative(),
        regionsCompleted: z.number().int().nonnegative(),
        current: studyPictureLocation
          .extend({
            imageIndex: z.number().int().positive(),
            regionIndex: z.number().int().positive(),
            regionCount: z.number().int().positive(),
          })
          .strict()
          .nullable(),
        items: z
          .array(
            studyPictureLocation
              .extend({
                imageIndex: z.number().int().positive(),
                status: z.enum([
                  'pending',
                  'processing',
                  'complete',
                  'partial',
                  'failed',
                  'unknown',
                  'stale',
                ]),
                regionsTotal: z.number().int().nonnegative(),
                regionsCompleted: z.number().int().nonnegative(),
                resultId: z.string().max(200).optional(),
                sourceLocations: z.array(studyPictureLocation).max(50000),
              })
              .strict(),
          )
          .max(50000),
      })
      .strict(),
    fusion: z
      .object({
        completed: z.number().int().nonnegative(),
        total: z.number().int().nonnegative(),
        current: z.number().int().positive().nullable(),
        status: studyPhaseMode,
        processed: z.number().int().nonnegative().optional(),
      })
      .strict(),
    validation: z
      .object({
        completed: z.number().int().nonnegative(),
        status: studyPhaseMode,
        // 仅实际保留的已通过批次可计数；旧记录缺少依据或快速模式不推定通过。
        passedBatches: z.number().int().nonnegative().optional(),
      })
      .strict(),
    review: z.object({ status: z.enum(['not-ready', 'pending-review']) }).strict(),
    // 仅主进程核对当前真实版本/来源后附加；不把原版本检查数记成本任务新执行。
    reusedVersion: z
      .object({
        id: z.string().min(1).max(200),
        phase: z.enum(['draft', 'published']),
        strategy: merchandiseStudyStrategySchema,
        independentChecks: z.number().int().nonnegative(),
      })
      .strict()
      .optional(),
    submittedCalls: z.number().int().nonnegative(),
    previousSubmittedCalls: z.number().int().nonnegative().optional(),
    round: z.number().int().nonnegative().optional(),
    totalRetries: z.number().int().nonnegative(),
    // 手动修正按真正提交的本批生成计数，与格式自动重试及总提交数分别展示。
    manualRegenerations: z.number().int().nonnegative().optional(),
    retryTarget: z.enum(['batch', 'image-region', 'check', 'received']).optional(),
    humanReview: z
      .object({
        phase: merchandiseHumanAssessPhaseSchema,
        questionCount: z.number().int().nonnegative(),
        answeredCount: z.number().int().nonnegative(),
      })
      .strict()
      .optional(),
    modelElapsedMs: z.number().nonnegative().nullable(),
    currentOutputTokens: z.number().int().positive().optional(),
  })
  .strict()
export type MerchandiseStudyProgress = z.infer<typeof merchandiseStudyProgressSchema>

export interface MerchandiseBundleMode {
  revision: number
  draftVersionId: string | null
  publishedVersionId: string | null
  authoritative: boolean
  withdrawn: boolean
}
export interface MerchandiseExpertiseRevision {
  id: string
  bindingId: string
  storeId: string
  productId: string
  phase: 'draft' | 'published'
  inputFingerprint: string
  identityFingerprint?: string
  imageScopes?: { skuId: string; hashes: string[] }[]
  contentHash: string
  content: MerchandiseExpertiseBundle
  validation: MerchandiseExpertiseConfirmation
  createdAt: number
  editedFromVersionId?: string
  review: null | {
    id: string
    at: number
    mode: 'manual'
    draftVersionId: string
    contentHash: string
    inputFingerprint: string
    previousPublishedVersionId: string | null
    restoredFromVersionId?: string
    manualEdits?: boolean
    priorValidationVersionId?: string
    protectedChangesFromVersionId?: string
    protectedChangedFactIds?: string[]
  }
}
export interface MerchandiseBundleScreen {
  state: MerchandiseBundleMode
  draft: MerchandiseExpertiseRevision | null
  published: MerchandiseExpertiseRevision | null
  projection?: MerchandiseExpertiseProjection
}
export interface MerchandiseExpertiseHold {
  bindingId: string
  storeId: string
  productId: string
  skuId: string
  publishedVersionId: string
  stateRevision: number
  projectionHash: string
}
export interface MerchandiseExpertiseProjection {
  authoritative: boolean
  status: 'missing' | 'withdrawn' | 'valid' | 'limited' | 'blocked'
  compactText: string
  lease: MerchandiseExpertiseHold | null
  invalidFacts: { factId: string; reason: string }[]
  content: MerchandiseExpertiseBundle | null
}
export const merchandiseBundleSketchEntrySchema = z
  .object({
    bindingId: id,
    expectedRevision: z.number().int().nonnegative(),
    inputFingerprint: hash,
    content: merchandiseExpertiseBundleSchema,
    validation: merchandiseExpertiseConfirmationSchema,
  })
  .strict()
export type MerchandiseBundleSketchEntry = z.infer<typeof merchandiseBundleSketchEntrySchema>

/** 仅通过既有知识库请求桥使用；审核身份、时间和证书不接受渲染层或模型传入。 */
export const merchandiseBundleAskSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('read'), storeId: id, bindingId: id }).strict(),
  z.object({ action: z.literal('images'), storeId: id, bindingId: id }).strict(),
  z
    .object({ action: z.literal('save'), storeId: id, draft: merchandiseBundleSketchEntrySchema })
    .strict(),
  z
    .object({
      action: z.literal('publish'),
      storeId: id,
      bindingId: id,
      draftId: id,
      expectedRevision: z.number().int().nonnegative(),
      manualReviewEdits: z.boolean().default(false),
    })
    .strict(),
  z
    .object({
      action: z.literal('withdraw'),
      storeId: id,
      bindingId: id,
      expectedRevision: z.number().int().nonnegative(),
    })
    .strict(),
])
export type MerchandiseBundleAsk = z.infer<typeof merchandiseBundleAskSchema>
