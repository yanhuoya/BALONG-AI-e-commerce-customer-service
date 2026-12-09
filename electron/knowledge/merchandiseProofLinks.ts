import type {
  MerchandiseEntryFact,
  MerchandiseExpertiseBundle,
} from '../../src/shared/contracts/merchandiseExpertise'
import { merchandiseRetainedUnknownInputs } from '../../src/shared/knowledge/merchandiseReach'

export const merchandiseProofLinksRevision = 'product-evidence-links-v1-location-only'

export type MerchandiseProofEntryLink = Omit<MerchandiseEntryFact, 'id'> & { inputFactId: string }
export interface MerchandiseProofRegion {
  index: number
  count: number
}
export interface MerchandiseProofPictureFit {
  ordinaryInputFactId: string
  resultId: string
  imageSha256: string
  /** 现行image evidence没有普通观察的区域字段，不能从正文或步骤号猜区域匹配。 */
  regionRelation: 'unavailable'
  unknownRegion?: MerchandiseProofRegion
  ordinaryEvidenceIndexes: number[]
  unknownEvidenceIndexes: number[]
}
export interface MerchandiseProofUnknownNominee {
  inputFactId: string
  /** 同像素同原SKU集合仅是审查候选，不证明未知内容在语义上适用于该事实。 */
  matches: MerchandiseProofPictureFit[]
}
export interface MerchandiseFactProofLinks {
  factId: string
  ordinaryRefs: MerchandiseProofEntryLink[]
  retainedUnknownRefs: MerchandiseProofEntryLink[]
  sameImageUnknownCandidates: MerchandiseProofUnknownNominee[]
  missingInputFactIds: string[]
  ambiguousInputFactIds: string[]
}
export interface MerchandiseProofLinks {
  purpose: 'evidence-location-only'
  semanticApproval: false
  facts: MerchandiseFactProofLinks[]
}

type PictureLocation = { resultId: string; imageSha256: string; evidenceIndexes: number[] }
const pictureTokenKey = (outcomeIdent: string, sha: string) => JSON.stringify([outcomeIdent, sha])
const reachTokenKey = (input: MerchandiseEntryFact) => JSON.stringify([...input.skuIds].sort())

function pictureLocations(input: MerchandiseEntryFact): Map<string, PictureLocation> {
  const locations = new Map<string, PictureLocation>()
  input.evidence.forEach((evidence, index) => {
    if (evidence.kind !== 'image') return
    const key = pictureTokenKey(evidence.resultId, evidence.imageSha256)
    const location = locations.get(key) ?? {
      resultId: evidence.resultId,
      imageSha256: evidence.imageSha256,
      evidenceIndexes: [],
    }
    location.evidenceIndexes.push(index)
    locations.set(key, location)
  })
  return locations
}

/** 只识别程序投影位于完整未知开头的定位格式，不搜索正文内的引用、步骤或模型自述。 */
function unknownRegion(input: MerchandiseEntryFact): MerchandiseProofRegion | undefined {
  if (input.kind !== 'image') return undefined
  const match = /^图片待核实限制：原图第([1-9]\d*)\/([1-9]\d*)区域：/u.exec(input.text)
  if (!match) return undefined
  const index = Number(match[1]),
    count = Number(match[2])
  return Number.isSafeInteger(index) && Number.isSafeInteger(count) && index <= count
    ? { index, count }
    : undefined
}

function entryLink(input: MerchandiseEntryFact): MerchandiseProofEntryLink {
  // 独立副本让调用者不能借审查索引改写JSON真源；缺省限制字段仍保持缺省，不制造空数组。
  const { id, ...original } = structuredClone(input)
  return { inputFactId: id, ...original }
}

/**
 * 为模型逐条核查真实来源提供纯定位索引；不新增依据、不改关联、不判passed。
 * 原始包仍须完整提供：候选按同resultId+像素SHA及同原SKU集合列举，不能据此套用未知。
 * 现行公共契约没有普通观察的tile/region，故永远显式标记区域关系未知，不能声称跨区域匹配。
 */
export function assembleMerchandiseProofLinks(
  content: MerchandiseExpertiseBundle,
): MerchandiseProofLinks {
  const byIdent = new Map<string, MerchandiseEntryFact[]>()
  for (const input of content.inputs) {
    const rows = byIdent.get(input.id) ?? []
    rows.push(input)
    byIdent.set(input.id, rows)
  }
  const retained = new Set(
    merchandiseRetainedUnknownInputs(content.inputs).map((input) => input.id),
  )
  const unknownLocations = new Map<
    string,
    { input: MerchandiseEntryFact; location: PictureLocation; order: number }[]
  >()
  content.inputs.forEach((input, order) => {
    // 重复真实ID无法定位唯一原料；不得任选一条未知来限制事实。
    if (!retained.has(input.id) || byIdent.get(input.id)!.length !== 1) return
    for (const [key, location] of pictureLocations(input)) {
      const scoped = JSON.stringify([reachTokenKey(input), key])
      const rows = unknownLocations.get(scoped) ?? []
      rows.push({ input, location, order })
      unknownLocations.set(scoped, rows)
    }
  })
  return {
    purpose: 'evidence-location-only',
    semanticApproval: false,
    facts: content.sections.flatMap((section) =>
      section.facts.map((fact) => {
        const ordinaryRefs: MerchandiseProofEntryLink[] = []
        const retainedUnknownRefs: MerchandiseProofEntryLink[] = []
        const missingEntryFactIds: string[] = [],
          ambiguousEntryFactIds: string[] = []
        const candidates = new Map<
          string,
          { candidate: MerchandiseProofUnknownNominee; order: number }
        >()
        for (const id of fact.inputFactIds) {
          const rows = byIdent.get(id)
          if (!rows) {
            missingEntryFactIds.push(id)
            continue
          }
          if (rows.length !== 1) {
            ambiguousEntryFactIds.push(id)
            continue
          }
          const input = rows[0]!
          if (retained.has(id)) {
            retainedUnknownRefs.push(entryLink(input))
            continue
          }
          ordinaryRefs.push(entryLink(input))
          for (const [key, ordinary] of pictureLocations(input))
            for (const unknown of unknownLocations.get(
              JSON.stringify([reachTokenKey(input), key]),
            ) ?? []) {
              const group = candidates.get(unknown.input.id) ?? {
                candidate: { inputFactId: unknown.input.id, matches: [] },
                order: unknown.order,
              }
              const region = unknownRegion(unknown.input)
              group.candidate.matches.push({
                ordinaryInputFactId: id,
                resultId: ordinary.resultId,
                imageSha256: ordinary.imageSha256,
                regionRelation: 'unavailable',
                ...(region ? { unknownRegion: region } : {}),
                ordinaryEvidenceIndexes: [...ordinary.evidenceIndexes],
                unknownEvidenceIndexes: [...unknown.location.evidenceIndexes],
              })
              candidates.set(unknown.input.id, group)
            }
        }
        return {
          factId: fact.id,
          ordinaryRefs,
          retainedUnknownRefs,
          sameImageUnknownCandidates: [...candidates.values()]
            .sort((a, b) => a.order - b.order)
            .map((row) => row.candidate),
          missingInputFactIds: missingEntryFactIds,
          ambiguousInputFactIds: ambiguousEntryFactIds,
        }
      }),
    ),
  }
}
