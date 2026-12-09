import { createHash } from 'node:crypto'
import { extname } from 'node:path'
import type { ExpertiseOrigin, ExpertiseOriginLocator } from '../../src/shared/contracts/expertise'
import type { ExpertiseVault } from './vault'
export const bringDigest = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex')
// A file name at the same selected destination denotes a replacement document. Bytes are versions,
// never identity. Original registrations remain immutable and retain their own file metadata.
export interface BringDocument {
  key: string
  label: string
  targets: string[]
  productRows: boolean
  lease: string | null
  partKeys: string[]
}
export function logicalPosition(locator: ExpertiseOriginLocator) {
  return Object.entries(locator)
    .filter(([key]) => !['assetId', 'imageAssetId'].includes(key))
    .sort(([a], [b]) => a.localeCompare(b))
}
export function partIdentityMark(
  label: string,
  target: string | undefined,
  locator: ExpertiseOriginLocator,
  merchandiseRow = false,
) {
  return bringDigest([label, target ?? '', merchandiseRow ? [] : logicalPosition(locator)])
}
export function originalBlobType(name: string) {
  const extension = extname(name).toLowerCase()
  const mimeType =
    (
      {
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.gif': 'image/gif',
        '.webp': 'image/webp',
        '.bmp': 'image/bmp',
        '.pdf': 'application/pdf',
        '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        '.csv': 'text/csv',
        '.json': 'application/json',
        '.txt': 'text/plain',
        '.md': 'text/markdown',
      } as Record<string, string>
    )[extension] ?? 'application/octet-stream'
  return { name, extension, mimeType }
}
export function documentOrigins(repo: ExpertiseVault, storeId: string, document: BringDocument) {
  return repo
    .listSources({ storeId })
    .filter(
      (source) =>
        source.label === document.label &&
        repo.getMetadata(`cleared-source:${source.id}`) !== '1' &&
        source.locator.assetId &&
        (document.productRows || document.targets.includes(source.bindingId ?? '')),
    )
}
export function originPartIdentityMark(
  repo: ExpertiseVault,
  source: ExpertiseOrigin,
  merchandiseRows: boolean,
) {
  const target =
    merchandiseRows && source.bindingId
      ? repo.getBinding(source.bindingId)?.productId
      : source.bindingId
  return partIdentityMark(source.label, target, source.locator, merchandiseRows)
}
export function invalidateDetachedParts(
  repo: ExpertiseVault,
  storeId: string,
  documents: BringDocument[],
) {
  for (const document of documents) {
    const retained = new Set<string>()
    for (const source of documentOrigins(repo, storeId, document)) {
      const key = originPartIdentityMark(repo, source, document.productRows)
      const current = document.partKeys.includes(key) && !retained.has(key)
      retained.add(key)
      if (source.removed || current) continue
      repo.saveSource({
        id: source.id,
        expectedRevision: source.revision,
        storeId: source.storeId,
        bindingId: source.bindingId,
        kind: source.kind,
        label: source.label,
        text: source.text,
        locator: source.locator,
        assetIds: source.assetIds,
        removed: true,
      })
    }
  }
}
