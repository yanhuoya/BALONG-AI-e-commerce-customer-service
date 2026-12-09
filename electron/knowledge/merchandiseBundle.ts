import { createHash, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { platformMerchandiseParticularSchema } from '../../src/shared/contracts/platformMerchandise'
import { z } from 'zod'
import type { ExpertiseVault } from './vault'
import type {
  ExpertiseOrigin,
  ExpertiseRevision,
  MerchandiseTie,
} from '../../src/shared/contracts/expertise'
import {
  pictureStudyOutcomeSchema,
  merchandisePictureAnglesFrameFingerprint,
  merchandiseExpertiseBundleSchema,
  merchandiseExpertiseConfirmationSchema,
  merchandiseBundleSketchEntrySchema,
  merchandiseBundleAskSchema,
  type PictureStudyOutcome,
  type MerchandiseEntryFact,
  type MerchandiseExpertiseProof,
  type MerchandiseExpertiseHold,
  type MerchandiseExpertiseBundle,
  type MerchandiseExpertiseProjection,
  type MerchandiseExpertiseRevision,
  type MerchandiseBundleSketchEntry,
  type MerchandiseBundleAsk,
  type MerchandiseBundleMode,
  type MerchandiseBundleScreen,
} from '../../src/shared/contracts/merchandiseExpertise'
import {
  paintMerchandiseExpertise,
  stableMerchandiseExpertise,
  confirmMerchandiseExpertiseStructure,
} from '../../src/shared/knowledge/merchandiseBundle'

export const merchandiseBundleModePrefix = 'product-package:'
const pictureDerivativeArtifactIds = (image: PictureStudyOutcome) => [
  ...(image.tileAssetIds ?? []),
  ...(image.tileViewAssetIds?.flat() ?? []),
]
/** 派生视图必须仍有真实PNG资产，不能让备份只保留描述而丢失本次模型实际看到的图。 */
function assertPictureDerivativeAssets(
  image: PictureStudyOutcome,
  artifactFor: (id: string) => { mimeType: string } | null,
) {
  for (const id of pictureDerivativeArtifactIds(image))
    if (artifactFor(id)?.mimeType !== 'image/png') throw Error('图片理解派生视图资产缺失或不是PNG')
}
function pictureDerivativeFingerprint(db: DatabaseSync, image: PictureStudyOutcome) {
  const artifactFingerprint = (id: string) => {
    const row = db.prepare('SELECT body FROM assets WHERE id=?').get(id) as
      | { body: string }
      | undefined
    return row ? (JSON.parse(row.body) as { sha256: string }).sha256 : null
  }
  return stableMerchandiseExpertise({
    tiles: (image.tileAssetIds ?? []).map(artifactFingerprint),
    views: (image.tileViewAssetIds ?? []).map((views) => views.map(artifactFingerprint)),
  })
}
/** hash由程序产生，模型或界面传入的覆盖率不能代替此内容指纹。 */
export const merchandiseExpertiseFingerprint = (value: unknown) =>
  createHash('sha256').update(stableMerchandiseExpertise(value)).digest('hex')
export const merchandiseProtectedFactFingerprint = (
  fact: import('../../src/shared/contracts/merchandiseExpertise').MerchandiseExpertiseFact,
) =>
  merchandiseExpertiseFingerprint({
    text: fact.text,
    conditions: fact.conditions,
    exceptions: fact.exceptions,
    steps: fact.steps,
    skuIds: [...fact.skuIds].sort(),
    protected: fact.protected,
  })

/** 结构化字段用语义路径；自由文字可用连续原文片段，内容未变时无需跟随整份来源失效。 */
export function merchandiseOriginWorth(
  source: ExpertiseOrigin,
  path: readonly (string | number)[] = [],
  quote?: string,
): unknown {
  let value: unknown = path.length ? (JSON.parse(source.text) as unknown) : source.text
  for (const key of path) {
    // SKU/属性数组用真实业务键定位，新增或重排项目不应改变其他事实的依据。
    const picker2 = typeof key === 'string' ? /^@(skuId|name)=(.*)$/u.exec(key) : null
    if (Array.isArray(value) && picker2) {
      const expected = decodeURIComponent(picker2[2]!)
      const matches = value.filter(
        (item: unknown) =>
          !!item && typeof item === 'object' && Reflect.get(item, picker2[1]!) === expected,
      )
      if (matches.length !== 1) throw Error('来源业务字段缺失或不唯一')
      value = matches[0]
      continue
    }
    if (!value || typeof value !== 'object' || !Object.hasOwn(value, key))
      throw Error('来源字段不存在')
    value = Reflect.get(value, key)
  }
  if (quote !== undefined) {
    if (typeof value !== 'string' || !value.includes(quote)) throw Error('来源原文片段已变化')
    return quote
  }
  return value
}

const modeSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    draftVersionId: z.string().nullable(),
    publishedVersionId: z.string().nullable(),
    authoritative: z.boolean(),
    withdrawn: z.boolean(),
  })
  .strict()
  .refine(
    (state) =>
      !(state.withdrawn && state.publishedVersionId) &&
      (!state.publishedVersionId || state.authoritative),
    '知识包发布指针与停用/权威状态不一致',
  )
const fallbackDefaultMode = (): MerchandiseBundleMode => ({
  revision: 0,
  draftVersionId: null,
  publishedVersionId: null,
  authoritative: false,
  withdrawn: false,
})
const certificateSchema = z
  .object({
    id: z.string().min(1),
    at: z.number().int().nonnegative(),
    mode: z.literal('manual'),
    draftVersionId: z.string().min(1),
    contentHash: z.string().min(1),
    inputFingerprint: z.string().min(1),
    previousPublishedVersionId: z.string().nullable(),
    restoredFromVersionId: z.string().optional(),
    manualEdits: z.boolean().optional(),
    priorValidationVersionId: z.string().optional(),
    protectedChangesFromVersionId: z.string().optional(),
    protectedChangedFactIds: z.array(z.string()).optional(),
  })
  .strict()
export const merchandiseExpertiseRevisionSchema = z
  .object({
    id: z.string().min(1),
    bindingId: z.string().min(1),
    storeId: z.string().min(1),
    productId: z.string().min(1),
    phase: z.enum(['draft', 'published']),
    inputFingerprint: z.string().min(1),
    contentHash: z.string().min(1),
    identityFingerprint: z.string().optional(),
    imageScopes: z
      .array(z.object({ skuId: z.string(), hashes: z.array(z.string()) }).strict())
      .optional(),
    content: merchandiseExpertiseBundleSchema,
    validation: merchandiseExpertiseConfirmationSchema,
    createdAt: z.number().int().nonnegative(),
    review: certificateSchema.nullable(),
    editedFromVersionId: z.string().optional(),
  })
  .strict()

export const merchandiseBundleTablesSql = `
  CREATE TABLE IF NOT EXISTS image_learning_results(id TEXT PRIMARY KEY,cache_key TEXT NOT NULL,body TEXT NOT NULL) STRICT;
  CREATE INDEX IF NOT EXISTS image_learning_cache ON image_learning_results(cache_key);
  CREATE INDEX IF NOT EXISTS image_learning_hash ON image_learning_results(json_extract(body,'$.contentHash'));
  CREATE TABLE IF NOT EXISTS product_knowledge_versions(id TEXT PRIMARY KEY,binding_id TEXT NOT NULL,body TEXT NOT NULL) STRICT;
  CREATE INDEX IF NOT EXISTS product_knowledge_binding ON product_knowledge_versions(binding_id);
`

