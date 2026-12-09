import { compatibleUiPreference } from '@/shared/platform/uiPreferences'
import { computed, ref, watch, type Ref } from 'vue'
import type { ExpertiseErrand } from '../../shared/contracts/expertise'
import {
  expertiseHarvestOutcomeSchema,
  type ExpertiseListingSheet,
  type KnowledgeImportPreview,
} from '../../shared/contracts/expertiseAssembly'
import { buildExpertiseTenant } from './keeperService'

import { buildListingThumbnailHauler } from './listingDriver'

type Tenant = Pick<ReturnType<typeof buildExpertiseTenant>, 'pipeline' | 'query' | 'asset'>
/** Own only this onboarding's jobs. Never resume or replay unrelated historical requests. */
export function useExpertiseOnboarding(options: {
  storeId: Ref<string>
  workspaceId: Ref<string>
  client?: (workspace: string) => Tenant
}) {
  const busy = ref(false),
    error = ref(''),
    notice = ref('')
  const canHarvest = ref(false)
  const catalog = ref<ExpertiseListingSheet>(),
    selected = ref<string[]>([])
  const preview = ref<KnowledgeImportPreview>()
  const job = ref<ExpertiseErrand>(),
    jobId = ref(''),
    imported = ref(false)
  const sourceIds = ref<string[]>([])
  const studyCondition = ref('')
  const submissionUnknown = ref(false)
  const readProgress = ref<{ count: number; total: number | null; titles?: string[] }>()
  let generation = 0
  const client = () => (options.client ?? buildExpertiseTenant)(options.workspaceId.value)
  const activeJob = computed(
    () => Boolean(jobId.value) && (!job.value || ['queued', 'running'].includes(job.value.status)),
  )
  const percent = computed(() => {
    const progress = job.value?.progress
    return progress?.total
      ? Math.min(100, Math.floor((progress.completed / progress.total) * 100))
      : null
  })
  const partialCollection = computed(() => {
    const collection = job.value
    if (collection?.kind !== 'collect' || collection.status !== 'needs-confirmation') return
    const results = expertiseHarvestOutcomeSchema.safeParse(collection.checkpoint.results)
    if (!results.success || !results.data.length) return
    const readyProductIds = new Set(
      results.data
        .filter((row) => row.detail === 'complete' && !row.limitations.length)
        .map((row) => row.productId),
    )
    return {
      readyProductIds,
      pendingCount:
        Math.max(results.data.length, collection.progress.total ?? 0) - readyProductIds.size,
    }
  })
  const canBeginStudy = computed(
    () =>
      job.value?.storeId === options.storeId.value &&
      ((job.value.kind !== 'learn' && job.value.status === 'succeeded') ||
        Boolean(partialCollection.value?.readyProductIds.size)),
  )
  function reset() {
    generation++
    studyCondition.value = ''
    busy.value = false
    error.value = notice.value = jobId.value = ''
    readProgress.value = undefined
    catalog.value = undefined
    canHarvest.value = false
    preview.value = undefined
    job.value = undefined
    imported.value = false
    submissionUnknown.value = false
    selected.value = []
    sourceIds.value = []
  }
  watch(() => [options.storeId.value, options.workspaceId.value], reset, { flush: 'sync' })
  async function run(
    action: (service: Tenant, store: string, current: () => void) => Promise<void>,
  ) {
    if (busy.value) return
    const ticket = generation,
      store = options.storeId.value,
      workspace = options.workspaceId.value
    const current = () => {
      if (
        ticket !== generation ||
        store !== options.storeId.value ||
        workspace !== options.workspaceId.value
      )
        throw Error('店铺或账号已切换')
    }
    busy.value = true
    error.value = ''
    try {
      if (!store || !workspace) throw Error('请重新打开当前店铺引导')
      await action(client(), store, current)
    } catch (cause) {
      if (ticket === generation)
        error.value = (cause instanceof Error ? cause.message : String(cause)).replace(
          /^Error invoking remote method '[^']+': (?:Error: )?/,
          '',
        )
    } finally {
      if (ticket === generation) busy.value = false
    }
  }
  async function loadCatalog() {
    await run(async (service, store, current) => {
      if (jobId.value) throw Error('本次已有导入任务，请查看其结果')
      catalog.value = undefined
      selected.value = []
      notice.value = ''
      readProgress.value = { count: 0, total: null }
      const initialProgress = readProgress.value
      // Existing shop products can supply the animation while the platform returns its first page.
      void service
        .query({ type: 'products', page: { storeId: store, offset: 0, limit: 12 } })
        .then((page) => {
          current()
          if (readProgress.value === initialProgress)
            initialProgress.titles = page.items
              .filter((item) => item.binding.storeId === store)
              .map((item) => item.binding.title)
        })
        .catch(() => {})
      canHarvest.value = false
      const capabilities = await service.pipeline({ action: 'capabilities', storeId: store })
      current()
      const page = await service.pipeline({ action: 'catalog', storeId: store })
      current()
      // Keep the server's scope token. allMatching is not used: the exact previewed IDs are submitted.
      const items = [...page.items]
      readProgress.value = {
        count: items.length,
        total: page.total,
        titles: items.slice(0, 24).map((item) => item.title),
      }
      let lastSheet = page
      let cursor = page.nextCursor
      for (let pages = 1; cursor; pages++) {
        if (pages >= 1000 || items.length >= 10000) throw Error('商品范围过大，请在知识库分批导入')
        const next = await service.pipeline({ action: 'catalog', storeId: store, cursor })
        current()
        if (next.scopeToken !== page.scopeToken || next.identityVersion !== page.identityVersion)
          throw Error('商品范围已变化，请重新读取')
        items.push(...next.items)
        readProgress.value = {
          count: items.length,
          total: next.total ?? page.total,
          titles: items.slice(-24).map((item) => item.title),
        }
        lastSheet = next
        cursor = next.nextCursor
      }
      catalog.value = { ...lastSheet, items, nextCursor: null }
      if (lastSheet.complete) {
        // 平台范围令牌仅在当前进程有效，客户端只记录已读数量。
        try {
          compatibleUiPreference(
            'onboardingCatalogCount',
            JSON.stringify([options.workspaceId.value, store]),
          ).write(String(items.length))
        } catch {
          /* 存储不可用时仍保留本次读取结果。 */
        }
      }
      canHarvest.value = capabilities.collect
      selected.value = canHarvest.value
        ? items.filter((item) => !item.imported).map((item) => item.productId)
        : []
      notice.value = items.length
        ? `读取到 ${items.length} 件在售商品`
        : '没有可导入的在售商品，可稍后再做'
    })
  }
  async function chooseBlobs() {
    await run(async (service, store, current) => {
      if (jobId.value) throw Error('本次已有导入任务，请查看其结果')
      const chosen = await service.pipeline({ action: 'choose-sources', storeId: store })
      current()
      if (!chosen.sourceIds.length) {
        notice.value = '未选择文件'
        return
      }
      const result = await service.pipeline({
        action: 'preview-import',
        storeId: store,
        sourceIds: chosen.sourceIds,
      })
      current()
      sourceIds.value = chosen.sourceIds
      preview.value = result
    })
  }
  async function haulSimulation() {
    await run(async (service, store, current) => {
      if (jobId.value) throw Error('本次已有导入任务，请查看其结果')
      // 主进程只对源码 GM 登记的本店返回固定样例；这里不打开文件选择，也不访问真实平台。
      const chosen = await service.pipeline({ action: 'simulation-sources', storeId: store })
      current()
      if (!chosen.sourceIds.length) {
        notice.value = '模拟样例为空，可稍后重试'
        return
      }
      const result = await service.pipeline({
        action: 'preview-import',
        storeId: store,
        sourceIds: chosen.sourceIds,
      })
      current()
      sourceIds.value = chosen.sourceIds
      preview.value = result
      notice.value = `已读取模拟样例「${chosen.label}」：${result.files} 个文件、${result.parts} 段资料${
        result.duplicates ? `，${result.duplicates} 段重复将跳过` : ''
      }`
    })
  }
  async function startImport(kind: 'collect' | 'import') {
    if (activeJob.value || jobId.value || submissionUnknown.value) return
    await run(async (service, store, current) => {
      const page = catalog.value,
        file = preview.value
      const productIds = [...selected.value]
      if (kind === 'collect' && !canHarvest.value) throw Error('本店当前仅支持查看在售商品')
      if (kind === 'collect' && productIds.length > 1000)
        throw Error('单次最多导入1000件商品，请缩小本次选择，剩余商品可在知识库继续导入')
      if (
        kind === 'collect' &&
        (!page ||
          !productIds.length ||
          productIds.some((id) => !page.items.some((item) => item.productId === id)))
      )
        throw Error('请选择本次预览中的商品')
      if (kind === 'import' && !file) throw Error('请先预览文件')
      submissionUnknown.value = true
      const result = await service.pipeline({
        action: 'start',
        kind,
        storeId: store,
        ...(kind === 'collect' && page
          ? {
              catalog: {
                identityVersion: page.identityVersion,
                scopeToken: page.scopeToken,
                productIds,
                allMatching: false,
                total: productIds.length,
              },
            }
          : { sourceIds: [...sourceIds.value], estimateId: file!.previewId }),
      })
      current()
      if (typeof result.jobId !== 'string' || !result.jobId)
        throw Error('未收到任务编号，请在知识库核对提交结果')
      submissionUnknown.value = false
      jobId.value = result.jobId
      job.value = undefined
      preview.value = undefined
    })
  }
  async function refreshErrand() {
    if (!jobId.value) return
    await run(async (service, store, current) => {
      const id = jobId.value
      let found: ExpertiseErrand | undefined
      for (let offset = 0; offset < 10000; offset += 100) {
        const page = await service.query({
          type: 'jobs',
          page: { storeId: store, offset, limit: 100 },
        })
        current()
        found = page.items.find((item) => item.id === id && item.storeId === store)
        if (found || offset + page.items.length >= page.total) break
      }
      if (!found) throw Error('未找到本次任务，请在知识库核对；不要重复提交')
      job.value = found
      if (found.kind !== 'learn' && found.status === 'succeeded') {
        imported.value = true
        const count =
          found.kind === 'import' && typeof found.checkpoint.completed === 'number'
            ? found.checkpoint.completed
            : found.progress.completed
        notice.value = count ? `导入完成：${count} 项` : '导入结束，没有新增资料'
      }
      if (found.kind === 'learn' && found.status === 'succeeded')
        notice.value = '学习完成，请到知识库审核草稿'
      if (found.status === 'paused') notice.value = '任务已暂停'
      if (found.status === 'queued' || found.status === 'running') notice.value = ''
      if (found.status === 'cancelled') notice.value = '任务已取消'
      if (found.status === 'failed' || found.status === 'needs-confirmation') {
        notice.value = ''
        const status = found.status === 'failed' ? '任务失败' : '部分完成或待确认'
        if (!partialCollection.value)
          error.value = found.error?.trim() ? status + '：' + found.error.trim() : status
      }
    })
  }
  async function startLearning() {
    if (busy.value || activeJob.value || submissionUnknown.value) return
    const owner = generation
    studyCondition.value = '正在核对学习资料…'
    await run(async (service, store, current) => {
      const completed = job.value
      if (!completed || !canBeginStudy.value) throw Error('本次没有已核对的资料可以学习')
      const partial = partialCollection.value
      const blobOrigins = new Set<string>(
        completed.kind === 'import' && Array.isArray(completed.checkpoint.sourceIds)
          ? completed.checkpoint.sourceIds.filter((id): id is string => typeof id === 'string')
          : [],
      )
      const leases = completed.checkpoint.bindingLeases
      const ids = Array.isArray(leases)
        ? leases.flatMap((value) =>
            value && typeof value === 'object' && 'id' in value && typeof value.id === 'string'
              ? [value.id]
              : [],
          )
        : []
      const harvestedOrigins = new Set<string>(),
        fittedTie = new Set<string>()
      if (completed.kind === 'import') {
        const materials = await service.pipeline({ action: 'store-materials', storeId: store })
        current()
        materials.sourceIds
          .filter((id) => blobOrigins.has(id))
          .forEach((id) => harvestedOrigins.add(id))
      }
      for (let offset = 0; offset < 10000; offset += 100) {
        const page = await service.query({
          type: 'products',
          page: { storeId: store, offset, limit: 100 },
        })
        current()
        for (const row of page.items.filter(
          (item) =>
            item.binding.storeId === store &&
            (completed.kind === 'import' || ids.includes(item.binding.id)) &&
            (!partial || partial.readyProductIds.has(item.binding.productId)),
        )) {
          const detail = await service.query({
            type: 'detail',
            canonicalId: row.canonical.id,
            storeId: store,
          })
          current()
          const sources = detail.sources.filter(
            (source) =>
              !source.removed &&
              source.storeId === store &&
              (source.bindingId === row.binding.id || (!partial && !source.bindingId)) &&
              (completed.kind === 'import'
                ? blobOrigins.has(source.id)
                : source.updatedAt >= completed.createdAt),
          )
          if (sources.length) fittedTie.add(row.binding.id)
          sources.forEach((source) => harvestedOrigins.add(source.id))
        }
        if (offset + page.items.length >= page.total) break
        if (offset === 9900) throw Error('资料范围过大，请在知识库分批学习')
      }
      if (fittedTie.size > 1000) throw Error('本次商品过多，请在知识库分批学习')
      if (!harvestedOrigins.size) throw Error('本次没有新增可学习资料，可稍后在知识库选择')
      const scope = {
        storeId: store,
        bindingIds: [...fittedTie],
        sourceIds: [...harvestedOrigins],
      }
      studyCondition.value = '正在估算学习用量…'
      const estimate = await service.pipeline({ action: 'estimate', ...scope })
      current()
      studyCondition.value = '正在提交学习任务…'
      submissionUnknown.value = true
      const result = await service.pipeline({
        action: 'start',
        kind: 'learn',
        ...scope,
        estimateId: estimate.estimateId,
      })
      current()
      if (typeof result.jobId !== 'string' || !result.jobId)
        throw Error('未收到任务编号，请在知识库核对提交结果')
      submissionUnknown.value = false
      jobId.value = result.jobId
      job.value = undefined
      notice.value = '学习任务已提交，正在读取进度'
    })
    if (owner === generation) studyCondition.value = ''
  }
  async function changeErrand(action: 'pause' | 'cancel' | 'resume') {
    await run(async (service, store, current) => {
      if (!jobId.value) return
      await service.pipeline({ action, storeId: store, jobId: jobId.value })
      current()
    })
    if (!error.value) await refreshErrand()
  }
  return {
    learningStatus: studyCondition,
    busy,
    error,
    notice,
    catalog,
    canCollect: canHarvest,
    readProgress,
    assetThumbnail: (assetId: string) => client().asset(assetId),
    thumbnail: buildListingThumbnailHauler(catalog, options.storeId, client),
    selected,
    preview,
    job,
    jobId,
    imported,
    partialCollection,
    canStartLearning: canBeginStudy,
    activeJob,
    percent,
    submissionUnknown,
    loadCatalog,
    chooseFiles: chooseBlobs,
    loadSimulation: haulSimulation,
    startImport,
    refreshJob: refreshErrand,
    startLearning,
    cancel: () => changeErrand('cancel'),
    pause: () => changeErrand('pause'),
    resume: () => changeErrand('resume'),
    reset,
  }
}
