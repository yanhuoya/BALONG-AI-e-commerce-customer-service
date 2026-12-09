import { useExpertiseTraining } from './trainingDriver'
import { isRecoverableExpertiseErrand } from '../../shared/expertiseProgress'
import { publishExpertiseBatch, type BatchAssessOutcome } from './batchAssess'
import { useExpertiseIngestion } from './ingestionDriver'
import { useExpertiseListing } from './listingDriver'
import { useExpertiseMaintenance } from './maintenanceDriver'
import { useExpertiseMerchandiseStudy } from './merchandiseStudyDriver'
import { useExpertiseMiss } from './missDriver'
import { useExpertiseMerchandiseFamily } from './merchandiseFamilyDriver'
import { useExpertiseMerchandiseRecord } from './merchandiseRecordDriver'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useEngineShop } from '../../shared/state/engine'
import { getDesktop } from '@/shared/platform/desktop'
import {
  expertiseSketchSchema,
  expertiseReachSchema,
  ceilingExpertiseQuestionVariants,
} from '../../shared/contracts/expertise'
import { isExpertiseMerchandiseRecordOrigin } from '../../shared/contracts/expertiseMerchandiseRecord'
import type { ExpertiseMerchandiseRecordBoard } from '../../shared/contracts/expertiseMerchandiseRecord'
import type {
  KnowledgeDraftInput,
  ExpertiseRecord,
  ExpertiseErrand,
  ExpertiseMiss,
  ExpertiseMerchandiseCard,
  ExpertiseReach,
  ExpertisePreference,
  ExpertiseOrigin,
  ExpertiseRevision,
  MerchandiseTie,
} from '../../shared/contracts/expertise'
import type {
  ExpertiseParticular,
  ExpertiseSummary,
  ExpertiseTrial,
  ExpertisePaneFrame,
  ExpertiseAskQuery,
  ExpertiseKeeperLeaf,
} from '../../shared/contracts/expertiseTenant'
import type {
  ExpertiseAssemblyCapabilities,
  ExpertiseAssemblyEntry,
} from '../../shared/contracts/expertiseAssembly'
import { buildExpertiseTenant } from './keeperService'

const harvestNotice = '正在采集商品资料，完成后可在商品条目开始学习。'

/** Local manager state is independent from reception selection; async results retain account/store leases. */
// IPC retains the last frame when a route remounts. Open a product shortcut once per frame.
let handledProductFrame = ''

