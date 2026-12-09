import type { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import type {
  ExpertiseArtifact,
  ExpertiseRecord,
  ExpertiseErrand,
  ExpertiseReach,
  ExpertiseOrigin,
  ExpertiseRevision,
  MerchandiseTie,
} from '../../src/shared/contracts/expertise'
import { wipeExpertiseCopy } from './wipe'
import { merchandiseBundleClosure, merchandiseBundleModePrefix } from './merchandiseBundle'
import { merchandiseTrainingBlockPrefix } from './merchandiseTrainingBlock'

const rows = <T>(db: DatabaseSync, table: string): T[] =>
  (db.prepare(`SELECT body FROM ${table}`).all() as { body: string }[]).map(
    (row) => JSON.parse(row.body) as T,
  )

type RecordRevisionRow = { id: string; revision: number; reviewed: number; body: string }

export interface ExpertiseShopEraseOutcome {
  bindings: number
  entries: number
  entryVersions: number
  sources: number
  sourceVersions: number
  assets: number
  jobs: number
  misses: number
  legacyProducts: number
  legacyIntents: number
  assetFiles: string[]
}

const revisionArtifactIds = (version: ExpertiseRevision) => [
  ...(version.answerImageIds ?? []),
  ...(version.modelEvidence?.imageAssetId ? [version.modelEvidence.imageAssetId] : []),
]

const originArtifactIds = (source: ExpertiseOrigin) =>
  [...source.assetIds, source.locator.assetId, source.locator.imageAssetId].filter(
    (id): id is string => typeof id === 'string' && Boolean(id),
  )

const count = (db: DatabaseSync, table: string) =>
  Number(
    (db.prepare(`SELECT count(*) AS value FROM ${table}`).get() as { value: number | bigint })
      .value,
  )

/**
 * Physically removes only data attributable to one store. The existing clear helper
 * first withholds the store's applicability from shared entries and revokes its current
 * evidence; this function then deletes the now-unreferenced store rows instead of
 * leaving tombstones. Canonicals are never deleted, and cross-store evidence retained by
 * another store's current/history rows is kept.
 */
export function eraseShopExpertise(
  db: DatabaseSync,
  directory: string,
  storeId: string,
  now: number,
): ExpertiseShopEraseOutcome {
  const before = {
    bindings: count(db, 'bindings'),
    entries: count(db, 'entries'),
    entryVersions: count(db, 'entry_versions'),
    sources: count(db, 'sources'),
    sourceVersions: count(db, 'source_versions'),
    assets: count(db, 'assets'),
    jobs: count(db, 'jobs'),
    misses: count(db, 'misses'),
    legacyProducts: count(db, 'legacy_products'),
    legacyIntents: count(db, 'legacy_intents'),
  }
  const bindings = rows<MerchandiseTie>(db, 'bindings')
  const own = new Set(bindings.filter((binding) => binding.storeId === storeId).map((b) => b.id))
  const other = new Set(bindings.filter((binding) => !own.has(binding.id)).map((b) => b.id))
  // 本店包历史和像素结果纳入清理。其他店仍在引用的来源与内容寻址附件必须保留。
  const ownBundle = merchandiseBundleClosure(db, own)
  const otherBundle = merchandiseBundleClosure(db, other)
  const orphanCanonicals = new Set(
    bindings
      .filter((binding) => own.has(binding.id))
      .map((binding) => binding.canonicalId)
      .filter(
        (canonicalId) =>
          !bindings.some(
            (binding) =>
              binding.canonicalId === canonicalId && binding.storeId !== storeId && binding.active,
          ),
      ),
  )
  const jobs = rows<ExpertiseErrand>(db, 'jobs').filter((job) => job.storeId === storeId)
  const errandIds = new Set(jobs.map((job) => job.id))
  const legacyIntents = rows<{ id: string; storeIds: string[] }>(db, 'legacy_intents')
  const detachedLegacyIntents = new Set(
    legacyIntents
      .filter(
        (pack) => pack.storeIds.includes(storeId) && pack.storeIds.every((id) => id === storeId),
      )
      .map((pack) => pack.id),
  )

  const reachIsShopOnly = (scope: ExpertiseReach) => {
    if (scope.kind === 'store') return scope.storeId === storeId
    if (scope.kind === 'binding') return own.has(scope.bindingId)
    if (scope.kind === 'template') return scope.storeIds.includes(storeId)
    return orphanCanonicals.has(scope.canonicalId)
  }
  const appliesToAnotherShop = (scope: ExpertiseReach) => {
    if (scope.kind === 'store') return scope.storeId !== storeId
    if (scope.kind === 'binding') return !own.has(scope.bindingId)
    // Empty template is a global/shared draft; it must never be treated as store-only.
    if (scope.kind === 'template')
      return scope.storeIds.length === 0 || scope.storeIds.some((id) => id !== storeId)
    return !orphanCanonicals.has(scope.canonicalId)
  }

  // Only assets reached from this store's own entries/sources can be considered for
  // removal. B's unreferenced uploads have no storeId in the content-addressed table,
  // so a global "orphan" sweep would be unsafe.
  const targetArtifactIds = new Set(ownBundle.assetIds)
  const harvestTargetRevision = (version: ExpertiseRevision | null) => {
    if (!version || !reachIsShopOnly(version.scope)) return
    for (const id of revisionArtifactIds(version)) targetArtifactIds.add(id)
  }
  for (const entry of rows<ExpertiseRecord>(db, 'entries')) {
    harvestTargetRevision(entry.draft)
    harvestTargetRevision(entry.approved)
  }
  for (const row of db.prepare('SELECT body FROM entry_versions').all() as { body: string }[])
    harvestTargetRevision(JSON.parse(row.body) as ExpertiseRevision)
  for (const source of rows<ExpertiseOrigin>(db, 'sources')) {
    if (source.storeId !== storeId && !own.has(source.bindingId ?? '')) continue
    for (const id of originArtifactIds(source)) targetArtifactIds.add(id)
  }
  for (const row of db.prepare('SELECT body FROM source_versions').all() as { body: string }[]) {
    const source = JSON.parse(row.body) as ExpertiseOrigin
    if (source.storeId !== storeId && !own.has(source.bindingId ?? '')) continue
    for (const id of originArtifactIds(source)) targetArtifactIds.add(id)
  }

  // Reuse the reviewed clear semantics instead of inventing a second scope algorithm.
  wipeExpertiseCopy(db, { kind: 'store', storeId }, now)

  const entries = rows<ExpertiseRecord>(db, 'entries')
  const targetRecordIds = new Set<string>()
  for (const entry of entries) {
    const appliesOutside =
      appliesToAnotherShop(entry.draft.scope) ||
      (entry.approved ? appliesToAnotherShop(entry.approved.scope) : false)
    if (!appliesOutside) targetRecordIds.add(entry.id)
  }
  for (const id of targetRecordIds) {
    db.prepare('DELETE FROM reviews WHERE entry_id=?').run(id)
    db.prepare('DELETE FROM entry_versions WHERE id=?').run(id)
    db.prepare('DELETE FROM entries WHERE id=?').run(id)
  }

  // Other-store entries can retain immutable audit history. Only their store-scoped
  // versions are removed here; their remaining versions and evidence stay intact.
  const versions = db
    .prepare('SELECT id,revision,reviewed,body FROM entry_versions')
    .all() as RecordRevisionRow[]
  for (const row of versions) {
    if (targetRecordIds.has(row.id)) continue
    const version = JSON.parse(row.body) as ExpertiseRevision
    if (!reachIsShopOnly(version.scope)) continue
    db.prepare('DELETE FROM entry_versions WHERE id=? AND revision=?').run(row.id, row.revision)
    db.prepare('DELETE FROM reviews WHERE entry_id=? AND revision=?').run(row.id, row.revision)
  }

  const remainingEntries = rows<ExpertiseRecord>(db, 'entries')
  const remainingVersions = db
    .prepare('SELECT id,revision,reviewed,body FROM entry_versions')
    .all() as RecordRevisionRow[]
  const referencedOrigins = new Set(otherBundle.sourceIds)
  for (const entry of remainingEntries)
    for (const version of [entry.draft, entry.approved])
      if (version) for (const ref of version.sourceRefs) referencedOrigins.add(ref.sourceId)
  for (const row of remainingVersions)
    for (const ref of (JSON.parse(row.body) as ExpertiseRevision).sourceRefs)
      referencedOrigins.add(ref.sourceId)

  const detachedOrigins = new Set<string>()
  for (const source of rows<ExpertiseOrigin>(db, 'sources')) {
    if (source.storeId !== storeId && !own.has(source.bindingId ?? '')) continue
    if (referencedOrigins.has(source.id)) continue
    detachedOrigins.add(source.id)
    db.prepare('DELETE FROM source_versions WHERE id=?').run(source.id)
    db.prepare('DELETE FROM sources WHERE id=?').run(source.id)
  }

  // 三库连接约束要求先清来源。被他店审计引用的来源仍需其已停用的绑定。
  const retainedTie = new Set(
    rows<ExpertiseOrigin>(db, 'sources').map((source) => source.bindingId),
  )
  for (const id of own) {
    if (!retainedTie.has(id)) db.prepare('DELETE FROM bindings WHERE id=?').run(id)
    db.prepare('DELETE FROM metadata WHERE key IN (?,?,?,?)').run(
      merchandiseBundleModePrefix + id,
      merchandiseTrainingBlockPrefix + id,
      `product-stage-cache:${id}`,
      `product-organize-baseline:${id}`,
    )
  }
  for (const id of ownBundle.versionIds)
    if (!otherBundle.versionIds.has(id))
      db.prepare('DELETE FROM product_knowledge_versions WHERE id=?').run(id)
  for (const id of ownBundle.imageResultIds)
    if (!otherBundle.imageResultIds.has(id))
      db.prepare('DELETE FROM image_learning_results WHERE id=?').run(id)

  const referencedAssets = new Set(otherBundle.assetIds)
  for (const source of rows<ExpertiseOrigin>(db, 'sources'))
    for (const id of originArtifactIds(source)) referencedAssets.add(id)
  for (const row of db.prepare('SELECT body FROM source_versions').all() as { body: string }[]) {
    const source = JSON.parse(row.body) as ExpertiseOrigin
    for (const id of originArtifactIds(source)) referencedAssets.add(id)
  }
  for (const entry of remainingEntries)
    for (const version of [entry.draft, entry.approved])
      if (version) for (const id of revisionArtifactIds(version)) referencedAssets.add(id)
  for (const row of remainingVersions)
    for (const id of revisionArtifactIds(JSON.parse(row.body) as ExpertiseRevision))
      referencedAssets.add(id)

  const artifactBlobs = new Set<string>()
  const detachedAssets: ExpertiseArtifact[] = []
  for (const asset of rows<ExpertiseArtifact>(db, 'assets')) {
    if (!targetArtifactIds.has(asset.id) || referencedAssets.has(asset.id)) continue
    detachedAssets.push(asset)
    // Keep the digest tombstone until the file unlink succeeds; a retry can then
    // finish the file step even though the asset row is already gone.
    db.prepare('INSERT OR REPLACE INTO metadata VALUES(?,?)').run(
      `purged-asset:${storeId}:${asset.sha256}`,
      '1',
    )
    db.prepare('DELETE FROM assets WHERE id=?').run(asset.id)
  }
  for (const asset of detachedAssets) artifactBlobs.add(join(directory, 'assets', asset.sha256))
  for (const row of db
    .prepare('SELECT key FROM metadata WHERE key LIKE ?')
    .all(`purged-asset:${storeId}:%`) as { key: string }[]) {
    const sha256 = row.key.slice(`purged-asset:${storeId}:`.length)
    if (/^[a-f0-9]{64}$/.test(sha256)) artifactBlobs.add(join(directory, 'assets', sha256))
  }

  for (const id of errandIds) {
    db.prepare('DELETE FROM jobs WHERE id=?').run(id)
    for (const prefix of [
      'learning-rejected-response:',
      'product-learning-rejected:',
      'product-learning-literal-citations:',
    ])
      db.prepare('DELETE FROM metadata WHERE key LIKE ?').run(`${prefix}${id}:%`)
  }
  db.prepare('DELETE FROM metadata WHERE key=?').run(`daily-check:${storeId}`)
  for (const row of db
    .prepare(
      "SELECT key,value FROM metadata WHERE key LIKE 'learning-estimate:%' OR key LIKE 'product-learning-estimate:%'",
    )
    .all() as {
    key: string
    value: string
  }[]) {
    try {
      if ((JSON.parse(row.value) as { storeId?: unknown }).storeId === storeId)
        db.prepare('DELETE FROM metadata WHERE key=?').run(row.key)
    } catch {
      // Leave unrelated or malformed global metadata untouched.
    }
  }
  for (const id of detachedOrigins) {
    db.prepare('DELETE FROM metadata WHERE key IN (?,?)').run(
      `cleared-source:${id}`,
      `legacy-source:${id}`,
    )
  }
  for (const id of own) {
    if (retainedTie.has(id)) continue
    const pictureBatchPrefix = `detail-image-batch:${id}:`
    db.prepare('DELETE FROM metadata WHERE key=? OR substr(key, 1, length(?))=?').run(
      `cleared-binding:${id}`,
      pictureBatchPrefix,
      pictureBatchPrefix,
    )
  }
  for (const id of detachedLegacyIntents)
    db.prepare('DELETE FROM metadata WHERE key=?').run(`legacy-intent-mappings:${id}`)
  // Never remove a shared canonical row or another store's content. The marker only
  // blocks late writes and future resolution for this removed store.
  db.prepare('INSERT OR REPLACE INTO metadata VALUES(?,?)').run(`removed-store:${storeId}`, '1')
  db.prepare('INSERT OR REPLACE INTO metadata VALUES(?,?)').run(`purged-store:${storeId}`, '1')

  return {
    bindings: before.bindings - count(db, 'bindings'),
    entries: before.entries - count(db, 'entries'),
    entryVersions: before.entryVersions - count(db, 'entry_versions'),
    sources: before.sources - count(db, 'sources'),
    sourceVersions: before.sourceVersions - count(db, 'source_versions'),
    assets: before.assets - count(db, 'assets'),
    jobs: before.jobs - count(db, 'jobs'),
    misses: before.misses - count(db, 'misses'),
    legacyProducts: before.legacyProducts - count(db, 'legacy_products'),
    legacyIntents: before.legacyIntents - count(db, 'legacy_intents'),
    assetFiles: [...artifactBlobs],
  }
}

export function expertiseShopReach(scope: ExpertiseReach, storeId: string): boolean {
  if (scope.kind === 'store') return scope.storeId === storeId
  if (scope.kind === 'template') return scope.storeIds.includes(storeId)
  return false
}

export function isShopPurged(db: DatabaseSync, storeId: string): boolean {
  const row = db
    .prepare('SELECT value FROM metadata WHERE key=?')
    .get(`purged-store:${storeId}`) as { value: string } | undefined
  return row?.value === '1'
}

export { revisionArtifactIds }
