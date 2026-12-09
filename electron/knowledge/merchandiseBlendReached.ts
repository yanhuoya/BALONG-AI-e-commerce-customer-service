import { z } from 'zod'
import {
  merchandiseExpertiseConflictSchema,
  merchandiseExpertiseSpanSchema,
  merchandiseExpertiseFactSchema,
  merchandiseExpertiseBundleSchema,
  type MerchandiseEntryFact,
  type MerchandiseExpertiseBundle,
} from '../../src/shared/contracts/merchandiseExpertise'
import { stableMerchandiseExpertise } from '../../src/shared/knowledge/merchandiseBundle'
import {
  merchandiseBatchSkuIds,
  merchandiseRetainedUnknownInputs,
} from '../../src/shared/knowledge/merchandiseReach'
import { reinstateMerchandiseBlendSpanResult } from './merchandiseBlendSpan'
import {
  ProductFusionWireError,
  buildMerchandiseBlendAliases,
  scrambleMerchandiseBlendEntryReferences,
  reinstateMerchandiseBlendEntryReferences,
} from './merchandiseBlendWire'

export const merchandiseBlendReachedWireRevision = 'product-fusion-scoped-coverage-v5'

export interface MerchandiseBlendReachedReachRow {
  inputFactId: string
  skuIds: string[]
  originalScopes: string[][]
}
export interface MerchandiseBlendReachedPartition {
  id: string
  skuIds: string[]
  originalScopes: string[][]
  /** 此表仅由真实分组计划生成；模型仅返回全局F别名，不能自行定义或改变范围。 */
  inputFactIds: string[]
}

const contrast = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const skuTokenKey = (skuIds: readonly string[]) =>
  stableMerchandiseExpertise([...skuIds].sort(contrast))
const exactIdent = z
  .string()
  .min(1)
  .max(200)
  .refine((id) => id === id.trim(), 'ID不得含首尾空白')
// 局部ID不能冒充其它分区命名空间；预留S#/前缀长度，不截断模型生成的符号。
const onsiteIdent = exactIdent
  .max(180)
  .refine((id) => !id.includes('/'), '分区内知识与章节ID不能含命名空间分隔符/')
const reachedFactSchema = merchandiseExpertiseFactSchema
  .omit({ skuIds: true, inputFactIds: true })
  .extend({ id: onsiteIdent })
const reachedBlockSchema = merchandiseExpertiseBundleSchema.shape.sections.element.extend({
  id: onsiteIdent,
  facts: z.array(reachedFactSchema).max(10000),
})

/** 新协议只接收分区内的唯一覆盖图；旧SKU/反引字段绝不通过删除字段兼容。 */
export const merchandiseBlendReachedResultWireSchema = z
  .object({
    title: merchandiseExpertiseBundleSchema.shape.title,
    partitions: z
      .array(
        z
          .object({
            id: z
              .string()
              .regex(/^S[1-9]\d*$/)
              .max(200),
            sections: z.array(reachedBlockSchema).max(200),
            coverage: z
              .array(
                merchandiseExpertiseSpanSchema.extend({
                  inputFactId: exactIdent,
                  factIds: z.array(onsiteIdent).max(5000),
                  reason: z.string().max(5000),
                }),
              )
              .max(20000),
          })
          .strict(),
      )
      .max(20000),
    conflicts: z
      .array(
        merchandiseExpertiseConflictSchema.extend({
          id: exactIdent,
          factIds: z.array(exactIdent).max(5000),
          sectionIds: z.array(exactIdent).max(200),
        }),
      )
      .max(1000),
    unknowns: z.array(z.string().min(1).max(10000)).max(1000),
  })
  .strict()

function tidiedSkus(skuIds: readonly string[]): string[] {
  if (
    new Set(skuIds).size !== skuIds.length ||
    skuIds.some((id) => !exactIdent.safeParse(id).success)
  )
    throw new ProductFusionWireError('invalid-alias-table', '程序分区包含重复或不精确的SKU')
  return [...skuIds].sort(contrast)
}

