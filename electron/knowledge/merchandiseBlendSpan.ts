import { z } from 'zod'
import {
  merchandiseExpertiseSpanSchema,
  merchandiseExpertiseFactSchema,
  merchandiseExpertiseBundleSchema,
  type MerchandiseEntryFact,
  type MerchandiseExpertiseBundle,
} from '../../src/shared/contracts/merchandiseExpertise'
import {
  merchandiseBatchSkuIds,
  merchandiseRetainedUnknownInputs,
} from '../../src/shared/knowledge/merchandiseReach'
import {
  ProductFusionWireError,
  buildMerchandiseBlendAliases,
  reinstateMerchandiseBlendEntryReferences,
  type MerchandiseBlendWireFaultCode,
} from './merchandiseBlendWire'

export const merchandiseBlendSpanWireRevision = 'product-fusion-coverage-graph-v4'

// 新图协议的符号必须逐字对应，不能用trim、大小写或猜测把错误边修成真实关联。
const exactIdent = z
  .string()
  .min(1)
  .max(200)
  .refine((value) => value === value.trim(), {
    message: '关联ID必须为没有首尾空白的精确字符串',
  })
const spanFactWireSchema = merchandiseExpertiseFactSchema
  .omit({ inputFactIds: true })
  .extend({ id: exactIdent })
const spanBlockWireSchema = merchandiseExpertiseBundleSchema.shape.sections.element.extend({
  id: exactIdent,
  facts: z.array(spanFactWireSchema).max(10000),
})

/** 新版本独占coverage关联图；旧fact.inputFactIds是非法字段，绝不删除旧字段后洗成成功。 */
export const merchandiseBlendSpanResultWireSchema = merchandiseExpertiseBundleSchema
  .omit({ schemaVersion: true, inputs: true, coveredSkuIds: true })
  .extend({
    sections: z.array(spanBlockWireSchema).max(200),
    coverage: z
      .array(
        merchandiseExpertiseSpanSchema.extend({
          inputFactId: exactIdent,
          factIds: z.array(exactIdent).max(5000),
          reason: z.string().max(5000),
        }),
      )
      .max(20000),
  })

/**
 * 只精确反演模型显式给出的唯一关联图，不据正文、锚点、同义词或常识补边。
 * 这是传输解码，不生成语义passed；最终anchors/SKU/protected/独立及全局检查仍由原流程执行。
 */
export function reinstateMerchandiseBlendSpanResult(
  raw: unknown,
  canonicalInputs: MerchandiseEntryFact[],
): MerchandiseExpertiseBundle {
  const aliases = buildMerchandiseBlendAliases(canonicalInputs)
  const parsed = merchandiseBlendSpanResultWireSchema.safeParse(raw)
  if (!parsed.success)
    throw new ProductFusionWireError(
      'invalid-output-schema',
      `单一覆盖图wire不符合结构契约：${parsed.error.message}`,
    )
  // 原raw也走严格别名检查，不能在schema处理之后吞掉不精确的原引用。
  reinstateMerchandiseBlendEntryReferences(raw, aliases)
  const candidate = reinstateMerchandiseBlendEntryReferences(parsed.data, aliases)
  const aliasByEntry = new Map(
    Object.entries(aliases.aliasToInputId).map(([alias, id]) => [id, alias]),
  )
  const label = (entryIdent: string) => `${aliasByEntry.get(entryIdent)}（真实输入：${entryIdent}）`
  const retained = new Set(
    merchandiseRetainedUnknownInputs(canonicalInputs).map((input) => input.id),
  )
  const facts = candidate.sections.flatMap((section) => section.facts)
  const byFact = new Map(facts.map((fact) => [fact.id, fact]))
  if (byFact.size !== facts.length)
    throw new ProductFusionWireError('duplicate-fact-id', '覆盖图知识事实ID重复，不能反演依据')
  const rows = new Map<string, (typeof candidate.coverage)[number]>()
  for (const row of candidate.coverage) {
    if (retained.has(row.inputFactId))
      throw new ProductFusionWireError(
        'unknown-coverage',
        `覆盖图不得处置程序保留的未知限制：${label(row.inputFactId)}`,
      )
    if (rows.has(row.inputFactId))
      throw new ProductFusionWireError(
        'duplicate-coverage',
        `输入处置重复：${label(row.inputFactId)}`,
      )
    rows.set(row.inputFactId, row)
  }
  const errors: { code: MerchandiseBlendWireFaultCode; message: string }[] = []
  const incoming = new Map(facts.map((fact) => [fact.id, [] as string[]]))
  for (const input of canonicalInputs) {
    if (retained.has(input.id)) continue
    const row = rows.get(input.id)
    if (!row) {
      errors.push({ code: 'missing-coverage', message: `普通输入缺少显式处置：${label(input.id)}` })
      continue
    }
    const used = row.disposition === 'used' || row.disposition === 'duplicate'
    if (new Set(row.factIds).size !== row.factIds.length)
      errors.push({
        code: 'duplicate-reference',
        message: `覆盖图包含重复知识引用：${label(input.id)}`,
      })
    if (row.factIds.some((factId) => !byFact.has(factId)))
      errors.push({
        code: 'coverage-fact-mismatch',
        message: `覆盖图引用不存在的知识事实：${label(input.id)}；${row.factIds.join('、')}`,
      })
    if (used && !row.factIds.length)
      errors.push({
        code: 'used-without-reference',
        message: `使用或合并输入必须显式给出知识去向：${label(input.id)}`,
      })
    if (!used && row.factIds.length)
      errors.push({
        code: 'excluded-with-reference',
        message: `排除输入不能仍被知识引用：${label(input.id)}`,
      })
    if (!used && !row.reason.trim())
      errors.push({
        code: 'excluded-without-reason',
        message: `排除输入必须有真实理由：${label(input.id)}`,
      })
    // 即使后续整体拒绝，也不把排除或未知边加入反演结果。
    if (used) for (const factId of row.factIds) incoming.get(factId)?.push(input.id)
  }
  for (const fact of facts)
    if (!incoming.get(fact.id)?.length)
      errors.push({
        code: 'used-without-reference',
        message: `输出事实没有任何普通原料依据：${fact.id}`,
      })
  if (errors.length) {
    const first = errors[0]!
    throw new ProductFusionWireError(first.code, errors.map((error) => error.message).join('\n'))
  }
  return merchandiseExpertiseBundleSchema.parse({
    ...candidate,
    schemaVersion: 1,
    inputs: canonicalInputs,
    coveredSkuIds: merchandiseBatchSkuIds(canonicalInputs),
    sections: candidate.sections.map((section) => ({
      ...section,
      facts: section.facts.map((fact) => ({
        ...fact,
        inputFactIds: [...incoming.get(fact.id)!].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
      })),
    })),
    coverage: canonicalInputs.flatMap((input) =>
      retained.has(input.id) ? [] : [rows.get(input.id)!],
    ),
  })
}