/** 单写者事务与不可变版本复用现有仓储；只按当前商品读取，缓存最多48个投影。 */
export function buildMerchandiseBundleVault(
  repo: ExpertiseVault,
  db: DatabaseSync,
  now: () => number,
) {
  const projections = new Map<string, MerchandiseExpertiseProjection>()
  const projectionExpiry = new Map<string, number>()
  const rendered = new Map<string, string>()
  let projectionBytes = 0,
    renderedBytes = 0
  const projectionAllowance = 8 * 1024 * 1024,
    renderedAllowance = 4 * 1024 * 1024
  let cachedRevisionNo = -1
  const getMode = (bindingId: string): MerchandiseBundleMode => {
    const raw = repo.getMetadata(merchandiseBundleModePrefix + bindingId)
    return raw ? modeSchema.parse(JSON.parse(raw)) : fallbackDefaultMode()
  }
  const binding = (id: string, requireLive = true) => {
    const value = repo.getBinding(id)
    if (!value || value.skuId || (requireLive && !value.active))
      throw Error('商品根绑定不存在或已解除')
    return value
  }
  const version = (id: string | null): MerchandiseExpertiseRevision | null => {
    if (!id) return null
    const row = db.prepare('SELECT body FROM product_knowledge_versions WHERE id=?').get(id) as
      | { body: string }
      | undefined
    return row ? merchandiseExpertiseRevisionSchema.parse(JSON.parse(row.body)) : null
  }
  const inscribeRevision = (value: MerchandiseExpertiseRevision) => {
    const checked = merchandiseExpertiseRevisionSchema.parse(value)
    db.prepare('INSERT INTO product_knowledge_versions VALUES(?,?,?)').run(
      checked.id,
      checked.bindingId,
      JSON.stringify(checked),
    )
    return checked
  }
  const setMode = (
    bindingId: string,
    expectedRevision: number,
    patch: Partial<MerchandiseBundleMode>,
  ) => {
    const old = getMode(bindingId)
    if (old.revision !== expectedRevision)
      throw Error('revision conflict：商品知识包已更新，请刷新')
    const next = { ...old, ...patch, revision: old.revision + 1 }
    repo.setMetadata(merchandiseBundleModePrefix + bindingId, JSON.stringify(next))
    return next
  }
  const currentOrigins = (root: MerchandiseTie) => {
    return (
      db
        .prepare(
          `SELECT s.body FROM sources s JOIN bindings b ON b.id=s.binding_id
      WHERE b.store_id=? AND b.product_id=? AND b.active=1 AND COALESCE(json_extract(s.body,'$.removed'),0)=0
      AND NOT EXISTS(SELECT 1 FROM metadata m WHERE m.key='cleared-source:'||s.id AND m.value='1')`,
        )
        .all(root.storeId, root.productId) as { body: string }[]
    ).map((row) => JSON.parse(row.body) as ExpertiseOrigin)
  }
  const currentSkuIds = (root: MerchandiseTie, sources = currentOrigins(root)) => {
    const liveSkus = new Set(
      (
        db
          .prepare(
            "SELECT sku_id FROM bindings WHERE store_id=? AND product_id=? AND active=1 AND sku_id<>''",
          )
          .all(root.storeId, root.productId) as { sku_id: string }[]
      ).map((row) => row.sku_id),
    )
    for (const source of sources
      .filter((item) => item.bindingId === root.id && item.label === '平台静态资料')
      .reverse())
      try {
        const value = JSON.parse(source.text) as { skus?: { skuId?: string }[] }
        if (Array.isArray(value.skus))
          return value.skus.flatMap((sku) =>
            sku.skuId && liveSkus.has(sku.skuId) ? [sku.skuId] : [],
          )
      } catch {
        /* 无法核对的旧来源不能声明SKU适用范围。 */
      }
    return []
  }
  const identityMarkFingerprint = (root: MerchandiseTie, sources = currentOrigins(root)) => {
    let title = root.title
    for (const source of sources
      .filter((item) => item.bindingId === root.id && item.label === '平台静态资料')
      .reverse())
      try {
        const data = JSON.parse(source.text) as { title?: string }
        if (data.title) {
          title = data.title
          break
        }
      } catch {
        /* 没有可验证静态标题时使用物理绑定标题。 */
      }
    return merchandiseExpertiseFingerprint([
      root.productId,
      title.normalize('NFKC').replace(/\s+/gu, '').toLocaleLowerCase(),
    ])
  }
  function serviceExpiry(
    input: MerchandiseEntryFact,
    root: MerchandiseTie,
    sources: ExpertiseOrigin[],
  ) {
    const serviceProof = input.evidence.filter(
      (evidence) =>
        evidence.kind === 'source' &&
        (input.kind === 'service' ||
          sources.some(
            (source) => source.id === evidence.sourceId && source.label === '平台服务与配送资料',
          )),
    )
    if (input.kind !== 'service' && !serviceProof.length) return Infinity
    if (!serviceProof.length) return 0
    let expiresAt = Infinity
    for (const evidence of serviceProof) {
      if (evidence.kind !== 'source') return 0
      const source = sources.find((item) => item.id === evidence.sourceId)
      if (!source) return 0
      try {
        const service = JSON.parse(source.text) as Record<string, unknown>
        let capturedAt = typeof service.capturedAt === 'number' ? service.capturedAt : 0
        const field = evidence.path[0]
        if (field !== 'shipping' && field !== 'serviceCommitments') return 0
        // 同值重采不修订服务来源，改从本轮完整快照中取得可核对的真实时间。
        for (const candidate of sources.filter(
          (item) =>
            item.bindingId === root.id &&
            item.kind === 'platform' &&
            item.label !== '平台服务与配送资料',
        )) {
          let raw: unknown
          try {
            raw = JSON.parse(candidate.text)
          } catch {
            continue
          }
          const checked = platformMerchandiseParticularSchema.safeParse(raw)
          if (
            !checked.success ||
            checked.data.productId !== root.productId ||
            checked.data.detailStatus !== 'complete'
          )
            continue
          const coverage =
            field === 'shipping'
              ? checked.data.collectionCoverage?.shipping
              : checked.data.collectionCoverage?.services
          if (!coverage || coverage.status === 'unavailable') continue
          try {
            if (
              merchandiseExpertiseFingerprint(
                merchandiseOriginWorth(candidate, evidence.path, evidence.quote),
              ) === evidence.fingerprint
            )
              capturedAt = Math.max(capturedAt, checked.data.capturedAt)
          } catch {
            /* 完整快照不含同一业务字段时不能借用它的时间。 */
          }
        }
        if (!capturedAt || capturedAt > now() + 60000) return 0
        expiresAt = Math.min(expiresAt, capturedAt + repo.getSettings().dynamicTtlMinutes * 60000)
      } catch {
        return 0
      }
    }
    return expiresAt
  }
  function pictureScopes(root: MerchandiseTie, sources = currentOrigins(root)) {
    const grouped = new Map<string, Set<string>>()
    for (const source of sources.filter((item) =>
      item.label.startsWith('平台商品图片学习资料：'),
    )) {
      const target = source.bindingId ? repo.getBinding(source.bindingId) : null
      if (!target?.active) continue
      const hashes = grouped.get(target.skuId) ?? new Set<string>()
      try {
        const image = (
          JSON.parse(source.text) as {
            image?: { assetId?: string; sha256?: string; download_status?: string }
          }
        ).image
        const actual = image?.assetId ? repo.row<{ sha256: string }>('assets', image.assetId) : null
        hashes.add(
          image?.download_status === 'saved' && actual && actual.sha256 === image.sha256
            ? actual.sha256
            : `unavailable:${source.id}`,
        )
      } catch {
        hashes.add(`unavailable:${source.id}`)
      }
      grouped.set(target.skuId, hashes)
    }
    return [...grouped]
      .map(([skuId, hashes]) => ({ skuId, hashes: [...hashes].sort() }))
      .sort((a, b) => (a.skuId < b.skuId ? -1 : a.skuId > b.skuId ? 1 : 0))
  }
  function manualApplies(value: ExpertiseRevision, root: MerchandiseTie, skuIds: string[]) {
    const scope = value.scope
    if (scope.kind === 'store') return scope.storeId === root.storeId
    if (scope.kind === 'template') return scope.storeIds.includes(root.storeId)
    if (scope.kind === 'canonical') return scope.canonicalId === root.canonicalId
    const target = repo.getBinding(scope.bindingId)
    return (
      !!target?.active &&
      target.storeId === root.storeId &&
      target.productId === root.productId &&
      (!target.skuId || skuIds.includes(target.skuId))
    )
  }
  function proofCurrent(
    evidence: MerchandiseExpertiseProof,
    input: MerchandiseEntryFact,
    root: MerchandiseTie,
    sources: ExpertiseOrigin[],
    publishingContent?: MerchandiseExpertiseBundle,
  ) {
    if (evidence.kind === 'package') {
      if (
        evidence.bindingId !== root.id ||
        !input.protected ||
        !input.evidence.some((item) => item.kind !== 'package')
      )
        return false
      const historical = version(evidence.versionId)
      const fact = historical?.content.sections
        .flatMap((section) => section.facts)
        .find((item) => item.id === evidence.factId)
      const current = version(getMode(root.id).publishedVersionId)
      const own = merchandiseExpertiseFingerprint({
        text: input.text,
        conditions: input.conditions ?? [],
        exceptions: input.exceptions ?? [],
        steps: input.steps ?? [],
        skuIds: [...input.skuIds].sort(),
        protected: input.protected,
      })
      return (
        historical?.bindingId === root.id &&
        historical.phase === 'published' &&
        !!historical.review &&
        !!fact?.protected &&
        own === evidence.fingerprint &&
        merchandiseProtectedFactFingerprint(fact) === evidence.fingerprint &&
        !!(publishingContent ?? current?.content)?.sections.some((section) =>
          section.facts.some(
            (item) =>
              item.protected && merchandiseProtectedFactFingerprint(item) === evidence.fingerprint,
          ),
        )
      )
    }
    if (evidence.kind === 'manual') {
      const value = repo.getEntry(evidence.entryId)?.approved
      return (
        !!value &&
        value.revision === evidence.revision &&
        value.field === 'fact' &&
        (value.expiresAt === null || value.expiresAt > now()) &&
        manualApplies(value, root, input.skuIds) &&
        merchandiseExpertiseFingerprint({
          question: value.question,
          answer: value.answer,
          scope: value.scope,
        }) === evidence.fingerprint
      )
    }
    if (evidence.kind === 'source') {
      const source = sources.find((item) => item.id === evidence.sourceId)
      if (!source) return false
      try {
        return (
          merchandiseExpertiseFingerprint(
            merchandiseOriginWorth(source, evidence.path, evidence.quote),
          ) === evidence.fingerprint
        )
      } catch {
        return false
      }
    }
    const row = db
      .prepare('SELECT body FROM image_learning_results WHERE id=?')
      .get(evidence.resultId) as { body: string } | undefined
    if (!row) return false
    const result = pictureStudyOutcomeSchema.parse(JSON.parse(row.body))
    if (result.contentHash !== evidence.imageSha256 || result.status !== 'complete') return false
    // 同图可复用像素解释，但当前商品与SKU应用关系必须独立成立，不能借用另一规格的来源。
    return sources.some((source) => {
      if (source.bindingId !== evidence.bindingId) return false
      try {
        const image = (
          JSON.parse(source.text) as {
            image?: { sha256?: string; assetId?: string; download_status?: string }
          }
        ).image
        return (
          image?.download_status === 'saved' &&
          image.sha256 === evidence.imageSha256 &&
          !!image.assetId &&
          source.assetIds.includes(image.assetId) &&
          repo.row<{ sha256: string }>('assets', image.assetId)?.sha256 === evidence.imageSha256
        )
      } catch {
        return false
      }
    })
  }
  function entryCurrent(
    input: MerchandiseEntryFact,
    bindingId: string,
    publishingContent?: MerchandiseExpertiseBundle,
  ) {
    const root = binding(bindingId)
    const sources = currentOrigins(root),
      skus = currentSkuIds(root, sources)
    return (
      input.skuIds.every((id) => skus.includes(id)) &&
      input.evidence.every((item) => proofCurrent(item, input, root, sources, publishingContent))
    )
  }
  function projection(bindingId: string, skuId = ''): MerchandiseExpertiseProjection {
    if (cachedRevisionNo !== repo.revision) {
      projections.clear()
      projectionExpiry.clear()
      projectionBytes = 0
      cachedRevisionNo = repo.revision
    }
    const key = JSON.stringify([bindingId, skuId]),
      cached = projections.get(key)
    if (cached && now() >= (projectionExpiry.get(key) ?? Infinity)) {
      projectionBytes -= Buffer.byteLength(JSON.stringify(cached))
      projections.delete(key)
      projectionExpiry.delete(key)
    } else if (cached) {
      projections.delete(key)
      projections.set(key, cached)
      return structuredClone(cached)
    }
    const state = getMode(bindingId),
      root = repo.getBinding(bindingId)
    const empty = (
      status: MerchandiseExpertiseProjection['status'],
    ): MerchandiseExpertiseProjection => ({
      authoritative: state.authoritative,
      status,
      compactText: '',
      lease: null,
      invalidFacts: [],
      content: null,
    })
    let result: MerchandiseExpertiseProjection
    let nearestExpiry = Infinity
    if (!state.publishedVersionId) result = empty(state.withdrawn ? 'withdrawn' : 'missing')
    else if (
      !root?.active ||
      root.skuId ||
      repo.getMetadata(`removed-store:${root.storeId}`) === '1' ||
      repo.getMetadata(`removed-canonical:${root.canonicalId}`) === '1'
    )
      result = empty('blocked')
    else {
      const published = version(state.publishedVersionId)
      if (
        !published ||
        published.bindingId !== bindingId ||
        published.phase !== 'published' ||
        !published.review
      )
        result = empty('blocked')
      else {
        const content = structuredClone(published.content),
          sources = currentOrigins(root),
          skus = currentSkuIds(root, sources)
        const invalidFacts: MerchandiseExpertiseProjection['invalidFacts'] = []
        const expiredServices = new Set(
          content.inputs
            .filter((input) => {
              const expiry = serviceExpiry(input, root, sources)
              if (expiry > now()) nearestExpiry = Math.min(nearestExpiry, expiry)
              for (const evidence of input.evidence)
                if (evidence.kind === 'manual') {
                  const at = repo.getEntry(evidence.entryId)?.approved?.expiresAt
                  if (at && at > now()) nearestExpiry = Math.min(nearestExpiry, at)
                }
              return expiry <= now()
            })
            .map((input) => input.id),
        )
        const invalidInputs = new Set(
          content.inputs
            .filter(
              (input) =>
                expiredServices.has(input.id) ||
                !input.skuIds.every((id) => skus.includes(id)) ||
                !input.evidence.every((item) => proofCurrent(item, input, root, sources)),
            )
            .map((input) => input.id),
        )
        const selectedUnknownSku =
          !!skuId && (!content.coveredSkuIds.includes(skuId) || !skus.includes(skuId))
        const conflicts = content.conflicts.filter(
          (item) => !skuId || !item.skuIds.length || item.skuIds.includes(skuId),
        )
        // 标题的实质变化可能是同ID换货，程序无法证明身份一致时保守停包；空白/全半角变化不触发。
        const identityMarkChanged =
          !!published.identityFingerprint &&
          published.identityFingerprint !== identityMarkFingerprint(root, sources)
        const previousPicture = new Map(
          (published.imageScopes ?? []).map((item) => [item.skuId, item.hashes]),
        )
        const currentPicture = new Map(
          pictureScopes(root, sources).map((item) => [item.skuId, item.hashes]),
        )
        const changedPictureScopes = [
          ...new Set([...previousPicture.keys(), ...currentPicture.keys()]),
        ].filter(
          (id) =>
            stableMerchandiseExpertise(previousPicture.get(id) ?? []) !==
            stableMerchandiseExpertise(currentPicture.get(id) ?? []),
        )
        // 新图可能加入安全/兼容条件，不能只凭旧叶子映射推断其他事实仍安全。
        const unknownPictureImpact = published.imageScopes
          ? changedPictureScopes.includes('') ||
            (skuId ? changedPictureScopes.includes(skuId) : changedPictureScopes.length > 0)
          : content.inputs.some(
              (input) =>
                input.kind === 'image' &&
                invalidInputs.has(input.id) &&
                (!input.skuIds.length || !skuId || input.skuIds.includes(skuId)),
            )
        const blockedBundle =
          conflicts.some((item) => item.scope === 'package') ||
          selectedUnknownSku ||
          identityMarkChanged ||
          unknownPictureImpact
        const blockedBlock = new Set(
          conflicts.filter((item) => item.scope === 'section').flatMap((item) => item.sectionIds),
        )
        const blockedFacts = new Set(conflicts.flatMap((item) => item.factIds))
        for (const section of content.sections)
          if (
            section.facts.some(
              (fact) =>
                fact.risk === 'high' &&
                (!skuId || !fact.skuIds.length || fact.skuIds.includes(skuId)) &&
                fact.inputFactIds.some((id) => invalidInputs.has(id) && !expiredServices.has(id)),
            )
          )
            blockedBlock.add(section.id)
        for (const section of content.sections)
          section.facts = section.facts.filter((fact) => {
            if (skuId && fact.skuIds.length && !fact.skuIds.includes(skuId)) return false
            const reason = blockedBundle
              ? '商品或当前规格存在阻断限制'
              : blockedBlock.has(section.id) || blockedFacts.has(fact.id)
                ? '知识存在未解决冲突'
                : fact.inputFactIds.some((id) => invalidInputs.has(id))
                  ? fact.inputFactIds.some((id) => expiredServices.has(id))
                    ? '服务资料已过期或缺少有效采集时间'
                    : '来源内容或适用范围已变化'
                  : ''
            if (reason) invalidFacts.push({ factId: fact.id, reason })
            return !reason
          })
        // 不向模型暴露事实ID；原已审核版本仍留在仓储，只有本次有效投影被渲染。
        if (invalidFacts.length)
          content.unknowns.push('部分知识的来源或适用范围已变化，相关内容暂不可用于承诺。')
        if (content.inputs.some((input) => input.kind === 'service'))
          content.unknowns.push(
            '服务与配送内容是采集到的店铺规则，不证明当前订单已执行或当前实时承诺。',
          )
        if (!skuId && content.coveredSkuIds.some((id) => !skus.includes(id)))
          content.unknowns.push('部分规格已变化，请先确认当前具体规格。')
        if (!skuId && skus.some((id) => !content.coveredSkuIds.includes(id)))
          content.unknowns.push('新增规格尚未经过本知识包审核，不得默认套用已有规格知识。')
        const count = content.sections.reduce((total, section) => total + section.facts.length, 0)
        const paintTokenKey = merchandiseExpertiseFingerprint({
          storeId: root.storeId,
          bindingId,
          versionId: published.id,
          skuId,
          title: content.title,
          sections: content.sections,
          unknowns: content.unknowns,
        })
        let compactText = ''
        if (count) {
          compactText = rendered.get(paintTokenKey) ?? paintMerchandiseExpertise(content)
          const oldWordingText = rendered.get(paintTokenKey)
          if (oldWordingText) renderedBytes -= Buffer.byteLength(oldWordingText)
          rendered.delete(paintTokenKey)
          const bytes = Buffer.byteLength(compactText)
          if (bytes <= renderedAllowance) {
            rendered.set(paintTokenKey, compactText)
            renderedBytes += bytes
          }
          while (rendered.size > 48 || renderedBytes > renderedAllowance) {
            const oldest = rendered.keys().next().value!
            renderedBytes -= Buffer.byteLength(rendered.get(oldest)!)
            rendered.delete(oldest)
          }
        }
        const status =
          !count || blockedBundle
            ? 'blocked'
            : invalidFacts.length || conflicts.length
              ? 'limited'
              : 'valid'
        const hold: MerchandiseExpertiseHold = {
          bindingId,
          storeId: root.storeId,
          productId: root.productId,
          skuId,
          publishedVersionId: published.id,
          stateRevision: state.revision,
          projectionHash: merchandiseExpertiseFingerprint(compactText),
        }
        result = {
          authoritative: state.authoritative,
          status,
          compactText,
          lease: hold,
          invalidFacts,
          content,
        }
      }
    }
    const bytes = Buffer.byteLength(JSON.stringify(result))
    // 极大商品仍可按需投影，但不驻留缓存，避免48个大包占满普通商家电脑内存。
    if (bytes <= projectionAllowance) {
      projections.set(key, result)
      projectionExpiry.set(key, nearestExpiry)
      projectionBytes += bytes
    }
    while (projections.size > 48 || projectionBytes > projectionAllowance) {
      const oldest = projections.keys().next().value!
      projectionBytes -= Buffer.byteLength(JSON.stringify(projections.get(oldest)))
      projections.delete(oldest)
      projectionExpiry.delete(oldest)
    }
    return structuredClone(result)
  }
  function read(bindingId: string): MerchandiseBundleScreen {
    const state = getMode(bindingId)
    return {
      state,
      draft: version(state.draftVersionId),
      published: version(state.publishedVersionId),
      projection: projection(bindingId),
    }
  }
  function saveDraft(input: MerchandiseBundleSketchEntry, editedFromRevisionIdent?: string) {
    const checked = merchandiseBundleSketchEntrySchema.parse(input)
    return repo.transaction(() => {
      const root = binding(checked.bindingId)
      if (getMode(root.id).revision !== checked.expectedRevision)
        throw Error('revision conflict：商品知识包已更新')
      const errors = confirmMerchandiseExpertiseStructure(checked.content)
      if (errors.length) throw Error(errors.join('；'))
      if (checked.content.inputs.some((item) => !entryCurrent(item, root.id)))
        throw Error('学习输入来源或规格已变化，草稿未写入')
      const contentHash = merchandiseExpertiseFingerprint(checked.content)
      const value = inscribeRevision({
        id: randomUUID(),
        bindingId: root.id,
        storeId: root.storeId,
        productId: root.productId,
        phase: 'draft',
        inputFingerprint: checked.inputFingerprint,
        identityFingerprint: identityMarkFingerprint(root),
        imageScopes: pictureScopes(root),
        contentHash,
        content: checked.content,
        validation: checked.validation,
        createdAt: now(),
        review: null,
        ...(editedFromRevisionIdent ? { editedFromVersionId: editedFromRevisionIdent } : {}),
      })
      setMode(root.id, checked.expectedRevision, { draftVersionId: value.id })
      return value
    })
  }
  function publish(
    bindingId: string,
    sketchIdent: string,
    expectedRevision: number,
    manualReviewEdits = false,
  ) {
    return repo.transaction(() => {
      const root = binding(bindingId),
        state = getMode(bindingId),
        draft = version(sketchIdent)
      if (state.revision !== expectedRevision || state.draftVersionId !== sketchIdent)
        throw Error('revision conflict：审核草稿已变化')
      if (
        !draft ||
        draft.bindingId !== bindingId ||
        draft.storeId !== root.storeId ||
        draft.productId !== root.productId
      )
        throw Error('审核版本不属于本商品')
      if (draft.identityFingerprint && draft.identityFingerprint !== identityMarkFingerprint(root))
        throw Error('商品身份资料已变化，请重新学习审核')
      if (
        draft.imageScopes &&
        stableMerchandiseExpertise(draft.imageScopes) !==
          stableMerchandiseExpertise(pictureScopes(root))
      )
        throw Error('图片适用范围或内容已变化，请重新学习审核')
      const errors = confirmMerchandiseExpertiseStructure(draft.content)
      if (
        errors.length ||
        draft.content.inputs.some((item) => !entryCurrent(item, bindingId, draft.content))
      )
        throw Error('知识来源或结构已变化，请重新学习审核')
      if (draft.content.conflicts.some((item) => item.scope === 'package'))
        throw Error('重大冲突阻止整包发布')
      const validation = draft.validation
      const current = version(state.publishedVersionId)
      const sameProtectedFact = merchandiseProtectedFactFingerprint
      const nomineeFacts = new Set(
        draft.content.sections.flatMap((section) => section.facts).map(sameProtectedFact),
      )
      const protectedChangedFacts =
        current?.content.sections
          .flatMap((section) => section.facts)
          .filter((fact) => fact.protected && !nomineeFacts.has(sameProtectedFact(fact))) ?? []
      const protectedChanged = protectedChangedFacts.length > 0
      if (protectedChanged && !manualReviewEdits)
        throw Error('当前正式包的人工保护知识被删除或修改，需要明确人工审校确认')
      const prior = draft.editedFromVersionId ? version(draft.editedFromVersionId) : null
      const manualEdits =
        manualReviewEdits &&
        !!prior &&
        prior.bindingId === bindingId &&
        prior.validation.status === 'passed' &&
        stableMerchandiseExpertise(prior.content.inputs) ===
          stableMerchandiseExpertise(draft.content.inputs)
      if (
        !manualEdits &&
        (validation.status !== 'passed' ||
          validation.errors.length ||
          (validation.strategy !== 'quick' && validation.independentChecks < 1) ||
          (validation.checkedContentHash && validation.checkedContentHash !== draft.contentHash) ||
          (validation.checkedInputFingerprint &&
            validation.checkedInputFingerprint !== draft.inputFingerprint))
      )
        throw Error('学习校验未通过，不可发布')
      const at = now(),
        published = inscribeRevision({
          ...draft,
          id: randomUUID(),
          phase: 'published',
          createdAt: at,
          review: {
            id: randomUUID(),
            at,
            mode: 'manual',
            draftVersionId: draft.id,
            contentHash: draft.contentHash,
            inputFingerprint: draft.inputFingerprint,
            previousPublishedVersionId: state.publishedVersionId,
            ...(protectedChanged && current
              ? {
                  protectedChangesFromVersionId: current.id,
                  protectedChangedFactIds: protectedChangedFacts.map((fact) => fact.id),
                }
              : {}),
            ...(manualEdits ? { manualEdits: true, priorValidationVersionId: prior.id } : {}),
          },
        })
      setMode(bindingId, expectedRevision, {
        publishedVersionId: published.id,
        draftVersionId: null,
        authoritative: true,
        withdrawn: false,
      })
      return published
    })
  }
  function withdraw(bindingId: string, expectedRevision: number) {
    return repo.transaction(() => {
      binding(bindingId)
      return setMode(bindingId, expectedRevision, { publishedVersionId: null, withdrawn: true })
    })
  }
  function images(bindingId: string): PictureStudyOutcome[] {
    const root = binding(bindingId),
      hashes = new Set<string>()
    for (const source of currentOrigins(root))
      for (const assetId of source.assetIds) {
        const asset = repo.row<{ sha256: string }>('assets', assetId)
        if (asset) hashes.add(asset.sha256)
      }
    const { draft, published } = read(bindingId)
    const referenced = [draft, published].flatMap(
      (item) =>
        item?.content.inputs.flatMap((input) =>
          input.evidence.flatMap((evidence) =>
            evidence.kind === 'image' ? [evidence.resultId] : [],
          ),
        ) ?? [],
    )
    const rows = (
      db
        .prepare(
          `SELECT body FROM image_learning_results WHERE
      (COALESCE(json_extract(body,'$.contextFingerprint'),'')='' OR
       (json_extract(body,'$.viewMode')='angles-0-90-270' AND json_extract(body,'$.contextFingerprint')=?)) AND
      (json_extract(body,'$.contentHash') IN (SELECT value FROM json_each(?)) OR id IN (SELECT value FROM json_each(?)))
      ORDER BY rowid DESC`,
        )
        .all(
          merchandisePictureAnglesFrameFingerprint,
          JSON.stringify([...hashes]),
          JSON.stringify(referenced),
        ) as { body: string }[]
    ).map((row) => pictureStudyOutcomeSchema.parse(JSON.parse(row.body)))
    const needed = new Set(referenced)
    const shown = new Set<string>()
    return rows.filter((row) => {
      const key = JSON.stringify([row.contentHash, row.viewMode])
      const first = !shown.has(key)
      shown.add(key)
      return first || needed.has(row.id)
    })
  }
  const pictureOutcome2 = {
    get(cacheKey: string): PictureStudyOutcome | null {
      const row = db
        .prepare(
          'SELECT body FROM image_learning_results WHERE cache_key=? ORDER BY rowid DESC LIMIT 1',
        )
        .get(cacheKey) as { body: string } | undefined
      return row ? pictureStudyOutcomeSchema.parse(JSON.parse(row.body)) : null
    },
    put(input: PictureStudyOutcome, options?: { replace?: boolean }): PictureStudyOutcome {
      const result = pictureStudyOutcomeSchema.parse(input)
      return repo.transaction(() => {
        const old = pictureOutcome2.get(result.cacheKey)
        if (old && !options?.replace) return old
        const asset = repo.row<{ sha256: string }>('assets', result.assetId)
        if (!asset || asset.sha256 !== result.contentHash)
          throw Error('图片理解结果的原图hash不一致')
        assertPictureDerivativeAssets(result, (id) => repo.row<{ mimeType: string }>('assets', id))
        db.prepare('INSERT INTO image_learning_results VALUES(?,?,?)').run(
          result.id,
          result.cacheKey,
          JSON.stringify(result),
        )
        return result
      })
    },
  }
  return {
    getState: getMode,
    read,
    images,
    saveDraft,
    publish,
    withdraw,
    project: projection,
    inputCurrent: entryCurrent,
    imageResults: pictureOutcome2,
    cacheStats: () => ({
      projections: projections.size,
      projectionBytes,
      rendered: rendered.size,
      renderedBytes,
    }),
    authoritative: (bindingId: string) => getMode(bindingId).authoritative,
    validateLease(hold: MerchandiseExpertiseHold) {
      const current = projection(hold.bindingId, hold.skuId),
        actual = current.lease
      const valid =
        !!actual &&
        current.compactText.length > 0 &&
        actual.storeId === hold.storeId &&
        actual.productId === hold.productId &&
        actual.publishedVersionId === hold.publishedVersionId &&
        actual.projectionHash === hold.projectionHash
      return { valid, reason: valid ? '' : '商品知识版本、来源或规格已变化' }
    },
    request(raw: MerchandiseBundleAsk): MerchandiseBundleScreen | PictureStudyOutcome[] {
      const input = merchandiseBundleAskSchema.parse(raw),
        bindingId = input.action === 'save' ? input.draft.bindingId : input.bindingId
      if (binding(bindingId).storeId !== input.storeId) throw Error('知识包不属于当前店铺')
      if (input.action === 'images') return images(bindingId)
      if (input.action === 'save') {
        // 外部保存不能伪造独立校验通过状态；正文变化后由学习任务重新出具校验结果。
        const old = read(bindingId).draft
        if (!old) throw Error('请先通过学习创建知识包草稿')
        if (
          stableMerchandiseExpertise(old.content.inputs) !==
            stableMerchandiseExpertise(input.draft.content.inputs) ||
          stableMerchandiseExpertise(old.content.coveredSkuIds) !==
            stableMerchandiseExpertise(input.draft.content.coveredSkuIds) ||
          stableMerchandiseExpertise(old.content.coverage) !==
            stableMerchandiseExpertise(input.draft.content.coverage) ||
          stableMerchandiseExpertise(old.content.conflicts) !==
            stableMerchandiseExpertise(input.draft.content.conflicts)
        )
          throw Error('编辑不可改变来源、覆盖映射、冲突或SKU范围；实值更正请先补充人工知识')
        const oldFacts = new Map(
          old.content.sections.flatMap((section) => section.facts).map((fact) => [fact.id, fact]),
        )
        const nextFacts = input.draft.content.sections.flatMap((section) => section.facts)
        if (
          oldFacts.size !== nextFacts.length ||
          nextFacts.some((fact) => {
            const before = oldFacts.get(fact.id)
            return (
              !before ||
              stableMerchandiseExpertise(before.skuIds) !==
                stableMerchandiseExpertise(fact.skuIds) ||
              stableMerchandiseExpertise(before.inputFactIds) !==
                stableMerchandiseExpertise(fact.inputFactIds)
            )
          })
        )
          throw Error('编辑不可新增、删除知识事实或改变其适用范围')
        const unchanged =
          old &&
          old.contentHash === merchandiseExpertiseFingerprint(input.draft.content) &&
          old.inputFingerprint === input.draft.inputFingerprint
        // 编辑来源与新草稿一并创建；不修改已存在历史，也不冒充修改后的模型校验。
        saveDraft(
          {
            ...input.draft,
            validation: unchanged
              ? old.validation
              : {
                  status: 'pending',
                  strategy: old.validation.strategy,
                  errors: [],
                  independentChecks: 0,
                  repairs: 0,
                  imageRevisits: 0,
                },
          },
          unchanged ? old.editedFromVersionId : (old.editedFromVersionId ?? old.id),
        )
      } else if (input.action === 'publish')
        publish(bindingId, input.draftId, input.expectedRevision, input.manualReviewEdits)
      else if (input.action === 'withdraw') withdraw(bindingId, input.expectedRevision)
      return read(bindingId)
    },
  }
}

