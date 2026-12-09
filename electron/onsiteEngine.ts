import { selectCustomerPictureFollowUp } from './customerPictureFollowUp'
import { merchandiseAnswerReferencePicture } from './knowledge/merchandiseAnswerReferencePicture'
import { buildCustomerPictureRelay } from './customerPictureRelay'
import { answerGroupAnswer } from './knowledge/answerGroupAnswer'
import { buildXianyuExpertisePort } from './runtime/xianyuExpertisePort'
import { guardedRecordWorth } from './outletRecordInscribe'
import { bundledProjectRoot } from './bundledProjectRoot'
import { buildExpertisePlatformMerchandise } from './expertisePlatformMerchandise'
import { selectMerchandiseSpecFrame, withCurrentMerchandiseChoice } from './merchandiseSpecFrame'
import { buildExpertiseCompatibilityPorts } from './expertiseCompatibility'
import { buildExpertiseVault } from './knowledge'
import { OutletConfigLinks } from './outletConfigLinks'
import { copyOutletPolicyRecord, persistedOutletPolicy } from '../src/modules/shops/setupRuleSet'
import { syncOutletPolicyAnswers } from './knowledge/outletPolicyAnswers'
import type {
  ExpertiseCommand,
  ExpertiseRecord,
  ExpertiseRevision,
} from '../src/shared/contracts/expertise'
import { buildExpertiseEngine, type ExpertiseModelPort } from './expertiseEngine'
import { buildMerchandiseAnswer } from './merchandiseAnswer'
import { buildExpertiseModelCompletion } from './runtime/expertiseModelCompletion'
import { buildExpertiseModelFetch } from './knowledge/lingerReplyBackFetch'
import { buildHostedStudyPort } from './hostedStudy'
import { buildMerchandiseListing } from './merchandiseListing'
import { adoptShopZoom } from './shopZoom'
import {
  merchantWebEntries,
  isMerchantWebPlatform,
  isShopBackendPlatform,
} from '../src/shared/contracts/merchantWeb'
import { buildShopBackendOpener } from './shopBackend'
import { wipeShopBrowserSessions } from './shopEnvironment'
import { skimPddWatchNotice } from './pddWatchNotice'
import {
  dialogNoticeSchema,
  dialogNoticeSchema2,
  type DialogNotice,
} from '../src/shared/contracts/backend'
import { blendDialogNotice, withDialogBirthplace } from '../src/shared/contracts/dialogNotice'
import { AutopilotSpareShop } from './autopilotSpare'
import { buildAnswerWatchPane } from './answerWatchPane'
import { buildDeveloperDebugDriver, type DeveloperDebugDriver } from './developerDebug/driver'
import { buildDeveloperOnboarding, type DeveloperOnboarding } from './developerDebug/onboarding'
import type { GmOnboardingPort } from './developerDebug/gm'
import { AiModeReinstate, type AiReinstateShop } from './aiModeReinstate'
import { ShopAiPreferences } from './shopAiPreferences'
import { ShopSendModes } from './shopSendModes'
import { CustomWordingShop } from './customWordingShop'
import { SendModeAuthorizations } from './sendModeAuthorizations'
import { createRequire } from 'node:module'
import { AnswerCadenceShop, buildBuyerIdentGapResolver } from './answerCadence'
import { buildAnswerValidityGate } from './greetingLag'
import { skimShopAnswerMode, shopAnswerIssue } from './shopAnswerMode'
import { tidyGreetingPreference } from '../src/shared/contracts/greeting'
import { describeReplyPacing } from '../src/shared/answerCadence'
import { manualAnswerKeywordsScreen, tidyManualAnswerKeywords } from './manualAnswerKeywords'
import { ShopReceptionKeywords } from './shopReceptionKeywords'
import { outletReceptionKeywordsScreen } from '../src/shared/contracts/backend'
import {
  ReceptionKeywordPreferenceShop,
  tidyReceptionKeywords,
  decodeReceptionKeywordPersistEntry,
  resolveReceptionKeywordSafety,
} from './receptionKeywordPreference'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  app,
  BrowserWindow,
  safeStorage,
  shell,
  dialog,
  session,
  type IpcMainInvokeEvent,
  type WebContents,
} from 'electron'
import { buildHostedDriver, type HostedSessionMaker, type HostedTransport } from './hostedDriver'
import {
  commandSchema,
  stillSchema,
  outcomeSchema,
  profilesSchema,
  emptyStill,
  receptionKeywordsScreen,
  type BackendCommand,
  type DesktopBackendCommand,
  type BackendOccasion,
  type BackendOutcome,
} from '../src/shared/contracts/backend'
import { isTrustedPainter, isAppWebContents, buildPane, haulPainter, appGlyphRoute } from './panes'
import { onsiteSightCapability } from './modelCapabilities'
import { rosterCustomModels } from './rosterCustomModels'
import { probeModelSettings } from './modelProbe'
import { clearSavedModelKey, readSavedModelKey } from './savedModelKey'
import { AssessConsole, type SendProposal } from './assessConsole'
import { sheetAssessSchema, repeatsVendorAnswer } from './dialogAssess'
import { configureDomWordingTextConnector } from './domWordingTextConnector'
import { watchPddManualAnswer } from './pddManualAnswerOrigin'
import { buildAssistedFrame } from './commonWording'
import { buildHostedFrameRelay } from './hostedFrame'
import {
  buildDialogChain,
  isPddPlatformNotice,
  tidyPddCustomerPicture,
  unobservedDialogNotice,
} from './dialogFrame'
import type { HandObservation } from './noticeProbe'
import {
  simPlatformId,
  simPlatformLabel,
  type SimulatorActionOutcome,
  type SimulatorCondition,
} from '../src/shared/contracts/simulation'
import { SimHub } from './simHub'
import { emptyAssess } from '../src/shared/contracts/assess'
import { buildSimConnector } from './simConnector'
import { buildSimKeeperMaker } from './simKeeper'
import { withXianyuInitialViewport } from './xianyu/initialViewport'
import {
  layoutPlatformViews,
  type PlatformPresentation,
  type PlatformScreenArrangement,
  type PlatformViewportLayout,
} from './platformViewport'
import {
  buildXianyuPlatformConnector,
  XIANYU_PLATFORM_ID,
  XIANYU_PLATFORM_NAME,
  type XianyuConnector,
} from './xianyu'
import { buildSimService } from './simService'
import { enlistShopBrowserEnvironment } from './shopBrowser'
import { installPddShopPopups } from './pddShopPopups'
import { QcProofArchive } from './qcProof'
import { turnChangeSchema } from '../src/shared/contracts/qcTurns'
import { QcBeacon } from './qcBeacon'
import { QcAssessed } from './qcAssessed'
import { TransferAlerts } from './transferAlerts'
import { TransferTimes } from './transferTimes'
import { FirstResponses } from './firstResponses'
import { AnswerOrigins } from './answerOrigins'
import { buildLedgeringAssembly } from './ledgeringAssembly'
import { buildShopSync } from './shopSyncService'
import { buildBlobTimer } from './timerDepot'
import { buildBlobReceptionAutopilot } from './receptionAutopilotDepot'
import { ReceptionActionService } from './receptionActionService'
import { PlatformPurchaseService } from './platformPurchaseService'
import { buildPddPurchaseProvider } from './pddPurchaseProvider'
import { buildPddStudyProvider } from './pddStudyProvider'
import { buildPddActionProvider } from './pddActionProvider'
import {
  platformStudyIdentityMarkSchema,
  platformStudyUnlockOriginSchema,
} from '../src/shared/contracts/platformStudy'
import { requiresStoreVerification } from '../src/shared/contracts/shopVerification'
import { EngineResourceDisposer } from './engineDisposal'
import {
  executeShopErase,
  decodeDetachShopWorth,
  restartShopPurges,
  sanitizeVendorShopPayload,
  shopEnlisted,
  ShopEraseJournal,
  type ShopErasePorts,
  type ShopEraseLedger,
} from './shopErase'
import { PlatformInscribeCoordinator } from './platformInscribeCoordinator'
import {
  type UnlockAssistPlatformItemEntry,
  type RefreshAssistPlatformEntry,
} from '../src/shared/contracts/platformEntries'
import { buildAssistEngine } from './runtime/assistEngine'
import {
  buildExpertiseAssemblyWiring,
  type ExpertisePictureRecognizer,
} from './runtime/expertiseAssemblyWiring'
import { buildExpertiseStudyWiring } from './runtime/expertiseStudyWiring'
import { buildExtentRuleSetService } from './sizeRules/service'
import { buildExtentRuleSetWiring } from './sizeRules/engineWiring'
import { buildSightModelWiring } from './sightModelWiring'
import { buildExtentFramePreparation } from './sizeRules/implant'
import { installStockAnswerBarrier } from './stockAnswerBarrier'
import { installExtentAnswerBarrier } from './sizeRules/barrier'
import { buildExtentNomineeBarrier } from './sizeRules/nomineeBarrier'
import { adoptExtentTrainingResult } from './sizeRules/trainingResult'
import {
  capturedExtentCanonicalAnswer,
  capturedExtentProof,
  withExtentAsk,
} from './sizeRules/askMode'
import {
  extentRuleSetActions,
  type ExtentRuleSetAction,
} from '../src/shared/contracts/extentRuleSet'
import {
  fallbackDefaultSightModelStill,
  sightModelCommands,
  type SightModelCommand,
} from '../src/shared/contracts/sight'
import { OpenPlatformBridge } from './open-connector'

interface UpstreamBackend {
  engine?: {
    worker(storeId: string): HandObservation | null
    aiClient?: { reply(input: unknown): Promise<unknown> }
  }
  snapshot(): unknown
  execute(command: unknown): Promise<unknown>
  stopAi(): void
  dispose(): void
}
interface PlatformHost {
  adapterFactory: (store: { platform: string }, deps: unknown) => unknown
  managerFactory: unknown
  start(): Promise<void>
  close(): Promise<void>
  setPresentation(value: {
    storeId: string
    visible: boolean
    layout?: 'default' | 'onboarding-login'
  }): void
}
/** 厂商店铺窗口管理器提供平台布局回调和当前店铺的 WebContents。 */
interface VendorOutletKeeper {
  layoutViews?: PlatformScreenArrangement
  webContentsOf?(storeId: string): WebContents | null
  stateOf?(storeId: string): Record<string, unknown> | undefined
  open?(storeId: string): Promise<unknown> | unknown
  close?(storeId: string): void
  closeAll?(): void
  restartClient?(storeId: string): Promise<unknown> | unknown
}
type BackendMaker = { createBackend(options: Record<string, unknown>): UpstreamBackend }
type PlatformMaker = { createPlatformHost(options: Record<string, unknown>): PlatformHost }

/** 唯一的第三方入口；最小兼容注入点见来源记录，跨进程数据经过本工程契约校验。 */
function haulMaker<T>(relative: string, method: string): T {
  const hauler = createRequire(path.join(__dirname, 'main.cjs'))
  const value: unknown = hauler(path.join(bundledProjectRoot, 'vendor', 'balong-runtime', relative))
  if (
    !value ||
    typeof value !== 'object' ||
    !(method in value) ||
    typeof Reflect.get(value, method) !== 'function'
  )
    throw new Error('本地运行时不完整，请恢复 vendor 目录')
  return value as T
}

export function requireAppFrame(event: IpcMainInvokeEvent): BrowserWindow {
  if (
    !event.senderFrame ||
    event.senderFrame !== event.sender.mainFrame ||
    !isAppWebContents(event.sender.id) ||
    !isTrustedPainter(event.senderFrame.url)
  )
    throw new Error('不允许的业务接口调用来源')
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win || win.isDestroyed()) throw new Error('应用窗口已关闭')
  return win
}

