import { createHash } from 'node:crypto'
import { z } from 'zod'
import {
  merchandiseExpertiseSpanSchema,
  merchandiseExpertiseBundleSchema,
  type MerchandiseEntryFact,
  type MerchandiseExpertiseBundle,
} from '../../src/shared/contracts/merchandiseExpertise'
import { stableMerchandiseExpertise } from '../../src/shared/knowledge/merchandiseBundle'
import {
  merchandiseBatchSkuIds,
  merchandiseRetainedUnknownInputs,
} from '../../src/shared/knowledge/merchandiseReach'

export const merchandiseBlendWireRevision = 'product-fusion-input-aliases-v1'

export type MerchandiseBlendWireFaultCode =
  | 'invalid-alias-table'
  | 'duplicate-input-id'
  | 'unknown-input-id'
  | 'unknown-alias'
  | 'invalid-reference'
  | 'duplicate-reference'
  | 'invalid-output-schema'
  | 'duplicate-fact-id'
  | 'duplicate-coverage'
  | 'missing-coverage'
  | 'unknown-coverage'
  | 'unknown-used-as-proof'
  | 'used-without-reference'
  | 'excluded-with-reference'
  | 'excluded-without-reason'
  | 'coverage-fact-mismatch'

/** 专用契约错误由调用方纳入既有一次纠正；不能借此改变事实或放宽最终校验。 */
export class ProductFusionWireError extends Error {
  constructor(
    readonly code: MerchandiseBlendWireFaultCode,
    message: string,
  ) {
    super(message)
    this.name = 'ProductFusionWireError'
  }
}

export interface MerchandiseBlendAliases {
  version: typeof merchandiseBlendWireRevision
  /** 完整真ID表只由程序根据冻结输入产生，不让模型自行声明或覆盖。 */
  aliasToInputId: Readonly<Record<string, string>>
  fingerprint: string
}

const aliasAt = (index: number) => `F${String(index + 1).padStart(3, '0')}`
const mappingFingerprint = (aliasToEntryIdent: Readonly<Record<string, string>>) =>
  createHash('sha256')
    .update(
      stableMerchandiseExpertise({
        version: merchandiseBlendWireRevision,
        aliasToInputId: aliasToEntryIdent,
      }),
    )
    .digest('hex')

/** 排序副本使同一冻结输入集合始终得到同表，原输入顺序、SKU和正文一律不动。 */
export function buildMerchandiseBlendAliases(
  inputs: readonly MerchandiseEntryFact[],
): MerchandiseBlendAliases {
  const ids = inputs.map((input) => input.id)
  if (
    ids.some((id) => typeof id !== 'string' || !id || id.length > 200 || id.trim() !== id) ||
    ids.length > 20000
  )
    throw new ProductFusionWireError('invalid-alias-table', '冻结输入ID不符合别名表契约')
  if (new Set(ids).size !== ids.length)
    throw new ProductFusionWireError('duplicate-input-id', '冻结输入ID重复，不能构造精确别名')
  ids.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  const aliasToEntryIdent = Object.fromEntries(ids.map((id, index) => [aliasAt(index), id]))
  if (ids.some((id) => Object.hasOwn(aliasToEntryIdent, id)))
    throw new ProductFusionWireError(
      'invalid-alias-table',
      '真实输入ID与保留别名冲突，未猜测对应关系',
    )
  return Object.freeze({
    version: merchandiseBlendWireRevision,
    aliasToInputId: Object.freeze(aliasToEntryIdent),
    fingerprint: mappingFingerprint(aliasToEntryIdent),
  })
}

function checkedAliases(aliases: MerchandiseBlendAliases) {
  if (
    !aliases ||
    typeof aliases !== 'object' ||
    !aliases.aliasToInputId ||
    typeof aliases.aliasToInputId !== 'object' ||
    Array.isArray(aliases.aliasToInputId)
  )
    throw new ProductFusionWireError('invalid-alias-table', '冻结别名表格式不完整')
  const entries = Object.entries(aliases.aliasToInputId)
  const expectedTokenKey = new Set(entries.map((_, index) => aliasAt(index)))
  if (
    aliases.version !== merchandiseBlendWireRevision ||
    entries.length > 20000 ||
    entries.some(
      ([alias, id]) =>
        !expectedTokenKey.has(alias) ||
        typeof id !== 'string' ||
        !id ||
        id.length > 200 ||
        id.trim() !== id,
    ) ||
    new Set(entries.map(([, id]) => id)).size !== entries.length ||
    aliases.fingerprint !== mappingFingerprint(aliases.aliasToInputId) ||
    entries.some(([, id]) => Object.hasOwn(aliases.aliasToInputId, id))
  )
    throw new ProductFusionWireError('invalid-alias-table', '冻结别名表被改动或存在重复/不精确映射')
  return entries
}