const hasMerchandiseBundleTables = (db: DatabaseSync) =>
  !!db
    .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='product_knowledge_versions'")
    .get()
const bundleRows = (db: DatabaseSync) =>
  (db.prepare('SELECT body FROM product_knowledge_versions').all() as { body: string }[]).map(
    (row) => merchandiseExpertiseRevisionSchema.parse(JSON.parse(row.body)),
  )
const pictureRows = (db: DatabaseSync) =>
  (db.prepare('SELECT body FROM image_learning_results').all() as { body: string }[]).map((row) =>
    pictureStudyOutcomeSchema.parse(JSON.parse(row.body)),
  )

/** 范围备份同时保留包历史、原图、像素理解及人工来源，避免看似成功却丢审计依赖。 */
export function merchandiseBundleReserveRevision(db: DatabaseSync): 1 | 2 {
  const gridTallyCount = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('image_learning_results','product_knowledge_versions')",
    )
    .all().length
  if (gridTallyCount === 1) throw Error('商品知识包存储结构不完整')
  if (!hasMerchandiseBundleTables(db)) return 1
  // 新数据必须让仅接受v1的旧恢复器明确拒绝，不能静默丢失包或像素缓存。
  return db.prepare('SELECT 1 FROM product_knowledge_versions LIMIT 1').get() ||
    db.prepare('SELECT 1 FROM image_learning_results LIMIT 1').get() ||
    db
      .prepare('SELECT 1 FROM metadata WHERE key LIKE ? LIMIT 1')
      .get(merchandiseBundleModePrefix + '%')
    ? 2
    : 1
}

