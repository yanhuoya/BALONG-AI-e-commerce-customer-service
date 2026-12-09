import { createHash } from 'node:crypto'
import type {
  PictureStudyOutcome,
  MerchandiseEntryFact,
  MerchandiseExpertiseBundle,
} from '../../src/shared/contracts/merchandiseExpertise'
import { merchandiseExpertiseBundleSchema } from '../../src/shared/contracts/merchandiseExpertise'
import { stableMerchandiseExpertise } from '../../src/shared/knowledge/merchandiseBundle'
import {
  merchandiseBatchSkuIds,
  merchandiseRetainedUnknownInputs,
} from '../../src/shared/knowledge/merchandiseReach'
import { validPictureContract } from './pictureUnderstanding'
import {
  ProductFusionWireError,
  buildMerchandiseBlendAliases,
  scrambleMerchandiseBlendEntryReferences,
  reinstateMerchandiseBlendResult,
} from './merchandiseBlendWire'
import {
  tidyVerbatimExceptionQuotation,
  type MerchandiseVerbatimQuotationTrace,
} from './merchandiseVerbatimQuotation'
import { reinstateMerchandiseBlendSpanResult } from './merchandiseBlendSpan'
import {
  merchandiseBlendReachedWireRevision,
  buildMerchandiseBlendReachedPartitions,
  reinstateMerchandiseBlendReachedResult,
} from './merchandiseBlendReached'

export const merchandiseBlendGroupsRevision = 'product-fusion-pixel-scope-groups-v2'
export const merchandiseBlendVerbatimGroupsRevision = 'product-fusion-pixel-scope-literal-groups-v3'

export interface MerchandiseBlendGroupsChoice {
  /** 调用者须提供当前任务已核model/cache归属的真实行；本模块仍核对完整状态及内部版本/哈希。 */
  pixelResults: readonly PictureStudyOutcome[]
  blockedInputIds?: readonly string[]
}

/** 保持契约错误可定位；分组不是对已有失败响应的批准，也不生成语义passed。 */
export class ProductFusionGroupsError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = 'ProductFusionGroupsError'
  }
}

interface ReachMembers {
  skuIds: string[]
  members: MerchandiseEntryFact[]
}
interface Group {
  canonical: MerchandiseEntryFact
  members: MerchandiseEntryFact[]
  scopes: ReachMembers[]
}
const digest = (value: unknown) =>
  createHash('sha256').update(stableMerchandiseExpertise(value)).digest('hex')
const contrast = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const reachTokenKey = (input: { skuIds: string[] }) =>
  stableMerchandiseExpertise([...input.skuIds].sort())
const profile = (input: MerchandiseEntryFact) =>
  ['text', 'kind', 'anchors', 'protected', 'conditions', 'exceptions', 'steps'].map((key) => ({
    key,
    present: Object.hasOwn(input, key),
    value: input[key as keyof MerchandiseEntryFact],
  }))

/** 不把不同像素、混合来源或无真实complete/stop证据的输入合并。 */
function pixelTokenKey(input: MerchandiseEntryFact): string | undefined {
  const first = input.evidence[0]
  if (input.kind !== 'image' || first?.kind !== 'image') return undefined
  if (
    !input.evidence.every(
      (e) =>
        e.kind === 'image' && e.resultId === first.resultId && e.imageSha256 === first.imageSha256,
    )
  )
    return undefined
  return stableMerchandiseExpertise([first.resultId, first.imageSha256])
}