const singleReferenceTokenKey = new Set(['inputFactId', 'answerInputFactId'])
const multipleReferenceTokenKey = new Set([
  'inputFactIds',
  'commonInputFactIds',
  'originalTitleInputIds',
  'relatedInputFactIds',
])
const entryObjectArrayTokenKey = new Set(['inputFacts', 'inputs', 'programRetainedUnknowns'])

/** 只处理明确的结构引用键；正文、hash字串、sourceId、fact.id、SKU及未知扩展值不替换。 */
function convertReferences<T>(value: T, aliases: MerchandiseBlendAliases, restoring: boolean): T {
  const entries = checkedAliases(aliases)
  const table = new Map(restoring ? entries : entries.map(([alias, id]) => [id, alias]))
  const reference = (id: unknown, path: string) => {
    if (typeof id !== 'string')
      throw new ProductFusionWireError('invalid-reference', `${path}必须是精确输入引用字符串`)
    const charted = table.get(id)
    if (charted === undefined)
      throw new ProductFusionWireError(
        restoring ? 'unknown-alias' : 'unknown-input-id',
        `${path}不在冻结${restoring ? '别名' : '输入'}表：${id}`,
      )
    return charted
  }
  const walk = (item: unknown, path: string, entryObject = false): unknown => {
    if (Array.isArray(item)) return item.map((child, index) => walk(child, `${path}[${index}]`))
    if (!item || typeof item !== 'object') return item
    // 保留JSON中自己的__proto__/constructor键供严格schema拒绝，不能赋值时改变原型或吞键。
    const output: Record<string, unknown> = Object.create(null)
    for (const [key, child] of Object.entries(item)) {
      const childRoute = `${path}.${key}`
      if (singleReferenceTokenKey.has(key) || (entryObject && key === 'id'))
        output[key] = reference(child, childRoute)
      else if (multipleReferenceTokenKey.has(key)) {
        if (!Array.isArray(child))
          throw new ProductFusionWireError('invalid-reference', `${childRoute}必须是输入引用数组`)
        if (restoring && new Set(child).size !== child.length)
          throw new ProductFusionWireError('duplicate-reference', `${childRoute}包含重复输入别名`)
        output[key] = child.map((id, index) => reference(id, `${childRoute}[${index}]`))
      } else if (entryObjectArrayTokenKey.has(key)) {
        if (!Array.isArray(child))
          throw new ProductFusionWireError('invalid-reference', `${childRoute}必须是输入对象数组`)
        output[key] = child.map((entry, index) => walk(entry, `${childRoute}[${index}]`, true))
      } else output[key] = walk(child, childRoute)
    }
    return output
  }
  return walk(value, '$') as T
}

/** 编码保留旧失败候选的错误关系，供真实修正；遇到不属于本批的真ID直接阻断而不凑别名。 */
export function scrambleMerchandiseBlendEntryReferences<T>(
  value: T,
  aliases: MerchandiseBlendAliases,
): T {
  return convertReferences(value, aliases, false)
}

/** 新协议只认本表精确F别名，不兼收raw ID、大小写变体、拼接值或重复引用。 */
export function reinstateMerchandiseBlendEntryReferences<T>(
  value: T,
  aliases: MerchandiseBlendAliases,
): T {
  return convertReferences(value, aliases, true)
}

const blendSpanWireSchema = merchandiseExpertiseSpanSchema.omit({ factIds: true }).extend({
  factIds: z.array(z.string().trim().min(1).max(200)).max(5000).optional(),
})
const blendResultWireSchema = merchandiseExpertiseBundleSchema
  .omit({ schemaVersion: true, inputs: true, coveredSkuIds: true })
  .extend({ coverage: z.array(blendSpanWireSchema).max(20000) })

// 前瞻性元数据规则复用同一只读schema；原v1恢复流程及拒绝条件完全不变。
export { blendResultWireSchema as merchandiseBlendResultWireSchema }

/**
 * 新wire仅省模型抄写的反向factIds；每条输入的真实处置仍必须完整且唯一。
 * 正文/输入引用/SKU不由程序修正；只从已存在的事实反引推导同一条coverage的factIds。
 */
