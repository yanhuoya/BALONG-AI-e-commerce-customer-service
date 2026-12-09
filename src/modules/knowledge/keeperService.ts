import { expertiseAssemblyEntrySchema } from '../../shared/contracts/expertiseAssembly'
import { expertiseAskSchema } from '../../shared/contracts/expertiseTenant'
import type { z } from 'zod'
import { getExpertiseRelay } from '../../shared/platform/expertise'
import { getBackendRelay } from '@/shared/platform/backend'
import type {
  MerchandiseBundleAsk,
  MerchandiseBundleScreen,
  MerchandisePictureStudyScreen,
} from '../../shared/contracts/merchandiseExpertise'
import type {
  ExpertiseCommand,
  ExpertiseAskQuery,
  ExpertiseAskQueryOutcome,
  ExpertiseTrial,
} from '../../shared/contracts/expertiseTenant'
import type {
  KnowledgeDraftInput,
  ExpertiseRevision,
  ExpertiseRecord,
  ExpertiseResolveEntry,
} from '../../shared/contracts/expertise'
import type {
  ExpertiseAssemblyEntry,
  ExpertiseAssemblyOutcome,
} from '../../shared/contracts/expertiseAssembly'
import type {
  ExpertiseMerchandiseRecord,
  ExpertiseMerchandiseRecordPersist,
  ExpertiseMerchandiseRecordPersistEntry,
} from '../../shared/contracts/expertiseMerchandiseRecord'
export async function openKnowledgeManager(
  storeId: string,
  options: {
    tab?: import('@/shared/contracts/expertiseTenant').ExpertiseKeeperLeaf
    productId?: string
  } = {},
) {
  const bridge = getExpertiseRelay(),
    backend = getBackendRelay()
  if (!bridge || !backend) throw Error('知识库需要桌面版；浏览器仅供预览')
  const snapshot = await backend.snapshot()
  await bridge.open({
    workspaceId: snapshot.workspaceId,
    storeId,
    tab: options.tab || 'products',
    productId: options.productId || '',
  })
}
export function buildExpertiseTenant(workspaceId: string) {
  const bridge = getExpertiseRelay()
  const request = (input: Parameters<NonNullable<typeof bridge>['request']>[0]) => {
    if (!bridge) return Promise.reject(Error('知识库需要桌面版；浏览器仅供预览'))
    // Vue proxies cannot cross Electron structured clone; schema parsing yields plain typed DTOs.
    return bridge.request(expertiseAskSchema.parse(input))
  }
  return {
    /** 包操作仍走受信知识桥，审核身份和证书只由主进程产生。 */
    productPackage(input: Exclude<MerchandiseBundleAsk, { action: 'images' }>) {
      return request({
        workspaceId,
        operation: 'product-package',
        input,
      }) as Promise<MerchandiseBundleScreen>
    },
    productPackageImages(storeId: string, bindingId: string) {
      return request({
        workspaceId,
        operation: 'product-package',
        input: { action: 'images', storeId, bindingId },
      }) as Promise<MerchandisePictureStudyScreen[]>
    },
    recommendations(bindingId: string) {
      return request({ workspaceId, operation: 'recommendations', bindingId }) as Promise<
        {
          canonical: import('@/shared/contracts/expertise').CanonicalMerchandise
          reasons: string[]
          score: number
        }[]
      >
    },
    deleteFamily(input: {
      canonicalId: string
      expectedRevision: number
      bindings: { id: string; expectedRevision: number }[]
    }) {
      return request({ workspaceId, operation: 'delete-family', ...input })
    },
    associateTitlePairs(
      storeId: string,
      targetStoreId: string,
      pairs: import('@/shared/contracts/expertiseTenant').HeadingPairEntry[],
    ) {
      return request({
        workspaceId,
        operation: 'associate-title-pairs',
        storeId,
        targetStoreId,
        pairs,
      })
    },
    reassociate(input: import('@/shared/contracts/expertiseTenant').ExpertiseReassociateEntry) {
      return request({ workspaceId, operation: 'reassociate-product', input }) as Promise<{
        bindings: import('@/shared/contracts/expertise').MerchandiseTie[]
      }>
    },
    query<T extends ExpertiseAskQuery>(query: T): Promise<ExpertiseAskQueryOutcome[T['type']]> {
      return request({ workspaceId, operation: 'query', query }) as Promise<
        ExpertiseAskQueryOutcome[T['type']]
      >
    },
    general(
      page: import('@/shared/contracts/expertise').ExpertiseSheetEntry,
      kind: 'setup' | 'custom' | 'all-stores' | 'library',
    ) {
      return request({ workspaceId, operation: 'general-entries', page, kind }) as Promise<
        import('@/shared/contracts/expertise').ExpertiseSheet<ExpertiseRecord>
      >
    },
    command(command: ExpertiseCommand) {
      return request({ workspaceId, operation: 'command', command })
    },
    suggestQuestions(
      input: Extract<
        z.input<typeof expertiseAskSchema>,
        { operation: 'question-suggestions' }
      >['input'],
    ) {
      return request({ workspaceId, operation: 'question-suggestions', input }) as Promise<string[]>
    },
    suggestAnswer(
      input: Extract<
        z.input<typeof expertiseAskSchema>,
        { operation: 'answer-suggestion' }
      >['input'],
    ) {
      return request({ workspaceId, operation: 'answer-suggestion', input }) as Promise<string>
    },
    saveDraft(draft: KnowledgeDraftInput, missIdent?: string, auditQuestionVariants = false) {
      return request({
        workspaceId,
        operation: 'command',
        command: {
          type: 'save-draft',
          draft,
          ...(missIdent ? { missId: missIdent } : {}),
          checkQuestionVariants: auditQuestionVariants,
        },
      }) as Promise<ExpertiseRevision>
    },
    publish(entry: ExpertiseRevision) {
      return request({
        workspaceId,
        operation: 'command',
        command: {
          type: 'publish',
          review: {
            entryId: entry.id,
            expectedDraftRevision: entry.revision,
            expectedSourceRevisions: Object.fromEntries(
              entry.sourceRefs.map((ref) => [ref.sourceId, ref.revision]),
            ),
          },
        },
      }) as Promise<ExpertiseRecord & { affectedBindings: unknown[] }>
    },
    trial(input: ExpertiseResolveEntry) {
      return request({ workspaceId, operation: 'trial', input }) as Promise<ExpertiseTrial>
    },
    library() {
      return request({ workspaceId, operation: 'library-list' }) as Promise<
        import('@/shared/contracts/expertiseTenant').LibraryArtifact[]
      >
    },
    importMedia() {
      return request({ workspaceId, operation: 'library-import' })
    },
    openMediaFolder() {
      return request({ workspaceId, operation: 'library-folder' })
    },
    exportMedia(assetId: string) {
      return request({ workspaceId, operation: 'library-export', assetId })
    },
    asset(assetId: string) {
      return request({ workspaceId, operation: 'asset', assetId }) as Promise<string>
    },
    pipeline<T extends ExpertiseAssemblyEntry>(
      // product-estimate的调用/重试选择由共享契约携带，不在service补默认授权。
      input: T,
    ): Promise<ExpertiseAssemblyOutcome[T['action']]> {
      return request({
        workspaceId,
        operation: 'pipeline',
        input: expertiseAssemblyEntrySchema.parse(input),
      }) as Promise<ExpertiseAssemblyOutcome[T['action']]>
    },
    backup(canonicalId?: string, storeId?: string, bindingId?: string) {
      return request({
        workspaceId,
        operation: 'backup',
        canonicalId,
        storeId,
        bindingId,
      }) as Promise<
        | (import('@/shared/contracts/expertise').ExpertiseReserveManifest & { directory: string })
        | null
      >
    },
    restorePreview(storeId?: string) {
      return request({ workspaceId, operation: 'restore-preview', storeId }) as Promise<
        import('@/shared/contracts/expertiseTenant').ExpertiseReinstatePreview | null
      >
    },
    clearPreview(scope: import('@/shared/contracts/expertiseTenant').ExpertiseWipeReach) {
      return request({ workspaceId, operation: 'clear-preview', scope }) as Promise<
        import('@/shared/contracts/expertiseTenant').ExpertiseWipePreview
      >
    },
    clear(token: string, confirmation: string) {
      return request({ workspaceId, operation: 'clear', token, confirmation }) as Promise<{
        workspaceId: string
        recovered: boolean
        message: string
        context: import('@/shared/contracts/expertiseTenant').ExpertisePaneFrame
      }>
    },
    restore(token: string) {
      return request({ workspaceId, operation: 'restore', token }) as Promise<{
        workspaceId: string
        recovered: boolean
        message: string
        context: import('@/shared/contracts/expertiseTenant').ExpertisePaneFrame
      }>
    },
    productProfile(storeId: string, bindingId: string) {
      return request({
        workspaceId,
        operation: 'product-profile',
        storeId,
        bindingId,
      }) as Promise<ExpertiseMerchandiseRecord>
    },
    saveProductProfile(input: ExpertiseMerchandiseRecordPersistEntry) {
      return request({
        workspaceId,
        operation: 'product-profile-save',
        input: input as ExpertiseMerchandiseRecordPersist,
      }) as Promise<ExpertiseMerchandiseRecord>
    },
    context: () => bridge?.context(),
    onContext: bridge?.onContext,
    onCloseRequest: bridge?.onCloseRequest,
    hide: () => bridge?.hide(workspaceId),
  }
}
