import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { ExpertiseVault } from './index'
import type { ExpertiseAssemblyResponder } from './assembly'
import { buildHarvesterRaw, type HarvestedPicture } from './harvesterRaw'
import type { buildPddStudyProvider } from '../pddStudyProvider'
import {
  platformStudyIdentityMarkSchema,
  platformStudySheetSchema,
  platformStudyMerchandiseSchema,
  type PlatformStudyIdentityMark,
  type PlatformStudyMerchandise,
} from '../../src/shared/contracts/platformStudy'
import {
  expertiseAssemblyEntrySchema,
  expertiseHarvestOutcomeSchema,
  expertiseHarvestProbeSchema2,
  expertiseHarvestProbeSchema,
  type ExpertiseHarvestProbe,
  type ExpertiseListingSheet,
  type ExpertiseAssemblyEntry,
} from '../../src/shared/contracts/expertiseAssembly'
import type { ExpertiseErrand, MerchandiseTie } from '../../src/shared/contracts/expertise'
import { sanitizePddProbe } from '../pddHarvestProbe'
export interface ExpertiseHarvesterChoice {
  repository: ExpertiseVault
  provider: Pick<ReturnType<typeof buildPddStudyProvider>, 'identity' | 'collectProducts'>
  readImage?(input: {
    identity: PlatformStudyIdentityMark
    url: string
    signal: AbortSignal
  }): Promise<{ bytes: Uint8Array; mimeType: string }>
  supportsXianyu?: boolean
  assertActive(): void
  getStore(id: string): { id: string; platform: string } | undefined
  changed?(): void
}
const range = { maxPages: 1000, maxRecords: 10000, productStatus: 'on-sale' as const }
const pictureDownloadConcurrency = 3
const ceilingPictureBytes = 10 * 1024 * 1024
const ceilingMerchandisePictureBytes = 50 * 1024 * 1024
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const holdSchema = z.object({ id: z.string(), revision: z.number().int().positive() }).strict()
const memoSchema = z
  .object({ item: platformStudyMerchandiseSchema, cursor: z.string().nullable() })
  .strict()
const cargoSchema = z
  .object({
    version: z.literal(1),
    identity: platformStudyIdentityMarkSchema,
    records: z.array(memoSchema).max(1000),
    productIds: z.array(z.string()).max(1000),
    leases: z.array(holdSchema),
    scope: z.string(),
  })
  .strict()