function buildGroups(inputs: MerchandiseEntryFact[], options: MerchandiseBlendGroupsChoice) {
  // 也沿用v1的真ID唯一性和保留别名冲突检查，不能靠分组去重洗掉非法输入。
  const originalAliases = buildMerchandiseBlendAliases(inputs)
  const blocked = new Set(options.blockedInputIds ?? [])
  const retained = new Set(merchandiseRetainedUnknownInputs(inputs).map((input) => input.id))
  const validPixels = new Set<string>()
  const outcomeCounts = new Map<string, number>()
  for (const row of options.pixelResults)
    outcomeCounts.set(row.id, (outcomeCounts.get(row.id) ?? 0) + 1)
  for (const row of options.pixelResults) {
    if (
      outcomeCounts.get(row.id) !== 1 ||
      row.status !== 'complete' ||
      row.finishReason !== 'stop' ||
      !validPictureContract(row)
    )
      continue
    validPixels.add(stableMerchandiseExpertise([row.id, row.contentHash]))
  }
  const unknowns = new Map<string, Map<string, string[]>>()
  for (const input of inputs) {
    const pixel = pixelTokenKey(input)
    if (!pixel || !retained.has(input.id)) continue
    const scopes = unknowns.get(pixel) ?? new Map<string, string[]>()
    const rows = scopes.get(reachTokenKey(input)) ?? []
    // 输入按hash排序，不代表区域顺序；全文含区域定位、steps数组有序且重复条目仍完整保留。
    rows.push(stableMerchandiseExpertise(profile(input)))
    scopes.set(reachTokenKey(input), rows)
    unknowns.set(pixel, scopes)
  }
  const buckets = new Map<string, MerchandiseEntryFact[]>()
  for (const input of inputs) {
    const pixel = pixelTokenKey(input)
    if (!pixel || !validPixels.has(pixel) || input.protected || retained.has(input.id)) continue
    const key = stableMerchandiseExpertise([pixel, profile(input)])
    const members = buckets.get(key) ?? []
    members.push(input)
    buckets.set(key, members)
  }
  const byOriginal = new Map<string, Group>()
  const groups: Group[] = []
  const add = (members: MerchandiseEntryFact[]) => {
    const scoped = new Map<string, ReachMembers>()
    for (const input of members) {
      const key = reachTokenKey(input)
      const scope = scoped.get(key) ?? { skuIds: [...input.skuIds], members: [] }
      scope.members.push(input)
      scoped.set(key, scope)
    }
    const scopes = [...scoped]
      .sort(
        ([a, left], [b, right]) =>
          Number(Boolean(left.skuIds.length)) - Number(Boolean(right.skuIds.length)) ||
          contrast(a, b),
      )
      .map(([, value]) => ({
        ...value,
        members: [...value.members].sort((a, b) => contrast(a.id, b.id)),
      }))
    const ordered = [...members].sort(
      (a, b) =>
        Number(Boolean(a.skuIds.length)) - Number(Boolean(b.skuIds.length)) ||
        contrast(reachTokenKey(a), reachTokenKey(b)) ||
        contrast(a.id, b.id),
    )
    const group = {
      canonical: ordered[0]!,
      members: [...members].sort((a, b) => contrast(a.id, b.id)),
      scopes,
    }
    groups.push(group)
    for (const member of members) byOriginal.set(member.id, group)
  }
  for (const members of buckets.values()) {
    if (
      new Set(members.map(reachTokenKey)).size < 2 ||
      members.some((input) => blocked.has(input.id))
    )
      continue
    const pixel = pixelTokenKey(members[0]!)!
    const signatures = members.map((input) =>
      stableMerchandiseExpertise(
        [...(unknowns.get(pixel)?.get(reachTokenKey(input)) ?? [])].sort(),
      ),
    )
    if (!signatures.every((value) => value === signatures[0])) continue
    add(members)
  }
  for (const input of inputs) if (!byOriginal.has(input.id)) add([input])
  groups.sort((a, b) => contrast(a.canonical.id, b.canonical.id))
  const canonicalInputs = groups.map((group) => group.canonical)
  const aliases = buildMerchandiseBlendAliases(canonicalInputs)
  const hasGroups = groups.some((group) => group.scopes.length > 1)
  const contextFingerprint = hasGroups
    ? digest({
        version: merchandiseBlendGroupsRevision,
        inputs: [...inputs].sort((a, b) => contrast(a.id, b.id)),
        groups: groups.map((group) => ({
          canonical: group.canonical.id,
          scopes: group.scopes.map((scope) => ({
            skuIds: scope.skuIds,
            inputIds: scope.members.map((input) => input.id).sort(),
          })),
        })),
        pixels: options.pixelResults
          .map(
            ({
              id,
              cacheKey,
              modelFingerprint,
              promptVersion,
              preprocessingVersion: preprocessingRevision,
              status,
              finishReason,
            }) => ({
              id,
              cacheKey,
              modelFingerprint,
              promptVersion,
              preprocessingVersion: preprocessingRevision,
              status,
              finishReason,
            }),
          )
          .sort((a, b) => contrast(a.id, b.id)),
        blocked: [...blocked].sort(),
      })
    : originalAliases.fingerprint
  return {
    groups,
    byOriginal,
    canonicalInputs,
    aliases,
    originalAliases,
    retained,
    hasGroups,
    contextFingerprint,
  }
}