export function merchandiseBundleClosure(db: DatabaseSync, bindingIds: Set<string>) {
  const revisionIds = new Set<string>(),
    pictureOutcomeIds = new Set<string>(),
    sourceIds = new Set<string>(),
    recordIds = new Set<string>(),
    assetIds = new Set<string>(),
    extraInfoTokenKey2 = new Set<string>()
  if (!hasMerchandiseBundleTables(db))
    return {
      versionIds: revisionIds,
      imageResultIds: pictureOutcomeIds,
      sourceIds,
      entryIds: recordIds,
      assetIds,
      metadataKeys: extraInfoTokenKey2,
    }
  const allOrigins = (
    db.prepare('SELECT body FROM sources UNION ALL SELECT body FROM source_versions').all() as {
      body: string
    }[]
  ).map((row) => JSON.parse(row.body) as ExpertiseOrigin)
  for (const source of allOrigins)
    if (source.bindingId && bindingIds.has(source.bindingId))
      for (const id of source.assetIds) assetIds.add(id)
  for (const version of bundleRows(db).filter((item) => bindingIds.has(item.bindingId))) {
    revisionIds.add(version.id)
    for (const input of version.content.inputs)
      for (const evidence of input.evidence) {
        if (evidence.kind === 'manual') recordIds.add(evidence.entryId)
        else if (evidence.kind !== 'package') {
          sourceIds.add(evidence.sourceId)
          if (evidence.kind === 'image') pictureOutcomeIds.add(evidence.resultId)
        }
      }
  }
  for (const row of db.prepare('SELECT body FROM entry_versions').all() as { body: string }[]) {
    const entry = JSON.parse(row.body) as ExpertiseRevision
    if (recordIds.has(entry.id)) for (const ref of entry.sourceRefs) sourceIds.add(ref.sourceId)
  }
  // 尚未融合的已完成识图也属于本商品素材，备份后不应重新付费才能找回。
  for (const image of pictureRows(db))
    if (
      pictureOutcomeIds.has(image.id) ||
      ((!image.contextFingerprint ||
        (image.viewMode === 'angles-0-90-270' &&
          image.contextFingerprint === merchandisePictureAnglesFrameFingerprint)) &&
        assetIds.has(image.assetId))
    ) {
      pictureOutcomeIds.add(image.id)
      assetIds.add(image.assetId)
      for (const id of pictureDerivativeArtifactIds(image)) assetIds.add(id)
    }
  for (const id of bindingIds)
    if (db.prepare('SELECT key FROM metadata WHERE key=?').get(merchandiseBundleModePrefix + id))
      extraInfoTokenKey2.add(merchandiseBundleModePrefix + id)
  return {
    versionIds: revisionIds,
    imageResultIds: pictureOutcomeIds,
    sourceIds,
    entryIds: recordIds,
    assetIds,
    metadataKeys: extraInfoTokenKey2,
  }
}