export function useExpertiseKeeper(entry?: () => 'library' | 'problems' | 'training') {
  const runtime = useEngineShop(),
    desktop = getDesktop()
  const workspace = ref(''),
    storeId = ref(''),
    search = ref(''),
    page = ref(0),
    tab = ref<ExpertiseKeeperLeaf>(entry?.() === 'training' ? 'training' : 'products')
  const view = ref<'library' | 'quality' | 'review' | 'misses' | 'settings'>(
      entry?.() === 'problems' ? 'quality' : 'library',
    ),
    error = ref(''),
    notice = ref(''),
    loading = ref(false),
    busy = ref(false)
  const reason = (cause: unknown) =>
    (cause instanceof Error ? cause.message : String(cause)).replace(
      /^Error invoking remote method 'knowledge:request': (?:Error: )?/,
      '',
    )
  const training = useExpertiseTraining({ workspace, storeId, client, reason })
  const {
    trainingProducts,
    trainingProductId,
    trainingSession,
    trainingLoading,
    trainingError,
    loadTrainingProducts,
  } = training
  const products = ref<ExpertiseMerchandiseCard[]>([]),
    entries = ref<ExpertiseRecord[]>([]),
    total = ref(0),
    summary = ref<ExpertiseSummary>(),
    jobs = ref<ExpertiseErrand[]>([]),
    settings = ref<ExpertisePreference>()
  const capabilities = ref<ExpertiseAssemblyCapabilities>(),
    selection = ref<string[]>([]),
    allScope = ref(false)
  const detail = ref<ExpertiseParticular>(),
    detailBinding = ref<MerchandiseTie>(),
    detailTab = ref<'profile' | 'qa' | 'sources' | 'package' | 'trial' | 'context'>('qa')
  let bundlePersistBarrier: (() => Promise<void>) | undefined
  function setBundlePersistBarrier(guard?: () => Promise<void>) {
    bundlePersistBarrier = guard
  }
  const editableBindings = computed(
    () =>
      detail.value?.bindings.filter(
        (b) =>
          b.storeId === storeId.value && b.productId === detailBinding.value?.productId && b.active,
      ) || [],
  )
  function canEditReach(scope: ExpertiseReach) {
    if (!detail.value) return true
    return scope.kind === 'canonical'
      ? scope.canonicalId === detail.value.canonical?.id
      : scope.kind === 'binding' && editableBindings.value.some((b) => b.id === scope.bindingId)
  }
  const editableEntries = computed(
    () => detail.value?.entries.filter((e) => canEditReach(e.draft.scope)) || [],
  )
  function projectedOrigins(value: ExpertiseParticular) {
    const bindings = value.bindings.filter(
      (b) => b.storeId === storeId.value && b.productId === detailBinding.value?.productId,
    )
    const dependencies = new Set(
      value.entries
        .filter((e) => canEditReach(e.draft.scope))
        .flatMap((e) => [e.draft, ...(e.approved ? [e.approved] : [])])
        .flatMap((v) => v.sourceRefs.map((r) => r.sourceId)),
    )
    return value.sources.filter(
      (s) =>
        !isExpertiseMerchandiseRecordOrigin(s) &&
        (bindings.some((b) => b.id === s.bindingId) || dependencies.has(s.id)),
    )
  }
  const sourceOriginLabel = (source: ExpertiseOrigin) =>
    `来源店铺：${stores.value.find((s) => s.id === source.storeId)?.storeName || source.storeId}${source.storeId !== storeId.value ? '（共享知识引用）' : '（本店）'}`
  const draft = ref<KnowledgeDraftInput>(),
    dirty = ref(false),
    saved = ref<ExpertiseRevision>(),
    autosave = ref('')
  const editorRecord = computed(
    () =>
      editableEntries.value.find((item) => item.id === draft.value?.id) ??
      entries.value.find((item) => item.id === draft.value?.id),
  )
  const canReviewDraft = computed(() =>
    Boolean(draft.value && (dirty.value || editorRecord.value?.status !== 'approved')),
  )
  const questionVariantsRequireReview = computed(() => {
    const current = draft.value?.keywords ?? []
    const approved = editorRecord.value?.approved?.keywords ?? []
    return JSON.stringify(current) !== JSON.stringify(approved)
  })
  const reviewEntries = ref<ExpertiseRecord[]>([]),
    excluded = ref<string[]>([]),
    affected = ref<string[]>([])
  const question = ref(''),
    trial = ref<ExpertiseTrial>(),
    trialSku = ref(''),
    sources = ref<ExpertiseOrigin[]>([])
  const {
    catalog,
    catalogIds,
    catalogAll,
    catalogOpen,
    catalogSearch,
    load: loadCatalog,
    thumbnail: loadCatalogThumbnail,
    collect: harvestListingSelection,
    reset: resetListing,
  } = useExpertiseListing({ client, storeId, search })
  const batchResults = ref<BatchAssessOutcome[]>([])
  const {
    preparingLearning,
    estimate,
    ocrPreview,
    learnProduct,
    learnProducts: learnMerchandise,
    recognizeProduct,
    startLearn,
    learnStore,
    saveImageDescriptions: persistPictureDescriptions,
    reset: resetStudy,
  } = useExpertiseMerchandiseStudy({
    client,
    storeId,
    notice,
    refresh,
    // 打开详情的编辑器状态仍由本 controller 唯一持有。
    selectBinding: (binding, nextOrigins) => {
      detailBinding.value = binding
      sources.value = nextOrigins
    },
  })
  const ingestion = useExpertiseIngestion({
    client,
    storeId,
    binding: detailBinding,
    refresh,
    notice,
  })
  const importPreview = ingestion.preview
  const stores = computed(() => runtime.snapshot.stores),
    currentStore = computed(() => stores.value.find((s) => s.id === storeId.value))
  const {
    deleteReview,
    removing,
    addingProduct,
    newTitle,
    newProductId,
    canonicalId,
    canonicals,
    loadCanonicals: haulCanonicals,
    previewDeleteFamily,
    confirmDeleteFamily,
    createProduct,
    removeBinding,
  } = useExpertiseMerchandiseFamily({
    client,
    storeId,
    detailBinding,
    saveDraft,
    closeEditor,
    refresh,
    notice,
  })
  const holdRevisionNo = ref(0)
  const sketchSession = ref(0)
  let editGeneration = 0,
    frameRevisionNo = -1
  let suggestionAsk = 0
  let answerAsk = 0
  const questionSuggestions = ref<string[]>([])
  const suggestingQuestions = ref(false)
  const questionSuggestionError = ref('')
  const answerSuggestion = ref('')
  const suggestingAnswer = ref(false)
  const answerSuggestionError = ref('')
  watch(
    [
      sketchSession,
      holdRevisionNo,
      () => draft.value?.question,
      () => draft.value?.answer,
      () => JSON.stringify(draft.value?.scope),
    ],
    () => {
      suggestionAsk++
      questionSuggestions.value = []
      suggestingQuestions.value = false
      questionSuggestionError.value = ''
      answerAsk++
      answerSuggestion.value = ''
      suggestingAnswer.value = false
      answerSuggestionError.value = ''
    },
    { flush: 'sync' },
  )
  async function generateSimilarQuestions() {
    const input = draft.value
    if (
      !input?.question.trim() ||
      !input.answer.trim() ||
      suggestingQuestions.value ||
      (input.keywords?.length ?? 0) >= ceilingExpertiseQuestionVariants
    )
      return
    const request = ++suggestionAsk
    questionSuggestions.value = []
    questionSuggestionError.value = ''
    suggestingQuestions.value = true
    try {
      const { id, scope, question, answer, keywords } = input
      const candidates = await client().suggestQuestions({
        storeId: storeId.value,
        id,
        scope,
        question,
        answer,
        keywords,
      })
      if (request !== suggestionAsk || discarded) return
      questionSuggestions.value = candidates
      if (!candidates.length) questionSuggestionError.value = '没有生成新的相似问法'
    } catch (cause) {
      if (request === suggestionAsk && !discarded) questionSuggestionError.value = reason(cause)
    } finally {
      if (request === suggestionAsk && !discarded) suggestingQuestions.value = false
    }
  }
  async function generateAnswer() {
    const input = draft.value
    if (!input?.question.trim() || suggestingAnswer.value) return
    const request = ++answerAsk
    answerSuggestion.value = ''
    answerSuggestionError.value = ''
    suggestingAnswer.value = true
    try {
      const { id, scope, question, answer } = input
      const suggestion = await client().suggestAnswer({
        id,
        scope,
        question,
        answer,
        storeId: storeId.value,
      })
      if (request === answerAsk && !discarded) answerSuggestion.value = suggestion
    } catch (cause) {
      if (request === answerAsk && !discarded) answerSuggestionError.value = reason(cause)
    } finally {
      if (request === answerAsk && !discarded) suggestingAnswer.value = false
    }
  }
  function useAnswerSuggestion() {
    if (!draft.value || !answerSuggestion.value) return
    if (draft.value.answer !== answerSuggestion.value) {
      draft.value = { ...draft.value, answer: answerSuggestion.value }
      changed()
    } else {
      answerSuggestion.value = ''
    }
  }
  let liveRun: symbol | undefined
  const draftMiss = ref<ExpertiseMiss>()
  const draftMissBinding = ref<MerchandiseTie>()
  const { misses, missStatus, missUpdating, changeMissStatus, updateMissDisposition } =
    useExpertiseMiss({
      client,
      workspace,
      storeId,
      page,
      total,
      notice,
      error,
      refresh,
      leaseRevision: () => holdRevisionNo.value,
      isDisposed: () => discarded,
      runtimeWorkspaceId: () => runtime.snapshot.workspaceId,
    })
  const replacementWaiters = new Set<() => void>()
  const maintenance = useExpertiseMaintenance({
    client,
    workspace,
    storeId,
    currentStoreName: () => currentStore.value?.storeName,
    captureLease: () => ({
      revision: holdRevisionNo.value,
      workspaceId: workspace.value,
      storeId: storeId.value,
    }),
    leaseRevision: () => holdRevisionNo.value,
    contextRevision: () => frameRevisionNo,
    runtimeWorkspaceId: () => runtime.snapshot.workspaceId,
    isDisposed: () => discarded,
    assertCaptured: assertCapturedHold,
    closeEditor,
    applyReplacementContext: adoptReplacementFrame,
    notice,
  })
  const {
    restorePreview,
    clearScope,
    clearPreview,
    clearConfirmation,
    backup,
    backupStore,
    chooseRestore,
    chooseStoreRestore,
    restoreBackup,
    previewClear,
    clearKnowledge,
  } = maintenance
  const merchandiseRecordFocus = ref<HTMLElement>()
  const focusProductKnowledge = ref(false)
  const productProfile = useExpertiseMerchandiseRecord({
    client,
    storeId,
    refresh,
    notice,
    error,
  })
  watch(storeId, () => {
    maintenance.reset()
    clearTimeout(progressTimer)
    jobs.value = []
    misses.value = []
    missStatus.value = 'open'
    missUpdating.value = ''
    total.value = 0
    training.reset()
    resetStudy()
    productProfile.reset()
    ingestion.reset()
    batchResults.value = []
    focusProductKnowledge.value = false
  })
  function client() {
    const service = buildExpertiseTenant(workspace.value),
      revision = holdRevisionNo.value,
      w = workspace.value,
      shop = storeId.value
    const guard = async <T>(promise: Promise<T>): Promise<T> => {
      try {
        const result = await promise
        assertCapturedHold(revision, w, shop)
        return result
      } catch (cause) {
        assertCapturedHold(revision, w, shop)
        throw cause
      }
    }
    return {
      ...service,
      productPackage: (input: Parameters<typeof service.productPackage>[0]) =>
        guard(service.productPackage(input)),
      productPackageImages: (shop: string, bindingId: string) =>
        guard(service.productPackageImages(shop, bindingId)),
      query: <T extends ExpertiseAskQuery>(query: T) => guard(service.query(query)),
      general: (...args: Parameters<typeof service.general>) => guard(service.general(...args)),
      command: (input: Parameters<typeof service.command>[0]) => guard(service.command(input)),
      saveDraft: (...args: Parameters<typeof service.saveDraft>) =>
        guard(service.saveDraft(...args)),
      suggestQuestions: (...args: Parameters<typeof service.suggestQuestions>) =>
        guard(service.suggestQuestions(...args)),
      suggestAnswer: (...args: Parameters<typeof service.suggestAnswer>) =>
        guard(service.suggestAnswer(...args)),
      publish: (input: ExpertiseRevision) => guard(service.publish(input)),
      trial: (input: Parameters<typeof service.trial>[0]) => guard(service.trial(input)),
      asset: (id: string) => guard(service.asset(id)),
      deleteFamily: (input: Parameters<typeof service.deleteFamily>[0]) =>
        guard(service.deleteFamily(input)),
      pipeline: <T extends ExpertiseAssemblyEntry>(input: T) => guard(service.pipeline(input)),
      backup: (canonicalId?: string, shop?: string, bindingId?: string) =>
        guard(service.backup(canonicalId, shop, bindingId)),
      restorePreview: (shop?: string) => guard(service.restorePreview(shop)),
      clearPreview: (scope: Parameters<typeof service.clearPreview>[0]) =>
        guard(service.clearPreview(scope)),
      associateTitlePairs: (...args: Parameters<typeof service.associateTitlePairs>) =>
        guard(service.associateTitlePairs(...args)),
      reassociate: (input: Parameters<typeof service.reassociate>[0]) =>
        guard(service.reassociate(input)),
      productProfile: (storeId: string, bindingId: string) =>
        guard(service.productProfile(storeId, bindingId)),
      // The profile controller discards any tokens returned after its editor lease ends.
      // The main process validates the workspace and product on every staging request.
      saveProductProfile: (input: Parameters<typeof service.saveProductProfile>[0]) =>
        guard(service.saveProductProfile(input)),
      context: () => guard(Promise.resolve(service.context())),
      hide: () => guard(Promise.resolve(service.hide())),
    }
  }
  let ticket = 0,
    discarded = false,
    timer: ReturnType<typeof setTimeout> | undefined,
    persistTail: Promise<void> = Promise.resolve(),
    deletingRecordIdent: string | undefined,
    offFrame: (() => void) | undefined,
    offShut: (() => void) | undefined
  let listingResend:
    | { revision: number; message: string; cursor: string; filter: string }
    | undefined

  function readCatalog(cursor = '', filter = search.value) {
    const revision = holdRevisionNo.value
    return run(async () => {
      if (cursor && catalog.value) catalogOpen.value = true
      try {
        await loadCatalog(cursor, filter)
        while (catalogOpen.value && catalog.value?.nextCursor) {
          cursor = catalog.value.nextCursor
          await new Promise<void>((resolve) =>
            setTimeout(resolve, 1000 + Math.floor(Math.random() * 2001)),
          )
          if (discarded || revision !== holdRevisionNo.value || !catalogOpen.value) return
          await loadCatalog(cursor, filter)
        }
      } catch (cause) {
        if (revision === holdRevisionNo.value)
          listingResend = { revision, message: reason(cause), cursor, filter }
        throw cause
      }
    })
  }

  function retryRead() {
    const retry = listingResend
    if (retry && retry.revision === holdRevisionNo.value && retry.message === error.value)
      return readCatalog(retry.cursor, retry.filter)
    return run(refresh)
  }

  async function run(action: () => Promise<void>) {
    if (busy.value) return
    const token = Symbol()
    liveRun = token
    listingResend = undefined
    busy.value = true
    error.value = ''
    try {
      await action()
    } catch (cause) {
      if (liveRun === token) error.value = reason(cause)
    } finally {
      if (liveRun === token) {
        busy.value = false
        liveRun = undefined
      }
    }
  }
  function assertCapturedHold(revision: number, w: string, shop: string) {
    assertHold(w, shop)
    if (revision !== holdRevisionNo.value) throw Error('知识库显示范围已改变，已丢弃旧结果')
  }
  function assertHold(w: string, s: string) {
    if (
      discarded ||
      workspace.value !== w ||
      storeId.value !== s ||
      runtime.snapshot.workspaceId !== w
    )
      throw Error('店铺或账号已改变，已丢弃旧结果')
  }
  let progressTimer: ReturnType<typeof setTimeout> | undefined
  const backgroundErrand = computed(() =>
    jobs.value.filter(
      (job) =>
        job.storeId === storeId.value &&
        !['succeeded', 'cancelled'].includes(job.status) &&
        (job.kind !== 'learn' ||
          !Array.isArray(job.payload?.bindingIds) ||
          !job.payload.bindingIds.length),
    ),
  )
  async function jobAction(input: ExpertiseAssemblyEntry) {
    await client().pipeline(input)
    await refresh()
  }
  async function progressErrand(service: ReturnType<typeof client>, shop: string) {
    const first = await service.query({ type: 'jobs', page: { storeId: shop, limit: 100 } })
    let last = first.items,
      offset = last.length
    const items = new Map(first.items.map((job) => [job.id, job]))
    // The repository puts unfinished work first; fetch further pages only while recovery work continues.
    while (offset < first.total && last.length && last.every(isRecoverableExpertiseErrand)) {
      const next = await service.query({
        type: 'jobs',
        page: { storeId: shop, offset, limit: 100 },
      })
      last = next.items
      offset += last.length
      for (const job of last) items.set(job.id, job)
    }
    return { ...first, items: [...items.values()] }
  }
  let displayedGeneralSheet = ''
  let displayedAssessReach = ''
  async function refresh() {
    if (!storeId.value || !workspace.value) return
    const id = ++ticket,
      w = workspace.value,
      s = storeId.value,
      service = client()
    clearTimeout(progressTimer)
    const generalSheet =
      view.value === 'library' && tab.value === 'general'
        ? JSON.stringify([w, s, search.value, page.value])
        : ''
    if (!generalSheet) displayedGeneralSheet = ''
    const assessReach = view.value === 'review' ? JSON.stringify([w, s, search.value]) : ''
    if (!assessReach) displayedAssessReach = ''
    loading.value =
      !(generalSheet && displayedGeneralSheet === generalSheet) &&
      // 保留同一店铺/筛选已读取的审核列表，删除及末页回退时后台更新，不卸载列表。
      !(assessReach && displayedAssessReach === assessReach) &&
      !(
        view.value === 'library' &&
        tab.value === 'products' &&
        products.value.length &&
        products.value.every((p) => p.binding.storeId === s)
      )
    try {
      const [nextSummary, nextCapabilities, nextErrand] = await Promise.all([
        service.query({ type: 'summary', storeId: s }),
        service.pipeline({ action: 'capabilities', storeId: s }),
        progressErrand(service, s),
      ])
      assertHold(w, s)
      if (id !== ticket) return
      summary.value = nextSummary
      capabilities.value = nextCapabilities
      const completed = nextErrand.items.find(
        (job) =>
          job.status === 'succeeded' &&
          jobs.value.some((old) => old.id === job.id && old.status !== 'succeeded'),
      )
      if (completed?.kind === 'collect') notice.value = ''
      else if (
        completed?.kind === 'learn' &&
        (!Array.isArray(completed.payload.bindingIds) || !completed.payload.bindingIds.length)
      )
        notice.value = '通用资料学习已结束，请到「对话记录 → 待审核」核对草稿。'
      jobs.value = nextErrand.items
      // The initial action banner must follow durable job state, including pause/cancel.
      if (
        notice.value === harvestNotice &&
        !jobs.value.some(
          (job) => job.kind === 'collect' && ['queued', 'running'].includes(job.status),
        )
      ) {
        notice.value = jobs.value.some(
          (job) =>
            job.kind === 'collect' &&
            ['paused', 'needs-confirmation', 'failed'].includes(job.status),
        )
          ? '商品采集已暂停或范围不完整，请查看任务原因；已取得的资料已保留。'
          : '商品采集已结束，已取得的资料已保留。'
      }
      if (view.value === 'misses') {
        const result = await service.query({
          type: 'misses',
          page: {
            storeId: s,
            search: search.value,
            offset: page.value * 20,
            limit: 20,
            status: missStatus.value,
          },
        })
        assertHold(w, s)
        if (id !== ticket) return
        misses.value = result.items
        total.value = result.total
      } else if (view.value === 'settings') {
        const result = await service.query({ type: 'settings' })
        assertHold(w, s)
        if (id !== ticket) return
        settings.value = result
      } else if (view.value === 'review') {
        const result = await waitingSheet(service, s, search.value, page.value * 20, 20)
        assertHold(w, s)
        if (id !== ticket) return
        displayedAssessReach = assessReach
        entries.value = result.items
        total.value = result.total
      } else if (view.value === 'library' && tab.value === 'products') {
        const result = await service.query({
          type: 'products',
          page: { storeId: s, search: search.value, offset: page.value * 20, limit: 20 },
        })
        assertHold(w, s)
        if (id !== ticket) return
        products.value = result.items
        total.value = result.total
      } else if (view.value === 'library' && tab.value === 'general') {
        const result = await service.general(
          { storeId: s, search: search.value, offset: page.value * 20, limit: 20 },
          'library',
        )
        assertHold(w, s)
        if (id !== ticket) return
        displayedGeneralSheet = generalSheet
        entries.value = result.items
        total.value = result.total
      }
      if (detail.value && detailBinding.value && detailTab.value === 'sources') {
        const bindingId = detailBinding.value.id
        const latest = await service.query({
          type: 'detail',
          canonicalId: detail.value.canonical!.id,
        })
        assertHold(w, s)
        if (
          id === ticket &&
          detailBinding.value?.id === bindingId &&
          detailTab.value === 'sources'
        ) {
          detail.value = latest
          sources.value = projectedOrigins(latest)
        }
      }
    } catch (cause) {
      if (id === ticket && !discarded) error.value = reason(cause)
    } finally {
      if (id === ticket) {
        loading.value = false
        if (!discarded && jobs.value.some((job) => ['queued', 'running'].includes(job.status)))
          progressTimer = setTimeout(() => {
            void refresh()
          }, 1500)
      }
    }
  }
  function editable(version: ExpertiseRevision): KnowledgeDraftInput {
    return {
      id: version.id,
      expectedRevision: version.revision,
      scope: expertiseReachSchema.parse(version.scope),
      question: version.question,
      answer: version.answer,
      keywords: [...version.keywords],
      field: version.field,
      conflictKey: version.conflictKey,
      origin: version.origin,
      modelEvidence: version.modelEvidence,
      sourceRefs: version.sourceRefs.map((r) => ({ sourceId: r.sourceId, revision: r.revision })),
      expiresAt: version.expiresAt,
    }
  }
  function currentRecord(entry: ExpertiseRecord): ExpertiseRecord {
    const candidates = [
      detail.value?.entries.find((value) => value.id === entry.id),
      entries.value.find((value) => value.id === entry.id),
      entry,
    ].filter((value): value is ExpertiseRecord => Boolean(value))
    return candidates.reduce((latest, value) => (value.revision > latest.revision ? value : latest))
  }
  function reconcileRevision(version: ExpertiseRevision) {
    const update = (entry: ExpertiseRecord): ExpertiseRecord =>
      entry.id === version.id
        ? { ...entry, revision: version.revision, status: 'draft', draft: version }
        : entry
    if (detail.value) detail.value.entries = detail.value.entries.map(update)
    entries.value = entries.value.map(update)
  }
  function persistOnce() {
    clearTimeout(timer)
    const revision = holdRevisionNo.value,
      w = workspace.value,
      shop = storeId.value,
      session = sketchSession.value
    const operation = persistTail.then(async () => {
      assertCapturedHold(revision, w, shop)
      if (session !== sketchSession.value) throw Error('编辑内容已切换，请重新操作')
      if (
        !dirty.value ||
        !draft.value ||
        (deletingRecordIdent && draft.value.id === deletingRecordIdent)
      )
        return
      if (!draft.value.question.trim() || !draft.value.answer.trim())
        throw Error('请填写问题和答案后保存；草稿仍保留在编辑器中')
      const input = expertiseSketchSchema.parse(draft.value),
        generation = editGeneration
      if (input.scope.kind === 'template' && !input.scope.storeIds.length)
        throw Error('请至少选择一家适用店铺')
      if (!canEditReach(input.scope)) throw Error('此覆盖不属于当前店铺商品，请从所属店铺打开')
      autosave.value = '正在保存草稿…'
      try {
        const version = await client().saveDraft(
          input,
          input.id ? undefined : draftMiss.value?.id,
          true,
        )
        assertCapturedHold(revision, w, shop)
        reconcileRevision(version)
        if (session !== sketchSession.value) throw Error('编辑内容已切换，请重新操作')
        saved.value = version
        dirty.value = generation !== editGeneration
        if (draft.value) {
          draft.value.id = version.id
          draft.value.expectedRevision = version.revision
        }
        autosave.value = dirty.value ? '正在保存较新的编辑…' : '草稿已自动保存 · 尚未发布'
      } catch (cause) {
        if (revision === holdRevisionNo.value && session === sketchSession.value)
          autosave.value = '保存失败，草稿已保留'
        throw cause
      }
    })
    persistTail = operation.catch(() => {})
    return operation
  }
  async function saveEditorAnswer() {
    const service = client()
    await saveDraft()
    const version = saved.value
    if (
      draftMiss.value ||
      questionVariantsRequireReview.value ||
      view.value === 'review' ||
      (view.value === 'library' && tab.value === 'general') ||
      !version ||
      version.scope.kind !== 'store'
    )
      return
    if (version.scope.storeId !== storeId.value) throw Error('店铺已切换，请重新打开问答')
    await service.publish(version)
    autosave.value = '已保存并生效'
    await refresh()
  }
  async function saveDraft() {
    const revision = holdRevisionNo.value,
      w = workspace.value,
      shop = storeId.value,
      session = sketchSession.value
    do {
      await persistOnce()
      assertCapturedHold(revision, w, shop)
      if (session !== sketchSession.value) throw Error('编辑内容已切换，请重新操作')
    } while (dirty.value && (!deletingRecordIdent || draft.value?.id !== deletingRecordIdent))
  }
  function changed() {
    editGeneration++
    dirty.value = true
    saved.value = undefined
    autosave.value = '未发布草稿'
    clearTimeout(timer)
    const revision = holdRevisionNo.value
    timer = setTimeout(() => {
      void saveDraft().catch((cause) => {
        if (
          !discarded &&
          revision === holdRevisionNo.value &&
          workspace.value === runtime.snapshot.workspaceId
        )
          error.value = reason(cause)
      })
    }, 650)
  }
  function discardDraft() {
    sketchSession.value++
    draftMiss.value = undefined
    draftMissBinding.value = undefined
    clearTimeout(timer)
    draft.value = undefined
    dirty.value = false
    saved.value = undefined
  }
  async function eraseExpertiseRecord(target: ExpertiseRecord) {
    const service = client()
    const revision = holdRevisionNo.value,
      w = workspace.value,
      shop = storeId.value
    const editingTarget = draft.value?.id === target.id
    if (editingTarget) {
      deletingRecordIdent = target.id
      clearTimeout(timer)
    }
    try {
      if (editingTarget) await persistTail
      assertCapturedHold(revision, w, shop)
      await service.command({
        type: 'delete-entry',
        entryId: target.id,
        expectedRevision: target.revision,
      })
      if (draft.value?.id === target.id) discardDraft()
      if (detail.value)
        detail.value.entries = detail.value.entries.filter((entry) => entry.id !== target.id)
      const profile = productProfile.profile.value
      if (profile?.knowledgePoints.some((point) => point.id === target.id)) {
        productProfile.profile.value = {
          ...profile,
          knowledgePoints: profile.knowledgePoints.filter((point) => point.id !== target.id),
        }
        try {
          const next = await service.productProfile(shop, profile.binding.id)
          const current = productProfile.profile.value
          if (current?.binding.id === next.binding.id)
            productProfile.profile.value = {
              ...current,
              knowledge: next.knowledge,
              knowledgePoints: next.knowledgePoints,
            }
        } catch {
          if (revision === holdRevisionNo.value)
            notice.value = '知识点已删除，重新打开商品可刷新计数'
        }
      }
    } finally {
      if (deletingRecordIdent === target.id) deletingRecordIdent = undefined
    }
  }
  async function saveSettings() {
    if (!settings.value) return
    await client().command({ type: 'save-settings', settings: settings.value })
    notice.value = '知识库设置已保存'
  }
  async function closeEditor() {
    // 包编辑与旧问答共用窗口关闭保护；保存失败不能隐藏仍有人工编辑的窗口。
    await bundlePersistBarrier?.()
    if (productProfile.saving.value) throw Error('正在保存商品资料，请稍候')
    if (productProfile.dirty.value && !(await productProfile.save())) {
      detailTab.value = 'profile'
      throw Error(productProfile.error.value || '商品资料尚未保存')
    }
    maintenance.clearRestorePreview()
    do {
      await saveDraft()
    } while (dirty.value)
    sketchSession.value++
    draftMiss.value = undefined
    draftMissBinding.value = undefined
    draft.value = undefined
    saved.value = undefined
    detail.value = undefined
    detailBinding.value = undefined
    sources.value = []
    detailTab.value = 'qa'
    trial.value = undefined
    question.value = ''
    trialSku.value = ''
    resetListing()
    productProfile.reset()
    focusProductKnowledge.value = false
  }
  function recordInteractionLocked() {
    if (!productProfile.saving.value) return false
    productProfile.setError('正在保存商品资料，请稍候再切换')
    return true
  }
  async function changeStore(next: string) {
    if (recordInteractionLocked()) return
    await run(async () => {
      await closeEditor()
      holdRevisionNo.value++
      storeId.value = next
      selection.value = []
      allScope.value = false
      page.value = 0
      trial.value = undefined
      notice.value = ''
      error.value = ''
      missStatus.value = 'open'
      missUpdating.value = ''
      misses.value = []
      total.value = 0
      await refresh()
      if (tab.value === 'training') void loadTrainingProducts()
    })
  }
  function selectLibraryLeaf(next: ExpertiseKeeperLeaf) {
    tab.value = next
    view.value = 'library'
    selection.value = []
    allScope.value = false
    page.value = 0
  }
  async function changeTab(next: ExpertiseKeeperLeaf) {
    if (recordInteractionLocked()) return
    await run(async () => {
      await closeEditor()
      selectLibraryLeaf(next)
      await refresh()
    })
    // Training must not hold the global busy lease while it walks product pages,
    // otherwise the shop selector becomes a silent no-op on a large catalog.
    if (tab.value === next && next === 'training') void loadTrainingProducts()
  }
  async function openTraining(target: Pick<MerchandiseTie, 'storeId' | 'productId'>) {
    if (target.storeId !== storeId.value)
      throw Error('商品不属于当前知识库店铺，请刷新商品列表后重试')
    const revision = holdRevisionNo.value
    const owner = workspace.value
    await closeEditor()
    assertCapturedHold(revision, owner, target.storeId)
    selectLibraryLeaf('training')
    training.selectProduct(target.productId)
    await refresh()
    if (tab.value === 'training' && trainingProductId.value === target.productId)
      void loadTrainingProducts()
  }
  async function setScreen(next: typeof view.value) {
    await closeEditor()
    if (next === 'misses') {
      missStatus.value = 'open'
      missUpdating.value = ''
      notice.value = ''
      error.value = ''
    }
    view.value = next
    selection.value = []
    allScope.value = false
    page.value = 0
    await refresh()
  }
  async function showView(next: typeof view.value) {
    if (recordInteractionLocked()) return
    await run(() => setScreen(next))
  }
  async function openProduct(
    row: Pick<ExpertiseMerchandiseCard, 'canonical' | 'binding'>,
    tab: typeof detailTab.value = 'profile',
    isCurrent = () => true,
  ) {
    if (row.binding.storeId !== storeId.value) throw Error('商品不属于当前店铺，请刷新后重试')
    if (!isCurrent()) return
    await closeEditor()
    if (!isCurrent()) return
    const w = workspace.value,
      s = storeId.value
    const result = await client().query({ type: 'detail', canonicalId: row.canonical.id })
    if (!isCurrent()) return
    assertHold(w, s)
    // 综合学习始终针对本店根商品，不能把 SKU 绑定误作独立训练包。
    const targetTie =
      tab === 'package' && row.binding.skuId
        ? result.bindings.find(
            (binding) =>
              binding.storeId === s &&
              binding.productId === row.binding.productId &&
              !binding.skuId &&
              binding.active,
          )
        : row.binding
    if (!targetTie) throw Error('当前商品根关联已失效，请刷新后重试')
    detail.value = result
    detailBinding.value = targetTie
    sources.value = projectedOrigins(result)
    detailTab.value = tab
    question.value = ''
    trial.value = undefined
    trialSku.value = ''
    if (tab === 'profile') await loadEditorProfile()
  }
  async function loadEditorProfile() {
    const binding = detailBinding.value
    if (
      !binding ||
      productProfile.loading.value ||
      productProfile.profile.value?.binding.id === binding.id
    )
      return
    await productProfile.open(binding.id)
  }
  async function openProductProfile(
    row: ExpertiseMerchandiseCard,
    trigger?: HTMLElement,
    focusExpertise = false,
  ) {
    await run(async () => {
      await openProduct(row)
      merchandiseRecordFocus.value = trigger
      focusProductKnowledge.value = focusExpertise
    })
  }
  async function finishEditor() {
    const merchandiseUnlock = Boolean(detailBinding.value)
    await closeEditor()
    if (merchandiseUnlock) await refresh()
    merchandiseRecordFocus.value?.focus({ preventScroll: true })
  }
  async function closeProductProfile() {
    if (!(await productProfile.close())) return
    await finishEditor()
  }
  async function saveProductProfile() {
    if (!(await productProfile.save())) return false
    await finishEditor()
    return true
  }
  async function openProductPanel(
    panel: ExpertiseMerchandiseRecordBoard,
    create = false,
    entryId?: string,
  ) {
    await run(async () => {
      if (!detailBinding.value || productProfile.saving.value) return
      if (panel === 'trial') {
        if (productProfile.dirty.value) {
          productProfile.setError('请先保存或取消商品资料修改，再进入 AI 训练场')
          return
        }
        await openTraining(detailBinding.value)
        return
      }
      await bundlePersistBarrier?.()
      await saveDraft()
      detailTab.value = panel
      if (entryId) {
        const point = editableEntries.value.find((entry) => entry.id === entryId)
        if (!point) throw Error('该知识点已变化，请重新打开商品')
        editEntry(point)
      } else if (create) await writeOne()
    })
  }
  function editEntry(entry: ExpertiseRecord) {
    entry = currentRecord(entry)
    if (
      view.value === 'library' &&
      tab.value === 'general' &&
      entry.draft.scope.kind !== 'template'
    )
      throw Error('请在「对话记录 → 待审核」中处理此问答的草稿')
    if (!canEditReach(entry.draft.scope)) throw Error('此覆盖不属于当前店铺商品，请从所属店铺打开')
    sketchSession.value++
    draftMiss.value = undefined
    draftMissBinding.value = undefined
    draft.value = editable(entry.draft)
    if (
      view.value === 'library' &&
      tab.value === 'general' &&
      draft.value.scope.kind === 'template'
    ) {
      const current = new Set(stores.value.map(({ id }) => id))
      // 已移除店铺不能作为新版本的目标；保留已审核版本直到用户确认发布。
      draft.value.scope.storeIds = draft.value.scope.storeIds.filter((id) => current.has(id))
    }
    saved.value = entry.draft
    dirty.value = false
    autosave.value = entry.approved ? '编辑后保存为草稿，旧审核版仍保留' : '草稿 · 尚未发布'
  }
  async function createOverride(entry: ExpertiseRecord) {
    await saveDraft()
    const version = currentRecord(entry).draft
    sketchSession.value++
    draftMiss.value = undefined
    draftMissBinding.value = undefined
    draft.value = {
      scope: detailBinding.value
        ? { kind: 'binding', bindingId: detailBinding.value.id }
        : { kind: 'store', storeId: storeId.value },
      question: version.question,
      answer: version.answer,
      keywords: [...version.keywords],
      field: version.field,
      conflictKey: version.conflictKey,
      origin: 'manual',
      sourceRefs: version.sourceRefs.map((ref) => ({
        sourceId: ref.sourceId,
        revision: ref.revision,
      })),
      expiresAt: version.expiresAt,
    }
    saved.value = undefined
    dirty.value = true
    detailTab.value = 'qa'
    autosave.value = '新的本店覆盖草稿，原共享知识保留'
    changed()
  }
  async function writeOne() {
    await saveDraft()
    if (view.value === 'library' && tab.value === 'products' && !detail.value) {
      addingProduct.value = true
      await haulCanonicals()
      return
    }
    sketchSession.value++
    draftMiss.value = undefined
    draftMissBinding.value = undefined
    const generalAnswer = view.value === 'library' && tab.value === 'general' && !detail.value
    if (generalAnswer && !stores.value.length) throw Error('请先添加店铺')
    detailTab.value = 'qa'
    draft.value = {
      scope: detailBinding.value
        ? { kind: 'binding', bindingId: detailBinding.value.id }
        : generalAnswer
          ? { kind: 'template', storeIds: stores.value.map(({ id }) => id) }
          : { kind: 'store', storeId: storeId.value },
      question: '',
      answer: '',
      keywords: [],
      field: 'fact',
      origin: 'manual',
      sourceRefs: [],
    }
    dirty.value = false
    saved.value = undefined
    autosave.value = '填写问题和答案后自动保存草稿'
  }
  async function writeMissAnswer(miss: NonNullable<typeof draftMiss.value>) {
    if (miss.storeId !== storeId.value) throw Error('请从待学问题所属店铺补充答案')
    const w = workspace.value,
      s = storeId.value
    const binding = await client().query({ type: 'miss-answer-target', missId: miss.id })
    assertHold(w, s)
    await writeOne()
    assertHold(w, s)
    if (!draft.value) return
    draftMiss.value = miss
    draftMissBinding.value = binding ?? undefined
    if (binding) draft.value.scope = { kind: 'binding', bindingId: binding.id }
    draft.value.question = miss.question
    changed()
  }
  function setScope(value: string) {
    if (!draft.value) return
    const scope: ExpertiseReach =
      value === 'canonical' && detail.value?.canonical
        ? { kind: 'canonical', canonicalId: detail.value.canonical.id }
        : value === 'template'
          ? { kind: 'template', storeIds: [storeId.value] }
          : value.startsWith('binding:')
            ? { kind: 'binding', bindingId: value.slice(8) }
            : { kind: 'store', storeId: storeId.value }
    draft.value.scope = scope
    if (['canonical', 'template'].includes(scope.kind)) {
      draft.value.field = 'fact'
      draft.value.expiresAt = null
    }
    changed()
  }
  const scopeValue = computed(() =>
    draft.value?.scope.kind === 'binding'
      ? `binding:${draft.value.scope.bindingId}`
      : draft.value?.scope.kind,
  )
  function templateShop(id: string, enabled: boolean) {
    if (draft.value?.scope.kind !== 'template') return
    draft.value.scope.storeIds = enabled
      ? [...new Set([...draft.value.scope.storeIds, id])]
      : draft.value.scope.storeIds.filter((s) => s !== id)
    changed()
  }
  function assertGeneralAssessReach(list: ExpertiseRecord[]) {
    if (view.value !== 'library' || tab.value !== 'general') return
    const current = new Set(stores.value.map(({ id }) => id))
    if (
      !current.size ||
      list.some(
        ({ draft: { scope } }) =>
          scope.kind !== 'template' ||
          !scope.storeIds.length ||
          scope.storeIds.some((id) => !current.has(id)),
      )
    )
      throw Error('店铺范围已变化，请重新打开通用问答并核对。')
  }
  async function prepareReview(values?: ExpertiseRecord[]) {
    await saveDraft()
    if (dirty.value) throw Error('草稿在保存期间又有修改，请保存后重新审核')
    const list =
      values?.map(currentRecord) ??
      (saved.value
        ? [
            {
              id: saved.value.id,
              revision: saved.value.revision,
              status: 'draft' as const,
              draft: saved.value,
              approved: null,
            },
          ]
        : [])
    if (!list.length) throw Error('没有可审核的草稿')
    assertGeneralAssessReach(list)
    reviewEntries.value = list
    excluded.value = []
    const shops = new Set<string>()
    for (const entry of list) {
      const scope = entry.draft.scope
      if (scope.kind === 'template') scope.storeIds.forEach((id) => shops.add(id))
      else if (scope.kind === 'store') shops.add(scope.storeId)
      else if (scope.kind === 'canonical')
        (await client().query({ type: 'detail', canonicalId: scope.canonicalId })).bindings.forEach(
          (b) => shops.add(b.storeId),
        )
      else {
        const binding = detail.value?.bindings.find((b) => b.id === scope.bindingId)
        shops.add(binding?.storeId || storeId.value)
      }
    }
    affected.value = [...shops].map((id) => stores.value.find((s) => s.id === id)?.storeName || id)
  }
  async function confirmPublish() {
    const values = reviewEntries.value.filter((e) => !excluded.value.includes(e.id))
    if (!values.length) throw Error('请至少保留一个条目')
    assertGeneralAssessReach(values)
    const service = client()
    const targetOutcome = await service.pipeline({
      action: 'review-targets',
      storeId: storeId.value,
      entryIds: reviewEntries.value.map((e) => e.id),
    })
    batchResults.value = await publishExpertiseBatch(
      reviewEntries.value,
      excluded.value,
      service.publish,
      async (entry) => {
        const shopName = (id: string) =>
          runtime.snapshot.stores.find((shop) => shop.id === id)?.storeName || id
        if (targetOutcome.targets?.[entry.id]) {
          let label = targetOutcome.targets[entry.id]!
          for (const shop of runtime.snapshot.stores)
            label = label.replaceAll(shop.id, shop.storeName)
          return label
        }
        const scope = entry.draft.scope
        if (scope.kind === 'canonical') {
          const detail = await service.query({ type: 'detail', canonicalId: scope.canonicalId })
          return (
            detail.bindings
              .filter((b) => !b.skuId)
              .map((b) => `${shopName(b.storeId)}/${b.productId}`)
              .join('、') ||
            detail.canonical?.title ||
            scope.canonicalId
          )
        }
        if (scope.kind === 'binding')
          return (
            detail.value?.bindings.find((b) => b.id === scope.bindingId)?.productId ||
            `商品关联 ${scope.bindingId}`
          )
        return scope.kind === 'store'
          ? `店铺 ${shopName(scope.storeId)}`
          : `通用模板 ${scope.storeIds.map(shopName).join('、')}`
      },
    )
    reviewEntries.value = []
    notice.value = `已发布 ${batchResults.value.filter((r) => r.status === 'approved').length} 条，跳过 ${batchResults.value.filter((r) => r.status === 'skipped').length} 条，失败 ${batchResults.value.filter((r) => r.status === 'failed').length} 条；请查看逐商品结果。`
    await refresh()
    if (detail.value && detailBinding.value)
      await openProduct(
        {
          canonical: detail.value.canonical!,
          binding: detailBinding.value,
        },
        'qa',
      )
  }
  const waitingSheet = (
    service: ReturnType<typeof client>,
    shop: string,
    query: string,
    offset: number,
    limit: number,
  ) =>
    service.query({
      type: 'entries',
      page: { storeId: shop, search: query, offset, limit },
      status: 'draft',
    })
  function listingReach() {
    return {
      revision: holdRevisionNo.value,
      w: workspace.value,
      shop: storeId.value,
      view: view.value,
      tab: tab.value,
      search: search.value,
      total: total.value,
    }
  }
  function assertListing(scope: ReturnType<typeof listingReach>) {
    assertCapturedHold(scope.revision, scope.w, scope.shop)
    if (scope.view !== view.value || scope.tab !== tab.value || scope.search !== search.value)
      throw Error('筛选范围已变化，请重新选择')
  }
  function listingSheet2(
    service: ReturnType<typeof client>,
    scope: ReturnType<typeof listingReach>,
    offset: number,
    limit: number,
  ) {
    return scope.view === 'review'
      ? waitingSheet(service, scope.shop, scope.search, offset, limit)
      : scope.tab === 'products'
        ? service.query({
            type: 'products',
            page: { storeId: scope.shop, search: scope.search, offset, limit },
          })
        : service.general({ storeId: scope.shop, search: scope.search, offset, limit }, 'library')
  }
  async function bulkReview() {
    const scope = listingReach(),
      service = client(),
      selected = new Set(selection.value),
      values: ExpertiseRecord[] = []
    let revision: number | undefined
    for (let offset = 0; offset < scope.total; offset += 100) {
      const result = await listingSheet2(service, scope, offset, 100)
      assertListing(scope)
      if (revision !== undefined && revision !== result.revision)
        throw Error('批量范围已变化，请重新选择')
      revision = result.revision
      for (const item of result.items) {
        if ('binding' in item && selected.has(item.binding.id)) {
          const d = await service.query({
            type: 'detail',
            canonicalId: item.canonical.id,
            storeId: scope.shop,
          })
          assertListing(scope)
          values.push(...d.entries.filter((entry) => entry.status === 'draft'))
        } else if ('draft' in item && selected.has(item.id)) values.push(item)
      }
    }
    assertListing(scope)
    await prepareReview([...new Map(values.map((entry) => [entry.id, entry])).values()])
  }
  /**
   * 待审核队列的批量删除：只处理当前筛选范围内被勾选的草稿，勾选范围先按整表重读核对，
   * 再逐条沿用 delete-entry 的 revision 校验，单条被并发修改时只影响它自己。
   * 基础设置草稿由店铺设置维护，跳过并单独提示，不静默删除。
   */
  async function bulkDeleteDrafts() {
    const scope = listingReach(),
      service = client(),
      selected = new Set(selection.value)
    if (scope.view !== 'review') throw Error('仅「待审核」支持批量删除草稿')
    if (!selected.size) throw Error('请先勾选要删除的草稿')
    if (summary.value?.readOnly) throw Error('当前店铺知识库只读，无法删除草稿')
    const targets: ExpertiseRecord[] = []
    let revision: number | undefined
    for (let offset = 0; offset < scope.total; offset += 100) {
      const result = await listingSheet2(service, scope, offset, 100)
      assertListing(scope)
      if (revision !== undefined && revision !== result.revision)
        throw Error('批量范围已变化，请重新选择')
      revision = result.revision
      for (const item of result.items)
        if ('draft' in item && selected.has(item.id)) targets.push(item)
    }
    assertListing(scope)
    if (targets.length !== selected.size) throw Error('部分草稿已变化，请重新选择')
    const deletable = targets.filter((entry) => entry.draft.origin !== 'setup')
    const skipped = targets.length - deletable.length
    if (!deletable.length) throw Error('所选草稿来自基础设置，请在对应店铺设置中修改')
    const removed: string[] = []
    const failed: string[] = []
    for (const target of deletable) {
      try {
        await eraseExpertiseRecord(target)
        removed.push(target.id)
      } catch (cause) {
        failed.push(`${target.draft.question}：${reason(cause)}`)
      }
    }
    selection.value = selection.value.filter((id) => !removed.includes(id))
    allScope.value = false
    notice.value = `已删除 ${removed.length} 条待审核草稿${skipped ? `，跳过基础设置草稿 ${skipped} 条` : ''}`
    await refresh()
    // 删除可能清空当前页；回退一页，避免停在空白列表上。
    if (page.value > 0 && !entries.value.length) page.value = total.value ? page.value - 1 : 0
    if (failed.length)
      throw Error(
        `${failed.length} 条草稿未删除：${failed.slice(0, 3).join('；')}${failed.length > 3 ? ' 等' : ''}`,
      )
  }
  async function selectAll() {
    const scope = listingReach(),
      service = client()
    if (scope.total > 1000) throw Error('当前范围超过1000项，请缩小筛选')
    const ids: string[] = []
    let revision: number | undefined
    for (let offset = 0; offset < scope.total; offset += 100) {
      const result = await listingSheet2(service, scope, offset, 100)
      assertListing(scope)
      if (revision !== undefined && revision !== result.revision)
        throw Error('筛选范围已变化，请重选')
      revision = result.revision
      ids.push(...result.items.map((item) => ('binding' in item ? item.binding.id : item.id)))
    }
    assertListing(scope)
    selection.value = [...new Set(ids)]
    allScope.value = true
  }
  function clearSelection() {
    selection.value = []
    allScope.value = false
  }
  async function learnSelected() {
    const scope = listingReach(),
      service = client(),
      selected = new Set(selection.value)
    if (scope.view !== 'library' || scope.tab !== 'products' || !selected.size)
      throw Error('请先选择商品')
    const selectedTokenKey = [...selected].sort().join('\u0000')
    const bindings = new Map<string, MerchandiseTie>()
    let revision: number | undefined
    const assertSelected = () => {
      assertListing(scope)
      if ([...new Set(selection.value)].sort().join('\u0000') !== selectedTokenKey)
        throw Error('所选商品已变化，请重新选择')
    }
    preparingLearning.value = { label: '正在核对所选商品…' }
    const checking = preparingLearning.value
    try {
      for (let offset = 0; offset < scope.total && bindings.size < selected.size; offset += 100) {
        const result = await listingSheet2(service, scope, offset, 100)
        assertSelected()
        if (revision !== undefined && revision !== result.revision)
          throw Error('商品范围已变化，请重新选择')
        revision = result.revision
        for (const item of result.items)
          if ('binding' in item && selected.has(item.binding.id))
            bindings.set(item.binding.id, item.binding)
      }
    } finally {
      if (preparingLearning.value === checking) preparingLearning.value = undefined
    }
    assertSelected()
    if (bindings.size !== selected.size) throw Error('所选商品已变化，请重新选择')
    await learnMerchandise([...bindings.values()], assertSelected)
  }
  function select(id: string, checked: boolean) {
    selection.value = checked
      ? [...new Set([...selection.value, id])]
      : selection.value.filter((value) => value !== id)
    allScope.value = false
  }
  async function unlinkSelected() {
    const scope = listingReach(),
      service = client()
    if (scope.view !== 'library' || scope.tab !== 'products')
      throw Error('仅商品列表支持批量解除关联')
    const selected = new Set(selection.value)
    if (!selected.size) throw Error('请先选择要解除关联的商品')
    const bindings: MerchandiseTie[] = []
    let revision: number | undefined
    for (let offset = 0; offset < scope.total; offset += 100) {
      const result = await service.query({
        type: 'products',
        page: { storeId: scope.shop, search: scope.search, offset, limit: 100 },
      })
      assertListing(scope)
      if (revision !== undefined && revision !== result.revision)
        throw Error('批量范围已变化，请重新选择')
      revision = result.revision
      for (const item of result.items)
        if ('binding' in item && selected.has(item.binding.id)) bindings.push(item.binding)
    }
    assertListing(scope)
    if (bindings.length !== selected.size) throw Error('部分商品已变化，请重新选择')
    for (const binding of bindings)
      await service.command({
        type: 'unlink',
        bindingId: binding.id,
        expectedRevision: binding.revision,
      })
    selection.value = []
    allScope.value = false
    notice.value = `已解除 ${bindings.length} 个店铺商品及其SKU关联，共享内容仍保留`
    await refresh()
  }
  async function doTrial() {
    const w = workspace.value,
      s = storeId.value
    if (!question.value.trim()) throw Error('请填写试问问题')
    const result = await client().trial({
      storeId: s,
      productId: detailBinding.value?.productId,
      skuId: trialSku.value,
      query: question.value,
    })
    assertHold(w, s)
    trial.value = result
  }
  async function collectCatalog() {
    // 目录校验与提交由 catalog controller 负责；这里只做采集后的跨视图切换。
    if (!(await harvestListingSelection())) return
    notice.value = harvestNotice
    tab.value = 'products'
    view.value = 'library'
    search.value = ''
    page.value = 0
    await refresh()
  }
  const chooseSources = () => ingestion.choose()
  const applyImport = ingestion.apply
  const frameShop = (context: ExpertisePaneFrame) => context.storeId || stores.value[0]?.id || ''
  const frameAlreadyAdopted = (context: ExpertisePaneFrame) =>
    context.workspaceId === workspace.value &&
    context.revision <= frameRevisionNo &&
    frameShop(context) === storeId.value
  async function adoptFrame(context: ExpertisePaneFrame, followRecord = false) {
    if (discarded) return
    if (context.workspaceId !== runtime.snapshot.workspaceId) return
    if (frameAlreadyAdopted(context)) return
    maintenance.clearRestorePreview()
    await saveDraft()
    if (context.workspaceId !== runtime.snapshot.workspaceId) return
    if (frameAlreadyAdopted(context)) return
    await closeEditor()
    if (context.workspaceId !== runtime.snapshot.workspaceId) return
    if (frameAlreadyAdopted(context)) return
    holdRevisionNo.value++
    frameRevisionNo = context.revision
    trainingSession.value++
    workspace.value = context.workspaceId
    storeId.value = frameShop(context)
    // The store watcher clears the previous shop's training preset; apply the
    // owner's new preset only after that synchronous invalidation has flushed.
    await nextTick()
    if (
      discarded ||
      frameRevisionNo !== context.revision ||
      context.workspaceId !== runtime.snapshot.workspaceId
    )
      return
    draft.value = undefined
    detail.value = undefined
    const destination = followRecord ? entry?.() : undefined
    selectLibraryLeaf(
      destination === 'training'
        ? 'training'
        : destination && context.tab === 'training'
          ? 'products'
          : context.tab,
    )
    if (destination === 'problems') view.value = 'quality'
    training.selectProduct(
      tab.value === 'training' && context.tab === 'training' ? context.productId || '' : '',
    )
    if (context.workspaceId === runtime.snapshot.workspaceId && currentStore.value) error.value = ''
    const revision = holdRevisionNo.value
    await refresh()
    if (tab.value === 'training') void loadTrainingProducts()
    if (context.tab !== 'products' || !context.productId || view.value !== 'library') return
    const shop = frameShop(context)
    const current = () =>
      !discarded &&
      revision === holdRevisionNo.value &&
      frameRevisionNo === context.revision &&
      context.workspaceId === runtime.snapshot.workspaceId &&
      shop === storeId.value &&
      view.value === 'library' &&
      tab.value === 'products'
    const frameKey = JSON.stringify([
      context.workspaceId,
      context.revision,
      shop,
      context.productId,
    ])
    if (!shop || !current() || handledProductFrame === frameKey) return
    try {
      const { items } = await client().query({
        type: 'products',
        page: { storeId: shop, productId: context.productId, limit: 1 },
      })
      if (!current()) return
      const row = items.find(
        ({ binding }) => binding.storeId === shop && binding.productId === context.productId,
      )
      if (!row) throw Error('这个商品尚未加入当前店铺的知识库')
      await openProduct(row, 'qa', current)
      if (current() && detailBinding.value?.id === row.binding.id) handledProductFrame = frameKey
    } catch (cause) {
      if (current()) error.value = reason(cause)
    }
  }
  async function adoptReplacementFrame(context: ExpertisePaneFrame) {
    if (discarded) throw Error('知识库窗口已关闭')
    // A refresh may resolve after its result was superseded by another refresh.
    // Wait for the actual owner snapshot, after workspace invalidation watchers,
    // rather than treating completion of an individual request as a handoff.
    await new Promise<void>((resolve, reject) => {
      let settled = false
      let stop = () => {}
      const cancel = () => finish(Error('知识库窗口已关闭，已取消工作区交接'))
      const finish = (cause?: unknown) => {
        if (settled) return
        settled = true
        stop()
        clearTimeout(timer)
        replacementWaiters.delete(cancel)
        if (cause) reject(cause)
        else resolve()
      }
      replacementWaiters.add(cancel)
      stop = watch(
        () => runtime.snapshot.workspaceId,
        (workspaceId) => {
          if (workspaceId === context.workspaceId) finish()
        },
        { flush: 'post' },
      )
      const timer = setTimeout(
        () => finish(Error('工作区交接尚未完成，请从目标店铺重新打开知识库')),
        10000,
      )
      if (runtime.snapshot.workspaceId === context.workspaceId) finish()
      void runtime.refresh().catch(finish)
    })
    await nextTick()
    if (discarded) throw Error('知识库窗口已关闭')
    await adoptFrame(context)
    if (discarded) throw Error('知识库窗口已关闭')
    if (
      runtime.snapshot.workspaceId !== context.workspaceId ||
      workspace.value !== context.workspaceId ||
      (context.storeId && storeId.value !== context.storeId)
    )
      throw Error('账号工作区已再次改变，请从目标店铺重新打开知识库')
  }
  async function hide() {
    if (busy.value) {
      error.value = '正在处理操作，请完成后再关闭知识库'
      return
    }
    if (!(await productProfile.prepareLeave())) return
    await run(async () => {
      await bundlePersistBarrier?.()
      do {
        await saveDraft()
      } while (dirty.value)
      trainingSession.value++
      await client().hide()
    })
  }
  async function prepareLeave() {
    if (busy.value) {
      error.value = '正在处理操作，请完成后再离开知识库'
      return false
    }
    if (!(await productProfile.prepareLeave())) return false
    try {
      await bundlePersistBarrier?.()
      if (dirty.value) await saveDraft()
      return true
    } catch (cause) {
      error.value = `草稿未保存：${reason(cause)}。请重试后再离开`
      return false
    }
  }
  onMounted(async () => {
    await runtime.refresh()
    if (discarded) return
    workspace.value = runtime.snapshot.workspaceId
    const service = client()
    const mountedRevisionNo = holdRevisionNo.value
    offFrame = service.onContext?.((context) => {
      void adoptFrame(context).catch((cause) => {
        if (
          context.workspaceId === workspace.value &&
          workspace.value === runtime.snapshot.workspaceId
        )
          error.value = reason(cause)
      })
    })
    offShut = service.onCloseRequest?.(() => {
      void hide()
    })
    try {
      const context = await service.context()
      if (discarded) return
      if (context) {
        await adoptFrame(context, true)
      } else {
        storeId.value = stores.value[0]?.id || ''
        await refresh()
        if (tab.value === 'training') void loadTrainingProducts()
      }
    } catch (cause) {
      if (!discarded && mountedRevisionNo === holdRevisionNo.value) error.value = reason(cause)
    }
  })
  watch(
    () => runtime.snapshot.workspaceId,
    (next) => {
      if (workspace.value && next !== workspace.value) {
        holdRevisionNo.value++
        sketchSession.value++
        draftMiss.value = undefined
        draftMissBinding.value = undefined
        editGeneration++
        ticket++
        liveRun = undefined
        busy.value = false
        loading.value = false
        clearTimeout(timer)
        persistTail = Promise.resolve()
        frameRevisionNo = -1
        draft.value = undefined
        dirty.value = false
        saved.value = undefined
        autosave.value = ''
        detail.value = undefined
        detailBinding.value = undefined
        detailTab.value = 'qa'
        sources.value = []
        trial.value = undefined
        question.value = ''
        trialSku.value = ''
        products.value = []
        training.reset()
        displayedGeneralSheet = ''
        displayedAssessReach = ''
        entries.value = []
        jobs.value = []
        misses.value = []
        missStatus.value = 'open'
        missUpdating.value = ''
        settings.value = undefined
        summary.value = undefined
        capabilities.value = undefined
        resetStudy()
        total.value = 0
        selection.value = []
        allScope.value = false
        reviewEntries.value = []
        excluded.value = []
        affected.value = []
        addingProduct.value = false
        removing.value = false
        newTitle.value = ''
        newProductId.value = ''
        canonicalId.value = ''
        canonicals.value = []
        maintenance.reset()
        deleteReview.value = undefined
        resetListing()
        productProfile.reset()
        ingestion.reset()
        batchResults.value = []
        workspace.value = next
        storeId.value = ''
        view.value = entry?.() === 'problems' ? 'quality' : 'library'
        tab.value = entry?.() === 'training' ? 'training' : 'products'
        search.value = ''
        page.value = 0
        notice.value = ''
        error.value = '账号工作区已改变，请从目标店铺重新打开知识库'
      }
    },
  )
  watch(
    () => runtime.snapshot,
    () => {
      if (workspace.value === runtime.snapshot.workspaceId && storeId.value) void refresh()
    },
  )
  watch(search, () => {
    selection.value = []
    allScope.value = false
    if (page.value !== 0) page.value = 0
    else void refresh()
  })
  watch(page, () => {
    selection.value = []
    allScope.value = false
    void refresh()
  })
  onBeforeUnmount(() => {
    discarded = true
    training.reset()
    for (const cancel of replacementWaiters) cancel()
    ticket++
    clearTimeout(timer)
    clearTimeout(progressTimer)
    offFrame?.()
    offShut?.()
    productProfile.reset()
  })
  return {
    desktop,
    storeId,
    search,
    page,
    tab,
    view,
    error,
    notice,
    loading,
    busy,
    products,
    trainingProducts,
    trainingProductId,
    trainingSession,
    trainingLoading,
    trainingError,
    entries,
    total,
    summary,
    jobs,
    backgroundJobs: backgroundErrand,
    jobAction,
    misses,
    missStatus,
    missUpdating,
    changeMissStatus,
    updateMissDisposition,
    settings,
    capabilities,
    selection,
    allScope,
    detail,
    editableEntries,
    editableBindings,
    sourceOriginLabel,
    detailBinding,
    detailTab,
    setPackageSaveGuard: setBundlePersistBarrier,
    draft,
    canReviewDraft,
    questionVariantsRequireReview,
    questionSuggestions,
    suggestingQuestions,
    questionSuggestionError,
    generateSimilarQuestions,
    answerSuggestion,
    suggestingAnswer,
    answerSuggestionError,
    generateAnswer,
    useAnswerSuggestion,
    draftEditorSession: sketchSession,
    autosave,
    reviewEntries,
    excluded,
    affected,
    question,
    trial,
    trialSku,
    sources,
    removing,
    addingProduct,
    newTitle,
    newProductId,
    canonicalId,
    canonicals,
    loadCanonicals: haulCanonicals,
    catalog,
    catalogIds,
    catalogAll,
    catalogOpen,
    catalogSearch,
    preparingLearning,
    estimate,
    stores,
    currentStore,
    client,
    run,
    refresh,
    saveEditorAnswer,
    saveDraft,
    prepareLeave,
    discardDraft,
    deleteKnowledgeEntry: eraseExpertiseRecord,
    saveSettings,
    closeEditor,
    changeStore,
    changeTab,
    showView,
    openProduct,
    openProductProfile,
    productProfile: productProfile.profile,
    productProfileForm: productProfile.form,
    productProfileLoading: productProfile.loading,
    productProfileSaving: productProfile.saving,
    productProfileError: productProfile.error,
    productProfileFocus: merchandiseRecordFocus,
    focusProductKnowledge,
    loadEditorProfile,
    finishEditor,
    closeProductProfile,
    updateProductProfileForm: productProfile.updateForm,
    saveProductProfile,
    openProductPanel,
    openTraining,
    loadTrainingProducts,
    editEntry,
    createOverride,
    writeOne,
    writeMissAnswer,
    draftMiss,
    draftMissBinding,
    createProduct,
    setScope,
    scopeValue,
    templateShop,
    prepareReview,
    confirmPublish,
    bulkReview,
    bulkDeleteDrafts,
    selectAll,
    clearSelection,
    learnSelected,
    select,
    unlinkSelected,
    removeBinding,
    doTrial,
    backup,
    backupStore,
    deleteReview,
    previewDeleteFamily,
    confirmDeleteFamily,
    restorePreview,
    clearScope,
    clearPreview,
    clearConfirmation,
    previewClear,
    clearKnowledge,
    chooseRestore,
    chooseStoreRestore,
    restoreBackup,
    loadCatalog,
    readCatalog,
    retryRead,
    loadCatalogThumbnail,
    collectCatalog,
    learnProduct,
    recognizeProduct,
    ocrPreview,
    startLearn,
    chooseSources,
    learnStore,
    saveImageDescriptions: persistPictureDescriptions,
    applyImport,
    importPreview,
    batchResults,
    hide,
    changed,
  }
}