const singleRefs = new Set(['inputFactId', 'answerInputFactId'])
const arrayRefs = new Set([
  'inputFactIds',
  'commonInputFactIds',
  'originalTitleInputIds',
  'relatedInputFactIds',
])
const entryArrays = new Set(['inputFacts', 'inputs', 'programRetainedUnknowns'])

/** many→one只落在明确引用字段；文本、历史问题ID、SKU及真实像素来源一律不替换。 */
function canonicalize<T>(value: T, plan: ReturnType<typeof buildGroups>): T {
  const ref = (value: unknown) => {
    if (typeof value !== 'string' || !plan.byOriginal.has(value))
      throw new ProductFusionGroupsError(
        'unknown-input-reference',
        `分组上下文引用不属于本批：${String(value)}`,
      )
    return plan.byOriginal.get(value)!.canonical.id
  }
  const walk = (item: unknown, entryObject = false): unknown => {
    if (Array.isArray(item)) return item.map((child) => walk(child))
    if (!item || typeof item !== 'object') return item
    const result: Record<string, unknown> = Object.create(null)
    for (const [key, child] of Object.entries(item)) {
      if (singleRefs.has(key) || (entryObject && key === 'id')) result[key] = ref(child)
      else if (arrayRefs.has(key)) {
        if (!Array.isArray(child))
          throw new ProductFusionGroupsError('invalid-reference', `${key}必须为引用数组`)
        const seen = new Map<string, Set<unknown>>()
        result[key] = child.flatMap((original) => {
          const canonical = ref(original),
            previous = seen.get(canonical)
          // 只合并不同真实成员指向同一组；同一原ID重复仍保留，不能洗掉非法重复引用。
          if (
            previous &&
            !previous.has(original) &&
            plan.byOriginal.get(String(original))!.scopes.length > 1
          ) {
            previous.add(original)
            return []
          }
          if (!previous) seen.set(canonical, new Set([original]))
          return [canonical]
        })
      } else if (entryArrays.has(key)) {
        if (!Array.isArray(child))
          throw new ProductFusionGroupsError('invalid-payload', `${key}必须为输入数组`)
        result[key] = child.map((entry) => walk(entry, true))
      } else result[key] = walk(child)
    }
    return result
  }
  return walk(value) as T
}