/** 以canonical范围和完整原范围集合共同分区，不能只按通用[]把不同可展开范围混在一起。 */
export function buildMerchandiseBlendReachedPartitions(
  rows: readonly MerchandiseBlendReachedReachRow[],
): MerchandiseBlendReachedPartition[] {
  const buckets = new Map<
    string,
    { skuIds: string[]; originalScopes: string[][]; inputFactIds: string[] }
  >()
  const ids = new Set<string>()
  for (const row of rows) {
    if (!exactIdent.safeParse(row.inputFactId).success || ids.has(row.inputFactId))
      throw new ProductFusionWireError('invalid-alias-table', '程序分区普通输入ID不精确或重复')
    ids.add(row.inputFactId)
    tidiedSkus(row.skuIds)
    // protected最终契约也保护SKU原数组顺序；同集合异顺序可更细分，不能排序改写合法原文。
    const skuIds = [...row.skuIds]
    const originalScopes = row.originalScopes
      .map(tidiedSkus)
      .sort((a, b) => contrast(skuTokenKey(a), skuTokenKey(b)))
    const originalTokenKey2 = originalScopes.map(skuTokenKey)
    if (
      !originalScopes.length ||
      new Set(originalTokenKey2).size !== originalTokenKey2.length ||
      !originalTokenKey2.includes(skuTokenKey(skuIds))
    )
      throw new ProductFusionWireError(
        'invalid-alias-table',
        '程序分区原范围必须唯一且完整包含canonical范围',
      )
    const key = stableMerchandiseExpertise([skuIds, originalScopes])
    const bucket = buckets.get(key) ?? { skuIds, originalScopes, inputFactIds: [] }
    bucket.inputFactIds.push(row.inputFactId)
    buckets.set(key, bucket)
  }
  return [...buckets]
    .sort(([a], [b]) => contrast(a, b))
    .map(([, bucket], index) => ({
      id: `S${index + 1}`,
      skuIds: bucket.skuIds,
      originalScopes: bucket.originalScopes,
      inputFactIds: bucket.inputFactIds.sort(contrast),
    }))
}

function confirmProof2(
  inputs: MerchandiseEntryFact[],
  partitions: readonly MerchandiseBlendReachedPartition[],
) {
  const retained = new Set(merchandiseRetainedUnknownInputs(inputs).map((input) => input.id))
  const byEntry = new Map(inputs.map((input) => [input.id, input]))
  const rows: MerchandiseBlendReachedReachRow[] = []
  for (const partition of partitions) {
    if (!partition.inputFactIds.length)
      throw new ProductFusionWireError('invalid-alias-table', '程序分区不能包含空的普通输入集合')
    for (const id of partition.inputFactIds) {
      const input = byEntry.get(id)
      if (
        !input ||
        retained.has(id) ||
        stableMerchandiseExpertise(input.skuIds) !== stableMerchandiseExpertise(partition.skuIds)
      )
        throw new ProductFusionWireError(
          'invalid-alias-table',
          `程序分区未对应真实普通输入及其canonical范围：${id}`,
        )
      tidiedSkus(input.skuIds)
      rows.push({
        inputFactId: id,
        skuIds: partition.skuIds,
        originalScopes: partition.originalScopes,
      })
    }
  }
  const expected = buildMerchandiseBlendReachedPartitions(rows)
  if (
    stableMerchandiseExpertise(expected) !== stableMerchandiseExpertise(partitions) ||
    rows.length !== inputs.length - retained.size
  )
    throw new ProductFusionWireError(
      'invalid-alias-table',
      '程序分区必须确定性、唯一且完整覆盖本批全部普通输入',
    )
}

/**
 * V5只从程序分区写入已证明的SKU；显式覆盖边仍经V4严格反演，然后交旧完整范围展开。
 * 不变更正文、限制、步骤、保护标记或任何覆盖声明，也不生成结构/语义passed。
 */
