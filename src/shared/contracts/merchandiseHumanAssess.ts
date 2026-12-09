import { z } from 'zod'

const id = z.string().trim().min(1).max(200)
const text = z.string().max(10000)
const ids = z.array(id).max(20000)

/** 模型建议独立于人工回答保存；只有用户明确采用并保存后才进入人工来源。 */
export const merchandiseSelfPopulateSuggestionSchema = z
  .object({
    questionId: id,
    decision: z.enum(['answer', 'keep-unknown']),
    text: text.trim(),
    inputFactIds: ids,
  })
  .strict()
  .refine(
    (suggestion) => suggestion.decision !== 'answer' || !!suggestion.text,
    '自动补齐建议不能为空',
  )
export type MerchandiseSelfPopulateSuggestion = z.infer<
  typeof merchandiseSelfPopulateSuggestionSchema
>

/** 无合格建议的条目单列待人工，不能伪造为模型已回答或自动确认未知。 */
export const merchandiseSelfPopulateIssueSchema = z
  .object({
    questionId: id,
    reason: text,
    batchIndex: z.number().int().nonnegative(),
  })
  .strict()
export type MerchandiseSelfPopulateIssue = z.infer<typeof merchandiseSelfPopulateIssueSchema>

/** 人工只提交回答；问题、来源、适用范围和审核身份由主进程根据真实任务确定。 */
export const merchandiseHumanAnswerSchema = z
  .object({ questionId: id, decision: z.enum(['answer', 'keep-unknown']), text: text.trim() })
  .strict()
  .refine((answer) => answer.decision !== 'answer' || !!answer.text, '补充回答不能为空')
export type MerchandiseHumanAnswer = z.infer<typeof merchandiseHumanAnswerSchema>

export const merchandiseHumanQuestionSchema = z
  .object({
    id,
    kind: z.enum(['semantic', 'coverage', 'unknown', 'global']),
    text: z.string().min(1).max(10000),
    // 详细校验意见折叠查看，不能让内部字段和hash冒充商家必须逐条回答的问题。
    details: z.array(text).max(1000).default([]),
    batchIndexes: z.array(z.number().int().nonnegative()).max(20000),
    inputFactIds: ids,
    skuIds: ids,
    sourceRefs: z
      .array(
        z
          .object({
            sourceId: id,
            label: z.string().max(1000),
            imagePath: z.string().max(1000).optional(),
            excerpt: text.optional(),
          })
          .strict(),
      )
      .max(20000),
  })
  .strict()
export type MerchandiseHumanQuestion = z.infer<typeof merchandiseHumanQuestionSchema>

export const merchandiseHumanStoredAnswerSchema = z
  .object({
    questionId: id,
    decision: z.enum(['answer', 'keep-unknown']),
    text,
    sourceId: id,
    savedAt: z.number().int().nonnegative(),
  })
  .strict()
export type MerchandiseHumanStoredAnswer = z.infer<typeof merchandiseHumanStoredAnswerSchema>

export const merchandiseHumanAssessPhaseSchema = z.enum([
  'collecting',
  'awaiting-answers',
  'completing',
  'ready-for-review',
  'blocked',
])

/** 存在原jobs.checkpoint内，随现有备份和恢复生命周期维护，不新增数据库。 */
export const merchandiseHumanAssessModeSchema = z
  .object({
    schemaVersion: z.literal(1),
    revision: z.number().int().nonnegative(),
    sourceFingerprint: z.string().min(1).max(256),
    phase: merchandiseHumanAssessPhaseSchema,
    round: z.number().int().nonnegative().default(0),
    questions: z.array(merchandiseHumanQuestionSchema).max(20000),
    answers: z.array(merchandiseHumanStoredAnswerSchema).max(20000).default([]),
    childJobId: id.optional(),
    completionRequestId: id.optional(),
    autoFillJobId: id.optional(),
    autoFillRequestId: id.optional(),
    suggestions: z.array(merchandiseSelfPopulateSuggestionSchema).max(20000).optional(),
    autoFillIssues: z.array(merchandiseSelfPopulateIssueSchema).max(20000).optional(),
  })
  .strict()
export type MerchandiseHumanAssessMode = z.infer<typeof merchandiseHumanAssessModeSchema>

/** 大正文仅在商品面板按需读取，常驻jobs进度只保留数量及阶段。 */
export const merchandiseHumanAssessScreenSchema = z
  .object({
    jobId: id,
    reviewRevision: z.number().int().nonnegative(),
    sourceFingerprint: z.string().min(1).max(256),
    phase: merchandiseHumanAssessPhaseSchema,
    collectionComplete: z.boolean(),
    processedBatches: z.number().int().nonnegative(),
    passedBatches: z.number().int().nonnegative(),
    totalBatches: z.number().int().nonnegative(),
    questions: z
      .array(
        merchandiseHumanQuestionSchema.extend({
          // 图片资产仅由主进程按当前来源及冻结证据投影，不回写问题或人工回答的历史指纹。
          sourceRefs: z
            .array(
              merchandiseHumanQuestionSchema.shape.sourceRefs.element.extend({
                imageAssetId: id.optional(),
              }),
            )
            .max(20000),
          answer: merchandiseHumanStoredAnswerSchema.optional(),
          suggestion: merchandiseSelfPopulateSuggestionSchema.optional(),
          autoFillIssue: merchandiseSelfPopulateIssueSchema.optional(),
        }),
      )
      .max(20000),
    childJobId: id.optional(),
    autoFill: z
      .object({
        jobId: id,
        status: z.enum([
          'queued',
          'running',
          'paused',
          'needs-confirmation',
          'failed',
          'succeeded',
          'cancelled',
        ]),
        error: text,
        submittedCalls: z.number().int().nonnegative(),
        totalBatches: z.number().int().nonnegative(),
        completedBatches: z.number().int().nonnegative(),
        answerSuggestions: z.number().int().nonnegative().optional(),
        unknownSuggestions: z.number().int().nonnegative().optional(),
        unresolvedQuestions: z.number().int().nonnegative().optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
export type MerchandiseHumanAssessScreen = z.infer<typeof merchandiseHumanAssessScreenSchema>
