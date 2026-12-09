import { createHash } from 'node:crypto'
import type { z } from 'zod'
import type {
  PictureStudyOutcome,
  MerchandiseEntryFact,
} from '../../src/shared/contracts/merchandiseExpertise'
import { merchandiseRetainedUnknownInputs } from '../../src/shared/knowledge/merchandiseReach'
import { validPictureContract } from './pictureUnderstanding'
import {
  ProductFusionWireError,
  buildMerchandiseBlendAliases,
  merchandiseBlendResultWireSchema,
  reinstateMerchandiseBlendEntryReferences,
} from './merchandiseBlendWire'

export const merchandiseVerbatimQuotationRuleSetRevision = 'product-literal-exception-citations-v1'

/** 只记录显式处置与完整例外原文之间的一条反引，不代表语义通过或人工批准。 */
export interface MerchandiseVerbatimQuotationTrace {
  ruleVersion: typeof merchandiseVerbatimQuotationRuleSetRevision
  inputFactId: string
  inputAlias: string
  factId: string
  exceptionIndex: number
  field: `exceptions[${number}]`
  sourceTextHash: string
  formattedSourceTextHash: string
  /** 原始wire的精确F别名顺序；真ID单独记录于inputFactId，不混淆两个命名空间。 */
  beforeRefs: string[]
  afterRefs: string[]
}

type BlendResult = z.infer<typeof merchandiseBlendResultWireSchema>
type VerbatimQuotationChoice = { pixelResults: readonly PictureStudyOutcome[] }
const wordingTextFingerprint = (text: string) =>
  createHash('sha256').update(text, 'utf8').digest('hex')
const sameReach = (left: string[], right: string[]) =>
  new Set(left).size === left.length &&
  new Set(right).size === right.length &&
  left.length === right.length &&
  [...left].sort().every((value, index) => value === [...right].sort()[index])

/** 不推断商品含义；只承认原像素缓存的complete/stop与当前提示/预处理/cache自洽证明。 */
function validPixelInputs(
  inputs: readonly MerchandiseEntryFact[],
  options: VerbatimQuotationChoice,
) {
  const rowCounts = new Map<string, number>()
  for (const row of options.pixelResults) rowCounts.set(row.id, (rowCounts.get(row.id) ?? 0) + 1)
  return new Set(
    inputs
      .filter((input) => {
        if (
          input.kind !== 'image' ||
          input.protected ||
          input.conditions?.length ||
          input.exceptions?.length ||
          input.steps?.length
        )
          return false
        const first = input.evidence[0]
        if (
          first?.kind !== 'image' ||
          !input.evidence.every(
            (evidence) =>
              evidence.kind === 'image' &&
              evidence.resultId === first.resultId &&
              evidence.imageSha256 === first.imageSha256,
          )
        )
          return false
        const row = options.pixelResults.find((item) => item.id === first.resultId)
        return (
          row &&
          rowCounts.get(row.id) === 1 &&
          row.contentHash === first.imageSha256 &&
          row.status === 'complete' &&
          row.finishReason === 'stop' &&
          row.result.facts.some((fact) => fact.kind !== 'dynamic' && fact.text === input.text) &&
          validPictureContract(row)
        )
      })
      .map((input) => input.id),
  )
}

/** 只有一次开头“* ”与一次末尾“。”属于格式候选；不trim、不归一字符、不改内部文字。 */
function styledNominee(source: string) {
  const candidates = new Set([source])
  if (source.startsWith('* ')) candidates.add(source.slice(2))
  for (const value of [...candidates]) if (value.endsWith('。')) candidates.add(value.slice(0, -1))
  return candidates
}

/**
 * 新协议专用的字面反引元数据投影。原响应正文/限制/范围均不可改写；
 * 不合格关系保持原样，调用方随后仍须执行旧严格恢复、完整性检查及独立语义校验。
 */