export function reinstateMerchandiseBlendReachedResult(
  raw: unknown,
  canonicalInputs: MerchandiseEntryFact[],
  partitions: readonly MerchandiseBlendReachedPartition[],
): MerchandiseExpertiseBundle {
  const aliases = buildMerchandiseBlendAliases(canonicalInputs)
  confirmProof2(canonicalInputs, partitions)
  const parsed = merchandiseBlendReachedResultWireSchema.safeParse(raw)
  if (!parsed.success)
    throw new ProductFusionWireError(
      'invalid-output-schema',
      `固定范围分区wire不符合结构契约：${parsed.error.message}`,
    )
  reinstateMerchandiseBlendEntryReferences(raw, aliases)
  const candidate = reinstateMerchandiseBlendEntryReferences(parsed.data, aliases)
  if (
    candidate.partitions.reduce((sum, partition) => sum + partition.sections.length, 0) > 200 ||
    candidate.partitions.reduce((sum, partition) => sum + partition.coverage.length, 0) > 20000
  )
    throw new ProductFusionWireError(
      'invalid-output-schema',
      '分区合计超出公共章节或覆盖容量，未截断',
    )
  const proofByIdent = new Map(partitions.map((partition) => [partition.id, partition]))
  const received = new Map<string, (typeof candidate.partitions)[number]>()
  for (const partition of candidate.partitions) {
    const proof = proofByIdent.get(partition.id)
    if (!proof)
      throw new ProductFusionWireError('invalid-reference', `模型返回未知分区：${partition.id}`)
    if (received.has(partition.id))
      throw new ProductFusionWireError('duplicate-reference', `模型重复返回分区：${partition.id}`)
    const allowed = new Set(proof.inputFactIds)
    for (const row of partition.coverage)
      if (!allowed.has(row.inputFactId))
        throw new ProductFusionWireError(
          'unknown-coverage',
          `分区${partition.id}不得处置其它范围或程序未知输入：${row.inputFactId}`,
        )
    received.set(partition.id, partition)
  }
  for (const proof of partitions)
    if (!received.has(proof.id))
      throw new ProductFusionWireError('missing-coverage', `模型缺少完整分区：${proof.id}`)

  const byEntry = new Map(canonicalInputs.map((input) => [input.id, input]))
  const sections: MerchandiseExpertiseBundle['sections'] = []
  const coverage: MerchandiseExpertiseBundle['coverage'] = []
  for (const proof of partitions) {
    const partition = received.get(proof.id)!
    const onsiteInputs = proof.inputFactIds.map((id) => byEntry.get(id)!)
    const sectionIds = partition.sections.map((section) => section.id)
    if (new Set(sectionIds).size !== sectionIds.length)
      throw new ProductFusionWireError('duplicate-reference', `分区${proof.id}章节ID重复`)
    const complete = {
      title: candidate.title,
      sections: partition.sections.map((section) => ({
        ...section,
        facts: section.facts.map((fact) => ({ ...fact, skuIds: [...proof.skuIds] })),
      })),
      coverage: partition.coverage,
      conflicts: [],
      unknowns: [],
    }
    // 全局F必须先解为真ID，再按局部分区重新编码，避免F001在不同输入表中误指另一个来源。
    const onsiteWire = scrambleMerchandiseBlendEntryReferences(
      complete,
      buildMerchandiseBlendAliases(onsiteInputs),
    )
    const restored = reinstateMerchandiseBlendSpanResult(onsiteWire, onsiteInputs)
    const namespace = (id: string) => `${proof.id}/${id}`
    sections.push(
      ...restored.sections.map((section) => ({
        ...section,
        id: namespace(section.id),
        facts: section.facts.map((fact) => ({ ...fact, id: namespace(fact.id) })),
      })),
    )
    coverage.push(
      ...restored.coverage.map((row) => ({ ...row, factIds: row.factIds.map(namespace) })),
    )
  }
  const factIds = new Set(sections.flatMap((section) => section.facts.map((fact) => fact.id)))
  const sectionIds = new Set(sections.map((section) => section.id))
  const conflictIds = candidate.conflicts.map((conflict) => conflict.id)
  if (new Set(conflictIds).size !== conflictIds.length)
    throw new ProductFusionWireError('duplicate-reference', '冲突ID重复')
  for (const conflict of candidate.conflicts) {
    if (
      new Set(conflict.factIds).size !== conflict.factIds.length ||
      new Set(conflict.sectionIds).size !== conflict.sectionIds.length
    )
      throw new ProductFusionWireError(
        'duplicate-reference',
        `冲突${conflict.id}重复引用知识或章节`,
      )
    if (
      conflict.factIds.some((id) => !factIds.has(id)) ||
      conflict.sectionIds.some((id) => !sectionIds.has(id))
    )
      throw new ProductFusionWireError(
        'invalid-reference',
        `冲突${conflict.id}必须引用实际存在的完整S#/知识或章节ID`,
      )
  }
  const bySpan = new Map(coverage.map((row) => [row.inputFactId, row]))
  return merchandiseExpertiseBundleSchema.parse({
    schemaVersion: 1,
    title: candidate.title,
    inputs: canonicalInputs,
    coveredSkuIds: merchandiseBatchSkuIds(canonicalInputs),
    sections,
    coverage: canonicalInputs.flatMap((input) =>
      bySpan.has(input.id) ? [bySpan.get(input.id)!] : [],
    ),
    conflicts: candidate.conflicts,
    unknowns: candidate.unknowns,
  })
}