export function pruneMerchandiseBundle(
  db: DatabaseSync,
  closure: ReturnType<typeof merchandiseBundleClosure>,
) {
  if (!hasMerchandiseBundleTables(db)) return
  for (const [table, ids] of [
    ['product_knowledge_versions', closure.versionIds],
    ['image_learning_results', closure.imageResultIds],
  ] as const)
    for (const row of db.prepare(`SELECT id FROM ${table}`).all() as { id: string }[])
      if (!ids.has(row.id)) db.prepare(`DELETE FROM ${table} WHERE id=?`).run(row.id)
}

/** 新表可选，保持旧备份可读；一旦存在则校验全部内容、审核证书及引用闭包。 */
export function confirmMerchandiseBundleReserve(db: DatabaseSync) {
  const gridTallyCount = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('image_learning_results','product_knowledge_versions')",
    )
    .all().length
  if (gridTallyCount === 1) throw Error('商品知识包存储结构不完整')
  if (!hasMerchandiseBundleTables(db)) {
    if (
      db.prepare("SELECT 1 FROM metadata WHERE key='product-pack-storage-v1' AND value='1'").get()
    )
      throw Error('备份商品知识包表缺失')
    return
  }
  if (
    !db
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='image_learning_results'")
      .get()
  )
    throw Error('图片理解结果表缺失')
  const images = new Map(pictureRows(db).map((item) => [item.id, item]))
  for (const row of db.prepare('SELECT id,cache_key,body FROM image_learning_results').all() as {
    id: string
    cache_key: string
    body: string
  }[]) {
    const image = images.get(row.id)
    const asset =
      image &&
      (db.prepare('SELECT body FROM assets WHERE id=?').get(image.assetId) as
        | { body: string }
        | undefined)
    if (
      !image ||
      image.cacheKey !== row.cache_key ||
      !asset ||
      (JSON.parse(asset.body) as { sha256: string }).sha256 !== image.contentHash
    )
      throw Error('图片理解缓存身份或资产hash不一致')
    assertPictureDerivativeAssets(image, (id) => {
      const row = db.prepare('SELECT body FROM assets WHERE id=?').get(id) as
        | { body: string }
        | undefined
      return row ? (JSON.parse(row.body) as { mimeType: string }) : null
    })
  }
  const versions = new Map(bundleRows(db).map((item) => [item.id, item]))
  for (const row of db
    .prepare('SELECT id,binding_id,body FROM product_knowledge_versions')
    .all() as { id: string; binding_id: string; body: string }[]) {
    const value = versions.get(row.id)
    const owner =
      value &&
      (db.prepare('SELECT body FROM bindings WHERE id=?').get(value.bindingId) as
        | { body: string }
        | undefined)
    const binding = owner ? (JSON.parse(owner.body) as MerchandiseTie) : null
    if (
      !value ||
      row.binding_id !== value.bindingId ||
      !binding ||
      binding.skuId ||
      binding.storeId !== value.storeId ||
      binding.productId !== value.productId ||
      value.contentHash !== merchandiseExpertiseFingerprint(value.content) ||
      confirmMerchandiseExpertiseStructure(value.content).length
    )
      throw Error('商品知识包内容、身份或覆盖结构不一致')
    if ((value.phase === 'published') !== !!value.review) throw Error('正式知识包缺少审核证书')
    if (value.review) {
      const draft = versions.get(value.review.draftVersionId)
      if (
        !draft ||
        draft.bindingId !== value.bindingId ||
        draft.contentHash !== value.contentHash ||
        value.review.contentHash !== value.contentHash ||
        value.review.inputFingerprint !== value.inputFingerprint
      )
        throw Error('知识包审核证书引用不完整')
      if (
        value.review.previousPublishedVersionId &&
        (versions.get(value.review.previousPublishedVersionId)?.bindingId !== value.bindingId ||
          versions.get(value.review.previousPublishedVersionId)?.phase !== 'published')
      )
        throw Error('知识包前一正式版本引用无效')
      if (
        value.review.restoredFromVersionId &&
        versions.get(value.review.restoredFromVersionId)?.bindingId !== value.bindingId
      )
        throw Error('知识包回滚版本跨商品或缺失')
      if (value.review.manualEdits) {
        const prior = value.review.priorValidationVersionId
          ? versions.get(value.review.priorValidationVersionId)
          : undefined
        if (
          !prior ||
          prior.bindingId !== value.bindingId ||
          prior.validation.status !== 'passed' ||
          value.editedFromVersionId !== prior.id
        )
          throw Error('人工审校缺少原独立校验依据')
      } else if (
        value.validation.status !== 'passed' ||
        value.validation.errors.length ||
        (value.validation.strategy !== 'quick' && value.validation.independentChecks < 1)
      )
        throw Error('正式知识包缺少有效学习校验')
    }
    if (
      value.editedFromVersionId &&
      versions.get(value.editedFromVersionId)?.bindingId !== value.bindingId
    )
      throw Error('知识包人工编辑历史缺失或跨商品')
    for (const input of value.content.inputs)
      for (const evidence of input.evidence) {
        if (evidence.kind === 'package') {
          const previous = versions.get(evidence.versionId)
          const fact = previous?.content.sections
            .flatMap((section) => section.facts)
            .find((item) => item.id === evidence.factId)
          if (
            evidence.bindingId !== value.bindingId ||
            previous?.bindingId !== value.bindingId ||
            previous.phase !== 'published' ||
            !fact?.protected ||
            !input.protected ||
            merchandiseProtectedFactFingerprint(fact) !== evidence.fingerprint ||
            merchandiseExpertiseFingerprint({
              text: input.text,
              conditions: input.conditions ?? [],
              exceptions: input.exceptions ?? [],
              steps: input.steps ?? [],
              skuIds: [...input.skuIds].sort(),
              protected: input.protected,
            }) !== evidence.fingerprint ||
            !input.evidence.some((item) => item.kind !== 'package')
          )
            throw Error('知识包人工保护依据缺失或跨商品')
        } else if (evidence.kind === 'manual') {
          const row = db
            .prepare('SELECT body FROM entry_versions WHERE id=? AND revision=? AND reviewed=1')
            .get(evidence.entryId, evidence.revision) as { body: string } | undefined
          const entry = row ? (JSON.parse(row.body) as ExpertiseRevision) : null
          if (
            !entry ||
            merchandiseExpertiseFingerprint({
              question: entry.question,
              answer: entry.answer,
              scope: entry.scope,
            }) !== evidence.fingerprint
          )
            throw Error('知识包人工依据版本缺失')
        } else {
          if (
            !db
              .prepare('SELECT id FROM source_versions WHERE id=? AND revision=?')
              .get(evidence.sourceId, evidence.revision)
          )
            throw Error('知识包历史来源缺失')
          if (
            evidence.kind === 'image' &&
            images.get(evidence.resultId)?.contentHash !== evidence.imageSha256
          )
            throw Error('知识包图片依据缺失')
        }
      }
  }
  for (const row of db
    .prepare('SELECT key,value FROM metadata WHERE key LIKE ?')
    .all(merchandiseBundleModePrefix + '%') as { key: string; value: string }[]) {
    const bindingId = row.key.slice(merchandiseBundleModePrefix.length),
      state = modeSchema.parse(JSON.parse(row.value))
    for (const id of [state.draftVersionId, state.publishedVersionId])
      if (id && versions.get(id)?.bindingId !== bindingId)
        throw Error('商品知识包当前指针缺失或跨商品')
    if (
      state.publishedVersionId &&
      (!state.authoritative || versions.get(state.publishedVersionId)?.phase !== 'published')
    )
      throw Error('商品知识包发布指针未审核')
  }
  for (const row of db
    .prepare("SELECT key,value FROM metadata WHERE key LIKE 'product-stage-cache:%'")
    .all() as { key: string; value: string }[]) {
    const owner = row.key.slice('product-stage-cache:'.length)
    const cacheHolder = db
      .prepare("SELECT store_id FROM bindings WHERE id=? AND sku_id=''")
      .get(owner) as { store_id: string } | undefined
    if (!cacheHolder) throw Error('商品阶段缓存缺少所属商品')
    const parsed = z
      .array(
        z
          .object({
            // 指纹对应实际请求；纠正请求另存原操作键，备份不能把反馈或输出预算悄悄剥掉。
            fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
            logicalFingerprint: z
              .string()
              .regex(/^[a-f0-9]{64}$/)
              .optional(),
            outputTokens: z.number().int().positive().optional(),
            contractFeedback: z.string().max(5000).optional(),
            // V12起纠正上下文引用完整失败归档；旧缓存没有这两个字段时仍按旧契约检查。
            contractResponseKey: z
              .string()
              .regex(/^product-learning-rejected:[a-f0-9-]{36}:(?:automatic:\d+|\d+)$/u)
              .optional(),
            contractResponseHash: z
              .string()
              .regex(/^[a-f0-9]{64}$/u)
              .optional(),
            response: z.string().max(200000),
            metadata: z
              .object({
                finishReason: z.enum(['stop', 'length', 'content_filter', 'tool_calls', 'unknown']),
                usage: z
                  .object({
                    inputTokens: z.number().int().nonnegative(),
                    outputTokens: z.number().int().nonnegative(),
                    totalTokens: z.number().int().nonnegative().optional(),
                    reasoningTokens: z.number().int().nonnegative().optional(),
                  })
                  .strict()
                  .optional(),
                response: z
                  .object({
                    contentChars: z.number().int().nonnegative(),
                    reasoningChars: z.number().int().nonnegative(),
                  })
                  .strict()
                  .optional(),
              })
              .strict(),
            at: z.number().nonnegative(),
          })
          .strict()
          .refine(
            (entry) =>
              !entry.contractFeedback ||
              (entry.logicalFingerprint !== undefined && entry.outputTokens !== undefined),
            '结构纠正缓存缺少原操作指纹或实际输出预算',
          )
          .refine(
            (entry) =>
              !!entry.contractResponseKey === !!entry.contractResponseHash &&
              (!entry.contractResponseKey || !!entry.contractFeedback),
            '结构纠正缓存的原文指针、hash及纠正说明必须配套',
          ),
      )
      .max(16)
      .safeParse(JSON.parse(row.value))
    if (!parsed.success) throw Error('商品阶段缓存格式不兼容')
    for (const entry of parsed.data) {
      if (!entry.contractResponseKey) continue
      const archived = db
        .prepare('SELECT value FROM metadata WHERE key=?')
        .get(entry.contractResponseKey) as { value: string } | undefined
      if (!archived) throw Error('商品阶段缓存格式不兼容：纠正原文归档缺失')
      let raw: string
      try {
        raw = z.object({ response: z.string().min(1) }).parse(JSON.parse(archived.value)).response
      } catch {
        throw Error('商品阶段缓存格式不兼容：纠正原文归档不可解析')
      }
      if (createHash('sha256').update(raw).digest('hex') !== entry.contractResponseHash)
        throw Error('商品阶段缓存格式不兼容：纠正原文hash不一致')
      const jobId = entry.contractResponseKey.split(':')[1]!
      const holderErrand = db.prepare('SELECT body FROM jobs WHERE id=?').get(jobId) as
        | { body: string }
        | undefined
      const holderErrandSchema = z.object({
        id: z.literal(jobId),
        kind: z.literal('learn'),
        storeId: z.literal(cacheHolder.store_id),
        payload: z.object({ productLearning: z.literal(true), bindingId: z.literal(owner) }),
      })
      if (!holderErrand || !holderErrandSchema.safeParse(JSON.parse(holderErrand.body)).success)
        throw Error('商品阶段缓存格式不兼容：纠正原文不属于当前商品任务')
    }
  }
}

