import path from 'node:path'
import type {
  ExpertiseArtifact,
  ExpertiseQuotation,
  ExpertiseResolveEntry,
} from '../../src/shared/contracts/expertise'
import type { ExpertiseVault } from './vault'

export interface FittedAnswerGroup {
  readonly citation: ExpertiseQuotation
  readonly storeId: string
  readonly entryId: string
  readonly entryRevision: number
  readonly answer: string
  readonly imageIds: readonly string[]
}

function questionTokenKey(value: string) {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .replace(/^(?:您好|你好)[，,\s]*/u, '')
    .replace(/^(?:请问一下|想问一下|请问)[，,\s]*/u, '')
    .replace(/[?？!！。．~～\s]+$/u, '')
    .replace(/[呀啊呢嘛]+$/u, '')
    .trim()
}

export function buildAnswerGroupDelivery(repo: ExpertiseVault, auditShop: (id: string) => void) {
  const leases = new WeakMap<FittedAnswerGroup, ExpertiseQuotation>()

  function fitAnswerGroup(input: ExpertiseResolveEntry): FittedAnswerGroup | null {
    auditShop(input.storeId)
    if (repo.readOnly) return null
    const key = questionTokenKey(input.query)
    if (!key) return null
    const result = repo.resolveKnowledge({ ...input, query: key, limit: 50, maxCharacters: 60000 })
    // Free-text retrieval also scores answer text. Only an unambiguous configured question
    // is sufficiently specific to deliver media from a single answer group.
    if (result.omitted) return null
    const matches = result.citations.filter((citation) => {
      const version = repo.getEntry(citation.entryId)?.approved
      return (
        version && [version.question, ...version.keywords].some((v) => questionTokenKey(v) === key)
      )
    })
    if (matches.length !== 1) return null
    const citation = matches[0]!
    if (citation.scope.kind !== 'store' || citation.scope.storeId !== input.storeId) return null
    const pictureIds = repo.getEntry(citation.entryId)?.approved?.answerImageIds
    if (!pictureIds?.length || !repo.validateCitations([citation]).valid) return null
    const group = Object.freeze({
      storeId: input.storeId,
      entryId: citation.entryId,
      entryRevision: citation.entryRevision,
      answer: citation.answer,
      imageIds: Object.freeze([...pictureIds]),
      citation: structuredClone(citation),
    })
    leases.set(group, citation)
    return group
  }

  function answerGroupCurrent(group: FittedAnswerGroup) {
    try {
      auditShop(group.storeId)
      const citation = leases.get(group)
      return !!citation && !repo.readOnly && repo.validateCitations([citation]).valid
    } catch {
      return false
    }
  }

  function skimAnswerGroupPicture(group: FittedAnswerGroup, index: number) {
    if (!answerGroupCurrent(group)) throw Error('问答已更新，请重新匹配')
    const id = group.imageIds[index]
    const asset = id && repo.row<ExpertiseArtifact>('assets', id)
    if (!asset || !asset.mimeType.startsWith('image/')) throw Error('问答图片不可用')
    return {
      filename: path.basename(asset.name),
      mimeType: asset.mimeType,
      base64: Buffer.from(repo.readAsset(asset.id)).toString('base64'),
    }
  }
  return {
    matchAnswerGroup: fitAnswerGroup,
    answerGroupCurrent,
    readAnswerGroupImage: skimAnswerGroupPicture,
  }
}