export function buildOnsiteEngine(options: {
  dataDir: string
  getWindow: () => BrowserWindow | undefined
  /** Test-only dependency injection; production has no environment or renderer override. */
  managedTransport?: HostedTransport
  /** Native acceptance can supply a recognizer without requiring OS language packs. */
  recognizeKnowledgeImage?: ExpertisePictureRecognizer
}) {
  const workspaceId = randomUUID()
  const ears = new Set<(event: BackendOccasion) => void>()
  let closed = false
  const signedOutShops = new Set<string>()
  const shopLogouts = new Map<string, Promise<BackendOutcome>>()
  const failedShopLogouts = new Set<string>()
  const unlockingShopEnvironments = new Map<string, Promise<unknown>>()
  let timetableLedgering = () => {}
  let engineBegun = false
  const aiReinstateRef: { current?: AiModeReinstate } = {}
  let syncTimer = () => {}
  let suspendExpertise = () => {}
  // 上游工厂可能在装配期间产生回调，引用就绪前不读取其快照。
  const backendRef: { current?: UpstreamBackend } = {}
  // 尺码服务需要真实商品目录，而目录又依赖后端；请求到达时再读取当前组合根实例。
  const extentRuleSetRef: { current?: ReturnType<typeof buildExtentRuleSetService> } = {}
  let extentRuleSetUnavailable = ''
  const sightWiringRef: { current?: ReturnType<typeof buildSightModelWiring> } = {}
  // 免费摘要绑定只属于当前托管身份；身份变化时由 changed 回调清空。
  const hostedFrameRef: { current?: ReturnType<typeof buildHostedFrameRelay> } = {}
  let hostedFrameIdentityMark = ''
  // 工厂可能在装配期间就回调 onChange，此时控制器尚未赋值，先返回空标识。
  let hostedIdentityMark: () => string = () => ''
  const managed = buildHostedDriver({
    rootDir: options.dataDir,
    factory: haulMaker<HostedSessionMaker>('electron/managed-session.cjs', 'createManagedSession'),
    safeStorage,
    openExternal: (url) => shell.openExternal(url),
    stopAi: () => {
      aiReinstateRef.current?.suspend()
      backendRef.current?.stopAi()
    },
    changed: () => {
      const identity = hostedIdentityMark()
      if (identity !== hostedFrameIdentityMark) {
        hostedFrameIdentityMark = identity
        hostedFrameRef.current?.clear()
      }
      aiReinstateRef.current?.accessChanged()
      if (engineBegun) void aiReinstateRef.current?.start()
      suspendExpertise()
      syncTimer()
      timetableLedgering()
      if (!closed) for (const ear of ears) ear({ type: 'managed:changed' })
    },
    submitted: (traceId, endpoint, body) => {
      review.trace({ type: 'submitted', traceId, endpoint })
      review.captureProductReplyRequest(traceId, endpoint, body)
    },
    transport: options.managedTransport,
  })
  hostedIdentityMark = () => {
    const snapshot = managed.snapshot()
    return `${snapshot.active.mode}\n${snapshot.active.apiOrigin}\n${
      snapshot.session.status === 'signed_in' ? String(snapshot.session.account?.userId ?? '') : ''
    }`
  }
  hostedFrameIdentityMark = hostedIdentityMark()
  const hostedFrame = buildHostedFrameRelay((payload, traceId, beacon) =>
    managed.summarize(payload, traceId, beacon),
  )
  hostedFrameRef.current = hostedFrame
  const payloadDir = managed.dataDir
  // 千牛/京麦的唯一接入入口：开源 BCP/1 + CDP + 页面 hook。
  // 端口策略 B：只有 AI 接待开启时才带调试参数启动客户端，关闭即断开并重启干净实例。
  const openPlatforms = new OpenPlatformBridge({
    dataDir: payloadDir,
    log: (message) => console.log(`[开放接入] ${message}`),
  })
  // A store purge is a durable tombstone: completed journals are harmless metadata,
  // failed journals are retried before the next workspace operation. Sanitize mixed
  // vendor JSON before those modules load so stale per-store rows never re-enter memory.
  const purgedShopIds = new Set<string>()
  let eraseSanitizeTimer: ReturnType<typeof setTimeout> | undefined
  const initialEraseJournals = ShopEraseJournal.all(payloadDir)
  for (const journal of initialEraseJournals) {
    try {
      // A restored/re-imported store may reuse the old id. The live registry wins:
      // never strip a store that is present, even if an old completed journal exists.
      if (shopEnlisted(payloadDir, journal.storeId)) {
        journal.abort()
        continue
      }
    } catch {
      continue
    }
    try {
      sanitizeVendorShopPayload(payloadDir, journal.storeId)
    } catch {
      // Retry is recorded in the journal; the app must still be able to open.
    }
    if (journal.state !== 'completed') purgedShopIds.add(journal.storeId)
  }
  const timetablePurgedBlobSweep = () => {
    if (!purgedShopIds.size || eraseSanitizeTimer) return
    eraseSanitizeTimer = setTimeout(() => {
      eraseSanitizeTimer = undefined
      for (const storeId of purgedShopIds) {
        try {
          sanitizeVendorShopPayload(payloadDir, storeId)
        } catch {
          // The next backend change retries; no other store is blocked.
        }
      }
    }, 0)
    eraseSanitizeTimer.unref?.()
  }
  const { Config } = haulMaker<{
    Config: new (options: { file: string }) => {
      all(): {
        reply: { perUidMinIntervalMs: number; fallbackAfterMs: number; fallbackText: string }
      }
    }
  }>('desk-v1/src/main/config.js', 'Config')
  const cadenceConfig = new Config({ file: path.join(payloadDir, 'config.json') })
  // 旧版固定间隔（含 60 秒）不再改写：原值留在 config.json 供审计/回退，
  // 新的随机节奏单独保存在 reply-pacing.json，首次缺失时迁移为 2～4 秒随机。
  const replyPacing = new AnswerCadenceShop(
    payloadDir,
    cadenceConfig.all().reply.perUidMinIntervalMs,
  )
  const automationFallback = new AutopilotSpareShop(payloadDir, cadenceConfig.all().reply)
  // 开关与关键词原文分开保存：关闭匹配不触碰 ConfigStore 中的关键词数组。
  const outletKeywords = new ShopReceptionKeywords(payloadDir)
  const outletConfig = new OutletConfigLinks(payloadDir)
  const configHolder = (id: string) => outletConfig.owner(id)
  const configLinkEpochs = new Map<string, number>()
  const greetingRevision = (id: string, version: number) => {
    if (!outletConfig.source(id) || version === 0) return version
    return version + (configLinkEpochs.get(id) ?? 1) * 2 ** 32
  }
  const keywordPreference = new ReceptionKeywordPreferenceShop(payloadDir)
  const expertiseVault = buildExpertiseVault({ directory: payloadDir, workspaceId })
  const merchandiseSku = (storeId: string, productId: string, question: string) => {
    const detail = platformMerchandise.get(storeId, productId)
    if (!detail) return ''
    const context = selectMerchandiseSpecFrame({
      storeId,
      productId,
      question,
      details: [detail],
      products: [
        {
          id: productId,
          storeId,
          productId,
          title: detail.title,
          description: '',
          specifications: '',
          price: '',
          enabled: true,
          version: 1,
          updatedAt: 0,
        },
      ],
    })
    return context.status === 'selected'
      ? context.products[0]?.skus[0]?.skuId || '__unresolved__'
      : '__unresolved__'
  }
  // 正式商品知识包只在本机拼多多通道开放；托管服务独立声明可用工具。
  const merchandiseReceptionActivated = (storeId: string) =>
    managed.active.mode === 'local' &&
    read().stores.some((store) => store.id === storeId && store.platform === 'pdd-web')
  const liveStock: {
    current?: ReturnType<typeof buildPddStudyProvider>['readProductStock']
  } = {}
  const merchandiseGuards = new Map<string, { stock?: () => string; material?: () => string }>()
  function captureMerchandiseBarrier(
    traceId: string,
    kind: 'stock' | 'material',
    guard: () => string,
  ) {
    const previous = merchandiseGuards.get(traceId)
    merchandiseGuards.delete(traceId)
    merchandiseGuards.set(traceId, { ...previous, [kind]: guard })
    if (merchandiseGuards.size > 256)
      merchandiseGuards.delete(merchandiseGuards.keys().next().value!)
  }
  let policyBackfill: Promise<void> | undefined
  async function ensureOutletPolicyBackfill() {
    if (!managed.canAccessWorkspace() || managed.snapshot().restartRequired) return
    await recordInscribeTail
    // Listing profiles emits a backend update; querying on every render would restart the list refresh.
    policyBackfill ??= syncPersistedPolicies().catch((error) => {
      policyBackfill = undefined
      throw error
    })
    await policyBackfill
  }
  const knowledge = buildExpertiseEngine({
    repository: expertiseVault,
    syncShopPolicy: ensureOutletPolicyBackfill,
    shopPolicyOwner: configHolder,
    editShopPolicyAnswer: editOutletPolicyAnswer,
    assertShopConfigEditable: assertOutletConfigEditable,
    workspaceId,
    assertActive: () => {
      if (closed || !managed.canAccessWorkspace() || managed.snapshot().restartRequired)
        throw Error('当前账号知识库不可用，请切换工作区后重试')
    },
    stores: () => read().stores,
    modelMode: () => managed.active.mode,
    packageReceptionEnabled: merchandiseReceptionActivated,
    chooseBackupDestination: async (kind) => {
      const selection = await dialog.showOpenDialog({
        title: `选择${kind}保存文件夹`,
        properties: ['openDirectory', 'createDirectory'],
      })
      return selection.canceled ? undefined : selection.filePaths[0]
    },
    chooseRestore: async () => {
      const selection = await dialog.showOpenDialog({
        title: '选择知识库备份（.zip）或旧备份中的 manifest.json',
        properties: ['openFile'],
        // 备份容器按文件头魔数判别，不靠扩展名：旧的自定义容器也要能选中后正常恢复。
        filters: [
          { name: '知识库备份', extensions: ['zip', 'json'] },
          { name: '全部文件', extensions: ['*'] },
        ],
      })
      const file = selection.filePaths[0]
      if (selection.canceled || !file) return
      if (path.basename(file).toLowerCase() === 'manifest.json') return path.dirname(file)
      return file
    },
    changed: () => {
      if (!closed) for (const ear of ears) ear({ type: 'knowledge:changed' })
    },
    // Only a signed-in managed session returns a projection; local mode, logout
    // and config failures resolve null so the reviewed legacy path stays intact.
    managedContextPolicy: () =>
      managed.active.mode === 'managed' ? managed.contextPolicy() : Promise.resolve(null),
    sizeContext: {
      resolve: (storeId, productId, question, thread) =>
        extentRuleSetRef.current?.resolve(storeId, productId, question, thread) ??
        Promise.resolve(null),
      unavailable: () =>
        extentRuleSetUnavailable
          ? `尺码规则不可用：${extentRuleSetUnavailable}；未使用未经核对的尺码表，请恢复备份后重试。`
          : '',
    },
    resolveSku: merchandiseSku,
  })
  suspendExpertise = () => {
    if (!managed.canAccessWorkspace() || managed.snapshot().restartRequired)
      knowledge.cancelCompletions()
  }
  let refreshShopNote: ((id: string, note: string) => void) | undefined
  const sendModes = new ShopSendModes(payloadDir)
  const sendAuthorizations = new SendModeAuthorizations((id) => sendModes.read(id))
  let developerDebug: DeveloperDebugDriver | undefined
  let developerOnboarding: DeveloperOnboarding | undefined
  // GM 新建的模拟验收店标记只读投影给渲染层，用于点击后进入正常新店引导。
  const developerOnboardingProjection = (storeId: string) => {
    try {
      return developerOnboarding?.describe(storeId)
    } catch {
      // 服务关闭或店铺刚移除时，快照只省略模拟标记，不影响正常快照读取。
      return undefined
    }
  }
  const developerOnboardingPort: GmOnboardingPort = {
    list: () => {
      if (!developerOnboarding) throw new Error('模拟验收尚未就绪')
      return developerOnboarding.list()
    },
    create: (platform, fixture) => {
      if (!developerOnboarding) throw new Error('模拟验收尚未就绪')
      return developerOnboarding.create(platform, fixture)
    },
    seed: (storeId) => {
      if (!developerOnboarding) throw new Error('模拟验收尚未就绪')
      return developerOnboarding.seed(storeId)
    },
    verify: (storeId) => {
      if (!developerOnboarding) throw new Error('模拟验收尚未就绪')
      return developerOnboarding.verify(storeId)
    },
    export: (storeId, format) => {
      if (!developerOnboarding) throw new Error('模拟验收尚未就绪')
      return developerOnboarding.export(storeId, format)
    },
  }
  const replyMonitor = buildAnswerWatchPane({
    getParent: options.getWindow,
    create: (parent) => buildPane({ compact: true, parent }),
    load: (win) => haulPainter(win, '/replyMonitor'),
  })
  const qcEvidence = new QcProofArchive(payloadDir)
  const qcTurns = knowledge.questionHandling
  const qcBeacon = new QcBeacon(payloadDir)
  function firstNotice(conversations: ReturnType<typeof read>['conversations']) {
    return new Map(
      conversations.map((c) => [
        JSON.stringify([c.storeId, c.uid]),
        c.messages.reduce<(typeof c.messages)[number] | undefined>(
          (first, m) => (!first || m.ts < first.ts ? m : first),
          undefined,
        ),
      ]),
    )
  }
  const qcAssessed = new QcAssessed(payloadDir)
  const transferTimes = new TransferTimes(payloadDir)
  const transferAlerts = new TransferAlerts(payloadDir)
  const firstResponses = new FirstResponses(payloadDir)
  const answerOrigins = new AnswerOrigins(payloadDir)
  const reporting = buildLedgeringAssembly(payloadDir)
  const discardBrowserEnvironment = enlistShopBrowserEnvironment({
    app,
    namespace: managed.partitionNamespace,
    chromiumVersion: process.versions.chrome,
    userDataDir: app.getPath('userData'),
  })
  let logPane: BrowserWindow | undefined
  const notifyAssess = () => {
    timetableLedgering()
    if (!closed) for (const ear of ears) ear({ type: 'review:changed' })
  }
  const read = (includePlatformNotices = false) => {
    const masked = emptyStill()
    masked.capabilities.modelMode = managed.active.mode
    // 本机与托管账号共用同一工作区；仅在本地后端尚未装配时使用空快照。
    const source = (backendRef.current ? backendRef.current.snapshot() : masked) as {
      config?: { reply?: Record<string, unknown> } & Record<string, unknown>
    } & Record<string, unknown>
    const snapshot = stillSchema.parse({
      ...source,
      // 随机回复节奏属于本工程配置，由主进程叠加到厂商快照上。
      config: {
        ...(source.config ?? masked.config),
        reply: {
          ...(source.config?.reply ?? masked.config.reply),
          pacing: replyPacing.snapshot(),
          automationFallback: automationFallback.snapshot(),
        },
        safety: {
          ...(source.config?.safety ?? masked.config.safety),
          handoffKeywordsEnabled: keywordPreference.snapshot().handoffEnabled,
          manualReplyKeywordsEnabled: keywordPreference.snapshot().manualReplyEnabled,
        },
      },
      workspaceId,
      managed: managed.snapshot(),
    })
    if (backendRef.current) outletKeywords.migrate(snapshot)
    const shownShop = (storeId: string) => !purgedShopIds.has(storeId)
    const cadenceIds = snapshot.stores
      .filter((store) => shownShop(store.id))
      .map((store) => store.id)
    if (backendRef.current) replyPacing.initializeStores(cadenceIds)
    const shownRows = <T extends { storeId: string }>(rows: T[]) =>
      rows.filter((row) => shownShop(row.storeId))
    const shownMemo = <T>(record: Record<string, T>) =>
      Object.fromEntries(Object.entries(record).filter(([storeId]) => shownShop(storeId)))
    const pddShops = new Set(
      snapshot.stores.filter((store) => store.platform === 'pdd-web').map((store) => store.id),
    )
    return {
      ...snapshot,
      conversations: shownRows(snapshot.conversations).map((row) =>
        pddShops.has(row.storeId)
          ? {
              ...row,
              messages: (row.messages.some(isPddPlatformNotice)
                ? answerOrigins.attach([row])[0]!.messages
                : row.messages
              ).flatMap((message) =>
                isPddPlatformNotice(message)
                  ? includePlatformNotices
                    ? [{ ...message, from: 'system' }]
                    : []
                  : [tidyPddCustomerPicture(message)],
              ),
            }
          : row,
      ),
      configSourceByStore: Object.fromEntries(
        Object.entries(outletConfig.snapshot()).filter(([id]) => cadenceIds.includes(id)),
      ),
      pacingByStore: Object.fromEntries(
        cadenceIds.map((id) => [id, replyPacing.snapshot(configHolder(id))]),
      ),
      welcomeByStore: Object.fromEntries(
        cadenceIds.flatMap((id) => {
          const preference = snapshot.welcomeByStore[configHolder(id)]
          return preference
            ? [[id, { ...preference, version: greetingRevision(id, preference.version) }] as const]
            : []
        }),
      ),
      receptionKeywordsByStore: Object.fromEntries(
        snapshot.stores
          .filter((store) => shownShop(store.id))
          .map((store) => [store.id, outletKeywords.read(configHolder(store.id))]),
      ),
      capabilities: {
        ...snapshot.capabilities,
        sourcePlatformDevelopment: !app.isPackaged,
        // 千牛/京麦的可用性来自开源接入桥：装了客户端=待开启，AI 接待开启后=已接入。
        platforms: [
          ...snapshot.capabilities.platforms.filter((item) => item.id !== 'doudian-client'),
          ...openPlatforms.entries(),
        ],
        visionModel: sightWiringRef.current?.snapshot() ?? fallbackDefaultSightModelStill(),
      },
      stores: snapshot.stores
        .filter((store) => shownShop(store.id))
        .map((store) => ({
          ...store,
          sendMode: sendModes.read(store.id).mode,
          aiRestore: aiReinstateRef.current?.state(store.id),
        })),
      ...(purgedShopIds.size
        ? {
            quality: shownRows(snapshot.quality),
            workOrders: shownRows(snapshot.workOrders),
            visionByStore: shownMemo(snapshot.visionByStore),
            handoffByStore: shownMemo(snapshot.handoffByStore),
            engine: shownMemo(snapshot.engine),
            products: {
              ...snapshot.products,
              byStore: shownMemo(snapshot.products.byStore),
            },
            auxiliary: {
              ...snapshot.auxiliary,
              drafts: shownRows(snapshot.auxiliary.drafts),
            },
          }
        : {}),
    }
  }
  const assistShops = () => {
    if (closed) return []
    const raw = backendRef.current?.snapshot() as
      | { stores?: { id: string; storeName: string; platform: string; mallId?: string }[] }
      | undefined
    return (raw?.stores ?? [])
      .filter((store) => !signedOutShops.has(store.id))
      .map((store) => ({
        id: store.id,
        storeName: store.storeName,
        platform: store.platform,
        identityId: store.mallId || undefined,
      }))
  }
  const assist = buildAssistEngine({
    workspaceId,
    namespace: managed.partitionNamespace,
    getParent: options.getWindow,
    stores: assistShops,
    isActive: () => !closed && managed.canAccessWorkspace(),
    changed: () => {
      if (!closed) for (const ear of ears) ear({ type: 'assist-platform:changed' })
    },
    createWindow: (partition) =>
      new BrowserWindow({
        width: 1200,
        height: 850,
        icon: appGlyphRoute,
        show: false,
        autoHideMenuBar: true,
        webPreferences: {
          partition,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          backgroundThrottling: false,
        },
      }),
    identityScript: () =>
      haulMaker<{
        buildIdentityScript(options: { timeoutMs: number; refresh?: boolean }): string
      }>('desk-v1/src/adapters/pdd-identity.js', 'buildIdentityScript').buildIdentityScript({
        timeoutMs: 5000,
        refresh: true,
      }),
  })
  const review = new AssessConsole(
    read,
    notifyAssess,
    (id) => backendRef.current?.engine?.worker(id) ?? undefined,
    {
      readMode: (id) => sendModes.read(id),
      // 只按同店精确编号读取现有商品知识/平台详情，作为监控摘要的可靠来源。
      resolveProduct: (storeId, productId) => {
        let detail: ReturnType<typeof platformMerchandise.get> = null
        try {
          detail = platformMerchandise.get(storeId, productId)
        } catch {
          // 商品详情未采集或编号越界不影响回复监控的其余状态。
        }
        const binding = expertiseVault
          .listBindings()
          .find((row) => row.storeId === storeId && row.productId === productId)
        const canonical = binding ? expertiseVault.getCanonical(binding.canonicalId) : undefined
        return {
          title: detail?.title || binding?.title || canonical?.title || '',
          imageUrl: detail?.images[0],
        }
      },
    },
  )
  // 关闭本地服务时取消已批准但尚未发送的候选。
  const answerBarrierAbort = new AbortController()
  // Share one full snapshot only within a synchronous guard check, never across checks.
  let greetingAuditStill: ReturnType<typeof read> | undefined
  const skimGreetingAudit = () => greetingAuditStill ?? read()
  const extentNominee = buildExtentNomineeBarrier({
    currentReason: (evidence) =>
      extentRuleSetRef.current?.candidateCurrent(evidence) ??
      '尺码规则服务不可用，旧候选已失效；请重新生成。',
  })
  const answerValidityGate = buildAnswerValidityGate({
    beginRead: () => {
      greetingAuditStill = read()
    },
    readWelcome: (storeId) => {
      const preference = skimGreetingAudit().welcomeByStore[storeId]
      return preference ? tidyGreetingPreference(preference) : undefined
    },
    readStore: (storeId) => skimShopAnswerMode(skimGreetingAudit(), storeId),
    conversation: (storeId, uid) => {
      const messages =
        skimGreetingAudit().conversations.find((row) => row.storeId === storeId && row.uid === uid)
          ?.messages ?? []
      return {
        // 与复核窗口相同的正文口径；只比较这位买家的归档消息，不混用其他会话。
        fingerprint: JSON.stringify(
          messages.map((message) => ({
            from: message.from,
            type: message.type,
            content: message.content.replace(/\r\n?/g, '\n').normalize('NFC'),
          })),
        ),
        lastFrom: messages.at(-1)?.from ?? '',
      }
    },
    cancel: (proposal, reason) => review.cancelSending(proposal.storeId, proposal.uid, reason),
    releaseSendAuthorization: (storeId, uid) => sendAuthorizations.release(storeId, uid),
    signal: answerBarrierAbort.signal,
  })
  const traceWithExpertise = (event: unknown, source?: 'local') => {
    const id = review.trace(event, source)
    if (id && event && typeof event === 'object') {
      const type = Reflect.get(event, 'type')
      if (type === 'request' || type === 'prepared') {
        knowledge.captureTrace(id, Reflect.get(event, 'knowledge'))
        const context = Reflect.get(event, 'reviewContext')
        if (context && typeof context === 'object' && Reflect.get(context, 'purpose') === 'reply')
          extentNominee.capture(id, Reflect.get(event, 'messages'))
      }
    }
    return id
  }
  const traceModel = (event: unknown) => {
    if (managed.active.mode === 'managed' && event && typeof event === 'object')
      return traceWithExpertise({
        ...event,
        model: managed.snapshot().session.account?.capabilities?.model || '托管模型（待授权）',
      })
    return traceWithExpertise(event, 'local')
  }
  const sightWiring = buildSightModelWiring({
    dataDir: payloadDir,
    safeStorage,
    assertActive: () => {
      if (closed || !managed.canAccessWorkspace() || managed.snapshot().restartRequired)
        throw Error('当前账号图片模型不可用，请切换工作区后重试')
    },
    modelSource: () => managed.active.mode,
  })
  sightWiringRef.current = sightWiring
  // 压缩/改写器只构造一次，摘要与通用话术注入都经同一条 trace 记录。
  const assistedFrame = buildAssistedFrame(traceModel)
  const extentFrame = buildExtentFramePreparation(
    {
      assertActive: () => {
        if (closed) throw Error('本地服务已关闭，请重启软件')
      },
      unavailable: () =>
        extentRuleSetUnavailable
          ? `尺码规则不可用：${extentRuleSetUnavailable}；未使用未经核对的尺码表，请恢复备份后重试。`
          : '',
      resolve: (storeId, productId, question, thread) =>
        extentRuleSetRef.current?.resolve(storeId, productId, question, thread) ??
        Promise.resolve(null),
    },
    assistedFrame,
  )
  async function openLogs() {
    if (logPane && !logPane.isDestroyed()) {
      logPane.show()
      logPane.focus()
      return
    }
    const win = buildPane({ native: true, developerDebug: !app.isPackaged })
    logPane = win
    developerDebug?.attach(win)
    const parent = options.getWindow()
    const shutLog = () => {
      if (!win.isDestroyed()) win.destroy()
    }
    parent?.once('closed', shutLog)
    win.once('closed', () => {
      logPane = undefined
      parent?.removeListener('closed', shutLog)
    })
    try {
      await haulPainter(win, '/logs')
      // 首次绘制事件可能晚于页面加载；显式打开日志不能无限等待隐藏窗口绘制。
      if (!win.isDestroyed()) {
        win.show()
        win.focus()
      }
    } catch (error) {
      shutLog()
      throw error
    }
  }
  // 本机模拟店铺的数据只落在本地数据目录：主进程独占读写，渲染层只经业务快照看到结果。
  const simHub = new SimHub({ file: path.join(payloadDir, 'simulator-stores.json') })
  const simStores = () => {
    if (closed) return []
    return read()
      .stores.filter((store) => store.platform === simPlatformId)
      .map((store) => ({ storeId: store.id, storeName: store.note?.trim() || store.storeName }))
  }
  // 顾客模拟页只监听回环地址、只服务本机模拟店铺，地址里带本次运行的一次性口令。
  const simService = buildSimService({
    hub: simHub,
    listStores: simStores,
    ensureStore(storeId: string) {
      const store = simStores().find((item) => item.storeId === storeId)
      if (!store) return false
      // 页面能在店铺关闭后继续加载，但消息只有在店铺打开（采集启动）后才会进入业务会话。
      if (!simHub.isOpen(storeId)) simHub.attach(storeId, store.storeName)
      return true
    },
    log: (message: string) => console.log(`[模拟顾客页] ${message}`),
  })
  const host = haulMaker<PlatformMaker>(
    'electron/platform-host.cjs',
    'createPlatformHost',
  ).createPlatformHost({
    dataDir: payloadDir,
    partitionNamespace: managed.partitionNamespace,
    allowExternalClient: false,
    getWindow: options.getWindow,
  })
  const platformAdapters = new Map<string, unknown>()
  const xianyuAdapters = new Map<string, XianyuConnector>()
  let vendorKeeper: VendorOutletKeeper | undefined
  let platformPresentation: PlatformPresentation = {
    storeId: '',
    visible: false,
    layout: 'default',
  }
  const buildVendorKeeper = host.managerFactory as (
    deps: Record<string, unknown>,
  ) => VendorOutletKeeper
  const actionAdapters = new Map<string, unknown>()
  const platformWrites = new PlatformInscribeCoordinator()
  if (!app.isPackaged) {
    developerDebug = buildDeveloperDebugDriver({
      workspaceId,
      appVersion: app.getVersion(),
      getLogWindow: () => logPane,
      isWorkspaceActive: () => !closed && managed.canAccessWorkspace(),
      stores: () =>
        read().stores.map((store) => ({
          id: store.id,
          storeName: store.storeName,
          platform: store.platform,
          open: store.runtime.open,
          online: store.runtime.online,
          authenticated: store.runtime.authenticated ?? null,
          aiEnabled: store.aiEnabled,
          sendMode: store.sendMode ?? 'review',
        })),
      logs: () => review.snapshot().logs,
      onboarding: developerOnboardingPort,
      getStoreWebContents: (storeId) => vendorKeeper?.webContentsOf?.(storeId) ?? null,
      openExternal: (url) => shell.openExternal(url),
      ptyCwd: () => bundledProjectRoot,
    })
  }
  const platformMerchandise = buildExpertisePlatformMerchandise({
    repository: expertiseVault,
    assertActive: () => assertLive(),
    assertStore: (storeId) => {
      if (!providerShop(storeId)) throw Error('店铺已移除')
    },
  })
  const merchandiseAnswer = buildMerchandiseAnswer({
    repository: expertiseVault,
    assertStore: knowledge.assertStore,
    resolveSku: merchandiseSku,
    packageReceptionEnabled: merchandiseReceptionActivated,
    mode: () => managed.active.mode,
    managedSupported: () => managed.snapshot().session.account?.capabilities?.productTools === true,
    managed: managed.productReply,
    bindManagedId: (messages, client_request_id) =>
      hostedFrame.bind({ messages, client_request_id }).client_request_id,
    stockSupported: (storeId) =>
      providerShop(storeId)?.platform === 'pdd-web' &&
      !!liveStock.current &&
      (managed.active.mode === 'local' ||
        managed.snapshot().session.account?.capabilities?.productStock === true),
    readLiveStock: (input) => {
      if (!liveStock.current) throw Error('拼多多库存读取尚未就绪')
      return liveStock.current(input)
    },
    captureStockGuard: (traceId, guard) => captureMerchandiseBarrier(traceId, 'stock', guard),
    captureDeterministicSpec: (traceId) => extentNominee.capture(traceId, []),
    captureMaterialGuard: (traceId, guard) => captureMerchandiseBarrier(traceId, 'material', guard),
    storeLabel: (storeId) =>
      read().stores.find((store) => store.id === storeId)?.storeName ?? storeId,
    fingerprint: (storeId, uid, captured) => {
      const archive =
        read().conversations.find((row) => row.storeId === storeId && row.uid === uid)?.messages ??
        []
      return JSON.stringify(unobservedDialogNotice(archive, captured))
    },
    capture: knowledge.captureProductTrace,
    trace: traceModel,
    changed: notifyAssess,
  })
  const backend = haulMaker<BackendMaker>('electron/backend.cjs', 'createBackend').createBackend({
    dataDir: payloadDir,
    fetchImpl: buildExpertiseModelFetch(),
    // 项目自有平台 id 由这里注入，拼多多/抖店等真实平台的默认清单不受影响。
    extraPlatforms: [
      ...merchantWebEntries,
      { id: simPlatformId, label: simPlatformLabel },
      { id: XIANYU_PLATFORM_ID, label: XIANYU_PLATFORM_NAME },
    ],
    adapterFactory: (
      store: { id: string; storeName?: string; platform: string },
      deps: unknown,
    ) => {
      let adapter: unknown
      if (store.platform === simPlatformId) {
        adapter = buildSimConnector(store, simHub)
      } else if (store.platform === XIANYU_PLATFORM_ID) {
        // 闲鱼页面由厂商 ShopWindowManager 按 desk-v1 的 entryUrl 建好；
        // 适配器只拿同一店铺的 WebContents 注入桥，不另开窗口。
        const xianyu = buildXianyuPlatformConnector({
          store,
          getWebContents: () => vendorKeeper?.webContentsOf?.(store.id) ?? null,
          logger: (deps as { logger?: unknown } | undefined)?.logger,
          // 扫码后走完整打开流程，包含店名/卖家身份回填和登录状态通知；
          // 直接调用厂商 manager 会绕过外层身份同步，留下临时店名。
          onAuthenticated: () => {
            const current = backendRef.current
            if (!current || closed || signedOutShops.has(store.id)) return
            void current.execute({ action: 'open-store', storeId: store.id }).catch(() => undefined)
          },
        })
        xianyuAdapters.set(store.id, xianyu)
        adapter = xianyu
      } else if (store.platform === 'qianniu' || store.platform === 'jingmai') {
        // 开源接入：适配器只在 AI 接待开启时真正拉起客户端；未开启一律 hook_not_ready。
        adapter = openPlatforms.adapterFor({ id: store.id, platform: store.platform })
      } else {
        // 必须先做文案改写再交给厂商工厂：厂商适配器表里没有 sim-local，未知平台会直接抛错。
        adapter = configureDomWordingTextConnector(
          store.platform,
          host.adapterFactory(store, deps),
          undefined,
          (uid, text) => sendAuthorizations.consume(store.id, uid, text),
        )
      }
      platformAdapters.set(store.id, adapter)
      if (store.platform === 'pdd-web') {
        const coordinated = platformWrites.bind(store.id, adapter)
        if (adapter && typeof adapter === 'object')
          watchPddManualAnswer(
            adapter,
            () => vendorKeeper?.webContentsOf?.(store.id),
            (receipt) => {
              const now = Date.now()
              if (
                closed ||
                !managed.canAccessWorkspace() ||
                managed.snapshot().restartRequired ||
                purgedShopIds.has(store.id)
              )
                return false
              const { ts } = receipt
              if (receipt.channel === 'mobile') return ts >= now - 30_000 && ts <= now + 1000
              const { startedAt } = receipt
              return (
                startedAt >= now - 10_000 &&
                startedAt <= now &&
                ts >= startedAt - 1000 &&
                ts <= now + 1000 &&
                platformWrites.canAttributeManualReply(store.id, startedAt)
              )
            },
            ({ uid, msgId, ts, channel }) => {
              if (answerOrigins.recordConfirmedManualReply(store.id, uid, msgId, ts, channel))
                notifyAssess()
            },
          )
        actionAdapters.set(store.id, coordinated.operations)
        return coordinated.backend
      }
      return adapter
    },
    managerFactory: buildSimKeeperMaker(
      (deps) => {
        vendorKeeper = buildVendorKeeper(deps)
        const delegate = vendorKeeper
        if (delegate.layoutViews) {
          delegate.layoutViews = withXianyuInitialViewport(
            (entries) => layoutPlatformViews(entries, options.getWindow(), platformPresentation),
            options.getWindow,
            () => platformPresentation.layout,
          )
        }
        const registry = deps.registry as {
          get(id: string): { id: string; platform: string; note?: string } | null
          list(): { id: string; platform: string }[]
          update(
            id: string,
            patch: { platform: string; aiEnabled: boolean } | { note: string },
          ): unknown
        }
        refreshShopNote = (id, note) => {
          const previous = registry.get(id)?.note || ''
          if (previous === note) return
          try {
            registry.update(id, { note })
          } catch (error) {
            // The registry sets memory before its atomic file write. Restore the old value on failure.
            try {
              registry.update(id, { note: previous })
            } catch {
              /* memory is already restored */
            }
            throw error
          }
        }
        const legacy: Record<string, string> = {
          'doudian-client': 'doudian-web',
          'pdd-client': 'pdd-web',
          jingmai: 'jd',
        }
        for (const store of registry.list()) {
          const platform = legacy[store.platform]
          if (platform) registry.update(store.id, { platform, aiEnabled: false })
        }
        const manual = (id: string) => isMerchantWebPlatform(registry.get(id)?.platform ?? '')
        const unlockPlatformShop = async (id: string) => {
          if (manual(id)) return assist.openBackend(registry.get(id)!)
          const opened = await delegate.open?.(id)
          if (signedOutShops.has(id)) {
            delegate.close?.(id)
            throw Error('该店铺已退出登录')
          }
          const page = delegate.webContentsOf?.(id)
          if (registry.get(id)?.platform === 'pdd-web' && page && !page.isDestroyed()) {
            installPddShopPopups(
              page,
              (options) => new BrowserWindow({ ...options, icon: appGlyphRoute }),
              (url) => shell.openExternal(url),
            )
            developerDebug?.syncPopupPolicy(id)
          }
          return opened
        }
        return {
          open: async (id: string) => {
            if (signedOutShops.has(id)) throw Error('请先重新登录该店铺')
            const pending = unlockPlatformShop(id)
            unlockingShopEnvironments.set(id, pending)
            try {
              return await pending
            } finally {
              if (unlockingShopEnvironments.get(id) === pending)
                unlockingShopEnvironments.delete(id)
            }
          },
          stateOf: (id: string) => {
            const signedOut = signedOutShops.has(id)
            return signedOut || manual(id)
              ? {
                  open: !signedOut && assist.isBackendOpen(id),
                  online: false,
                  authenticated: signedOut ? false : null,
                  awaitingClient: false,
                  lastError: '',
                }
              : delegate.stateOf?.(id)
          },
          close: (id: string) => (manual(id) ? assist.closeStore(id) : delegate.close?.(id)),
          closeAll: () => {
            for (const store of registry.list()) if (manual(store.id)) assist.closeStore(store.id)
            delegate.closeAll?.()
          },
        }
      },
      simHub,
      {
        // 闲鱼适配器的 readiness 结果是登录态的唯一来源；未检查过时保持 null。
        authenticatedFor: (storeId) => xianyuAdapters.get(storeId)?.authenticated() ?? null,
        // 打开店铺后从 cookie 读登录名回填店名；页面聊天区昵称可能被打码。
        identityFor: async (storeId) => (await xianyuAdapters.get(storeId)?.identity()) ?? null,
      },
    ),
    safeStorage,
    // 每次等待按买家当前模式抽取一次间隔；厂商侧缓存同一次等待的值。
    resolveShopConfigOwner: configHolder,
    resolveShopWelcomeVersion: greetingRevision,
    resolveUidIntervalMs: buildBuyerIdentGapResolver((storeId) =>
      replyPacing.snapshot(configHolder(storeId)),
    ),
    modelMode: managed.active.mode,
    managedChat: (
      payload: { client_request_id: string; messages: unknown },
      askChoice: { signal?: AbortSignal; traceId?: string },
    ) => managed.chat(payload, askChoice),
    // 在后端记录诊断前确定请求号，使摘要父ID、HTTP正文与失败提示保持一致。
    resolveManagedRequestId: (messages: unknown, requestId: string) =>
      hostedFrame.bind({ client_request_id: requestId, messages }).client_request_id,
    managedReady: () => managed.ready(),
    managedCapabilities: () => managed.capabilities(),
    localVisionSupport: onsiteSightCapability,
    // Read the platform attachment on the desktop. Even with managed AI, never
    // let the hosting service or a model download a shop attachment URL.
    selectBuyerImageFollowUp: (
      thread: Parameters<typeof selectCustomerPictureFollowUp>[0],
      context: { storeId: string; uid: string },
    ) => {
      const image = selectCustomerPictureFollowUp(thread)
      if (
        image &&
        providerShop(context.storeId)?.platform === 'xianyu' &&
        !xianyuAdapters.get(context.storeId)?.canReferenceImageHistory(context.uid)
      )
        return { status: 'missing' as const }
      return image
    },
    readBuyerImages: buildCustomerPictureRelay((storeId) => {
      const store = providerShop(storeId)
      if (!store?.aiEnabled || !managed.canAccessWorkspace()) return
      const page = xianyuAdapters.get(storeId)?._wc() ?? vendorKeeper?.webContentsOf?.(storeId)
      if (page?.isDestroyed()) return
      const external = store.platform === 'qianniu' || store.platform === 'doudian-client'
      if (!page && !external) return
      // For a native client this is a local fetch of the signed attachment.
      // Its private process cache is not shared with Electron.
      const pictureSession =
        page?.session ??
        session.fromPartition(`persist:balong-${managed.partitionNamespace}-${storeId}`, {
          cache: true,
        })
      return {
        platform: store.platform,
        session: pictureSession,
        cacheOwner: page ?? pictureSession,
        identity: store.mallId,
        canCache: (uid: string) =>
          store.platform !== 'xianyu' ||
          xianyuAdapters.get(storeId)?.canReferenceImageHistory(uid) === true,
        credentials: page ? 'include' : 'omit',
        isCurrent: () => {
          if (closed || !managed.canAccessWorkspace()) return false
          const current = providerShop(storeId)
          return (
            current?.aiEnabled === true &&
            current.platform === store.platform &&
            current.mallId === store.mallId &&
            (!page ||
              (!page.isDestroyed() &&
                (xianyuAdapters.get(storeId)?._wc() ?? vendorKeeper?.webContentsOf?.(storeId)) ===
                  page))
          )
        },
      }
    }),
    knowledgePorts: buildExpertiseCompatibilityPorts(expertiseVault),
    knowledgeContext: knowledge.context,
    resolveProductContext: knowledge.resolveProductContext,
    readProductReferenceImages: (
      context: Parameters<typeof merchandiseAnswerReferencePicture>[1] & { buyerMessage?: string },
      limit: number,
    ) =>
      merchandiseAnswerReferencePicture(
        expertiseVault,
        {
          ...context,
          skuId:
            context.skuId ||
            merchandiseSku(context.storeId, context.productId, context.buyerMessage ?? ''),
        },
        limit,
      ),
    productReply: (input: Parameters<typeof merchandiseAnswer>[0]) =>
      answerGroupAnswer(input, knowledge, (id) => providerShop(id)?.platform === 'pdd-web') ??
      merchandiseAnswer(input),
    onKnowledgeModel: (port: ExpertiseModelPort) => {
      const basePort: ExpertiseModelPort = {
        complete: buildExpertiseModelCompletion({
          complete: port.complete,
          mode: () => managed.active.mode,
          snapshot: () => backendRef.current?.snapshot(),
        }),
        receptionBusy: () =>
          review
            .snapshot()
            .traces.some(
              (trace) =>
                trace.purpose === 'reply' && !trace.completedAt && !trace.error && !trace.reply,
            ),
        minimumIntervalMs: () => (managed.active.mode === 'managed' ? 1000 : 0),
        identity: () =>
          JSON.stringify(
            managed.active.mode === 'managed'
              ? [
                  'managed',
                  managed.active.apiOrigin,
                  managed.snapshot().session.account?.capabilities?.model ?? 'unavailable',
                ]
              : ['local', read().config.ai.baseUrl, read().config.ai.model],
          ),
        vision: () =>
          managed.active.mode === 'managed'
            ? {
                supported: managed.snapshot().session.account?.capabilities?.vision === true,
                maxImages: Math.max(
                  0,
                  Math.min(4, managed.snapshot().session.account?.capabilities?.maxImages ?? 0),
                ),
                reason: '当前托管账号未提供图片学习能力',
              }
            : port.vision(),
      }
      const sightPort = sightWiring.wrap(basePort)
      knowledge.setModel(
        managed.active.mode === 'managed'
          ? buildHostedStudyPort({
              // Managed learning bypasses the local vision wrapper so its
              // pre-base isCurrent check cannot create a submitted checkpoint
              // before the vendor managed queue runs.
              base: basePort,
              repository: expertiseVault,
              platformForStore: (storeId) =>
                read().stores.find((store) => store.id === storeId)?.platform,
              policy: (input) => managed.learningPolicy(input),
              assertReady: () => {
                if (closed || !managed.canAccessWorkspace() || managed.snapshot().restartRequired)
                  throw Error('当前账号知识库不可用，请切换工作区后重试；学习请求未发送')
                if ((onsiteBackend.snapshot() as { modelIssue?: unknown }).modelIssue)
                  throw Error(
                    '当前托管 AI 存在持久暂停提示，学习请求未发送；请先按现有流程核对原请求，不会自动清除或重试',
                  )
                managed.ready()
              },
            })
          : sightPort,
      )
    },
    // 每次引擎读取配置时叠加开关；自定义本店关键词仍由厂商 handoff 记录优先。
    resolveKeywordSafety: (
      safety: { handoffKeywords: string[]; manualReplyKeywords: string[] },
      customKeywords: string[] | undefined,
      storeId?: string,
    ) =>
      storeId
        ? outletKeywords.effective(configHolder(storeId))
        : resolveReceptionKeywordSafety(safety, customKeywords, keywordPreference.snapshot()),
    prepareModelContext: (input: Parameters<typeof assistedFrame>[0]) => {
      // 托管模式把摘要交给服务端免费内部接口；本机 Key 模式仍走当前模型完成器。
      const prepared = withCurrentMerchandiseChoice(
        knowledge.preparePackageContext(input),
        (storeId, productId) =>
          expertiseVault.replyBinding(storeId, productId, '')
            ? platformMerchandise.get(storeId, productId)
            : null,
      )
      return managed.active.mode === 'managed'
        ? hostedFrame.prepare(extentFrame, prepared)
        : extentFrame(prepared)
    },
    resolveConversationThread: buildDialogChain(
      () => read().conversations,
      (storeId) =>
        assistShops().some((store) => store.id === storeId && store.platform === 'pdd-web'),
    ),
    beforeSend: (proposal: SendProposal) => {
      const answerGroupCause = proposal.invalidReason
      knowledge.guardProposal(proposal)
      if (answerGroupCause) {
        const expertiseCause = proposal.invalidReason
        proposal.invalidReason = () => answerGroupCause() || expertiseCause?.() || ''
      }
      extentNominee.attach(proposal)
      const guards = proposal.traceId ? merchandiseGuards.get(proposal.traceId) : undefined
      if (guards) {
        const previous = proposal.invalidReason
        proposal.invalidReason = () => previous?.() || guards.stock?.() || guards.material?.() || ''
      }
      const current = read()
      const isPdd =
        current.stores.find((store) => store.id === proposal.storeId)?.platform === 'pdd-web'
      if (isPdd) {
        const archived = current.conversations.find(
          (row) => row.storeId === proposal.storeId && row.uid === proposal.uid,
        )
        const page = sheetAssessSchema.safeParse(proposal.pageReview)
        const sheetNotice =
          page.success && page.data.known && page.data.uid === proposal.uid
            ? page.data.messages
            : []
        if (
          repeatsVendorAnswer(proposal.text, archived?.messages ?? []) ||
          repeatsVendorAnswer(proposal.text, sheetNotice)
        ) {
          review.rejectFinalText(
            proposal.storeId,
            proposal.uid,
            '刚给这位买家发过相同内容。请结合当前问题改写回复。',
          )
          void replyMonitor.open().catch(() => notifyAssess())
          return false
        }
      }
      const welcome = current.welcomeByStore[proposal.storeId]
      const hail =
        proposal.welcome &&
        welcome &&
        welcome.version === proposal.welcome.version &&
        welcome.version > 0
          ? welcome.text.trim()
          : ''
      const extentWordingTextCause = extentNominee.finalTextReason(proposal, hail)
      if (extentWordingTextCause) {
        review.rejectFinalText(proposal.storeId, proposal.uid, extentWordingTextCause)
        return false
      }
      // 统一确认门放行后，将会话与欢迎配置的有效性检查绑定到实际发送。
      const decide = async () => {
        const approved = await review.propose(proposal)
        return approved ? answerValidityGate(proposal, true) : false
      }
      const decision = isPdd ? sendAuthorizations.authorize(proposal, decide) : decide()
      // 新候选只显示不抢焦点的小监控窗，批准及自动模式均由统一发送门复核。
      void replyMonitor.open().catch(() => notifyAssess())
      return Promise.resolve(decision).then((approved) => {
        if (approved && proposal.traceId) {
          try {
            const product = review.snapshot().traces.find((t) => t.id === proposal.traceId)?.product
            qcEvidence.approve(proposal, knowledge.traceCitations(proposal.traceId), product)
          } catch {
            console.warn('质检引用记录暂不可用')
          }
        }
        return approved
      })
    },
    onModelTrace: traceModel,
    onRuntimeEvent: (event: unknown) => {
      try {
        qcEvidence.observe(event)
      } catch {
        console.warn('质检引用记录失败')
      }
      try {
        qcBeacon.observe(event)
      } catch {
        console.warn('质检风险记录失败')
      }
      try {
        answerOrigins.observe(event)
      } catch {
        console.warn('回复来源保存失败')
      }
      try {
        firstResponses.observe(event)
      } catch {
        console.warn('首响记录保存失败')
      }
      try {
        transferTimes.observe(event)
        if (
          backendRef.current &&
          managed.canAccessWorkspace() &&
          event &&
          typeof event === 'object' &&
          'uid' in event &&
          ['reply:transfer', 'reply:needs-manual', 'reply:sent', 'message:in'].includes(
            String(Reflect.get(event, 'type')),
          )
        ) {
          const row = read().conversations.find(
            (c) => c.uid === event.uid && c.storeId === Reflect.get(event, 'storeId'),
          )
          if (row) transferAlerts.sync([row], event)
        }
      } catch {
        console.warn('人工处理时效记录失败')
      }
      review.event(event)
      void aiReinstateRef.current?.event(event)
      if (event && typeof event === 'object') {
        const type = Reflect.get(event, 'type')
        if (type === 'reply:review-result') {
          const storeId = Reflect.get(event, 'storeId'),
            uid = Reflect.get(event, 'uid')
          if (typeof storeId === 'string' && typeof uid === 'string')
            sendAuthorizations.release(storeId, uid)
        }
        if (type === 'reply:error') void replyMonitor.open().catch(() => notifyAssess())
      }
    },
    allowExternalClient: false,
    onEvent(event: unknown) {
      if (closed || !event || typeof event !== 'object') return
      const type = Reflect.get(event, 'type')
      if (typeof type !== 'string') return
      if (type.startsWith('shop:')) developerDebug?.syncAllPopupPolicies()
      const revision: unknown = Reflect.get(event, 'revision')
      const safeOccasion: BackendOccasion = {
        type,
        ...(typeof revision === 'number' ? { revision } : {}),
      }
      if (backendRef.current) review.sync()
      timetableLedgering()
      timetablePurgedBlobSweep()
      for (const ear of ears) ear(safeOccasion)
    },
  })
  backendRef.current = backend
  const initialCadenceShops = stillSchema.pick({ stores: true }).parse(backend.snapshot()).stores
  replyPacing.initializeStores(
    initialCadenceShops.filter((store) => !purgedShopIds.has(store.id)).map((store) => store.id),
  )
  async function skimPolicyProfiles() {
    return profilesSchema.parse(
      outcomeSchema.parse(await onsiteBackend.execute({ action: 'list-model-profiles' })).data,
    )
  }
  function adoptPersistedPolicies(
    state: Awaited<ReturnType<typeof skimPolicyProfiles>>,
    storeId?: string,
  ) {
    const owner = storeId ? configHolder(storeId) : undefined
    const shops = read().stores.filter((shop) => !owner || configHolder(shop.id) === owner)
    let changed = false
    for (const shop of shops.filter((shop) => !outletConfig.source(shop.id))) {
      const policy = persistedOutletPolicy(state, shop.id)
      const followers = shops.filter((target) => outletConfig.source(target.id) === shop.id)
      if (syncOutletPolicyAnswers(expertiseVault, shop.id, policy)) changed = true
      if (!followers.length) continue
      // Keep each shop's local reply scope while sharing the source's FAQ edits.
      const edits = new Map<string, ExpertiseRevision>()
      for (const entry of expertiseVault.rows<ExpertiseRecord>('entries')) {
        const answer = entry.approved
        if (
          answer?.scope.kind === 'store' &&
          answer.scope.storeId === shop.id &&
          expertiseVault.isEditedSetupAnswer(entry)
        )
          edits.set(answer.conflictKey, answer)
      }
      for (const target of followers) {
        if (syncOutletPolicyAnswers(expertiseVault, target.id, policy, edits)) changed = true
      }
    }
    return changed
  }
  async function syncPersistedPolicies(storeId?: string) {
    if (
      closed ||
      !managed.canAccessWorkspace() ||
      managed.snapshot().restartRequired ||
      expertiseVault.readOnly
    )
      return
    const state = await skimPolicyProfiles()
    if (closed || !managed.canAccessWorkspace() || managed.snapshot().restartRequired) return
    if (adoptPersistedPolicies(state, storeId))
      for (const ear of ears) ear({ type: 'knowledge:changed' })
  }
  function editOutletPolicyAnswer(
    command: Extract<ExpertiseCommand, { type: 'edit-setup-answer' }>,
  ) {
    const id = command.edit.storeId
    const write = recordInscribeTail.then(async () => {
      assertLive()
      assertOutletConfigEditable(id)
      const state = await skimPolicyProfiles()
      assertLive()
      assertOutletConfigEditable(id)
      return expertiseVault.transaction(() => {
        const result = expertiseVault.execute(command)
        adoptPersistedPolicies(state, id)
        return result
      })
    })
    recordInscribeTail = write.then(
      () => undefined,
      () => undefined,
    )
    return write
  }
  let recordInscribeTail = Promise.resolve()
  const onsiteBackend = backend
  const changingOutletConfig = new Set<string>()
  const removingOutletConfigShop = new Set<string>()
  function assertOutletConfigEditable(id: string | undefined) {
    if (!id) return
    const sourceId = outletConfig.source(id)
    if (sourceId) {
      const source = read().stores.find((row) => row.id === sourceId)
      throw Error(
        '无法修改。本店复用了「' +
          (source?.storeName ?? sourceId) +
          '」的配置。请在「开始配置」取消复用，或前往该来源店铺修改。',
      )
    }
    if (changingOutletConfig.has(id)) throw Error('正在取消店铺配置复用，请稍候再修改')
  }
  function assertOutletConfigInscribe(command: BackendCommand) {
    if (
      command.action === 'save-welcome' ||
      command.action === 'save-store-handoff' ||
      command.action === 'bind-model-profile' ||
      command.action === 'start-training' ||
      command.action === 'save-model-profile' ||
      (command.action === 'save-config' &&
        (command.screenId === outletReceptionKeywordsScreen || command.screenId === 'REPLY_PACING'))
    )
      assertOutletConfigEditable(command.storeId)
  }

  function changeOutletConfig(command: BackendCommand): Promise<BackendOutcome> {
    const write = recordInscribeTail.then(async (): Promise<BackendOutcome> => {
      assertLive()
      if (storeSync.isBusy()) throw Error('正在跨店同步，请稍后重试')
      const target = command.storeId
      const source = command.values.sourceStoreId
      const shops = read().stores
      if (
        !target ||
        typeof source !== 'string' ||
        removingOutletConfigShop.has(target) ||
        removingOutletConfigShop.has(source) ||
        !shops.some((s) => s.id === target) ||
        !shops.some((s) => s.id === source)
      )
        throw Error('请选择当前工作区的店铺')
      if (command.action === 'link-shop-config') {
        outletConfig.attach(target, source)
        configLinkEpochs.set(target, (configLinkEpochs.get(target) ?? 1) + 1)
      } else {
        if (outletConfig.source(target) !== source) throw Error('复用来源已改变，请刷新后重试')
        changingOutletConfig.add(source)
        changingOutletConfig.add(target)
        try {
          const state = profilesSchema.parse(
            outcomeSchema.parse(await onsiteBackend.execute({ action: 'list-model-profiles' }))
              .data,
          )
          assertLive()
          const copy = copyOutletPolicyRecord(state, source, target)
          const bound = state.profiles.find((item) => item.id === state.bindings[target])
          const name = '店铺助手-' + target
          const owned =
            bound?.name === name &&
            Object.values(state.bindings).filter((id) => id === bound.id).length === 1
          const exec = async (action: string, values: Record<string, unknown>) => {
            assertLive()
            const result = outcomeSchema.parse(
              await onsiteBackend.execute({ action, storeId: target, values }),
            )
            if (result.status !== 'ok') throw Error(result.message)
            return result.data
          }
          if (!copy.prompt.trim()) {
            if (bound) await exec('bind-model-profile', { profileId: '', revision: state.revision })
          } else if (
            !owned ||
            bound?.prompt !== copy.prompt ||
            bound?.maxReplyChars !== copy.maxReplyChars
          ) {
            const saved = await exec('save-model-profile', {
              ...copy,
              name,
              ...(owned && bound ? { id: bound.id, version: bound.version } : {}),
            })
            if (!owned)
              await exec('bind-model-profile', {
                profileId: saved.id,
                revision: state.revision + 1,
              })
          }
          // Write dormant local values first. Any failure leaves the live link effective
          // and a retry can resume without exposing a partially copied configuration.
          const raw = stillSchema.parse({ ...(onsiteBackend.snapshot() as object), workspaceId })
          const welcome = tidyGreetingPreference(raw.welcomeByStore[source])
          const targetGreeting = tidyGreetingPreference(raw.welcomeByStore[target])
          if (
            JSON.stringify({ ...welcome, version: 0 }) !==
            JSON.stringify({ ...targetGreeting, version: 0 })
          )
            await exec('save-welcome', { ...welcome, version: targetGreeting.version })
          assertLive()
          outletKeywords.save(target, {
            expected: outletKeywords.read(target),
            next: outletKeywords.read(source),
          })
          replyPacing.save(
            { ...replyPacing.snapshot(source), expected: replyPacing.snapshot(target) },
            target,
          )
          await syncPersistedPolicies(source)
          outletConfig.detach(target)
        } finally {
          changingOutletConfig.delete(source)
          changingOutletConfig.delete(target)
        }
      }
      notifyAssess()
      // Refresh derived FAQ rules against the effective policy after the relationship changes.
      try {
        await syncPersistedPolicies(target)
      } catch {
        policyBackfill = undefined
      }
      return {
        status: 'ok',
        message:
          command.action === 'link-shop-config' ? '店铺配置已复用' : '已取消复用，当前配置已保留',
        data: {},
      }
    })
    recordInscribeTail = write.then(
      () => undefined,
      () => undefined,
    )
    return write
  }
  read() // Freeze existing shops before a legacy global setting can change.
  // 主进程串行化关键词读改写，避免两个失焦保存交错时用同一旧 expected 覆盖。
  let keywordPersistLineup: Promise<unknown> = Promise.resolve()
  function serialKeywordPersist<T>(job: () => Promise<T>): Promise<T> {
    const next = keywordPersistLineup.then(job, job)
    keywordPersistLineup = next.then(
      () => undefined,
      () => undefined,
    )
    return next
  }
  function persistReachedKeywords(
    storeId: string | undefined,
    values: Record<string, unknown>,
  ): BackendOutcome {
    assertLive()
    const snap = read()
    if (!storeId || !snap.stores.some((store) => store.id === storeId))
      throw Error('请选择当前工作区的店铺')
    const data = outletKeywords.save(storeId, values)
    notifyKeywordPreferenceChanged()
    return { status: 'ok', message: '本店关键词已保存', data }
  }
  // Older sync backups refer only to buyer handoff. Restore that part as an independent copy.
  function persistLegacyOutletTransfer(
    storeId: string | undefined,
    values: Record<string, unknown>,
  ) {
    const snap = read()
    if (!storeId || !snap.stores.some((store) => store.id === storeId))
      throw Error('请选择当前工作区的店铺')
    const current = outletKeywords.read(storeId)
    if (values.mode !== 'custom' && values.mode !== 'inherit') throw Error('本店关键词模式无效')
    const keywords =
      values.mode === 'custom'
        ? tidyReceptionKeywords(values.keywords, 'handoff')
        : snap.config.safety.handoffKeywords
    const handoffEnabled =
      values.mode === 'custom'
        ? values.enabled !== false
        : snap.config.safety.handoffKeywordsEnabled
    const rest = { ...current }
    delete rest.keywordGroups
    const groups =
      values.mode === 'custom' && values.keywordGroups !== undefined
        ? { keywordGroups: values.keywordGroups }
        : {}
    return persistReachedKeywords(storeId, {
      expected: current,
      next: { ...rest, ...groups, keywords, handoffEnabled },
    })
  }
  function notifyKeywordPreferenceChanged() {
    if (!closed) for (const ear of ears) ear({ type: 'backend:changed' })
  }
  async function persistReceptionKeywordCommand(
    rawWorth: Record<string, unknown>,
  ): Promise<BackendOutcome> {
    const input = decodeReceptionKeywordPersistEntry(rawWorth)
    return serialKeywordPersist(async () => {
      if (closed) throw new Error('本地服务已关闭')
      if (input.mode === 'enabled') {
        const saved = keywordPreference.saveEnabled(
          input.kind,
          input.enabled,
          input.expectedEnabled,
        )
        if (saved.changed) notifyKeywordPreferenceChanged()
        return {
          status: 'ok' as const,
          message: '保存成功',
          data: {
            kind: input.kind,
            enabled:
              input.kind === 'handoff'
                ? saved.settings.handoffEnabled
                : saved.settings.manualReplyEnabled,
            changed: saved.changed,
          },
        }
      }
      const keywords = tidyReceptionKeywords(input.keywords, input.kind)
      // CAS compares the exact loaded record, including legacy spaces/duplicates.
      // Normalize only the replacement; otherwise valid older lists can never be edited.
      const expected = input.expectedKeywords
      const source = onsiteBackend.snapshot() as {
        config?: { safety?: { handoffKeywords?: string[]; manualReplyKeywords?: string[] } }
      }
      const current =
        input.kind === 'handoff'
          ? (source.config?.safety?.handoffKeywords ?? [])
          : (source.config?.safety?.manualReplyKeywords ?? [])
      if (
        current.length !== expected.length ||
        current.some((word, index) => word !== expected[index])
      )
        throw new Error(
          `${input.kind === 'handoff' ? '全局人工关键词' : '客服接管关键词'}已更新，请载入已保存关键词后再修改`,
        )
      const unchanged =
        current.length === keywords.length &&
        current.every((word, index) => word === keywords[index])
      if (!unchanged) {
        if (input.kind === 'handoff')
          await onsiteBackend.execute({
            action: 'save-config',
            screenId: 'UX08',
            values: { handoffKeywords: keywords },
          })
        else
          await onsiteBackend.execute({
            action: 'save-config',
            screenId: manualAnswerKeywordsScreen,
            values: { keywords, expectedKeywords: expected },
          })
      }
      return {
        status: 'ok' as const,
        message: '保存成功',
        data: { kind: input.kind, keywords, changed: !unchanged },
      }
    })
  }
  const aiPreferences = new ShopAiPreferences(payloadDir)
  const aiRestore = new AiModeReinstate({
    preferences: aiPreferences,
    stores: () => {
      const raw = onsiteBackend.snapshot() as { stores?: AiReinstateShop[] }
      return raw.stores ?? []
    },
    allowed: () =>
      !closed &&
      managed.canAccessWorkspace() &&
      !managed.snapshot().restartRequired &&
      (managed.active.mode === 'local' || managed.snapshot().session.status === 'signed_in'),
    verifyIdentity: async (id) => {
      const adapter = platformAdapters.get(id)
      if (!adapter || typeof adapter !== 'object') return undefined
      const reader: unknown = Reflect.get(adapter, 'readIdentity')
      if (typeof reader !== 'function') return undefined
      const fresh: unknown = await Reflect.apply(reader, adapter, [{ refresh: true }])
      if (
        !fresh ||
        typeof fresh !== 'object' ||
        Reflect.get(fresh, 'authenticated') !== true ||
        Reflect.get(fresh, 'identityError')
      )
        return undefined
      const mallId: unknown = Reflect.get(fresh, 'mallId'),
        customerServiceId: unknown = Reflect.get(fresh, 'customerServiceId')
      const store = (onsiteBackend.snapshot() as { stores?: AiReinstateShop[] }).stores?.find(
        (row) => row.id === id,
      )
      if (
        !store ||
        typeof mallId !== 'string' ||
        !mallId.trim() ||
        typeof customerServiceId !== 'string' ||
        !customerServiceId.trim()
      )
        return undefined
      return { platform: store.platform, mallId, customerServiceId }
    },
    modelBlocked: () => Boolean((onsiteBackend.snapshot() as { modelIssue?: unknown }).modelIssue),
    execute: (command) => onsiteBackend.execute(command),
    changed: () => {
      if (!closed) for (const ear of ears) ear({ type: 'backend:changed' })
    },
  })
  aiReinstateRef.current = aiRestore
  const merchandiseListing = buildMerchandiseListing({
    directory: payloadDir,
    getPlatformProduct: platformMerchandise.get,
    execute: (command) => onsiteBackend.execute(command),
    assertActive: () => {
      if (closed || !managed.canAccessWorkspace()) throw Error('商品知识工作区已关闭或不可访问')
    },
    assertStore: (storeId) => {
      const snapshot = stillSchema.parse({
        ...(onsiteBackend.snapshot() as Record<string, unknown>),
        workspaceId,
      })
      if (!snapshot.stores.some((store) => store.id === storeId)) throw Error('店铺不存在')
    },
  })
  const extentRuleSetWiring = buildExtentRuleSetWiring(() =>
    buildExtentRuleSetService({
      directory: payloadDir,
      assertActive: () => {
        if (closed || !managed.canAccessWorkspace()) throw Error('尺码规则工作区已关闭或不可访问')
      },
      // Uses the current real product directory; tests inject a synthetic port instead.
      checkBinding: async (binding) => {
        try {
          for (let offset = 0; offset <= 10000; offset += 200) {
            const page = await merchandiseListing.list(binding.storeId, {
              offset,
              limit: 200,
              query: binding.productId,
            })
            if (page.items.some((row) => row.productId === binding.productId)) return 'valid'
            if (!page.items.length || offset + 200 >= page.total) return 'missing'
          }
          return 'missing'
        } catch {
          return 'error'
        }
      },
    }),
  )
  extentRuleSetRef.current = extentRuleSetWiring.service
  extentRuleSetUnavailable = extentRuleSetWiring.error
  const answerTenant = backend.engine?.aiClient
  if (answerTenant) {
    installStockAnswerBarrier(
      answerTenant,
      (traceId) => merchandiseGuards.get(traceId)?.stock?.() === '',
    )
    installExtentAnswerBarrier(
      answerTenant,
      {
        resolve: (storeId, productId, question, thread) =>
          extentRuleSetWiring.resolve(storeId, productId, question, thread),
      },
      {
        onGuardedReply: (traceId, reply) => extentNominee.captureReply(traceId, reply),
      },
    )
  }
  let ledgeringLined = false
  timetableLedgering = () => {
    if (ledgeringLined || closed || !managed.canAccessWorkspace()) return
    ledgeringLined = true
    queueMicrotask(() => {
      ledgeringLined = false
      if (closed || !managed.canAccessWorkspace()) return
      reporting.observe(stillSchema.parse({ ...read(), review: review.snapshot() }))
    })
  }
  const assertLive = () => {
    if (closed) throw new Error('本地服务已关闭，请重启软件')
  }
  const providerShop = (id: string) => {
    assertLive()
    const raw = onsiteBackend.snapshot() as {
      stores?: {
        id: string
        storeName: string
        platform: string
        mallId?: string
        aiEnabled: boolean
      }[]
    }
    return raw.stores?.find((store) => store.id === id)
  }
  // 源码 GM 的模拟验收：真实平台仍是 sim-local，元数据只用于标记用户选择的模拟平台/样例。
  if (!app.isPackaged) {
    developerOnboarding = buildDeveloperOnboarding({
      directory: payloadDir,
      repository: expertiseVault,
      assertActive: assertLive,
      getStore: (storeId) => {
        const store = providerShop(storeId)
        return store
          ? { id: store.id, platform: store.platform, storeName: store.storeName }
          : undefined
      },
      createStore: async (storeName) => {
        const result = outcomeSchema.parse(
          await onsiteBackend.execute({
            action: 'add-store',
            values: { platform: simPlatformId, storeName },
          }),
        )
        const id = (result.data as { id?: unknown }).id
        if (typeof id !== 'string' || !id) throw new Error('添加模拟店铺未返回有效编号')
        if (providerShop(id)?.platform !== simPlatformId) throw new Error('模拟店铺平台校验失败')
        return id
      },
      changed: () => {
        if (!closed) for (const ear of ears) ear({ type: 'knowledge:changed' })
      },
    })
  }
  /**
   * 普通知识管线里的模拟样例入口：打包版、未登记店铺和真实平台都在主进程拒绝。
   * 只有源码 GM 创建并登记为 sim-local 的店铺才会返回固定样例文件。
   */
  const developerSimulationOrigins = (storeId: string) => {
    if (app.isPackaged) throw new Error('模拟样例读取仅在源码调试模式可用')
    if (!developerOnboarding) throw new Error('模拟验收尚未就绪')
    return developerOnboarding.sources(storeId)
  }
  // 平台事实归属于店铺本身；软件账号不再参与来源键，避免登录前后同一店铺被拆成两套数据。
  const accountId = () => 'local'
  const unlockShopBackend = buildShopBackendOpener({
    assertActive: assertLive,
    getStore: (id) => read().stores.find((store) => store.id === id),
    open: (store) => assist.openBackend(store),
    close: assist.closeStore,
  })
  function shutShopEnvironment(storeId: string): Promise<BackendOutcome> {
    const existing = shopLogouts.get(storeId)
    if (existing) return existing
    const store = providerShop(storeId)
    if (!store) throw Error('店铺不存在或已移除')
    signedOutShops.add(storeId)
    const closing = Promise.resolve().then(async () => {
      try {
        const halted = aiRestore.userExecute({ action: 'close-store', storeId })
        const opening = unlockingShopEnvironments.get(storeId)
        const sheetsShut = Promise.resolve().then(() => {
          // A failed write in the vendor command must not leave its browser view alive.
          try {
            vendorKeeper?.close?.(storeId)
          } finally {
            assist.closeStore(storeId)
          }
        })
        const [result, pages] = await Promise.allSettled([halted, sheetsShut, opening])
        if (store.platform !== simPlatformId)
          await wipeShopBrowserSessions(managed.partitionNamespace, storeId)
        if (result.status === 'rejected') throw result.reason
        if (pages.status === 'rejected') throw pages.reason
        const response = outcomeSchema.parse(result.value)
        failedShopLogouts.delete(storeId)
        return {
          ...response,
          message: store.platform === simPlatformId ? '店铺已关闭' : '店铺已关闭，请重新登录',
        }
      } catch (error) {
        failedShopLogouts.add(storeId)
        throw error
      } finally {
        shopLogouts.delete(storeId)
        notifyAssess()
      }
    })
    shopLogouts.set(storeId, closing)
    return closing
  }
  function allowShopSignin(storeId: string) {
    if (shopLogouts.has(storeId)) throw Error('店铺正在退出登录，请稍后重新登录')
    if (failedShopLogouts.has(storeId)) throw Error('上次退出登录未完成，请重试「关闭并退出登录」')
    signedOutShops.delete(storeId)
  }
  const nativeVerificationPanes = new WeakMap<WebContents, BrowserWindow>()
  async function unlockNativeShopVerification(storeId: string) {
    const source = vendorKeeper?.webContentsOf?.(storeId)
    if (!source || source.isDestroyed()) throw Error('请先打开当前店铺，再进入验证页')
    const target = new URL(source.getURL())
    if (target.protocol !== 'https:' || target.port || target.username || target.password)
      throw Error('当前店铺验证页面无法打开')
    const current = nativeVerificationPanes.get(source)
    if (current && !current.isDestroyed()) {
      if (current.isMinimized()) current.restore()
      current.show()
      current.focus()
      return
    }
    const win = new BrowserWindow({
      width: 1200,
      height: 850,
      title: '店铺验证',
      icon: appGlyphRoute,
      autoHideMenuBar: true,
      webPreferences: {
        session: source.session,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    })
    nativeVerificationPanes.set(source, win)
    const close = () => {
      if (!win.isDestroyed()) win.destroy()
    }
    source.once('destroyed', close)
    win.once('closed', () => source.removeListener('destroyed', close))
    const guard = (event: { preventDefault(): void }, url: string) => {
      const next = new URL(url)
      if (next.origin !== target.origin || next.username || next.password) event.preventDefault()
    }
    win.webContents.on('will-navigate', guard)
    win.webContents.on('will-redirect', guard)
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    try {
      await win.loadURL(target.href)
    } catch (error) {
      close()
      throw error
    }
  }
  const providerChoice = {
    namespace: managed.partitionNamespace,
    getStore: (id: string) => (signedOutShops.has(id) ? undefined : providerShop(id)),
    getAdapter: (id: string) => platformAdapters.get(id),
    accountId,
    assertActive: assertLive,
    identityScript: () =>
      haulMaker<{ buildIdentityScript(input: { timeoutMs: number; refresh: boolean }): string }>(
        'desk-v1/src/adapters/pdd-identity.js',
        'buildIdentityScript',
      ).buildIdentityScript({ timeoutMs: 5000, refresh: true }),
  }
  const studyProvider = buildPddStudyProvider(providerChoice)
  liveStock.current = studyProvider.readProductStock
  const { daily: expertisePerDay } = buildExpertiseAssemblyWiring({
    workspaceId,
    repository: expertiseVault,
    knowledge,
    provider: studyProvider,
    xianyuCatalog: buildXianyuExpertisePort(
      (id) => xianyuAdapters.get(id),
      (id) => providerChoice.getStore(id)?.mallId,
    ),
    assertActive: assertLive,
    getStore: providerChoice.getStore,
    conversations: () => read().conversations,
    dailyAvailable: () => engineBegun && !closed && managed.canAccessWorkspace(),
    dailyStores: () =>
      read()
        .stores.filter(
          (store) =>
            store.platform === 'pdd-web' &&
            store.runtime.authenticated === true &&
            store.runtime.open,
        )
        .map((store) => store.id),
    changed: () => {
      if (!closed) for (const ear of ears) ear({ type: 'knowledge:changed' })
    },
    recognizeImage: options.recognizeKnowledgeImage,
    simulationSources: developerSimulationOrigins,
  })
  const { learning } = buildExpertiseStudyWiring({
    directory: payloadDir,
    workspaceId,
    repository: expertiseVault,
    platformProducts: platformMerchandise,
    provider: studyProvider,
    backend: { execute: (command) => onsiteBackend.execute(command) },
    getStore: providerChoice.getStore,
    hasAdapter: (storeId) => platformAdapters.has(storeId),
    assertActive: assertLive,
  })
  const purchaseProvider = buildPddPurchaseProvider(providerChoice)
  const orders = new PlatformPurchaseService({
    directory: payloadDir,
    workspaceId,
    port: purchaseProvider,
  })
  const featureParent = options.getWindow()
  const shutFeaturePanes = () => {
    studyProvider.dispose()
    purchaseProvider.dispose()
  }
  featureParent?.once('closed', shutFeaturePanes)
  const storeSync = buildShopSync({
    directory: path.join(payloadDir, 'store-sync-backups'),
    port: {
      snapshot: read,
      assertActive: assertLive,
      execute: async (command) => {
        assertLive()
        if (command.workspaceId !== workspaceId) throw new Error('工作区已改变，请刷新')
        if (['save-product', 'remove-product', 'import-products'].includes(command.action))
          throw Error('商品跨店同步请在知识库明确关联目标商品；旧复制及回滚不再改写共享知识')
        assertOutletConfigInscribe(command)
        if (command.action === 'save-store-handoff')
          return persistLegacyOutletTransfer(command.storeId, command.values)
        const { workspaceId: _workspaceId, ...raw } = command
        void _workspaceId
        const result = outcomeSchema.parse(await onsiteBackend.execute(raw))
        assertLive()
        return result
      },
    },
  })
  const scheduler = buildBlobTimer({
    timedTasksEnabled: false,
    workspaceId,
    directory: payloadDir,
    validateTask: (task) => {
      assertLive()
      const snapshot = read()
      if (!snapshot.stores.some((store) => store.id === task.storeId))
        throw new Error('店铺不存在或已移除')
    },
    capability: (task) => {
      if (closed || !managed.canAccessWorkspace()) return '当前账号工作区不可用'
      const snapshot = read()
      const store = snapshot.stores.find((store) => store.id === task.storeId)
      if (!store) return '店铺不存在或已移除'
      if (store.platform !== 'pdd-web') return '当前平台原生接待操作尚未接通；任务未发送'
      return ''
    },
  })
  const automation = buildBlobReceptionAutopilot({
    directory: payloadDir,
    scheduler,
    encryption: safeStorage,
  })
  const actionProvider = buildPddActionProvider({
    ...providerChoice,
    workspaceId,
    getAdapter: (id: string) => actionAdapters.get(id),
    withExclusive: (storeId, operation) => platformWrites.exclusive(storeId, operation),
    transferKeywords: (storeId) => outletKeywords.effective(configHolder(storeId)).handoffKeywords,
  })
  const operations = new ReceptionActionService({
    workspaceId,
    stores: () =>
      read()
        .stores.filter((store) => store.platform === 'pdd-web')
        .map((store) => store.id),
    scheduler,
    automation,
    port: actionProvider,
    isCurrent: () => !closed && managed.canAccessWorkspace(),
  })
  const erasePorts: ShopErasePorts = {
    dataDir: payloadDir,
    knowledge,
    platformLearning: learning,
    scheduler,
    automation,
    operations,
    orders,
    sizeRules: extentRuleSetWiring,
    aiPreferences,
    sendModes,
    customPhrases: new CustomWordingShop(path.join(payloadDir, 'custom-phrases')),
    clearBrowserSession: async (storeId) => {
      qcEvidence.removeStore(storeId)
      qcTurns.clear(storeId)
      qcBeacon.removeStore(storeId)
      qcAssessed.mark(storeId, [])
      replyPacing.removeStore(storeId)
      outletKeywords.remove(storeId)
      transferTimes.removeStore(storeId)
      transferAlerts.removeStore(storeId)
      firstResponses.removeStore(storeId)
      answerOrigins.removeStore(storeId)
      // PDD assist reuses the main store partition; non-PDD assist uses its own prefix.
      for (const partition of new Set([
        `persist:balong-${managed.partitionNamespace}-${storeId}`,
        `persist:balong-assist-${managed.partitionNamespace}-${storeId}`,
      ]))
        await session.fromPartition(partition).clearStorageData()
    },
  }
  syncTimer = () => {
    if (!engineBegun || closed) return
    try {
      if (managed.canAccessWorkspace()) operations.start()
      else {
        operations.pause()
        orders.pause()
      }
    } catch {
      scheduler.lastError = '调度服务未能恢复，请检查磁盘或重启后刷新核对'
    }
  }
  review.sync()
  timetableLedgering()
  const disposer = new EngineResourceDisposer([
    () => {
      if (eraseSanitizeTimer) clearTimeout(eraseSanitizeTimer)
      eraseSanitizeTimer = undefined
    },
    () => hostedFrame.clear(),
    () => expertisePerDay.dispose(),
    () => storeSync.dispose(),
    () => operations.dispose(),
    () => platformWrites.dispose(),
    () => featureParent?.removeListener('closed', shutFeaturePanes),
    () => learning.dispose(),
    () => studyProvider.dispose(),
    () => orders.dispose(),
    () => purchaseProvider.dispose(),
    () => platformAdapters.clear(),
    () => actionAdapters.clear(),
    () => scheduler.dispose(),
    () => assist.disposeCollection(),
    () => discardBrowserEnvironment(),
    () => assist.clearDetails(),
    () => assist.disposeHost(),
    () => managed.dispose(),
    () => review.dispose(),
    () => developerDebug?.dispose(),
    () => sendAuthorizations.dispose(),
    () => replyMonitor.dispose(),
    () => {
      if (logPane && !logPane.isDestroyed()) logPane.destroy()
    },
    () => ears.clear(),
    () => simService.dispose(),
    () => knowledge.dispose(),
    () => onsiteBackend.dispose(),
    () => expertiseVault.dispose(),
    () => openPlatforms.dispose(),
    () => host.close(),
  ])
  return {
    start: async (beginChoice: { restoreAi?: boolean; clearPreviousDailyLimit?: boolean } = {}) => {
      // Only a new desktop process may discard this cached refusal. Workspace rebuilds
      // keep the current pause, and requests with unknown outcomes still require review.
      if (beginChoice.clearPreviousDailyLimit) {
        const { modelIssue: issue } = stillSchema
          .pick({ modelIssue: true })
          .parse(onsiteBackend.snapshot())
        if (issue?.code === 'daily_limit') {
          await onsiteBackend.execute({
            action: 'acknowledge-model-issue',
            values: { confirmed: true, code: issue.code, at: issue.at },
          })
        }
      }
      await managed.init()
      if (closed) return
      await restartShopPurges(erasePorts)
      for (const journal of ShopEraseJournal.all(payloadDir))
        if (journal.state !== 'completed') {
          purgedShopIds.add(journal.storeId)
          sendAuthorizations.removeStore(journal.storeId)
        }
      timetableLedgering()
      await host.start()
      if (closed) return
      try {
        await ensureOutletPolicyBackfill()
      } catch {
        console.warn('基础设置问答同步失败')
      }
      if (closed) return
      engineBegun = true
      // 启动时不打开店铺，手动登录并由平台确认身份后才恢复 AI。
      void aiReinstateRef.current?.start(beginChoice)
      expertisePerDay.start()
      syncTimer()
    },
    snapshot: () => {
      const current = read()
      if (managed.canAccessWorkspace() && backendRef.current) {
        try {
          transferTimes.reconcile(current.conversations)
          const lastTransfer = transferTimes.entryLookup()
          const qualityTimes = new Map(
            current.quality
              .filter((q) => q.events.length)
              .map((q) => [JSON.stringify([q.storeId, q.uid]), q.events.at(-1)?.at ?? 0] as const),
          )
          transferAlerts.sync(
            current.conversations,
            undefined,
            (c) =>
              Math.max(
                lastTransfer(c.storeId, c.uid) ?? 0,
                qualityTimes.get(JSON.stringify([c.storeId, c.uid])) ?? 0,
              ) || undefined,
          )
        } catch {
          console.warn('人工队列时效同步失败')
        }
      }
      const signals = qcBeacon.snapshot()
      const turnMode = new Map(
        [...new Set(current.quality.map((q) => q.storeId))].map((id) => [
          id,
          qcTurns.summaries(id),
        ]),
      )
      const first = firstNotice(current.conversations)
      return stillSchema.parse({
        ...current,
        stores: current.stores.map((store) => {
          const meta = developerOnboardingProjection(store.id)
          return meta ? { ...store, developerSimulation: meta } : store
        }),
        quality: current.quality.map((row) => ({
          ...row,
          turnState: turnMode.get(row.storeId)?.get(row.id) || undefined,
          riskSignals: signals.get(JSON.stringify([row.storeId, row.uid])) || [],
          markedReviewed: qcAssessed.seen(row, first.get(JSON.stringify([row.storeId, row.uid]))),
        })),
        handoffTimes: managed.canAccessWorkspace() ? transferTimes.snapshot() : [],
        firstResponses: managed.canAccessWorkspace() ? firstResponses.snapshot() : [],
        conversations: qcEvidence.attach(answerOrigins.attach(current.conversations)).map((c) => ({
          ...c,
          handoffAlert: transferAlerts.status(c),
          handoffAcceptedAt:
            c.status === 'handoff'
              ? (transferTimes.accepted(c.storeId, c.uid) ?? undefined)
              : undefined,
        })),
        review: managed.canAccessWorkspace() ? review.snapshot() : emptyAssess(),
        reporting: managed.canAccessWorkspace()
          ? reporting.snapshot(assist.collectorSnapshot())
          : null,
      })
    },
    dataDirectory() {
      assertLive()
      return payloadDir
    },
    knowledge() {
      assertLive()
      return knowledge
    },
    storeSync() {
      assertLive()
      return storeSync
    },
    scheduler() {
      assertLive()
      return scheduler
    },
    platformLearning() {
      assertLive()
      return learning
    },
    async openPlatformLearningSource(input: unknown) {
      const value = platformStudyUnlockOriginSchema.parse(input)
      assertLive()
      if (value.workspaceId !== workspaceId) throw Error('工作区已变化')
      await studyProvider.reveal(value.storeId, value.source)
      assertLive()
    },
    platformOrders() {
      assertLive()
      return orders
    },
    receptionOperations() {
      assertLive()
      return operations
    },
    developerDebug() {
      return closed ? undefined : developerDebug
    },
    serviceRequest(
      endpoint: string,
      input?: { method?: string; body?: unknown; signal?: AbortSignal },
    ) {
      assertLive()
      return managed.serviceRequest(endpoint, input)
    },
    async execute(input: DesktopBackendCommand): Promise<BackendOutcome> {
      if (closed) throw new Error('本地服务已关闭')
      if (storeSync.isBusy()) throw new Error('正在跨店同步或回滚，请等待完成后再修改工作区')
      const command = commandSchema.parse(input)
      if (command.action === 'save-config' && command.screenId === manualAnswerKeywordsScreen) {
        // 只采纳这两个字段，其他 safety 配置由 ConfigStore 的深合并保留。
        command.values = {
          keywords: tidyManualAnswerKeywords(command.values.keywords),
          expectedKeywords: tidyManualAnswerKeywords(command.values.expectedKeywords),
        }
      }
      if (command.workspaceId !== workspaceId) throw new Error('本地服务已重启，请刷新后重试')
      if (command.action === 'close-store' && command.storeId)
        return shutShopEnvironment(command.storeId)
      if (command.action === 'batch' && command.values.operation === 'close') {
        const stores = read().stores
        const results = []
        for (const { id } of stores) {
          try {
            await shutShopEnvironment(id)
            results.push({ id, ok: true })
          } catch (error) {
            results.push({
              id,
              ok: false,
              message: error instanceof Error ? error.message : String(error),
            })
          }
        }
        return {
          status: 'ok',
          message: stores.length
            ? `关闭完成：${results.filter((row) => row.ok).length}/${stores.length} 家`
            : '尚未添加店铺',
          data: { results },
        }
      }
      if (command.action === 'open-store' && command.storeId) allowShopSignin(command.storeId)
      if (command.action === 'batch' && command.values.operation === 'open') {
        for (const { id } of read().stores)
          if (!shopLogouts.has(id) && !failedShopLogouts.has(id)) allowShopSignin(id)
      }
      if (command.action === 'save-automation-fallback') {
        assertLive()
        const saved = automationFallback.save(command.values)
        notifyAssess()
        return { status: 'ok', message: '保存成功', data: { automationFallback: saved } }
      }
      if (command.action === 'link-shop-config' || command.action === 'unlink-shop-config')
        return changeOutletConfig(command)
      assertOutletConfigInscribe(command)
      if (
        changingOutletConfig.size &&
        command.action === 'save-config' &&
        command.screenId === 'UX17'
      )
        throw Error('正在取消复用，请稍后修改全局规则')
      if (command.action === 'remove-store' && command.storeId) {
        if (
          changingOutletConfig.has(command.storeId) ||
          outletConfig.followers(command.storeId).length
        )
          throw Error('其他店铺正在复用本店配置，请先在这些店铺取消复用')
      }
      if (
        command.action === 'add-store' &&
        ['pdd-client', 'doudian-client', 'jingmai'].includes(String(command.values.platform))
      )
        throw Error('请选择该平台的网页店铺')
      if (command.action === 'qc-turn-details' || command.action === 'qc-change-turn') {
        assertLive()
        const current = read()
        const store = command.storeId
        if (!managed.canAccessWorkspace() || !store || !current.stores.some((s) => s.id === store))
          throw Error('请选择当前店铺')
        const record = current.quality.find(
          (q) =>
            q.storeId === store && q.uid === command.conversationId && q.id === command.values.id,
        )
        if (!record) throw Error('对话已变化，请刷新')
        if (command.action === 'qc-change-turn') {
          const change = turnChangeSchema.parse(command.values.change)
          const catalog = new Map<string, string>()
          if (
            change.operation.kind === 'save' &&
            change.operation.scope === 'products' &&
            change.operation.catalogProductIds?.length
          ) {
            const page = await merchandiseListing.allProducts(store)
            for (const row of page.rows) catalog.set(row.productId, row.title || row.productId)
          }
          assertLive()
          if (!managed.canAccessWorkspace() || storeSync.isBusy())
            throw Error('工作区已变化，请刷新')
          const latest = read()
          const currentMemo = latest.quality.find(
            (q) => q.storeId === store && q.uid === record.uid && q.id === record.id,
          )
          if (!currentMemo || currentMemo.version !== command.values.version)
            throw Error('质检记录已变化，请刷新')
          const conversation = latest.conversations.find(
            (c) => c.storeId === store && c.uid === record.uid,
          )
          if (!conversation) throw Error('原对话不存在')
          qcTurns.change(store, record.id, conversation.messages, change, catalog, record.uid)
          notifyAssess()
        }
        return {
          status: 'ok',
          message: '已读取质检记录',
          data: { ...qcTurns.details(store, record.id) },
        }
      }
      if (command.action === 'accept-handoff') {
        assertLive()
        const row = read().conversations.find(
          (c) => c.storeId === command.storeId && c.uid === command.conversationId,
        )
        if (!managed.canAccessWorkspace() || row?.status !== 'handoff')
          throw Error('该会话已离开人工队列，请刷新')
        transferTimes.take(row.storeId, row.uid)
        notifyAssess()
        return { status: 'ok', message: '已接手', data: {} }
      }
      if (command.action === 'mark-shop-reviewed' || command.action === 'mark-one-reviewed') {
        assertLive()
        const current = read()
        const id = command.storeId
        if (!managed.canAccessWorkspace() || !id || !current.stores.some((s) => s.id === id))
          throw Error('请选择当前工作区的店铺')
        const first = firstNotice(current.conversations)
        const rows = current.quality.filter((row) => row.storeId === id)
        if (command.action === 'mark-one-reviewed') {
          const row = rows.find(
            (r) => r.uid === command.conversationId && r.id === command.values.id,
          )
          if (!row) throw Error('对话已变化，请刷新')
          qcAssessed.markOne(row, first.get(JSON.stringify([row.storeId, row.uid])))
        } else qcAssessed.mark(id, rows, (row) => first.get(JSON.stringify([row.storeId, row.uid])))
        notifyAssess()
        return {
          status: 'ok',
          message:
            command.action === 'mark-one-reviewed' ? '对话已标记为已检' : '本店对话已标记为已检',
          data: {},
        }
      }
      if (command.action === 'save-store-handoff')
        return persistLegacyOutletTransfer(command.storeId, command.values)
      if (command.action === 'save-config' && command.screenId === outletReceptionKeywordsScreen) {
        return persistReachedKeywords(command.storeId, command.values)
      }
      if (command.action === 'save-config' && command.screenId === receptionKeywordsScreen)
        return persistReceptionKeywordCommand(command.values)
      if (command.action === 'save-config' && command.screenId === 'REPLY_PACING') {
        // 只写本机随机节奏文件：不碰店铺、账号、Key、AI 开关、发送审批或旧固定间隔。
        if (!command.storeId || !read().stores.some((store) => store.id === command.storeId))
          throw Error('当前工作区不存在该店铺')
        const saved = replyPacing.save(
          {
            mode: command.values.mode,
            customMinSeconds: command.values.customMinSeconds,
            customMaxSeconds: command.values.customMaxSeconds,
            expected: command.values.expected,
          },
          command.storeId,
        )
        notifyAssess()
        return {
          status: 'ok' as const,
          message: `回复间隔已保存：${describeReplyPacing(saved)}（同一买家）；这是排队节奏，模型生成和审核耗时另计。`,
          data: { pacing: saved },
        }
      }
      if (
        [
          'save-model-source',
          'managed-login',
          'managed-cancel-login',
          'managed-refresh',
          'managed-logout',
          'open-managed-admin',
        ].includes(command.action)
      )
        return managed.execute(command.action, command.values)
      const startsAi =
        ['resume-ai', 'resume-conversation', 'start-training'].includes(command.action) ||
        (command.action === 'set-ai' && command.values.enabled !== false) ||
        (command.action === 'batch' && command.values.operation !== 'disable') ||
        (command.action === 'review-reply' && command.values.approve === true)
      if (managed.snapshot().restartRequired && startsAi)
        throw new Error('模型来源或账号已改变，请重启软件；旧候选不能继续发送')
      if (startsAi && managed.snapshot().active.mode === 'managed') {
        const session = managed.snapshot().session
        if (!session.account || !['signed_in', 'offline'].includes(session.status))
          throw new Error('请先登录托管账号再使用 AI；本机店铺数据仍可查看和编辑')
      }
      if (command.action === 'clear-runtime-logs') {
        const cleared = review.clearLogs()
        return {
          status: 'ok',
          message: `已清除 ${cleared.logs} 条日志、${cleared.traces} 条调试记录及 ${cleared.replies} 条历史确认；待确认、发送中和运行中的请求已保留。`,
          data: cleared,
        }
      }
      if (command.action === 'read-conversation-messages') {
        assertLive()
        const { storeId, conversationId: dialogIdent } = command
        const current = read(true)
        const store = current.stores.find((entry) => entry.id === storeId)
        if (
          !storeId ||
          !dialogIdent ||
          !managed.canAccessWorkspace() ||
          !store ||
          !current.conversations.some((c) => c.storeId === storeId && c.uid === dialogIdent)
        )
          throw Error('会话不可用')
        let rows: DialogNotice[] = []
        const outletIdentityMark = providerShop(storeId)?.mallId
        const wc = store.platform === 'pdd-web' ? vendorKeeper?.webContentsOf?.(storeId) : undefined
        const pddSheet = (page: WebContents) =>
          !page.isDestroyed() && page.getURL().startsWith('https://mms.pinduoduo.com/')
        if (wc && pddSheet(wc)) {
          const observed = await wc
            .executeJavaScript(
              `(${skimPddWatchNotice.toString()})(
              ${JSON.stringify(dialogIdent)}, (${isPddPlatformNotice.toString()})
            )`,
            )
            .catch(() => [])
          if (pddSheet(wc) && wc === vendorKeeper?.webContentsOf?.(storeId)) {
            rows = dialogNoticeSchema
              .array()
              .max(100)
              .parse(observed)
              .filter(
                (row) =>
                  (row.from === 'seller' && row.origin === 'platform-robot') ||
                  (row.from === 'system' && row.origin === 'platform-notice'),
              )
          }
        }
        assertLive()
        if (!managed.canAccessWorkspace()) throw Error('会话不可用')
        const latest = read(true)
        const archived = latest.conversations.find(
          (row) => row.storeId === storeId && row.uid === dialogIdent,
        )
        if (
          !archived ||
          providerShop(storeId)?.mallId !== outletIdentityMark ||
          !latest.stores.some((entry) => entry.id === storeId && entry.platform === store.platform)
        )
          throw Error('会话已切换')
        const messages = qcEvidence.attach(answerOrigins.attach([archived]))[0]!.messages
        return {
          status: 'ok',
          message: '',
          data: dialogNoticeSchema2.parse({
            storeId,
            conversationId: dialogIdent,
            messages: blendDialogNotice(messages.map(withDialogBirthplace), rows),
          }),
        }
      }
      if (command.action === 'open-runtime-logs') {
        await openLogs()
        return { status: 'ok' as const, message: '日志窗口已打开', data: {} }
      }
      if (command.action === 'open-reply-monitor') {
        await replyMonitor.open()
        return { status: 'ok', message: '回复监控已打开', data: {} }
      }
      if (command.action === 'set-store-note') {
        const id = command.storeId
        if (
          !managed.canAccessWorkspace() ||
          !id ||
          !read().stores.some((shop) => shop.id === id) ||
          !refreshShopNote
        )
          throw new Error('店铺不可用，请刷新后重试')
        const value = command.values.note
        if (typeof value !== 'string' || value.trim().length > 200)
          throw new Error('店铺备注最多 200 个字符')
        refreshShopNote(id, value.trim())
        notifyAssess()
        return {
          status: 'ok',
          message: value.trim() ? '店铺备注已保存' : '店铺备注已清除',
          data: {},
        }
      }
      if (command.action === 'set-store-send-mode') {
        const storeId = command.values.storeId
        const mode = command.values.mode
        if (typeof storeId !== 'string' || !read().stores.some((store) => store.id === storeId))
          throw new Error('店铺不存在，请刷新后重试')
        if (mode !== 'review' && mode !== 'auto') throw new Error('无效的发送模式')
        sendModes.set(storeId, mode)
        notifyAssess()
        return {
          status: 'ok',
          message:
            mode === 'auto'
              ? '该店铺新回复将自动复核并发送；已有待审核回复仍需确认'
              : '该店铺已切换为审核发送',
          data: {},
        }
      }
      if (command.action === 'open-store-backend') return unlockShopBackend(command.storeId)
      if (command.action === 'open-store-verification') {
        const { storeId, values } = command
        const store = storeId ? providerChoice.getStore(storeId) : undefined
        const job =
          typeof values.jobId === 'string' && values.jobId.length <= 200
            ? expertiseVault.getJob(values.jobId)
            : undefined
        if (
          !store ||
          !job ||
          job.storeId !== store.id ||
          job.status !== 'paused' ||
          !['collect', 'import', 'daily-check'].includes(job.kind) ||
          !requiresStoreVerification(job.error)
        )
          throw Error('当前店铺没有等待人工验证的任务')
        if (store.platform === 'xianyu') {
          const identity = platformStudyIdentityMarkSchema.parse(job.payload.identity)
          const product = job.checkpoint.readingProduct
          const productId =
            product && typeof product === 'object' ? Reflect.get(product, 'id') : undefined
          const adapter = xianyuAdapters.get(store.id)
          if (identity.storeId !== store.id || identity.platform !== store.platform || !adapter)
            throw Error('无法确认待验证的闲鱼商品，请检查当前店铺和导入任务')
          await adapter.openProductVerification(
            identity.platformStoreId,
            typeof productId === 'string' ? productId : undefined,
          )
        } else if (store.platform === 'pdd-web') {
          await studyProvider.openProductVerification(store.id)
        } else if (isShopBackendPlatform(store.platform)) {
          return unlockShopBackend(store.id)
        } else {
          await unlockNativeShopVerification(store.id)
        }
        assertLive()
        return { status: 'ok' as const, message: '请手动完成验证，再返回继续导入', data: {} }
      }
      if (command.action === 'list-custom-models') {
        const models = await rosterCustomModels(command.values)
        return { status: 'ok', message: '模型列表已获取', data: { models } }
      }
      // 保存前的连接测试：只发一次最小 chat 请求，不写配置、不写密钥、不切换来源。
      if (command.action === 'test-model-settings') {
        const typedKey = typeof command.values.apiKey === 'string' ? command.values.apiKey : ''
        // 用户不重填 Key 时沿用本机已保存的那把（仅 DPAPI 密文），便于只换模型继续验证。
        const apiKey =
          typedKey ||
          (command.values.useSavedKey === true ? readSavedModelKey(payloadDir, safeStorage) : '')
        if (!typedKey && command.values.useSavedKey === true && !apiKey)
          throw Error('没有可沿用的已保存 Key，请重新粘贴 API Key')
        const probe = await probeModelSettings({
          baseUrl: typeof command.values.baseUrl === 'string' ? command.values.baseUrl : '',
          model: typeof command.values.model === 'string' ? command.values.model : '',
          apiKey,
        })
        assertLive()
        return {
          status: 'ok' as const,
          message: `连接成功：模型 ${probe.model} 可用（${probe.latencyMs}ms）。`,
          data: { ...probe, usedSavedKey: !typedKey },
        }
      }
      // 主动删除本机保存的模型 Key；不影响配置里的地址与模型，便于换 Key 或回到托管。
      if (command.action === 'clear-model-key') {
        const cleared = clearSavedModelKey(payloadDir)
        assertLive()
        return {
          status: 'ok' as const,
          message: cleared ? '已清除本机保存的 API Key。' : '本机没有保存中的 API Key。',
          data: { cleared },
        }
      }
      if (command.action === 'review-reply') {
        await review.decide(command.values)
        return { status: 'ok' as const, message: '确认操作已处理；以平台发送结果为准。', data: {} }
      }
      if (extentRuleSetActions.includes(command.action as ExtentRuleSetAction)) {
        const extentAction = command.action as ExtentRuleSetAction
        const result = await extentRuleSetWiring.execute(extentAction, command.values)
        return { status: 'ok' as const, message: result.message, data: result.data }
      }
      if (sightModelCommands.includes(command.action as SightModelCommand)) {
        const action = command.action as SightModelCommand
        const data = await sightWiring.execute(action, command.values)
        return { status: 'ok' as const, message: '', data }
      }
      // 不允许厂商底层 SecretStore 的历史明文降级进入本工程业务入口。
      if (
        command.action === 'save-model-settings' &&
        command.values.apiKey &&
        !safeStorage.isEncryptionAvailable()
      )
        throw new Error('系统加密不可用，密钥未保存')
      if (command.action === 'list-products') {
        return {
          status: 'ok' as const,
          message: '',
          data: { ...(await merchandiseListing.list(command.storeId ?? '', command.values)) },
        }
      }
      if (command.action === 'set-product-codes') {
        return {
          status: 'ok' as const,
          message: '商家编码已保存，平台商品未修改。',
          data: { ...(await merchandiseListing.setCodes(command.storeId ?? '', command.values)) },
        }
      }
      const { workspaceId: _workspaceId, ...raw } = command
      void _workspaceId
      const detachWorth =
        command.action === 'remove-store' ? decodeDetachShopWorth(command.values) : undefined
      let eraseJournal: ShopEraseJournal | undefined
      if (detachWorth?.purge && command.storeId) {
        if (!read().stores.some((store) => store.id === command.storeId))
          throw new Error('店铺不存在，请刷新后重试')
        eraseJournal = ShopEraseJournal.begin(payloadDir, command.storeId)
      }
      let result: BackendOutcome
      try {
        if (command.action === 'start-training') {
          let evidence: ReturnType<typeof capturedExtentProof>
          let canonical: string | undefined
          result = outcomeSchema.parse(
            await withExtentAsk(async () => {
              const value = await aiRestore.userExecute(raw)
              evidence = capturedExtentProof()
              canonical = capturedExtentCanonicalAnswer()
              return value
            }),
          )
          if (evidence) {
            const reason =
              extentRuleSetRef.current?.candidateCurrent(evidence) ||
              (extentRuleSetRef.current ? '' : '尺码规则服务不可用，旧结论已失效。')
            result = {
              ...result,
              data: adoptExtentTrainingResult(evidence, result.data, reason, {
                canonical,
              }),
            }
          }
        } else if (
          ['save-model-profile', 'bind-model-profile', 'remove-model-profile'].includes(raw.action)
        ) {
          const write = recordInscribeTail.then(async () => {
            assertLive()
            assertOutletConfigInscribe(command)
            if (storeSync.isBusy()) throw Error('正在跨店同步，请稍后重试')
            if (raw.action === 'save-model-profile' && 'bindingRevision' in raw.values) {
              const response = outcomeSchema.parse(
                await onsiteBackend.execute({ action: 'list-model-profiles' }),
              )
              assertLive()
              const owner = raw.storeId
              if (
                !owner ||
                !managed.canAccessWorkspace() ||
                !read().stores.some((s) => s.id === owner)
              )
                throw Error('请选择当前店铺')
              const values = guardedRecordWorth(
                profilesSchema.parse(response.data),
                owner,
                raw.values,
              )
              return aiRestore.userExecute({ ...raw, values })
            }
            return aiRestore.userExecute(raw)
          })
          const synchronized = write.then(async (value) => {
            if (outcomeSchema.parse(value).status === 'ok') {
              try {
                await syncPersistedPolicies(raw.storeId)
              } catch {
                policyBackfill = undefined
                throw Error('规则已保存，知识库问答同步失败，请刷新知识库重试')
              }
            }
            return value
          })
          recordInscribeTail = synchronized.then(
            () => undefined,
            () => undefined,
          )
          result = outcomeSchema.parse(await synchronized)
        } else if (raw.action === 'remove-store' && raw.storeId) {
          const id = raw.storeId
          if (
            removingOutletConfigShop.has(id) ||
            changingOutletConfig.has(id) ||
            outletConfig.followers(id).length
          )
            throw Error('请先取消其他店铺对本店的配置复用')
          removingOutletConfigShop.add(id)
          try {
            result = outcomeSchema.parse(await aiRestore.userExecute(raw))
          } finally {
            removingOutletConfigShop.delete(id)
          }
        } else result = outcomeSchema.parse(await aiRestore.userExecute(raw))
      } catch (error) {
        // Abort a planned purge only when the store still exists. If the vendor removed
        // the store but its result was malformed, the journal remains for startup retry.
        if (
          eraseJournal &&
          command.storeId &&
          read().stores.some((store) => store.id === command.storeId)
        )
          eraseJournal.abort()
        throw error
      }
      if (
        command.action === 'resume-conversation' &&
        command.storeId &&
        command.conversationId &&
        result.status === 'ok'
      ) {
        transferTimes.resume(command.storeId, command.conversationId)
        transferAlerts.resume(command.storeId, command.conversationId)
        const issue = shopAnswerIssue(skimShopAnswerMode(read(), command.storeId))
        if (issue?.code === 'paused')
          result = { ...result, message: '会话已转回 AI。店铺 AI 仍处于暂停，暂时不会回复。' }
      }
      if (command.action === 'open-store' && command.storeId)
        developerDebug?.syncPopupPolicy(command.storeId)
      // 删除店铺时同步清空本机模拟数据，避免残留顾客被下一次同名店铺复用。
      if (command.action === 'remove-store' && command.storeId && result.status === 'ok') {
        outletConfig.detach(command.storeId)
        if (detachWorth?.purge && eraseJournal) {
          eraseJournal.confirmRemoval()
          purgedShopIds.add(command.storeId)
          sendAuthorizations.removeStore(command.storeId)
          const storeId = command.storeId
          let report: ShopEraseLedger
          try {
            report = await executeShopErase(eraseJournal, erasePorts)
          } catch (error) {
            // The store is already absent. Keep the failed journal and report the
            // incomplete cleanup instead of showing a successful destructive action.
            simHub.forget(storeId)
            developerOnboarding?.forget(storeId)
            assist.closeStore(storeId)
            review.removeStore(storeId)
            throw error
          }
          simHub.forget(storeId)
          developerOnboarding?.forget(storeId)
          assist.closeStore(storeId)
          review.removeStore(storeId)
          result = {
            ...result,
            message:
              '店铺已从本机移除，勾选的本店专属数据已删除。共享商品、其他店铺、全局规则、账号计费数据及历史备份保留。',
            data: { ...result.data, purge: report },
          }
        } else {
          knowledge.removeStore(command.storeId)
          simHub.forget(command.storeId)
          developerOnboarding?.forget(command.storeId)
          assist.closeStore(command.storeId)
        }
      }
      return result
    },
    assistPlatformSnapshot() {
      return assist.snapshot()
    },
    setAssistPlatformActive(active: boolean) {
      assist.setActive(active)
    },
    refreshAssistPlatform(input: RefreshAssistPlatformEntry) {
      return assist.refresh(input)
    },
    openAssistPlatformItem(input: UnlockAssistPlatformItemEntry) {
      return assist.openItem(input)
    },
    simulatorStatus(): SimulatorCondition {
      const status = simService.status()
      return status.running ? status : { ...status, error: status.error || simHub.persistError }
    },
    async openSimulatorPage(): Promise<SimulatorActionOutcome> {
      if (closed) return { ok: false, message: '本地服务已关闭，请重启桌面端' }
      const stores = simStores()
      if (!stores.length)
        return {
          ok: false,
          message: '还没有本机模拟店铺。',
        }
      const target = stores.find((store) => simHub.isOpen(store.storeId)) ?? stores[0]!
      if (!simHub.isOpen(target.storeId)) {
        // 走正常业务命令打开店铺，采集链路才会随之启动，模拟顾客消息才能进入真实会话。
        try {
          await onsiteBackend.execute({ action: 'open-store', storeId: target.storeId })
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error)
          return { ok: false, message: `模拟店铺打开失败：${reason}` }
        }
      }
      const status = await simService.start()
      if (!status.running)
        return { ok: false, message: status.error || '模拟顾客页启动失败，请稍后重试' }
      return {
        ok: true,
        message: `模拟顾客页已就绪（${target.storeName}）：${status.url}`,
      }
    },
    subscribe(ear: (event: BackendOccasion) => void) {
      ears.add(ear)
      return () => ears.delete(ear)
    },
    setStoreZoom(input: { workspaceId: string; storeId: string; percent: number }) {
      if (closed || input.workspaceId !== workspaceId || !managed.canAccessWorkspace())
        throw Error('工作区已变化')
      if (
        !stillSchema
          .parse({ ...(onsiteBackend.snapshot() as Record<string, unknown>), workspaceId })
          .stores.some((s) => s.id === input.storeId)
      )
        throw Error('店铺不存在')
      return adoptShopZoom(platformAdapters.get(input.storeId), input.percent)
    },
    presentStore(storeId: string, visible: boolean, layout: PlatformViewportLayout = 'default') {
      if (
        visible &&
        !stillSchema
          .parse({ ...(onsiteBackend.snapshot() as Record<string, unknown>), workspaceId })
          .stores.some((s) => s.id === storeId)
      )
        throw new Error('店铺不存在')
      platformPresentation = { storeId, visible, layout }
      host.setPresentation(platformPresentation)
    },
    async dispose() {
      closed = true
      answerBarrierAbort.abort()
      aiReinstateRef.current?.dispose()
      await Promise.allSettled(shopLogouts.values())
      await disposer.dispose()
    },
  }
}
export type OnsiteEngine = ReturnType<typeof buildOnsiteEngine>