/** 全库清除移除包内容；本店清除仅撤回本店指针，历史和他店共享像素仍保留。 */
export function wipeMerchandiseBundle(db: DatabaseSync, storeId?: string) {
  if (!hasMerchandiseBundleTables(db)) return
  if (!storeId) {
    db.exec('DELETE FROM product_knowledge_versions; DELETE FROM image_learning_results;')
    return
  }
  for (const row of db
    .prepare("SELECT id FROM bindings WHERE store_id=? AND sku_id=''")
    .all(storeId) as { id: string }[]) {
    const key = merchandiseBundleModePrefix + row.id
    db.prepare('DELETE FROM metadata WHERE key=?').run(`product-stage-cache:${row.id}`)
    const saved = db.prepare('SELECT value FROM metadata WHERE key=?').get(key) as
      | { value: string }
      | undefined
    if (saved) {
      const state = modeSchema.parse(JSON.parse(saved.value))
      db.prepare('UPDATE metadata SET value=? WHERE key=?').run(
        JSON.stringify({
          ...state,
          revision: state.revision + 1,
          draftVersionId: null,
          publishedVersionId: null,
          withdrawn: true,
        }),
        key,
      )
    }
  }
}

/** 本店恢复克隆的是应用关系；像素缓存允许按同内容复用，包历史另建隔离身份。 */
export function blendMerchandiseBundle(
  target: DatabaseSync,
  source: DatabaseSync,
  maps?: {
    storeId: string
    bindings: Map<string, string>
    sources: Map<string, string>
    entries: Map<string, string>
    assets: Map<string, string>
  },
) {
  if (!hasMerchandiseBundleTables(source)) return
  target.exec(merchandiseBundleTablesSql)
  const versions = bundleRows(source),
    revisionIds = new Map(
      versions.map((item) => [
        item.id,
        maps
          ? merchandiseExpertiseFingerprint(['restored-package', maps.storeId, item.id])
          : item.id,
      ]),
    )
  const images = new Map<string, string>()
  const charted = (map: Map<string, string>, id: string) => {
    const value = map.get(id)
    if (!value) throw Error('商品知识包恢复缺少身份映射')
    return value
  }
  for (const image of pictureRows(source)) {
    const existing = target
      .prepare(
        'SELECT id,body FROM image_learning_results WHERE cache_key=? ORDER BY rowid DESC LIMIT 1',
      )
      .get(image.cacheKey) as { id: string; body: string } | undefined
    if (existing) {
      const current = pictureStudyOutcomeSchema.parse(JSON.parse(existing.body))
      if (
        current.contentHash !== image.contentHash ||
        current.promptVersion !== image.promptVersion ||
        current.modelFingerprint !== image.modelFingerprint ||
        current.contextFingerprint !== image.contextFingerprint ||
        current.preprocessingVersion !== image.preprocessingVersion ||
        current.viewMode !== image.viewMode ||
        pictureDerivativeFingerprint(target, current) !==
          pictureDerivativeFingerprint(source, image)
      )
        throw Error('恢复的图片缓存键与已有输入冲突')
      // 历史包必须指回原来的理解内容，不以同输入不同输出悄悄替换审核依据。
      if (
        maps &&
        stableMerchandiseExpertise(current.result) === stableMerchandiseExpertise(image.result)
      ) {
        images.set(image.id, existing.id)
        continue
      }
    }
    const next = maps
      ? {
          ...image,
          id: merchandiseExpertiseFingerprint(['restored-image-result', maps.storeId, image.id]),
          assetId: charted(maps.assets, image.assetId),
          ...(image.tileAssetIds
            ? { tileAssetIds: image.tileAssetIds.map((id) => charted(maps.assets, id)) }
            : {}),
          ...(image.tileViewAssetIds
            ? {
                tileViewAssetIds: image.tileViewAssetIds.map((views) =>
                  views.map((id) => charted(maps.assets, id)),
                ),
              }
            : {}),
        }
      : image
    const previous = target
      .prepare('SELECT body FROM image_learning_results WHERE id=?')
      .get(next.id) as { body: string } | undefined
    if (previous && previous.body !== JSON.stringify(next))
      throw Error('恢复不能覆盖不可变图片结果')
    if (!previous)
      target
        .prepare('INSERT INTO image_learning_results VALUES(?,?,?)')
        .run(next.id, next.cacheKey, JSON.stringify(next))
    images.set(image.id, next.id)
  }
  for (const value of versions) {
    const next = structuredClone(value)
    if (maps) {
      next.id = charted(revisionIds, value.id)
      next.bindingId = charted(maps.bindings, value.bindingId)
      next.storeId = maps.storeId
      if (next.imageScopes)
        for (const scope of next.imageScopes)
          scope.hashes = scope.hashes
            .map((hash) =>
              hash.startsWith('unavailable:')
                ? `unavailable:${charted(maps.sources, hash.slice('unavailable:'.length))}`
                : hash,
            )
            .sort()
      if (next.editedFromVersionId)
        next.editedFromVersionId = charted(revisionIds, next.editedFromVersionId)
      for (const input of next.content.inputs)
        for (const evidence of input.evidence) {
          if (evidence.kind === 'package') {
            evidence.bindingId = charted(maps.bindings, evidence.bindingId)
            evidence.versionId = charted(revisionIds, evidence.versionId)
          } else if (evidence.kind === 'manual') {
            evidence.entryId = charted(maps.entries, evidence.entryId)
            const row = target
              .prepare('SELECT body FROM entry_versions WHERE id=? AND revision=?')
              .get(evidence.entryId, evidence.revision) as { body: string } | undefined
            if (!row) throw Error('恢复包的人工审核依据缺失')
            const entry = JSON.parse(row.body) as ExpertiseRevision
            evidence.fingerprint = merchandiseExpertiseFingerprint({
              question: entry.question,
              answer: entry.answer,
              scope: entry.scope,
            })
          } else {
            evidence.sourceId = charted(maps.sources, evidence.sourceId)
            if (evidence.kind === 'image') {
              evidence.bindingId = charted(maps.bindings, evidence.bindingId)
              evidence.resultId = charted(images, evidence.resultId)
            }
          }
        }
      next.contentHash = merchandiseExpertiseFingerprint(next.content)
      if (next.validation.checkedContentHash) next.validation.checkedContentHash = next.contentHash
      if (next.review) {
        next.review.id = merchandiseExpertiseFingerprint([
          'restored-package-review',
          maps.storeId,
          next.review.id,
        ])
        next.review.draftVersionId = charted(revisionIds, next.review.draftVersionId)
        next.review.previousPublishedVersionId = next.review.previousPublishedVersionId
          ? charted(revisionIds, next.review.previousPublishedVersionId)
          : null
        if (next.review.restoredFromVersionId)
          next.review.restoredFromVersionId = charted(
            revisionIds,
            next.review.restoredFromVersionId,
          )
        if (next.review.priorValidationVersionId)
          next.review.priorValidationVersionId = charted(
            revisionIds,
            next.review.priorValidationVersionId,
          )
        if (next.review.protectedChangesFromVersionId)
          next.review.protectedChangesFromVersionId = charted(
            revisionIds,
            next.review.protectedChangesFromVersionId,
          )
        next.review.contentHash = next.contentHash
      }
    }
    const previous = target
      .prepare('SELECT body FROM product_knowledge_versions WHERE id=?')
      .get(next.id) as { body: string } | undefined
    if (previous && previous.body !== JSON.stringify(next))
      throw Error('恢复不能覆盖不可变知识包版本')
    if (!previous)
      target
        .prepare('INSERT INTO product_knowledge_versions VALUES(?,?,?)')
        .run(next.id, next.bindingId, JSON.stringify(next))
  }
  for (const row of source
    .prepare('SELECT key,value FROM metadata WHERE key LIKE ?')
    .all(merchandiseBundleModePrefix + '%') as { key: string; value: string }[]) {
    const root = row.key.slice(merchandiseBundleModePrefix.length),
      state = modeSchema.parse(JSON.parse(row.value))
    const targetRoot = maps ? charted(maps.bindings, root) : root
    const key = merchandiseBundleModePrefix + targetRoot
    const old = target.prepare('SELECT value FROM metadata WHERE key=?').get(key) as
      | { value: string }
      | undefined
    const oldMode = old ? modeSchema.parse(JSON.parse(old.value)) : fallbackDefaultMode()
    const next = {
      ...state,
      authoritative: oldMode.authoritative || state.authoritative,
      draftVersionId: state.draftVersionId ? charted(revisionIds, state.draftVersionId) : null,
      publishedVersionId: state.publishedVersionId
        ? charted(revisionIds, state.publishedVersionId)
        : null,
    }
    target.prepare('INSERT OR REPLACE INTO metadata VALUES(?,?)').run(key, JSON.stringify(next))
  }
}