export function scrambleMerchandiseBlendGroups<T extends Record<string, unknown>>(
  payload: T,
  inputs: MerchandiseEntryFact[],
  options: MerchandiseBlendGroupsChoice = { pixelResults: [] },
) {
  const plan = buildGroups(inputs, options)
  if (!plan.hasGroups)
    return {
      messagesPayload: scrambleMerchandiseBlendEntryReferences(payload, plan.originalAliases),
      contextFingerprint: plan.contextFingerprint,
      hasGroups: false,
    }
  const human = Array.isArray(payload.humanAnswerReferences) ? payload.humanAnswerReferences : []
  const groupedPictureOrigins = new Set(
    plan.groups
      .filter((group) => group.scopes.length > 1)
      .flatMap((group) =>
        group.members.flatMap((member) =>
          member.evidence.flatMap((evidence) =>
            evidence.kind === 'image' ? [evidence.sourceId] : [],
          ),
        ),
      ),
  )
  for (const entry of human) {
    if (!entry || typeof entry !== 'object') continue
    const row = entry as Record<string, unknown>
    const related = [row.relatedInputFactIds, row.originalQuestionInputFactIds].flatMap((value) =>
      Array.isArray(value) ? value : [],
    )
    // 人工问题可能保留旧像素版本的输入ID，仍须按其真实图片来源保护当前scope。
    const groupedOrigin =
      Array.isArray(row.sources) &&
      row.sources.some(
        (source) =>
          source &&
          typeof source === 'object' &&
          'sourceId' in source &&
          typeof source.sourceId === 'string' &&
          groupedPictureOrigins.has(source.sourceId),
      )
    if (
      groupedOrigin ||
      related.some(
        (id) => typeof id === 'string' && (plan.byOriginal.get(id)?.scopes.length ?? 0) > 1,
      )
    )
      throw new ProductFusionGroupsError(
        'unsafe-human-context',
        '人工问题涉及可分组原输入或其图片来源，须用blockedInputIds保留其独立上下文',
      )
  }
  if (!Array.isArray(payload.inputFacts))
    throw new ProductFusionGroupsError('invalid-payload', '分组缺少完整普通inputFacts')
  const wireInputs = new Map<string, Record<string, unknown>>()
  for (const value of payload.inputFacts) {
    if (
      !value ||
      typeof value !== 'object' ||
      !('id' in value) ||
      typeof value.id !== 'string' ||
      wireInputs.has(value.id)
    )
      throw new ProductFusionGroupsError('invalid-payload', '普通inputFacts缺少唯一真实ID')
    wireInputs.set(value.id, value as Record<string, unknown>)
  }
  for (const input of inputs)
    if (!plan.retained.has(input.id) && !wireInputs.has(input.id))
      throw new ProductFusionGroupsError(
        'invalid-payload',
        `普通原料缺失，未靠分组补造：${input.id}`,
      )
  for (const id of wireInputs.keys())
    if (!plan.byOriginal.has(id) || plan.retained.has(id))
      throw new ProductFusionGroupsError(
        'invalid-payload',
        `普通inputFacts包含未知或不适用原料：${id}`,
      )
  // actual profile仍严格区分缺字段；这里只承认现有compact把三个可选限制数组投影成[]的契约。
  const compactRecord = (value: Record<string, unknown>) => ({
    text: value.text,
    kind: value.kind,
    anchors: value.anchors,
    protected: value.protected,
    skuIds: value.skuIds,
    conditions: value.conditions ?? [],
    exceptions: value.exceptions ?? [],
    steps: value.steps ?? [],
  })
  for (const input of inputs) {
    if (plan.retained.has(input.id)) continue
    if (
      stableMerchandiseExpertise(compactRecord(wireInputs.get(input.id)!)) !==
      stableMerchandiseExpertise(compactRecord(input as unknown as Record<string, unknown>))
    )
      throw new ProductFusionGroupsError(
        'input-profile-mismatch',
        `wire正文/范围/限制与真实输入不一致：${input.id}`,
      )
  }
  const charted = canonicalize(payload, plan) as Record<string, unknown>
  charted.inputFacts = plan.groups
    .filter((group) => !plan.retained.has(group.canonical.id))
    .map((group) => {
      const original = wireInputs.get(group.canonical.id)!
      return {
        ...original,
        ...(group.scopes.length > 1
          ? {
              originalScopes: group.scopes.map((scope) => ({
                skuIds: scope.skuIds,
                occurrences: scope.members.length,
              })),
            }
          : {}),
      }
    })
  if (charted.batchSkuScope && typeof charted.batchSkuScope === 'object')
    charted.batchSkuScope = {
      ...charted.batchSkuScope,
      batchSkuIds: merchandiseBatchSkuIds(plan.canonicalInputs),
      commonInputFactIds: plan.canonicalInputs
        .filter((input) => !input.skuIds.length)
        .map((input) => input.id),
      inputScopes: plan.canonicalInputs.map((input) => ({
        inputFactId: input.id,
        skuIds: input.skuIds,
      })),
    }
  charted.skuIds = merchandiseBatchSkuIds(plan.canonicalInputs)
  if (charted.inputScope && typeof charted.inputScope === 'object')
    charted.inputScope = {
      ...charted.inputScope,
      inputFactCount: plan.canonicalInputs.length,
      imageInputFactCount: plan.canonicalInputs.filter((input) => input.kind === 'image').length,
      originalInputFactCount: inputs.length,
    }
  return {
    messagesPayload: scrambleMerchandiseBlendEntryReferences(charted, plan.aliases) as T,
    contextFingerprint: plan.contextFingerprint,
    hasGroups: true,
  }
}