type MemoItem = z.infer<typeof memoSchema>
const searchable = (text: string) => text.normalize('NFKC').trim().toLowerCase()
function listingFits(item: PlatformStudyMerchandise, search: string) {
  return (
    !search || searchable(`${item.title} ${item.id} ${item.merchantCode ?? ''}`).includes(search)
  )
}
interface Reach {
  token: string
  identity: PlatformStudyIdentityMark
  search: string
  records: Map<string, MemoItem>
  next: string | null
  pageCount: number
  total: number | null
  complete: boolean
  reliable: boolean
  expires: number
  busy: boolean
}
/** Owns read-only collect jobs. Other pipeline kinds are deliberately delegated by the dispatcher. */
export function buildExpertiseHarvester(
  options: ExpertiseHarvesterChoice,
): ExpertiseAssemblyResponder {
  const repo = options.repository,
    materials = buildHarvesterRaw(repo)
  const scopes = new Map<string, Reach>(),
    cursors = new Map<string, { scope: string; native: string }>()
  const controllers = new Map<string, AbortController>(),
    timers = new Map<string, ReturnType<typeof setTimeout>>(),
    runs = new Map<string, { storeId: string; promise: Promise<void> }>()
  const listingReads = new Map<string, AbortController>()
  const removed = new Set<string>()
  let closed = false
  const thumbnailAssets = new Map<string, string>()
  const thumbnailLoads = new Map<
    string,
    { storeId: string; controller: AbortController; promise: Promise<{ assetId: string }> }
  >()
  function check(storeId: string, beacon?: AbortSignal) {
    if (closed || removed.has(storeId)) throw Error('采集任务或店铺已关闭')
    options.assertActive()
    beacon?.throwIfAborted()
    const store = options.getStore(storeId)
    if (
      !store ||
      store.id !== storeId ||
      (store.platform !== 'pdd-web' && !(options.supportsXianyu && store.platform === 'xianyu'))
    )
      throw Error('店铺不存在或该平台尚未接入商品采集')
  }
  async function verify(identity: PlatformStudyIdentityMark, beacon?: AbortSignal) {
    check(identity.storeId, beacon)
    const current = await options.provider.identity(identity.storeId)
    check(identity.storeId, beacon)
    if (digest(current) !== digest(identity)) throw Error('平台账号或店铺身份已变化')
  }
  function errandFor(storeId: string, id: string) {
    check(storeId)
    const job = repo.getJob(id)
    if (!job || job.storeId !== storeId || !['collect', 'daily-check'].includes(job.kind))
      throw Error('采集任务不属于此店铺')
    return job
  }
  function inscribeErrand(job: ExpertiseErrand, patch: Parameters<ExpertiseVault['updateJob']>[1]) {
    check(job.storeId)
    const result = repo.updateJob(job.id, {
      ...patch,
      ...(patch.checkpoint ? { checkpoint: { ...job.checkpoint, ...patch.checkpoint } } : {}),
    })
    options.changed?.()
    return result
  }
  function leasesFor(storeId: string, ids: string[]) {
    return repo
      .listBindings()
      .filter((row) => row.storeId === storeId && ids.includes(row.productId))
      .map(({ id, revision }) => ({ id, revision }))
  }
  function assertLeases(storeId: string, leases: z.infer<typeof holdSchema>[]) {
    check(storeId)
    for (const hold of leases) {
      const binding = repo.getBinding(hold.id)
      if (!binding?.active || binding.storeId !== storeId || binding.revision !== hold.revision)
        throw Error('商品绑定已变化或解除，采集未保存')
    }
  }
  function assertSelectionHold(job: ExpertiseErrand, payload: z.infer<typeof cargoSchema>) {
    const saved = z.array(holdSchema).parse(repo.getJob(job.id)?.checkpoint.bindingLeases ?? [])
    assertLeases(job.storeId, payload.leases)
    assertLeases(job.storeId, saved)
    const allowed = new Set([...payload.leases, ...saved].map((hold) => hold.id))
    if (
      repo
        .listBindings()
        .some(
          (binding) =>
            binding.storeId === job.storeId &&
            payload.productIds.includes(binding.productId) &&
            !allowed.has(binding.id),
        )
    )
      throw Error('商品或SKU绑定集合已变化，采集未保存')
  }
  async function skimSheet(
    identity: PlatformStudyIdentityMark,
    cursor: string | null,
    beacon: AbortSignal,
    mode: 'interactive-catalog' | 'background-catalog' | 'product-details',
    productIds?: string[],
    onProbe?: (entry: ExpertiseHarvestProbe) => void,
  ) {
    check(identity.storeId, beacon)
    const raw = await options.provider.collectProducts({
      identity,
      range,
      cursor,
      signal: beacon,
      catalogOnly: mode !== 'product-details',
      showVerificationWindow: mode === 'interactive-catalog',
      productIds,
      quiet: true,
      onDiagnostic: onProbe,
    })
    check(identity.storeId, beacon)
    const page = platformStudySheetSchema.parse(raw)
    if (digest(page.identity) !== digest(identity)) throw Error('采集页面身份不一致')
    const items = page.items.map((item) => platformStudyMerchandiseSchema.parse(item))
    if (new Set(items.map((item) => item.id)).size !== items.length) throw Error('目录商品编号重复')
    await verify(identity, beacon)
    return { ...page, items }
  }
  async function catalog(
    input: Extract<ExpertiseAssemblyEntry, { action: 'catalog' }>,
  ): Promise<ExpertiseListingSheet> {
    check(input.storeId)
    if (listingReads.has(input.storeId)) throw Error('此目录正在读取，请稍后重试')
    const canceller = new AbortController()
    listingReads.set(input.storeId, canceller)
    try {
      return await listingSheet(input, canceller.signal)
    } finally {
      listingReads.delete(input.storeId)
    }
  }
  async function listingSheet(
    input: Extract<ExpertiseAssemblyEntry, { action: 'catalog' }>,
    beacon: AbortSignal,
  ): Promise<ExpertiseListingSheet> {
    const search = searchable(input.search ?? '')
    for (const [token, scope] of scopes) if (scope.expires < Date.now()) scopes.delete(token)
    for (const [token, cursor] of cursors) if (!scopes.has(cursor.scope)) cursors.delete(token)
    let scope: Reach,
      native: string | null = null
    if (input.cursor) {
      const saved = cursors.get(input.cursor)
      const previous = saved && scopes.get(saved.scope)
      if (
        !saved ||
        !previous ||
        previous.identity.storeId !== input.storeId ||
        previous.search !== search
      )
        throw Error('目录游标或筛选已失效，请重新读取')
      scope = previous
      native = saved.native
      if (scope.next !== native) throw Error('目录页已经推进，请重新读取')
    } else {
      const identity = await options.provider.identity(input.storeId)
      check(input.storeId)
      scope = {
        token: randomUUID(),
        identity,
        search,
        records: new Map(),
        next: null,
        pageCount: 0,
        total: null,
        complete: false,
        reliable: true,
        expires: Date.now() + 30 * 60000,
        busy: false,
      }
    }
    if (scope.busy) throw Error('此目录正在读取，请稍后重试')
    scope.busy = true
    try {
      await verify(scope.identity, beacon)
      const page = await skimSheet(scope.identity, native, beacon, 'interactive-catalog')
      if (scope.pageCount > 0 && scope.total !== null && scope.total !== page.total)
        throw Error('目录总量已变化，请重新读取')
      const first = scope.pageCount === 0
      if (first) scope.total = page.total ?? null
      if (native && scopes.get(scope.token) !== scope) throw Error('商品目录已被重新读取')
      if (page.items.some((item) => scope.records.has(item.id)))
        throw Error('目录分页返回重复商品，未声称完整范围')
      for (const item of page.items) scope.records.set(item.id, { item, cursor: native })
      scope.pageCount++
      scope.reliable &&= page.rangeComplete === true
      scope.next = page.nextCursor
      if (scope.pageCount >= range.maxPages || scope.records.size >= 10000) {
        if (scope.next) scope.reliable = false
        scope.next = null
      }
      scope.complete =
        scope.reliable &&
        page.exhausted &&
        scope.total !== null &&
        scope.records.size === scope.total
      const items = page.items.filter((item) => listingFits(item, scope.search))
      const matchingSum =
        scope.search && scope.complete
          ? [...scope.records.values()].filter(({ item }) => listingFits(item, scope.search)).length
          : scope.search
            ? null
            : scope.total
      if (!input.cursor) {
        // A failed search leaves the previous verified scope and selection usable.
        for (const [token, previous] of scopes)
          if (previous.identity.storeId === input.storeId) scopes.delete(token)
        for (const load of thumbnailLoads.values())
          if (load.storeId === input.storeId) load.controller.abort()
        scopes.set(scope.token, scope)
      }
      const nextCursor = scope.next ? randomUUID() : null
      if (nextCursor) cursors.set(nextCursor, { scope: scope.token, native: scope.next! })
      return {
        identityVersion: digest(scope.identity),
        scopeToken: scope.token,
        items: items.map((item) => ({
          productId: item.id,
          title: item.title,
          ...(item.merchantCode !== undefined ? { merchantCode: item.merchantCode } : {}),
          hasThumbnail: Boolean(item.thumbnailUrl),
          imported: Boolean(repo.replyBinding(input.storeId, item.id, '')),
        })),
        nextCursor,
        total: matchingSum,
        complete: scope.complete,
        range: `在售商品；${page.scope}；已核对${scope.records.size}/${scope.total ?? '未知'}；${scope.search ? '名称、ID 或商品编码筛选覆盖已核对页；' : ''}${scope.complete ? '目录总量与全部页一致' : '范围尚未完整，全部筛选采集不可用'}`,
      }
    } finally {
      scope.busy = false
    }
  }
  function currentJob(id: string, canceller: AbortController) {
    const job = repo.getJob(id)
    if (!job) throw Error('采集任务不存在')
    check(job.storeId, canceller.signal)
    if (controllers.get(id) !== canceller || job.status !== 'running')
      throw Error('采集任务已暂停或取消')
    assertLeases(job.storeId, z.array(holdSchema).parse(job.checkpoint.bindingLeases ?? []))
    return job
  }
  async function listingThumbnail(
    input: Extract<ExpertiseAssemblyEntry, { action: 'catalog-thumbnail' }>,
  ) {
    check(input.storeId)
    const scope = scopes.get(input.scopeToken)
    const valid = () => {
      check(input.storeId)
      if (
        !scope ||
        scopes.get(input.scopeToken) !== scope ||
        scope.expires < Date.now() ||
        scope.identity.storeId !== input.storeId ||
        digest(scope.identity) !== input.identityVersion
      )
        throw Error('目录已改变，请重新读取缩略图')
    }
    valid()
    const item = scope!.records.get(input.productId)?.item
    if (!item?.thumbnailUrl || !options.readImage) throw Error('此商品暂无已核对的缩略图')
    const key = `${input.scopeToken}:${input.productId}`
    await verify(scope!.identity)
    valid()
    const cached = thumbnailAssets.get(key)
    if (cached) return { assetId: cached }
    const loading = thumbnailLoads.get(key)
    if (loading) return loading.promise
    const canceller = new AbortController()
    const promise = (async () => {
      const image = await options.readImage!({
        identity: scope!.identity,
        url: item.thumbnailUrl!,
        signal: canceller.signal,
      })
      canceller.signal.throwIfAborted()
      valid()
      await verify(scope!.identity, canceller.signal)
      valid()
      if (!image.bytes.byteLength || image.bytes.byteLength > 2 * 1024 * 1024)
        throw Error('目录缩略图超过2MB或为空')
      const asset = repo.transaction(() => {
        valid()
        canceller.signal.throwIfAborted()
        return repo.addAsset(
          image.bytes,
          {
            name: `目录缩略图-${input.productId}`,
            mimeType: image.mimeType,
          },
          input.storeId,
        )
      })
      thumbnailAssets.set(key, asset.id)
      if (thumbnailAssets.size > 512) thumbnailAssets.delete(thumbnailAssets.keys().next().value!)
      return { assetId: asset.id }
    })()
    thumbnailLoads.set(key, { storeId: input.storeId, controller: canceller, promise })
    try {
      return await promise
    } finally {
      thumbnailLoads.delete(key)
    }
  }
  function schedule(job: ExpertiseErrand) {
    if (timers.has(job.id) || controllers.has(job.id)) throw Error('采集任务仍在停止，请稍后恢复')
    const timer = setTimeout(() => {
      timers.delete(job.id)
      if (removed.has(job.storeId)) return
      const canceller = new AbortController()
      controllers.set(job.id, canceller)
      const operation = run(job.id, canceller).finally(() => {
        if (controllers.get(job.id) === canceller) controllers.delete(job.id)
        runs.delete(job.id)
      })
      runs.set(job.id, { storeId: job.storeId, promise: operation })
      void operation
    }, 0)
    timers.set(job.id, timer)
  }
  async function run(id: string, canceller: AbortController) {
    try {
      let job = repo.getJob(id)!
      if (!job || job.status !== 'queued') return
      check(job.storeId, canceller.signal)
      job = inscribeErrand(job, {
        expectedRevision: job.revision,
        status: 'running',
        error: '',
        checkpoint: { readingProduct: null },
      })
      const payload = cargoSchema.parse(job.payload)
      const log = (entry: ExpertiseHarvestProbe) => {
        // 取消、换店或关闭后不接收迟到日志；每条更新都读取最新任务版本，避免覆盖检查点。
        if (closed || canceller.signal.aborted) return
        const current = currentJob(id, canceller)
        const previous = expertiseHarvestProbeSchema2.safeParse(current.checkpoint.diagnostics)
        const safe = expertiseHarvestProbeSchema.parse({
          ...entry,
          message: sanitizePddProbe(entry.message),
        })
        job = inscribeErrand(current, {
          expectedRevision: current.revision,
          checkpoint: {
            diagnostics: [...(previous.success ? previous.data : []), safe].slice(-80),
          },
        })
      }
      log({
        at: Date.now(),
        step: '开始商品采集',
        status: 'info',
        path: '',
        message: `本轮选择 ${payload.productIds.length} 件商品；只读取原料，不调用学习模型`,
      })
      job = inscribeErrand(job, {
        expectedRevision: job.revision,
        progress: { completed: job.progress.completed, total: payload.productIds.length },
      })
      await verify(payload.identity, canceller.signal)
      currentJob(id, canceller)
      assertSelectionHold(job, payload)
      let records = payload.records
      if (!records.length && payload.productIds.length) {
        // Existing-binding refresh still follows verified native catalog pages, never guessed detail URLs.
        records = []
        let cursor: string | null = null
        const seen = new Set<string>()
        for (let count = 0; count < range.maxPages; count++) {
          const page = await skimSheet(
            payload.identity,
            cursor,
            canceller.signal,
            'background-catalog',
            undefined,
            log,
          )
          currentJob(id, canceller)
          for (const item of page.items) {
            if (seen.has(item.id)) throw Error('目录分页重复，刷新未继续')
            seen.add(item.id)
            if (payload.productIds.includes(item.id)) records.push({ item, cursor })
          }
          if (records.length === payload.productIds.length) break
          if (!page.nextCursor) break
          cursor = page.nextCursor
        }
        if (records.length !== payload.productIds.length)
          throw Error('所选绑定商品未在在售目录中全部找到')
      }
      const issues = z.array(z.string()).parse(job.checkpoint.issues ?? [])
      const results = new Map(
        expertiseHarvestOutcomeSchema
          .parse(job.checkpoint.results ?? [])
          .map((row) => [row.productId, row]),
      )
      const done = z
        .array(z.string())
        .parse(job.checkpoint.completedIds ?? [])
        .filter((productId) => !issues.some((issue) => issue.startsWith(`${productId}：`)))
      const waitingMemo = records.filter((record) => !done.includes(record.item.id))
      async function skimParticular(record: MemoItem) {
        currentJob(id, canceller)
        assertSelectionHold(job, payload)
        log({
          at: Date.now(),
          step: '采集商品',
          status: 'info',
          path: '',
          message: `开始读取商品 ${record.item.id}`,
        })
        const page = await skimSheet(
          payload.identity,
          record.cursor,
          canceller.signal,
          'product-details',
          [record.item.id],
          log,
        )
        currentJob(id, canceller)
        assertSelectionHold(job, payload)
        if (page.items.length !== 1 || page.items[0]?.id !== record.item.id)
          throw Error('所选目录商品已变化')
        return page
      }
      let nextSheet: ReturnType<typeof skimParticular> | undefined
      for (const [index, record] of waitingMemo.entries()) {
        job = currentJob(id, canceller)
        assertSelectionHold(job, payload)
        job = inscribeErrand(job, {
          expectedRevision: job.revision,
          checkpoint: { readingProduct: { id: record.item.id, title: record.item.title } },
        })
        const page = await (nextSheet ?? skimParticular(record))
        nextSheet = undefined
        currentJob(id, canceller)
        assertSelectionHold(job, payload)
        const item = page.items[0],
          images: HarvestedPicture[] = [],
          assets: { url: string; bytes: Uint8Array; mimeType: string }[] = []
        let pictureBytes = 0
        {
          // The verified list picture is still useful when native detail access is partial.
          const urls = [
            ...new Set([
              ...(item.thumbnailUrl ? [item.thumbnailUrl] : []),
              ...(item.platformDetail?.images ?? []),
            ]),
          ]
          if (urls.length)
            log({
              at: Date.now(),
              step: '读取商品图片',
              status: 'started',
              path: '',
              message: `共 ${urls.length} 张`,
            })
          const nextMemo = waitingMemo[index + 1]
          if (nextMemo && urls.length && options.readImage) {
            // Keep one detail read in flight. Report a failure only after committing this product.
            nextSheet = skimParticular(nextMemo)
            void nextSheet.catch(() => undefined)
          }
          for (let offset = 0; offset < urls.length; offset += pictureDownloadConcurrency) {
            currentJob(id, canceller)
            assertSelectionHold(job, payload)
            const batch = urls.slice(offset, offset + pictureDownloadConcurrency)
            // Keep request batches bounded and consume results in platform image order.
            const downloads = await Promise.allSettled(
              batch.map(async (url) => {
                if (!options.readImage) throw Error('图片字节采集尚未接入')
                if (pictureBytes >= ceilingMerchandisePictureBytes)
                  throw Error('本商品图片累计达到50MB，本次保留未覆盖证据')
                return options.readImage({
                  identity: payload.identity,
                  url,
                  signal: canceller.signal,
                })
              }),
            )
            currentJob(id, canceller)
            assertSelectionHold(job, payload)
            for (const [index, download] of downloads.entries()) {
              const url = batch[index]!
              let reason: string
              if (download.status === 'fulfilled') {
                const image = download.value
                if (
                  image.bytes.byteLength <= ceilingPictureBytes &&
                  pictureBytes + image.bytes.byteLength <= ceilingMerchandisePictureBytes
                ) {
                  pictureBytes += image.bytes.byteLength
                  assets.push({ url, ...image })
                  continue
                }
                reason = '图片累计大小超过本次采集边界'
              } else {
                reason = download.reason instanceof Error ? download.reason.message : '图片读取失败'
              }
              images.push({ url, error: reason.slice(0, 200) })
              log({
                at: Date.now(),
                step: '下载商品图片',
                status: 'failed',
                path: '',
                message: reason,
              })
            }
          }
        }
        await verify(payload.identity, canceller.signal)
        job = currentJob(id, canceller)
        assertSelectionHold(job, payload)
        repo.transaction(() => {
          currentJob(id, canceller)
          assertSelectionHold(job, payload)
          for (const asset of assets) {
            const enlisted = repo.addAsset(
              asset.bytes,
              {
                name: `平台商品-${item.id}`,
                mimeType: asset.mimeType,
              },
              job.storeId,
            )
            images.push({ url: asset.url, assetId: enlisted.id })
          }
          let binding: MerchandiseTie = materials.writeList(
            job.storeId,
            {
              id: item.id,
              title: item.title,
              description: item.description,
              specifications: item.specifications,
              ...(item.merchantCode !== undefined ? { merchantCode: item.merchantCode } : {}),
              ...(item.thumbnailUrl ? { thumbnailUrl: item.thumbnailUrl } : {}),
              sourceUrl: item.sourceUrl ?? 'https://mms.pinduoduo.com/goods/goods_list',
            },
            page.capturedAt,
            { scope: page.scope, pageCursor: record.cursor },
            images.filter((image) => image.url === item.thumbnailUrl),
          )
          if (item.platformDetail) {
            if (item.platformDetail.productId !== item.id) throw Error('详情与目录商品编号不同')
            binding = materials.write(job.storeId, item.platformDetail, images, {
              scope: page.scope,
              pageCursor: record.cursor,
            }).binding
          }
          done.push(item.id)
          const limitations: string[] = []
          if (!item.platformDetail) limitations.push(`${item.id}：未取得商品详情；${page.scope}`)
          else if (item.platformDetail.detailStatus !== 'complete')
            limitations.push(
              `${item.id}：${item.platformDetail.detailNote || '商品详情字段未核对完整'}`,
            )
          if (page.rangeComplete !== true)
            limitations.push(`${item.id}：目录页码或范围未完整核对；${page.scope}`)
          if (images.some((image) => image.error))
            limitations.push(
              `${item.id}：${images.filter((image) => image.error).length}张图片未取得字节`,
            )
          for (let index = issues.length - 1; index >= 0; index--)
            if (issues[index]!.startsWith(`${item.id}：`)) issues.splice(index, 1)
          issues.push(...limitations)
          // Record what this attempt actually obtained, even when older source bytes remain available.
          const detail = item.platformDetail
          const thumbnailAssetId =
            images.find((image) => image.assetId && image.url === item.thumbnailUrl)?.assetId ??
            images.find((image) => image.assetId)?.assetId
          results.set(item.id, {
            ...(thumbnailAssetId ? { thumbnailAssetId } : {}),
            productId: item.id,
            title: item.title,
            detail: detail?.detailStatus ?? 'unavailable',
            skuCount: detail?.skuInventoryKnown === false ? null : (detail?.skus.length ?? null),
            skuPrices: detail?.skus.filter((sku) => sku.price).length ?? 0,
            skuStocks: detail?.skus.filter((sku) => sku.stock !== null).length ?? 0,
            acquiredImages: assets.length,
            expectedImages: images.length,
            limitations: limitations.map((value) => value.slice(item.id.length + 1)),
            ...(detail?.collectionCoverage ? { sections: detail.collectionCoverage } : {}),
          })
          // Completion may shrink during partial retries; the durable identity ledger must not.
          // Preserve earlier products' exact leases and extend only this transaction's product family.
          const checkpoints = new Map(
            z
              .array(holdSchema)
              .parse(job.checkpoint.bindingLeases ?? [])
              .map((hold) => [hold.id, hold]),
          )
          for (const hold of leasesFor(job.storeId, [item.id])) checkpoints.set(hold.id, hold)
          inscribeErrand(job, {
            expectedRevision: job.revision,
            checkpoint: {
              readingProduct: null,
              completedIds: done,
              issues,
              results: [...results.values()],
              bindingLeases: [...checkpoints.values()],
              lastBindingId: binding.id,
            },
            progress: { completed: done.length, total: records.length },
          })
        })
      }
      job = currentJob(id, canceller)
      inscribeErrand(job, {
        expectedRevision: job.revision,
        status: issues.length ? 'needs-confirmation' : 'succeeded',
        error: issues.length ? `部分采集：${issues.slice(0, 5).join('；')}`.slice(0, 4000) : '',
      })
    } catch (cause) {
      // Cancellation/disposal never converts an intentionally stopped job into success or a late failure.
      try {
        if (closed || canceller.signal.aborted) return
        const job = repo.getJob(id)
        if (!job || job.status !== 'running') return
        const previous = expertiseHarvestProbeSchema2.safeParse(job.checkpoint.diagnostics)
        const error = sanitizePddProbe(cause instanceof Error ? cause.message : '平台采集未完成')
        inscribeErrand(job, {
          expectedRevision: job.revision,
          status: 'paused',
          error,
          checkpoint: {
            diagnostics: [
              ...(previous.success ? previous.data : []),
              { at: Date.now(), step: '采集暂停', status: 'failed', path: '', message: error },
            ].slice(-80),
          },
        })
      } catch {
        /* Account disposal may already have closed the writer. No late mutation is allowed. */
      }
    } finally {
      // Stop read-ahead when the current product fails or this task leaves the running state.
      canceller.abort()
    }
  }
  async function start(input: Extract<ExpertiseAssemblyEntry, { action: 'start' }>) {
    check(input.storeId)
    if (input.kind === 'daily-check' && options.getStore(input.storeId)?.platform !== 'pdd-web')
      throw Error('本店尚未接入每日核对')
    let identity: PlatformStudyIdentityMark,
      records: MemoItem[] = [],
      productIds: string[] = [],
      reachWordingText = '明确已绑定商品刷新'
    const selection = input.catalog
    if (selection) {
      const scope = scopes.get(selection.scopeToken)
      if (
        !scope ||
        scope.expires < Date.now() ||
        scope.identity.storeId !== input.storeId ||
        digest(scope.identity) !== selection.identityVersion
      )
        throw Error('目录身份或范围已失效')
      const matching = [...scope.records.values()].filter(({ item }) =>
        listingFits(item, scope.search),
      )
      if (selection.allMatching) {
        if (!scope.complete || selection.total !== matching.length || matching.length > 1000)
          throw Error('全部筛选目录范围或总量尚未核对，请明确选择已验证商品')
        records = matching
      } else {
        productIds = [...new Set(selection.productIds)]
        records = productIds.map((id) => {
          const record = matching.find((record) => record.item.id === id)
          if (!record) throw Error('所选商品不在当前已验证目录范围')
          return record
        })
      }
      identity = scope.identity
      productIds = records.map((record) => record.item.id)
      reachWordingText = `在售目录；筛选${scope.search || '全部'}；明确选择${records.length}项`
    } else {
      const bindings = (input.bindingIds ?? []).map((id) => repo.getBinding(id))
      if (bindings.some((binding) => !binding?.active || binding.storeId !== input.storeId))
        throw Error('商品绑定无效')
      productIds = [...new Set(bindings.map((binding) => binding!.productId))]
      // Use an already verified main-owned catalog identity; a new catalog is an explicit prerequisite.
      const scope = [...scopes.values()].find(
        (scope) => scope.identity.storeId === input.storeId && scope.expires > Date.now(),
      )
      if (!scope && input.kind !== 'daily-check') throw Error('请先读取此店铺在售目录核对身份')
      identity =
        input.kind === 'daily-check'
          ? await options.provider.identity(input.storeId)
          : scope!.identity
      check(input.storeId)
    }
    if (!productIds.length || productIds.length > 1000) throw Error('请明确选择1至1000个商品')
    const payload = cargoSchema.parse({
      version: 1,
      identity,
      records,
      productIds,
      leases: leasesFor(input.storeId, productIds),
      scope: reachWordingText,
    })
    const job = repo.createJob({
      storeId: input.storeId,
      kind: input.kind === 'daily-check' ? 'daily-check' : 'collect',
      payload,
    })
    options.changed?.()
    schedule(job)
    return { jobId: job.id }
  }
  function stop(storeId: string, id: string, status: 'paused' | 'cancelled') {
    const job = errandFor(storeId, id)
    if (['succeeded', 'cancelled'].includes(job.status)) throw Error('采集任务已经结束')
    controllers.get(id)?.abort()
    const timer = timers.get(id)
    if (timer) clearTimeout(timer)
    timers.delete(id)
    inscribeErrand(job, { expectedRevision: job.revision, status })
    return { jobId: id }
  }
  return {
    handles(input) {
      return (
        input.action === 'catalog' ||
        input.action === 'catalog-thumbnail' ||
        (input.action === 'start' && ['collect', 'daily-check'].includes(input.kind)) ||
        (['pause', 'resume', 'cancel'].includes(input.action) &&
          'jobId' in input &&
          ['collect', 'daily-check'].includes(repo.getJob(input.jobId)?.kind ?? ''))
      )
    },
    async capabilities(storeId) {
      try {
        check(storeId)
        await options.provider.identity(storeId)
        check(storeId)
        return {
          catalog: true,
          collect: !repo.readOnly,
          dailyCheck: !repo.readOnly && options.getStore(storeId)?.platform === 'pdd-web',
          reason: repo.readOnly
            ? '知识迁移失败，采集写入已暂停，请核对迁移诊断'
            : '仅采集原料；学习与审核发布独立执行',
        }
      } catch (cause) {
        return {
          catalog: false,
          collect: false,
          reason: cause instanceof Error ? cause.message : '平台未就绪',
        }
      }
    },
    async request(raw) {
      const input = expertiseAssemblyEntrySchema.parse(raw)
      if (input.action === 'catalog') return catalog(input)
      if (input.action === 'catalog-thumbnail') return listingThumbnail(input)
      if (input.action === 'start' && ['collect', 'daily-check'].includes(input.kind))
        return start(input)
      if (input.action === 'pause' || input.action === 'cancel')
        return stop(input.storeId, input.jobId, input.action === 'cancel' ? 'cancelled' : 'paused')
      if (input.action === 'resume') {
        const job = errandFor(input.storeId, input.jobId)
        if (!['paused', 'needs-confirmation', 'failed'].includes(job.status))
          throw Error('只有已暂停或部分采集任务可以恢复')
        if (job.kind === 'daily-check' && job.payload.pendingDaily === true) {
          const result = await start({
            action: 'start',
            kind: 'daily-check',
            storeId: job.storeId,
            bindingIds: z.array(z.string()).parse(job.payload.bindingIds),
          })
          inscribeErrand(job, {
            expectedRevision: job.revision,
            status: 'cancelled',
            error: '已由人工重新核对并继续检查',
          })
          return result
        }
        cargoSchema.parse(job.payload)
        if (controllers.has(job.id) || timers.has(job.id))
          throw Error('采集任务仍在停止，请稍后恢复')
        const resumed = inscribeErrand(job, {
          expectedRevision: job.revision,
          status: 'queued',
          error: '',
        })
        schedule(resumed)
        return { jobId: job.id }
      }
      throw Error('此采集操作未接入')
    },
    removeStore(storeId) {
      listingReads.get(storeId)?.abort()
      for (const load of thumbnailLoads.values())
        if (load.storeId === storeId) load.controller.abort()
      for (const [id, canceller] of controllers)
        if (repo.getJob(id)?.storeId === storeId) canceller.abort()
      for (const [id, timer] of timers)
        if (repo.getJob(id)?.storeId === storeId) {
          clearTimeout(timer)
          timers.delete(id)
        }
      for (const [token, scope] of scopes)
        if (scope.identity.storeId === storeId) scopes.delete(token)
      removed.add(storeId)
    },
    async quiesceStore(storeId) {
      for (const [id, canceller] of controllers)
        if (repo.getJob(id)?.storeId === storeId) canceller.abort()
      await Promise.allSettled(
        [...runs.entries()]
          .filter(([, item]) => item.storeId === storeId)
          .map(([, item]) => item.promise),
      )
    },
    dispose() {
      if (closed) return
      for (const canceller of listingReads.values()) canceller.abort()
      for (const load of thumbnailLoads.values()) load.controller.abort()
      thumbnailLoads.clear()
      thumbnailAssets.clear()
      for (const [id, canceller] of controllers) {
        canceller.abort()
        const job = repo.getJob(id)
        if (job?.status === 'running')
          try {
            inscribeErrand(job, { expectedRevision: job.revision, status: 'paused' })
          } catch {
            /* Closing account cannot accept writes. */
          }
      }
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
      controllers.clear()
      scopes.clear()
      cursors.clear()
      closed = true
    },
  }
}