export function tidyVerbatimExceptionQuotation(
  raw: unknown,
  canonicalInputs: MerchandiseEntryFact[],
  options: VerbatimQuotationChoice,
): { normalizedRaw: unknown; trace: MerchandiseVerbatimQuotationTrace[] } {
  const aliases = buildMerchandiseBlendAliases(canonicalInputs)
  const aliasByEntry = new Map(
    Object.entries(aliases.aliasToInputId).map(([alias, id]) => [id, alias]),
  )
  const entryTag = (id: string) => `${aliasByEntry.get(id)}（真实输入：${id}）`
  const parsed = merchandiseBlendResultWireSchema.safeParse(raw)
  if (!parsed.success)
    throw new ProductFusionWireError(
      'invalid-output-schema',
      `字面引用投影前wire不符合结构契约：${parsed.error.message}`,
    )
  // 对未trim的原raw核精确F别名及重复引用；不能让schema把错误标识洗成合法输入。
  const decodedRaw = reinstateMerchandiseBlendEntryReferences(raw, aliases) as BlendResult
  const candidate = reinstateMerchandiseBlendEntryReferences(parsed.data, aliases)
  const facts = candidate.sections.flatMap((section) => section.facts)
  if (new Set(facts.map((fact) => fact.id)).size !== facts.length)
    throw new ProductFusionWireError('duplicate-fact-id', '字面引用投影前事实ID重复')
  const retained = new Set(
    merchandiseRetainedUnknownInputs(canonicalInputs).map((input) => input.id),
  )
  const coverage = new Map<string, BlendResult['coverage'][number]>()
  for (const row of candidate.coverage) {
    if (coverage.has(row.inputFactId))
      throw new ProductFusionWireError(
        'duplicate-coverage',
        `字面引用投影前输入处置重复：${entryTag(row.inputFactId)}`,
      )
    coverage.set(row.inputFactId, row)
  }
  for (const input of canonicalInputs)
    if (!retained.has(input.id) && !coverage.has(input.id))
      throw new ProductFusionWireError(
        'missing-coverage',
        `字面引用投影前普通输入缺少显式处置：${entryTag(input.id)}`,
      )
  // 未知本身及被事实冒用的未知仍交原严格规则拒绝，不通过本投影重新解释。
  if (
    candidate.coverage.some((row) => retained.has(row.inputFactId)) ||
    facts.some((fact) => fact.inputFactIds.some((id) => retained.has(id)))
  )
    return { normalizedRaw: raw, trace: [] }

  const validPixels = validPixelInputs(canonicalInputs, options)
  const wire = raw as BlendResult
  const rawFacts = decodedRaw.sections.flatMap((section) => section.facts)
  const trace: MerchandiseVerbatimQuotationTrace[] = []
  const additions = new Map<string, string[]>()
  for (const input of canonicalInputs) {
    if (retained.has(input.id) || !validPixels.has(input.id)) continue
    const row = decodedRaw.coverage.find((item) => item.inputFactId === input.id)
    if (row?.disposition !== 'used' || row.factIds?.length !== 1) continue
    // 已有引用不迁移、不合并；只修复“唯一显式目标完全缺反引”的关系。
    if (rawFacts.some((fact) => fact.inputFactIds.includes(input.id))) continue
    const targets = rawFacts.filter((fact) => fact.id === row.factIds![0])
    if (targets.length !== 1) continue
    const fact = targets[0]!
    if (fact.protected || !sameReach(input.skuIds, fact.skuIds ?? [])) continue
    const candidates = styledNominee(input.text)
    const matches = (fact.exceptions ?? []).flatMap((text, index) =>
      candidates.has(text) ? [{ text, index }] : [],
    )
    if (matches.length !== 1) continue
    const match = matches[0]!,
      entryAlias = aliasByEntry.get(input.id)!
    const originalFact = wire.sections
      .flatMap((section) => section.facts)
      .find((item) => item.id === fact.id)!
    const beforeRefs = [...originalFact.inputFactIds, ...(additions.get(fact.id) ?? [])]
    const afterRefs = [...beforeRefs, entryAlias]
    additions.set(fact.id, [...(additions.get(fact.id) ?? []), entryAlias])
    trace.push({
      ruleVersion: merchandiseVerbatimQuotationRuleSetRevision,
      inputFactId: input.id,
      inputAlias: entryAlias,
      factId: fact.id,
      exceptionIndex: match.index,
      field: `exceptions[${match.index}]`,
      sourceTextHash: wordingTextFingerprint(input.text),
      formattedSourceTextHash: wordingTextFingerprint(match.text),
      beforeRefs,
      afterRefs,
    })
  }
  if (!trace.length) return { normalizedRaw: raw, trace }
  // 副本中仅追加精确F反引；原对象、正文、exceptions、SKU与其余所有数组逐字保留。
  return {
    normalizedRaw: {
      ...wire,
      sections: wire.sections.map((section) => ({
        ...section,
        facts: section.facts.map((fact) =>
          additions.has(fact.id)
            ? { ...fact, inputFactIds: [...fact.inputFactIds, ...additions.get(fact.id)!] }
            : fact,
        ),
      })),
    },
    trace,
  }
}