export function reinstateMerchandiseBlendGroupsResult(
  raw: unknown,
  inputs: MerchandiseEntryFact[],
  options: MerchandiseBlendGroupsChoice = { pixelResults: [] },
): MerchandiseExpertiseBundle {
  const plan = buildGroups(inputs, options)
  if (!plan.hasGroups) return reinstateMerchandiseBlendResult(raw, inputs)
  let canonical: MerchandiseExpertiseBundle
  try {
    canonical = reinstateMerchandiseBlendResult(raw, plan.canonicalInputs)
  } catch (cause) {
    if (cause instanceof ProductFusionWireError)
      throw new ProductFusionGroupsError(cause.code, cause.message)
    throw cause
  }
  const byCanonical = new Map(plan.groups.map((group) => [group.canonical.id, group]))
  const aliasByEntry = new Map(
    Object.entries(plan.aliases.aliasToInputId).map(([alias, entryIdent]) => [entryIdent, alias]),
  )
  const expanded = new Map<string, string[]>()
  const sections = canonical.sections.map((section) => ({
    ...section,
    facts: section.facts.flatMap((fact) => {
      const groups = fact.inputFactIds.map((id) => byCanonical.get(id)!)
      const first = groups[0]!
      const reachSignature = (group: Group) =>
        stableMerchandiseExpertise(
          group.scopes
            .map((scope) => [...scope.skuIds].sort())
            .sort((a, b) => contrast(stableMerchandiseExpertise(a), stableMerchandiseExpertise(b))),
        )
      if (!groups.every((group) => reachSignature(group) === reachSignature(first)))
        throw new ProductFusionGroupsError(
          'mixed-scope-sets',
          `事实${fact.id}混合不同原scope集合：${fact.inputFactIds.map((id) => aliasByEntry.get(id)).join('、')}`,
        )
      if (
        // SKU是集合；只接受换序，不把重复、漏项或多项规范成合法范围。
        new Set(fact.skuIds).size !== fact.skuIds.length ||
        !groups.every(
          (group) =>
            new Set(group.canonical.skuIds).size === group.canonical.skuIds.length &&
            reachTokenKey(fact) === reachTokenKey(group.canonical),
        )
      )
        throw new ProductFusionGroupsError(
          'canonical-sku-mismatch',
          `事实${fact.id}的SKU必须等于canonical输入范围：${fact.inputFactIds.map((id) => aliasByEntry.get(id)).join('、')}`,
        )
      const copies = first.scopes.map((scope) => ({
        ...fact,
        id:
          first.scopes.length > 1
            ? 'fg-' + digest([merchandiseBlendGroupsRevision, fact.id, reachTokenKey(scope)])
            : fact.id,
        skuIds: [...scope.skuIds],
        inputFactIds: groups.flatMap((group) =>
          group.scopes
            .find((candidate) => reachTokenKey(candidate) === reachTokenKey(scope))!
            .members.map((input) => input.id),
        ),
      }))
      expanded.set(
        fact.id,
        copies.map((copy) => copy.id),
      )
      return copies
    }),
  }))
  const facts = sections.flatMap((section) => section.facts)
  if (new Set(facts.map((fact) => fact.id)).size !== facts.length)
    throw new ProductFusionGroupsError('derived-id-collision', '范围展开后的知识ID冲突，未猜测改名')
  const coverage = inputs.flatMap((input) => {
    if (plan.retained.has(input.id)) return []
    const group = plan.byOriginal.get(input.id)!
    const original = canonical.coverage.find((row) => row.inputFactId === group.canonical.id)!
    return [
      {
        ...original,
        inputFactId: input.id,
        factIds: facts
          .filter((fact) => fact.inputFactIds.includes(input.id))
          .map((fact) => fact.id),
      },
    ]
  })
  const conflicts = canonical.conflicts.map((conflict) => ({
    ...conflict,
    factIds: conflict.factIds.flatMap((id) => {
      const charted = expanded.get(id)
      if (!charted)
        throw new ProductFusionGroupsError('unknown-conflict-fact', `冲突引用不存在的事实：${id}`)
      return charted
    }),
  }))
  return merchandiseExpertiseBundleSchema.parse({
    ...canonical,
    inputs,
    coveredSkuIds: merchandiseBatchSkuIds(inputs),
    sections,
    coverage,
    conflicts,
  })
}