export function reinstateMerchandiseBlendResult(
  raw: unknown,
  inputs: MerchandiseEntryFact[],
): MerchandiseExpertiseBundle {
  const aliases = buildMerchandiseBlendAliases(inputs)
  const entryAliases = new Map(
    Object.entries(aliases.aliasToInputId).map(([alias, entryIdent]) => [entryIdent, alias]),
  )
  // 模型只见本批F编号；恢复后的诊断仍携带精确别名，并保留真ID供本机审计。
  const entryTag = (entryIdent: string) => {
    const alias = entryAliases.get(entryIdent)
    if (!alias)
      throw new ProductFusionWireError(
        'unknown-input-id',
        `恢复后的真实输入不在冻结别名表：${entryIdent}`,
      )
    return `${alias}（真实输入：${entryIdent}）`
  }
  // 先拒绝原raw多余字段，不能在遍历/重组后才发现未知键已丢失。
  const parsed = blendResultWireSchema.safeParse(raw)
  if (!parsed.success)
    throw new ProductFusionWireError(
      'invalid-output-schema',
      `新融合wire不符合结构契约：${parsed.error.message}`,
    )
  // schema沿用旧id.trim规则，故另外核验未归一的原raw，空格/大小写错误不能被洗成合法别名。
  reinstateMerchandiseBlendEntryReferences(raw, aliases)
  const candidate = reinstateMerchandiseBlendEntryReferences(parsed.data, aliases)
  const facts = candidate.sections.flatMap((section) => section.facts)
  const retained = new Set(merchandiseRetainedUnknownInputs(inputs).map((input) => input.id))
  if (new Set(facts.map((fact) => fact.id)).size !== facts.length)
    throw new ProductFusionWireError('duplicate-fact-id', '新融合候选知识事实ID重复，不能推导覆盖')
  for (const fact of facts) {
    const unknownEntryIds = fact.inputFactIds.filter((id) => retained.has(id))
    if (unknownEntryIds.length)
      throw new ProductFusionWireError(
        'unknown-used-as-proof',
        `新融合协议事实只可引用普通原料，未知限制由程序保留：${fact.id}；错误输入：${unknownEntryIds.map(entryTag).join('、')}`,
      )
  }
  const spanByEntry = new Map<string, (typeof candidate.coverage)[number]>()
  for (const row of candidate.coverage) {
    if (retained.has(row.inputFactId))
      throw new ProductFusionWireError(
        'unknown-coverage',
        `新融合协议不得由模型处置程序保留的未知限制：${entryTag(row.inputFactId)}`,
      )
    if (spanByEntry.has(row.inputFactId))
      throw new ProductFusionWireError(
        'duplicate-coverage',
        `输入处置重复：${entryTag(row.inputFactId)}`,
      )
    spanByEntry.set(row.inputFactId, row)
  }
  const relationshipFault: { code: MerchandiseBlendWireFaultCode; message: string }[] = []
  const factIdsByEntry = new Map<string, string[]>()
  // 前置结构/别名/重复/未知已严格核验；普通关系错误须一次完整反馈，不能每付费纠正只看首项。
  for (const input of inputs) {
    if (retained.has(input.id)) continue
    const row = spanByEntry.get(input.id)
    if (!row) {
      relationshipFault.push({
        code: 'missing-coverage',
        message: `普通输入缺少显式处置：${entryTag(input.id)}`,
      })
      continue
    }
    const factIds = facts
      .filter((fact) => fact.inputFactIds.includes(input.id))
      .map((fact) => fact.id)
    factIdsByEntry.set(input.id, factIds)
    const used = row.disposition === 'used' || row.disposition === 'duplicate'
    if (used && !factIds.length)
      relationshipFault.push({
        code: 'used-without-reference',
        message: `输入声明使用但没有事实反引：${entryTag(input.id)}`,
      })
    if (!used && factIds.length)
      relationshipFault.push({
        code: 'excluded-with-reference',
        message: `输入声明排除却仍被事实引用：${entryTag(input.id)}`,
      })
    if (!used && !row.reason.trim())
      relationshipFault.push({
        code: 'excluded-without-reason',
        message: `排除输入必须有真实理由：${entryTag(input.id)}`,
      })
    if (
      row.factIds &&
      (new Set(row.factIds).size !== row.factIds.length ||
        row.factIds.length !== factIds.length ||
        row.factIds.some((id) => !factIds.includes(id)))
    )
      relationshipFault.push({
        code: 'coverage-fact-mismatch',
        message: `兼容factIds与事实真实反引不一致：${entryTag(input.id)}`,
      })
  }
  if (relationshipFault.length) {
    const first = relationshipFault[0]!
    throw new ProductFusionWireError(
      first.code,
      first.message +
        (relationshipFault.length > 1
          ? `\n其他引用关系错误：\n${relationshipFault
              .slice(1)
              .map((error) => error.message)
              .join('\n')}`
          : ''),
    )
  }
  // 全部原检查都通过后才生成与旧实现相同的反向索引；错误时不构造候选或修补引用。
  const coverage = inputs.flatMap((input) => {
    if (retained.has(input.id)) return []
    return [{ ...spanByEntry.get(input.id)!, factIds: factIdsByEntry.get(input.id)! }]
  })
  return merchandiseExpertiseBundleSchema.parse({
    ...candidate,
    schemaVersion: 1,
    inputs,
    coveredSkuIds: merchandiseBatchSkuIds(inputs),
    coverage,
  })
}
