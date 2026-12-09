import {
  readFileSync,
  openSync,
  closeSync,
  readSync,
  fstatSync,
  mkdtempSync,
  mkdirSync,
  existsSync,
  copyFileSync,
  renameSync,
  rmSync,
  writeFileSync,
  realpathSync,
} from 'node:fs'
import { join, basename, toNamespacedPath } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { assertExpertiseInscriberHalted } from './lifecycle'
import {
  assertNoInterruptedExpertiseReinstate,
  reinstateIntentLabel,
  syncExpertiseBlob,
  syncExpertiseFolder,
} from './reinstateIntent'
import type {
  ExpertiseReserveManifest,
  ExpertiseOrigin,
  ExpertiseRevision,
  ExpertiseRecord,
  MerchandiseTie,
} from '../../src/shared/contracts/expertise'
import { expertiseRequire } from './nodeHauler'
import { extractReserveZip, writeReserveZip } from './reserveZip'
import { affixExpertiseDepot, buildExpertiseStill, expertiseDatabaseBlobs } from './depot'
import { blendFamily, familyClosure, familyBlendMode } from './reserveReach'
import { blendShop, shopClosure } from './reserveShopReach'
import { merchandiseTrainingBlockPrefix } from './merchandiseTrainingBlock'
import {
  confirmMerchandiseBundleReserve,
  retainMerchandiseBundleAuthority,
  merchandiseBundleReserveRevision,
} from './merchandiseBundle'
import {
  expertiseSketchSchema,
  expertiseOriginEntrySchema,
  merchandiseTieEntrySchema,
  canonicalMerchandiseEntrySchema,
} from '../../src/shared/contracts/expertise'
const { DatabaseSync } = expertiseRequire('node:sqlite') as typeof import('node:sqlite')
const reachFieldsSchema = {
  storeIds: z.array(z.string()),
  bindingIds: z.array(z.string()),
  dependencyBindingIds: z.array(z.string()),
  originalFiles: z.array(z.string()),
}
const reachSchema = z.union([
  z
    .object({
      kind: z.literal('family'),
      canonicalId: z.string().min(1),
      ...reachFieldsSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('store'),
      storeId: z.string().min(1),
      ...reachFieldsSchema,
    })
    .strict(),
])
const manifestSchema = z
  .object({
    version: z.union([z.literal(1), z.literal(2)]),
    createdAt: z.number().nonnegative(),
    revision: z.number().int().nonnegative(),
    scope: reachSchema.optional(),
    files: z
      .array(
        z
          .object({
            path: z.string().regex(/^(knowledge\.sqlite|assets\/[a-f0-9]{64})$/),
            sha256: z.string().regex(/^[a-f0-9]{64}$/),
            size: z.number().int().nonnegative(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()
// 导出的备份是通用 ZIP（见 reserveZip.ts），条目为 manifest.json、knowledge.sqlite、
// assets/<sha256>。早期版本的备份是自定义容器：8 字节签名、uint32 清单长度、UTF-8 清单，
// 随后按清单顺序堆放文件字节。那份格式只保留读取分支，用于打开用户此前导出的文件；
// 新的导出不再产生它。
const legacyContainerSignature = Buffer.from('BALONG001')
const ceilingManifestBytes = 16 * 1024 * 1024
/** ZIP 备份里允许出现的条目：清单、数据库和按 sha256 命名的附件，其它一律拒绝。 */
const reserveEntryName = /^(manifest\.json|knowledge\.sqlite|assets\/[a-f0-9]{64})$/

function skimExactly(fd: number, buffer: Buffer) {
  for (let offset = 0; offset < buffer.length; ) {
    const count = readSync(fd, buffer, offset, buffer.length - offset, null)
    if (!count) throw Error('备份文件不完整')
    offset += count
  }
}

function copyBytes(source: number, destination: number, size: number) {
  const buffer = Buffer.allocUnsafe(Math.min(size, 1024 * 1024))
  while (size > 0) {
    const chunk = buffer.subarray(0, Math.min(size, buffer.length))
    skimExactly(source, chunk)
    writeFileSync(destination, chunk)
    size -= chunk.length
  }
}

export function dumpReachedReserveBlob(directory: string, destination: string) {
  const manifest = inspectExpertiseReserve(directory)
  if (!manifest.scope) throw Error('请选择本店或同款备份')
  const header = Buffer.from(JSON.stringify(manifest))
  if (header.length > ceilingManifestBytes) throw Error('备份清单过大')
  const partial = destination + '.' + randomUUID() + '.partial'
  try {
    writeReserveZip(partial, [
      { name: 'manifest.json', data: header },
      ...manifest.files.map((file) => ({ name: file.path, source: join(directory, file.path) })),
    ])
    for (let copy = 1; ; copy++) {
      const candidate = copy === 1 ? destination : destination.replace(/\.zip$/i, ` (${copy}).zip`)
      try {
        closeSync(openSync(candidate, 'wx', 0o600))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue
        throw error
      }
      try {
        renameSync(partial, candidate)
      } catch (error) {
        rmSync(candidate, { force: true })
        throw error
      }
      return candidate
    }
  } finally {
    rmSync(partial, { force: true })
  }
}

/** 读取早期自定义容器备份；只服务于升级前导出的文件。 */
function unpackLegacyReserveBlob(filename: string, directory: string) {
  const fd = openSync(filename, 'r')
  try {
    const prefix = Buffer.alloc(12)
    skimExactly(fd, prefix)
    const length = prefix.readUInt32BE(8)
    if (!prefix.subarray(0, 8).equals(legacyContainerSignature) || length > ceilingManifestBytes)
      throw Error('不是有效的巴龙知识库备份')
    const header = Buffer.alloc(length)
    skimExactly(fd, header)
    const manifest = manifestSchema.parse(JSON.parse(header.toString('utf8')))
    if (
      !manifest.scope ||
      manifest.files.reduce((n, f) => n + f.size, 12 + length) !== fstatSync(fd).size
    )
      throw Error('备份内容不完整')
    mkdirSync(join(directory, 'assets'))
    for (const file of manifest.files) {
      const output = openSync(join(directory, file.path), 'wx', 0o600)
      try {
        copyBytes(fd, output, file.size)
      } finally {
        closeSync(output)
      }
    }
    writeFileSync(join(directory, 'manifest.json'), header)
  } finally {
    closeSync(fd)
  }
}

export function unpackReachedReserveBlob(filename: string, parent: string) {
  mkdirSync(parent, { recursive: true })
  const directory = mkdtempSync(join(parent, 'scoped-'))
  try {
    if (looksLikeZip(filename)) {
      extractReserveZip(filename, directory, (name) => reserveEntryName.test(name))
    } else {
      unpackLegacyReserveBlob(filename, directory)
    }
    inspectExpertiseReserve(directory)
    return directory
  } catch (error) {
    rmSync(directory, { recursive: true, force: true })
    throw error
  }
}

/** ZIP 以 PK\x03\x04 开头；据此区分通用备份与早期的自定义容器。 */
function looksLikeZip(filename: string) {
  const fd = openSync(filename, 'r')
  try {
    const head = Buffer.alloc(4)
    const count = readSync(fd, head, 0, 4, 0)
    return count === 4 && head.readUInt32LE(0) === 0x04034b50
  } finally {
    closeSync(fd)
  }
}

/** Main-process path API only. Restore callers stop jobs and dispose the repository first. */
export function inspectExpertiseReserve(reserveFolder: string): ExpertiseReserveManifest {
  const manifest = manifestSchema.parse(
    JSON.parse(readFileSync(join(reserveFolder, 'manifest.json'), 'utf8')),
  )
  if (
    manifest.files.filter((file) => file.path === 'knowledge.sqlite').length !== 1 ||
    new Set(manifest.files.map((file) => file.path)).size !== manifest.files.length
  )
    throw Error('备份清单重复或缺少数据库')
  for (const file of manifest.files) {
    const bytes = readFileSync(join(reserveFolder, file.path))
    if (
      bytes.length !== file.size ||
      createHash('sha256').update(bytes).digest('hex') !== file.sha256
    )
      throw Error('备份hash校验失败')
    if (file.path.startsWith('assets/') && file.path !== `assets/${file.sha256}`)
      throw Error('附件地址与hash不符')
  }
  // Node 24 supports readOnly; the project's Node 22 declaration predates that option.
  const skimChoice = { open: true, readOnly: true }
  const probe = new DatabaseSync(
    toNamespacedPath(join(reserveFolder, 'knowledge.sqlite')),
    skimChoice,
  )
  try {
    const integrity = probe.prepare('PRAGMA integrity_check').get() as { integrity_check: string }
    if (
      integrity.integrity_check !== 'ok' ||
      probe.prepare('PRAGMA foreign_key_check').all().length
    )
      throw Error('备份数据库关系校验失败')
    const schema = probe
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('canonical','bindings','sources','entries','entry_versions','metadata','assets')",
      )
      .all()
    if (schema.length !== 7) throw Error('备份数据库格式不兼容')
    for (const row of probe.prepare('SELECT id,body FROM canonical').all() as {
      id: string
      body: string
    }[]) {
      const canonical = JSON.parse(
        row.body,
      ) as import('../../src/shared/contracts/expertise').CanonicalMerchandise
      const { revision, updatedAt, ...input } = canonical
      canonicalMerchandiseEntrySchema.parse(input)
      if (
        canonical.id !== row.id ||
        !Number.isInteger(revision) ||
        revision < 1 ||
        !Number.isFinite(updatedAt)
      )
        throw Error('商品版本无效')
    }
    for (const row of probe.prepare('SELECT * FROM bindings').all() as {
      id: string
      canonical_id: string
      store_id: string
      product_id: string
      sku_id: string
      active: number
      body: string
    }[]) {
      const binding = JSON.parse(
        row.body,
      ) as import('../../src/shared/contracts/expertise').MerchandiseTie
      const { revision, updatedAt, active, ...input } = binding
      merchandiseTieEntrySchema.parse(input)
      if (
        binding.id !== row.id ||
        binding.canonicalId !== row.canonical_id ||
        binding.storeId !== row.store_id ||
        binding.productId !== row.product_id ||
        binding.skuId !== row.sku_id ||
        Number(active) !== row.active ||
        !Number.isInteger(revision) ||
        revision < 1 ||
        !Number.isFinite(updatedAt)
      )
        throw Error('商品物理身份校验失败')
    }
    const referenced = probe.prepare('SELECT body FROM assets').all() as { body: string }[]
    for (const row of referenced) {
      const asset = z
        .object({ sha256: z.string().regex(/^[a-f0-9]{64}$/) })
        .passthrough()
        .parse(JSON.parse(row.body))
      if (!manifest.files.some((file) => file.path === `assets/${asset.sha256}`))
        throw Error('备份缺少附件')
    }
    for (const row of probe.prepare('SELECT id,revision,body FROM source_versions').all() as {
      id: string
      revision: number
      body: string
    }[]) {
      const source = JSON.parse(String(row.body)) as ExpertiseOrigin
      const { revision, hash, updatedAt, ...input } = source
      expertiseOriginEntrySchema.parse(input)
      if (
        source.id !== row.id ||
        revision !== row.revision ||
        typeof hash !== 'string' ||
        typeof updatedAt !== 'number'
      )
        throw Error('来源版本不完整')
      if (
        source.bindingId &&
        !probe
          .prepare('SELECT id FROM bindings WHERE id=? AND store_id=?')
          .get(source.bindingId, source.storeId)
      )
        throw Error('历史来源关联不存在')
      const digest = createHash('sha256')
        .update(
          JSON.stringify({
            text: source.text,
            locator: source.locator,
            assetIds: source.assetIds,
            ...(source.removed ? { removed: true } : {}),
          }),
        )
        .digest('hex')
      if (digest !== hash) throw Error('来源内容hash不一致')
      for (const assetId of [
        ...source.assetIds,
        source.locator.assetId,
        source.locator.imageAssetId,
      ].filter((id): id is string => Boolean(id)))
        if (!probe.prepare('SELECT id FROM assets WHERE id=?').get(assetId))
          throw Error('历史来源附件缺失')
    }
    for (const row of probe.prepare('SELECT id,revision,body FROM entry_versions').all() as {
      id: string
      revision: number
      body: string
    }[]) {
      const version = JSON.parse(String(row.body)) as ExpertiseRevision
      const { revision, updatedAt, ...input } = version
      expertiseSketchSchema.parse(input)
      if (version.id !== row.id || revision !== row.revision || typeof updatedAt !== 'number')
        throw Error('知识版本不完整')
      if (
        (version.scope.kind === 'canonical' &&
          !probe.prepare('SELECT id FROM canonical WHERE id=?').get(version.scope.canonicalId)) ||
        (version.scope.kind === 'binding' &&
          !probe.prepare('SELECT id FROM bindings WHERE id=?').get(version.scope.bindingId))
      )
        throw Error('历史知识范围缺失')
      for (const ref of version.sourceRefs)
        if (
          !probe
            .prepare('SELECT id FROM source_versions WHERE id=? AND revision=?')
            .get(ref.sourceId, ref.revision)
        )
          throw Error('历史知识引用缺失')
      for (const assetId of version.answerImageIds ?? []) {
        if (
          !probe
            .prepare(
              "SELECT id FROM assets WHERE id=? AND json_extract(body,'$.mimeType') LIKE 'image/%'",
            )
            .get(assetId)
        )
          throw Error('历史问答图片缺失')
      }
      const pictureIdent = version.modelEvidence?.imageAssetId
      if (pictureIdent && !probe.prepare('SELECT id FROM assets WHERE id=?').get(pictureIdent))
        throw Error('历史图像依据缺失')
    }
    for (const row of probe.prepare('SELECT id,body FROM sources').all() as {
      id: string
      body: string
    }[]) {
      const source = JSON.parse(row.body) as ExpertiseOrigin
      const saved = probe
        .prepare('SELECT body FROM source_versions WHERE id=? AND revision=?')
        .get(source.id, source.revision) as { body: string } | undefined
      if (source.id !== row.id || saved?.body !== row.body) throw Error('当前来源与历史不一致')
    }
    const assessSchema = z
      .object({
        id: z.string().min(1),
        entry_id: z.string().min(1),
        revision: z.number().int().positive(),
        at: z.number().int().nonnegative(),
        reason: z.enum([
          'human-review',
          'legacy-preserved',
          'manual-correction',
          'shop-policy',
          'shop-policy-edit',
        ]),
      })
      .strict()
    for (const raw of probe.prepare('SELECT * FROM reviews').all()) {
      const parsed = assessSchema.safeParse(raw)
      if (!parsed.success) throw Error('审核记录格式无效')
      const row = parsed.data
      if (
        !probe
          .prepare('SELECT id FROM entry_versions WHERE id=? AND revision=? AND reviewed=1')
          .get(row.entry_id, row.revision)
      )
        throw Error('审核记录引用不存在')
    }
    if (
      probe
        .prepare(
          'SELECT id FROM entry_versions v WHERE reviewed NOT IN (0,1) OR (reviewed=1 AND NOT EXISTS(SELECT 1 FROM reviews r WHERE r.entry_id=v.id AND r.revision=v.revision)) LIMIT 1',
        )
        .get()
    )
      throw Error('历史已审核版本缺少有效审核记录')
    for (const row of probe.prepare('SELECT body FROM entries').all() as { body: string }[]) {
      const entry = JSON.parse(String(row.body)) as ExpertiseRecord
      if (
        entry.approved &&
        !probe
          .prepare('SELECT id FROM entry_versions WHERE id=? AND revision=? AND reviewed=1')
          .get(entry.id, entry.approved.revision)
      )
        throw Error('已发布知识缺少审核版本')
      for (const version of [entry.draft, ...(entry.approved ? [entry.approved] : [])]) {
        const saved = probe
          .prepare('SELECT body FROM entry_versions WHERE id=? AND revision=?')
          .get(version.id, version.revision) as { body: string } | undefined
        if (!saved || saved.body !== JSON.stringify(version))
          throw Error('当前知识与历史版本不一致')
      }
    }
    confirmMerchandiseBundleReserve(probe)
    if (manifest.version === 1 && merchandiseBundleReserveRevision(probe) === 2)
      throw Error('备份包含商品知识包，必须使用v2格式')
    if (manifest.scope) {
      const scope = manifest.scope
      const alike = (a: string[], b: string[]) =>
        JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())
      const assertIds = (table: string, expected: Set<string>, key = 'id') => {
        const actual = probe.prepare(`SELECT DISTINCT ${key} AS id FROM ${table}`).all() as {
          id: string
        }[]
        if (actual.length !== expected.size || actual.some((row) => !expected.has(row.id)))
          throw Error('备份范围包含无关商品或资料')
      }
      if (scope.kind === 'family') {
        const closure = familyClosure(probe, scope.canonicalId)
        for (const [table, ids] of [
          ['canonical', closure.canonicals],
          ['bindings', closure.bindings],
          ['sources', closure.sources],
          ['entries', closure.liveEntryIds],
          ['assets', closure.assets],
        ] as const)
          assertIds(table, ids)
        const stores = (
          probe.prepare('SELECT store_id,id FROM bindings').all() as {
            store_id: string
            id: string
          }[]
        )
          .filter((row) => closure.primaryBindings.has(row.id))
          .map((row) => row.store_id)
        if (
          !alike(scope.bindingIds, [...closure.primaryBindings]) ||
          !alike(scope.storeIds, [...new Set(stores)]) ||
          !alike(
            scope.dependencyBindingIds,
            [...closure.bindings].filter((id) => !closure.primaryBindings.has(id)),
          )
        )
          throw Error('备份范围清单与实际资料不一致')
      } else {
        const closure = shopClosure(probe, scope.storeId)
        for (const [table, ids] of [
          ['canonical', closure.canonicals],
          ['bindings', closure.bindings],
          ['sources', closure.sources],
          ['entries', closure.liveEntryIds],
          ['assets', closure.assets],
        ] as const)
          assertIds(table, ids)
        // A store archive may contain dependency identities only for evidence, never extra
        // histories, reviews or metadata from another shop.
        assertIds('entry_versions', closure.entries)
        assertIds('source_versions', closure.sources)
        for (const row of probe.prepare('SELECT entry_id FROM reviews').all() as {
          entry_id: string
        }[])
          if (!closure.entries.has(row.entry_id)) throw Error('备份范围包含无关审核记录')
        const metadata = probe.prepare('SELECT key FROM metadata').all() as { key: string }[]
        if (
          !alike(
            metadata
              .map((row) => row.key)
              .filter(
                (key) =>
                  !key.startsWith(merchandiseTrainingBlockPrefix) ||
                  !closure.primaryBindings.has(key.slice(merchandiseTrainingBlockPrefix.length)),
              ),
            [...closure.metadataKeys],
          )
        )
          throw Error('备份范围包含无关元信息')
        for (const table of ['jobs', 'misses', 'legacy_products', 'legacy_intents'])
          if (probe.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get())
            throw Error('本店备份不得包含任务、待学问题或旧账号数据')
        const assets = (
          probe.prepare('SELECT id,body FROM assets').all() as { id: string; body: string }[]
        ).map((row) => ({
          id: row.id,
          asset: JSON.parse(
            row.body,
          ) as import('../../src/shared/contracts/expertise').ExpertiseArtifact,
        }))
        const expectedBlobs = [...new Set(assets.map((row) => `assets/${row.asset.sha256}`))]
        const actualBlobs = manifest.files
          .filter((file) => file.path.startsWith('assets/'))
          .map((file) => file.path)
        if (!alike(expectedBlobs, actualBlobs)) throw Error('本店备份附件清单与实际资料不一致')
        if (
          !alike(
            scope.originalFiles,
            assets.map((row) => row.asset.name),
          )
        )
          throw Error('本店备份原件清单与实际资料不一致')
        if (
          !alike(scope.bindingIds, [...closure.primaryBindings]) ||
          !alike(scope.storeIds, [scope.storeId]) ||
          !alike(
            scope.dependencyBindingIds,
            [...closure.bindings].filter((id) => !closure.primaryBindings.has(id)),
          )
        )
          throw Error('本店备份范围清单与实际资料不一致')
      }
    }
  } finally {
    probe.close()
  }
  return manifest
}
export function expertiseReserveReach(reserveFolder: string) {
  const skimChoice = { open: true, readOnly: true },
    db = new DatabaseSync(toNamespacedPath(join(reserveFolder, 'knowledge.sqlite')), skimChoice)
  try {
    return {
      stores: (
        db.prepare('SELECT DISTINCT store_id FROM bindings').all() as {
          store_id: string
        }[]
      )
        .map((r) => r.store_id)
        .sort(),
      activeStores: (
        db.prepare('SELECT DISTINCT store_id FROM bindings WHERE active=1').all() as {
          store_id: string
        }[]
      ).map((row) => row.store_id),
      bindings: (db.prepare('SELECT body FROM bindings').all() as { body: string }[]).map(
        (r) => JSON.parse(r.body) as import('../../src/shared/contracts/expertise').MerchandiseTie,
      ),
      originalFiles: (
        db.prepare("SELECT value FROM metadata WHERE key LIKE 'original-file:%'").all() as {
          value: string
        }[]
      ).map((r) => z.object({ name: z.string() }).parse(JSON.parse(r.value)).name),
    }
  } finally {
    db.close()
  }
}
/** Both databases are read-only. The cached plan is pinned to the live repository revision. */
export function expertiseReinstateImpact(
  reserveFolder: string,
  currentFolder: string,
  canonicalId?: string,
  storeId?: string,
) {
  const skimChoice = { open: true, readOnly: true }
  const source = new DatabaseSync(
    toNamespacedPath(join(reserveFolder, 'knowledge.sqlite')),
    skimChoice,
  )
  const target = new DatabaseSync(
    toNamespacedPath(join(currentFolder, 'knowledge.sqlite')),
    skimChoice,
  )
  const rows = <T>(db: InstanceType<typeof DatabaseSync>, table: string): T[] =>
    (db.prepare(`SELECT body FROM ${table}`).all() as { body: string }[]).map(
      (row) => JSON.parse(row.body) as T,
    )
  try {
    affixExpertiseDepot(target, currentFolder)
    const originTie = rows<MerchandiseTie>(source, 'bindings'),
      currentTie2 = rows<MerchandiseTie>(target, 'bindings')
    const incomingEntries = rows<ExpertiseRecord>(source, 'entries'),
      currentEntries = rows<ExpertiseRecord>(target, 'entries')
    const originOrigins = rows<ExpertiseOrigin>(source, 'sources'),
      currentOrigins = rows<ExpertiseOrigin>(target, 'sources')
    if (storeId) {
      const incoming = shopClosure(source, storeId)
      const incomingTie = originTie.filter((b) => incoming.primaryBindings.has(b.id))
      const currentShopTie = currentTie2.filter((b) => b.storeId === storeId)
      const physical = (binding: MerchandiseTie) =>
        JSON.stringify([binding.storeId, binding.productId, binding.skuId])
      const incomingPhysical = new Set(incomingTie.map(physical))
      const deactivatedTie = currentShopTie.filter(
        (binding) => !incomingPhysical.has(physical(binding)),
      )
      const currentTieIds = new Set(currentShopTie.map((b) => b.id))
      const currentCanonicals = new Set(currentShopTie.map((b) => b.canonicalId))
      const owned = (entry: ExpertiseRecord) =>
        [entry.draft, ...(entry.approved ? [entry.approved] : [])].some((version) => {
          const scope = version.scope
          return scope.kind === 'store'
            ? scope.storeId === storeId
            : scope.kind === 'template'
              ? scope.storeIds.includes(storeId)
              : scope.kind === 'binding'
                ? currentTieIds.has(scope.bindingId)
                : currentCanonicals.has(scope.canonicalId)
        })
      const incomingRecordIds = new Set(incomingEntries.map((entry) => entry.id))
      const detachedEntries = currentEntries.filter(
        (entry) => owned(entry) && !incomingRecordIds.has(entry.id),
      )
      const stores = new Set([storeId])
      for (const binding of originTie)
        if (incoming.bindings.has(binding.id) && !incoming.primaryBindings.has(binding.id))
          stores.add(binding.storeId)
      return {
        restoredBindings: incomingTie,
        deactivatedBindings: deactivatedTie,
        removedBindings: [],
        stores: [...stores].sort(),
        restoredEntries: incomingEntries.length,
        removedEntries: detachedEntries.length,
        restoredSources: originOrigins.length,
        removedSources: 0,
      }
    }
    const incomingTie = originTie,
      incomingOrigins = originOrigins
    const family = canonicalId ? familyBlendMode(target, source, canonicalId) : undefined
    const incomingIds = new Set(incomingTie.map((b) => b.id)),
      incomingRecordIds = new Set(incomingEntries.map((e) => e.id)),
      incomingOriginIds = new Set(incomingOrigins.map((s) => s.id))
    const deactivatedTie = family
      ? currentTie2.filter(
          (b) =>
            family.old?.primaryBindings.has(b.id) && !family.incoming.primaryBindings.has(b.id),
        )
      : []
    const detachedTie = family ? [] : currentTie2.filter((b) => !incomingIds.has(b.id))
    const detachedEntries = currentEntries.filter(
      (e) => !incomingRecordIds.has(e.id) && (!family || family.replaceableEntries.has(e.id)),
    )
    const affectedCurrentEntries = family
      ? currentEntries.filter((e) => family.replaceableEntries.has(e.id))
      : currentEntries
    const detachedOrigins = family ? [] : currentOrigins.filter((s) => !incomingOriginIds.has(s.id))
    const allTie = [...incomingTie, ...currentTie2]
    const stores = new Set(
      [...incomingTie, ...deactivatedTie, ...detachedTie].map((b) => b.storeId),
    )
    for (const source of [...incomingOrigins, ...(family ? [] : currentOrigins)])
      stores.add(source.storeId)
    for (const entry of [...incomingEntries, ...affectedCurrentEntries])
      for (const version of [entry.draft, ...(entry.approved ? [entry.approved] : [])]) {
        const scope = version.scope
        if (scope.kind === 'store') stores.add(scope.storeId)
        else if (scope.kind === 'template') scope.storeIds.forEach((id) => stores.add(id))
        else
          for (const b of allTie.filter((b) =>
            scope.kind === 'binding'
              ? b.id === scope.bindingId
              : b.canonicalId === scope.canonicalId,
          ))
            stores.add(b.storeId)
      }
    if (!family)
      for (const db of [source, target])
        for (const table of ['jobs', 'misses'])
          for (const row of rows<{ storeId: string }>(db, table)) stores.add(row.storeId)
    return {
      restoredBindings: incomingTie,
      deactivatedBindings: deactivatedTie,
      removedBindings: detachedTie,
      stores: [...stores].sort(),
      restoredEntries: incomingEntries.length,
      removedEntries: detachedEntries.length,
      restoredSources: incomingOrigins.length,
      removedSources: detachedOrigins.length,
    }
  } finally {
    target.close()
    source.close()
  }
}
export function reinstateExpertiseReserve(options: {
  directory: string
  backupDirectory: string
}): ExpertiseReserveManifest {
  assertExpertiseInscriberHalted(options.directory)
  assertNoInterruptedExpertiseReinstate(options.directory)
  const manifest = inspectExpertiseReserve(options.backupDirectory)
  mkdirSync(options.directory, { recursive: true })
  // All replacement paths are generated under the resolved account root, never marker input.
  options = { ...options, directory: realpathSync(options.directory) }
  const staged = join(options.directory, `knowledge-restore-${randomUUID()}.sqlite`)
  try {
    const currentFolder = join(options.directory, 'knowledge.sqlite')
    if (manifest.scope) {
      // A store archive is a delta over the live account. Copying it would import the foreign
      // dependency identities and could make B's evidence appear to be A's own.
      if (manifest.scope.kind === 'store' && !existsSync(currentFolder))
        throw Error('当前知识库不存在，无法安全核对本店恢复依赖')
      if (existsSync(currentFolder)) {
        const current = new DatabaseSync(toNamespacedPath(currentFolder))
        try {
          affixExpertiseDepot(current, options.directory)
          buildExpertiseStill(current, staged)
        } finally {
          current.close()
        }
        const skimChoice = { open: true, readOnly: true }
        const target = new DatabaseSync(toNamespacedPath(staged)),
          source = new DatabaseSync(
            toNamespacedPath(join(options.backupDirectory, 'knowledge.sqlite')),
            skimChoice,
          )
        try {
          if (manifest.scope.kind === 'family')
            blendFamily(target, source, manifest.scope.canonicalId)
          else blendShop(target, source, manifest.scope.storeId)
        } finally {
          target.close()
          source.close()
        }
      } else copyFileSync(join(options.backupDirectory, 'knowledge.sqlite'), staged)
    } else copyFileSync(join(options.backupDirectory, 'knowledge.sqlite'), staged)
    // 仅修改暂存副本；旧快照没有包数据时保留禁止旧事实兜底的物理商品标记。
    if (existsSync(currentFolder)) {
      const current = new DatabaseSync(toNamespacedPath(currentFolder), { readOnly: true })
      const target = new DatabaseSync(toNamespacedPath(staged))
      try {
        retainMerchandiseBundleAuthority(current, target)
        confirmMerchandiseBundleReserve(target)
      } finally {
        target.close()
        current.close()
      }
    }
  } catch (cause) {
    if (existsSync(staged)) rmSync(staged)
    throw cause
  }
  const archive = join(options.directory, `knowledge-pre-restore-${randomUUID()}`)
  mkdirSync(archive)
  const install = `${staged}.install`
  const intent = join(options.directory, reinstateIntentLabel)
  let replacementBegun = false
  try {
    // Content-addressed assets are additive, so earlier snapshots remain recoverable.
    for (const file of manifest.files.filter((file) => file.path.startsWith('assets/'))) {
      mkdirSync(join(options.directory, 'assets'), { recursive: true })
      copyFileSync(join(options.backupDirectory, file.path), join(options.directory, file.path))
      syncExpertiseBlob(join(options.directory, file.path))
    }
    syncExpertiseBlob(staged)
    copyFileSync(staged, install)
    syncExpertiseBlob(install)
    writeFileSync(
      intent,
      JSON.stringify({
        version: 1,
        archive: basename(archive),
        staged: basename(staged),
        install: basename(install),
      }),
      { flag: 'wx', flush: true, mode: 0o600 },
    )
    syncExpertiseFolder(options.directory)
    replacementBegun = true
    for (const name of expertiseDatabaseBlobs.flatMap((file) => [
      file,
      `${file}-wal`,
      `${file}-shm`,
      `${file}-journal`,
    ])) {
      if (existsSync(join(options.directory, name)))
        renameSync(join(options.directory, name), join(archive, name))
    }
    renameSync(install, join(options.directory, 'knowledge.sqlite'))
    syncExpertiseFolder(archive)
    syncExpertiseFolder(options.directory)
    // Only this completed replacement clears the fixed marker; interrupted work retains all evidence.
    rmSync(intent)
    syncExpertiseFolder(options.directory)
    replacementBegun = false
  } finally {
    if (!replacementBegun && !existsSync(intent)) {
      if (existsSync(staged)) rmSync(staged)
      if (existsSync(install)) rmSync(install)
    }
  }
  return manifest
}