/** 仅新版本任务可显式进入；旧v1/v2严格入口仍拒绝同一份缺反引响应。 */
export function reinstateMerchandiseBlendGroupsWithVerbatimQuotation(
  raw: unknown,
  inputs: MerchandiseEntryFact[],
  options: MerchandiseBlendGroupsChoice = { pixelResults: [] },
): {
  content: MerchandiseExpertiseBundle
  literalCitationTrace: MerchandiseVerbatimQuotationTrace[]
} {
  const plan = buildGroups(inputs, options)
  const tidied = tidyVerbatimExceptionQuotation(raw, plan.canonicalInputs, {
    pixelResults: options.pixelResults,
  })
  // 任何混合scope、未知冒用及其余反引错误仍由原严格展开流程拒绝，不能凭trace造passed。
  const content = reinstateMerchandiseBlendGroupsResult(tidied.normalizedRaw, inputs, options)
  return { content, literalCitationTrace: tidied.trace }
}

/** 新coverage图先精确反演canonical依据，再复用旧严格scope展开；旧入口及其拒绝条件不变。 */
export function reinstateMerchandiseBlendSpanGroupsResult(
  raw: unknown,
  inputs: MerchandiseEntryFact[],
  options: MerchandiseBlendGroupsChoice = { pixelResults: [] },
): MerchandiseExpertiseBundle {
  const plan = buildGroups(inputs, options)
  const canonical = reinstateMerchandiseBlendSpanResult(raw, plan.canonicalInputs)
  if (plan.hasGroups) {
    const byCanonical = new Map(plan.groups.map((group) => [group.canonical.id, group]))
    const aliasByEntry = new Map(
      Object.entries(plan.aliases.aliasToInputId).map(([alias, entryIdent]) => [entryIdent, alias]),
    )
    const reachSignature = (group: Group) =>
      stableMerchandiseExpertise(
        group.scopes
          .map((scope) => [...scope.skuIds].sort())
          .sort((a, b) => contrast(stableMerchandiseExpertise(a), stableMerchandiseExpertise(b))),
      )
    const errors: { code: string; message: string }[] = []
    // 与旧严格展开使用同一两个谓词、同一fact/检查顺序；只聚合诊断，不修改或放行候选。
    for (const fact of canonical.sections.flatMap((section) => section.facts)) {
      const groups = fact.inputFactIds.map((id) => byCanonical.get(id)!)
      const first = groups[0]!
      const details = groups
        .map(
          (group) =>
            `${aliasByEntry.get(group.canonical.id)}（真实输入：${group.canonical.id}；canonicalSkuIds=${JSON.stringify(group.canonical.skuIds)}；originalScopes=${JSON.stringify(group.scopes.map((scope) => scope.skuIds))}）`,
        )
        .join('；')
      if (!groups.every((group) => reachSignature(group) === reachSignature(first)))
        errors.push({
          code: 'mixed-scope-sets',
          message: `事实${fact.id}混合不同原scope集合：${details}`,
        })
      if (
        new Set(fact.skuIds).size !== fact.skuIds.length ||
        !groups.every(
          (group) =>
            new Set(group.canonical.skuIds).size === group.canonical.skuIds.length &&
            reachTokenKey(fact) === reachTokenKey(group.canonical),
        )
      )
        errors.push({
          code: 'canonical-sku-mismatch',
          message: `事实${fact.id}的SKU必须等于canonical输入范围：factSkuIds=${JSON.stringify(fact.skuIds)}；${details}`,
        })
    }
    if (errors.length)
      throw new ProductFusionGroupsError(
        errors[0]!.code,
        errors.map((error) => error.message).join('\n'),
      )
  }
  // 仅去掉程序持有的三个外层字段；原文、条件、例外、步骤、冲突和显式处置一律原样传递。
  const wholeWire = {
    title: canonical.title,
    sections: canonical.sections,
    conflicts: canonical.conflicts,
    unknowns: canonical.unknowns,
    coverage: canonical.coverage,
  }
  const encoded = scrambleMerchandiseBlendEntryReferences(
    wholeWire,
    buildMerchandiseBlendAliases(plan.canonicalInputs),
  )
  return reinstateMerchandiseBlendGroupsResult(encoded, inputs, options)
}