/** 已知平台图片JSON内的资产身份也必须与本店恢复后的隔离资产一致。 */
export function remapMerchandisePictureOriginWordingText(
  source: ExpertiseOrigin,
  assets: Map<string, string>,
): string {
  if (
    source.kind !== 'platform' ||
    !(source.label.startsWith('平台商品图片学习资料：') || source.label === '平台图片资料')
  )
    return source.text
  const value = JSON.parse(source.text) as {
    image?: { assetId?: string }
    images?: { assetId?: string }[]
  }
  for (const image of [...(value.image ? [value.image] : []), ...(value.images ?? [])])
    if (image.assetId) {
      const charted = assets.get(image.assetId)
      if (!charted) throw Error('图片来源缺少恢复资产映射')
      image.assetId = charted
    }
  return JSON.stringify(value)
}

/** 恢复旧备份也不能让曾启用正式包的商品悄悄回读旧静态知识，只保留停用墓碑。 */
export function retainMerchandiseBundleAuthority(current: DatabaseSync, staged: DatabaseSync) {
  const rows = current
    .prepare('SELECT key,value FROM metadata WHERE key LIKE ?')
    .all(merchandiseBundleModePrefix + '%') as { key: string; value: string }[]
  const retained = rows.filter((row) => modeSchema.parse(JSON.parse(row.value)).authoritative)
  if (!retained.length) return
  staged.exec('BEGIN IMMEDIATE')
  try {
    staged.exec(merchandiseBundleTablesSql)
    for (const row of retained) {
      const id = row.key.slice(merchandiseBundleModePrefix.length)
      const root = current
        .prepare("SELECT store_id,product_id FROM bindings WHERE id=? AND sku_id=''")
        .get(id) as { store_id: string; product_id: string } | undefined
      if (!root) continue
      const target = staged
        .prepare("SELECT id FROM bindings WHERE store_id=? AND product_id=? AND sku_id=''")
        .get(root.store_id, root.product_id) as { id: string } | undefined
      if (!target) continue
      const key = merchandiseBundleModePrefix + target.id,
        previous = staged.prepare('SELECT value FROM metadata WHERE key=?').get(key) as
          | { value: string }
          | undefined
      const state = previous ? modeSchema.parse(JSON.parse(previous.value)) : fallbackDefaultMode()
      if (!state.authoritative)
        staged.prepare('INSERT OR REPLACE INTO metadata VALUES(?,?)').run(
          key,
          JSON.stringify({
            ...state,
            revision: state.revision + 1,
            authoritative: true,
            withdrawn: true,
            publishedVersionId: null,
          }),
        )
    }
    staged.prepare("INSERT OR REPLACE INTO metadata VALUES('product-pack-storage-v1','1')").run()
    staged.exec('COMMIT')
  } catch (error) {
    staged.exec('ROLLBACK')
    throw error
  }
}