function reachedPartitions(plan: ReturnType<typeof buildGroups>) {
  return buildMerchandiseBlendReachedPartitions(
    plan.groups
      .filter((group) => !plan.retained.has(group.canonical.id))
      .map((group) => ({
        inputFactId: group.canonical.id,
        skuIds: group.canonical.skuIds,
        originalScopes: group.scopes.map((scope) => scope.skuIds),
      })),
  )
}

/** 固定范围的新传输仍核全部真实普通原料；没有可分组图片时也不能发送篡改或缺失的payload。 */
function confirmReachedCargo(
  payload: Record<string, unknown>,
  inputs: MerchandiseEntryFact[],
  plan: ReturnType<typeof buildGroups>,
) {
  if (Object.hasOwn(payload, 'scopedInputs') || !Array.isArray(payload.inputFacts))
    throw new ProductFusionGroupsError(
      'invalid-payload',
      '固定范围传输要求完整inputFacts，不能覆盖已有scopedInputs',
    )
  const ordinary = new Map(
    inputs.filter((input) => !plan.retained.has(input.id)).map((input) => [input.id, input]),
  )
  const seen = new Set<string>()
  const compactRecord = (value: Record<string, unknown>) => ({
    text: value.text,
    kind: value.kind,
    anchors: value.anchors,
    protected: value.protected,
    skuIds: value.skuIds,
    conditions: value.conditions ?? [],
    exceptions: value.exceptions ?? [],
    steps: value.steps ?? [],
  })
  for (const value of payload.inputFacts) {
    if (!value || typeof value !== 'object' || !('id' in value) || typeof value.id !== 'string')
      throw new ProductFusionGroupsError('invalid-payload', '固定范围普通原料缺少精确ID')
    const row = value as Record<string, unknown>
    const input = ordinary.get(value.id)
    if (!input || seen.has(value.id))
      throw new ProductFusionGroupsError(
        'invalid-payload',
        `固定范围普通原料包含重复、未知或程序限制：${value.id}`,
      )
    seen.add(value.id)
    if (
      stableMerchandiseExpertise(compactRecord(row)) !==
      stableMerchandiseExpertise(compactRecord(input as unknown as Record<string, unknown>))
    )
      throw new ProductFusionGroupsError(
        'input-profile-mismatch',
        `固定范围wire正文/限制/范围与真实输入不一致：${value.id}`,
      )
  }
  if (seen.size !== ordinary.size)
    throw new ProductFusionGroupsError('invalid-payload', '固定范围传输缺少本批普通原料')
}

/**
 * 仅把普通inputFacts移动到确定性分区，保留全局F别名和所有未知/来源/人工上下文。
 * 分区由canonical原数组及原scope集合共同证明，不给模型自行选择或混合输出SKU的机会。
 */
export function scrambleMerchandiseBlendReachedGroups<T extends Record<string, unknown>>(
  payload: T,
  inputs: MerchandiseEntryFact[],
  options: MerchandiseBlendGroupsChoice = { pixelResults: [] },
) {
  const plan = buildGroups(inputs, options)
  confirmReachedCargo(payload, inputs, plan)
  const encoded = scrambleMerchandiseBlendGroups(payload, inputs, options)
  const partitions = reachedPartitions(plan)
  const aliasByEntry = new Map(
    Object.entries(plan.aliases.aliasToInputId).map(([alias, id]) => [id, alias]),
  )
  const wire = encoded.messagesPayload as Record<string, unknown>
  if (!Array.isArray(wire.inputFacts))
    throw new ProductFusionGroupsError('invalid-payload', '固定范围缺少编码后的普通原料')
  const byAlias = new Map<string, Record<string, unknown>>()
  for (const value of wire.inputFacts) {
    if (!value || typeof value !== 'object' || !('id' in value) || typeof value.id !== 'string')
      throw new ProductFusionGroupsError('invalid-payload', '固定范围编码普通原料缺少全局别名')
    byAlias.set(value.id, value as Record<string, unknown>)
  }
  const scopedInputs = partitions.map((partition) => ({
    id: partition.id,
    skuIds: [...partition.skuIds],
    originalScopes: partition.originalScopes.map((scope) => [...scope]),
    inputFacts: partition.inputFactIds.map((id) => {
      const input = byAlias.get(aliasByEntry.get(id)!)
      if (!input)
        throw new ProductFusionGroupsError('invalid-payload', `固定范围缺少编码原料：${id}`)
      return input
    }),
  }))
  // 只移除这一项已完整移动的普通原料；其他未知字段与metadata原样保留，不做白名单裁剪。
  const noticeCargo = {
    ...Object.fromEntries(Object.entries(wire).filter(([key]) => key !== 'inputFacts')),
    scopedInputs,
  }
  return {
    messagesPayload: noticeCargo,
    contextFingerprint: digest({
      version: merchandiseBlendReachedWireRevision,
      groupedContext: encoded.contextFingerprint,
      partitions,
    }),
    hasGroups: encoded.hasGroups,
  }
}

/** 新入口不消费任何旧wire；分区范围填入后仍走原v1完整关系及同像素范围展开校验。 */
export function reinstateMerchandiseBlendReachedGroupsResult(
  raw: unknown,
  inputs: MerchandiseEntryFact[],
  options: MerchandiseBlendGroupsChoice = { pixelResults: [] },
): MerchandiseExpertiseBundle {
  const plan = buildGroups(inputs, options)
  const canonical = reinstateMerchandiseBlendReachedResult(
    raw,
    plan.canonicalInputs,
    reachedPartitions(plan),
  )
  const wholeWire = {
    title: canonical.title,
    sections: canonical.sections,
    conflicts: canonical.conflicts,
    unknowns: canonical.unknowns,
    coverage: canonical.coverage,
  }
  return reinstateMerchandiseBlendGroupsResult(
    scrambleMerchandiseBlendEntryReferences(wholeWire, plan.aliases),
    inputs,
    options,
  )
}
