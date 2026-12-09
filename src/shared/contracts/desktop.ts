/** 渲染层仅持有此能力接口，不接触 Electron 对象和任意 IPC 通道。 */
import type {
  DesktopBackendCommand,
  BackendOccasion,
  BackendOutcome,
  BackendStill,
} from './backend'
import type { SimulatorActionOutcome, SimulatorCondition } from './simulation'
import type { CustomWordingRelay } from '../customerService/customWording'
import type { TimerCommand, TimerStill } from './timer'
import type { HostedBusinessAsk } from './hostedBusiness'
import type { HostedServiceReplyBack } from './hostedServiceFault'
import type { PlatformStudyTransport } from './platformStudy'
import type { PlatformPurchaseAsk, PlatformPurchaseStill } from './platformPurchase'
import type { ReceptionRelay } from './platformAction'
import type {
  AssistUnlockTarget,
  AssistPrimaryBlock,
  AssistPreferencesPatch,
  AssistPaneMode,
  UnlockAssistDialogEntry,
} from './assist'
import type {
  UnlockAssistPlatformItemEntry,
  PlatformEntriesStill,
  RefreshAssistPlatformEntry,
} from './platformEntries'
import type { DeveloperDebugRelay } from './developerDebug'
import type { ConfigurationWorkbenchAsk } from './configurationPane'

export interface ScreenPoint {
  screenX: number
  screenY: number
}

export interface DesktopApi extends Partial<ReceptionRelay> {
  decideStartupAgreement?(version: string, accept: boolean): Promise<void>
  checkForUpdates?(manual: boolean): Promise<import('./appRefresh').AppRefreshOutcome>
  managedBusinessRequest?(input: HostedBusinessAsk): Promise<HostedServiceReplyBack>
  platformLearning?: PlatformStudyTransport
  platformOrderRequest?(input: PlatformPurchaseAsk): Promise<PlatformPurchaseStill>
  openManagedCheckout?(input: { workspaceId: string; url: string }): Promise<void>
  customPhrases?: CustomWordingRelay
  storeSyncPreview?(envelope: unknown): Promise<unknown>
  storeSyncApply?(envelope: unknown): Promise<unknown>
  storeSyncRollback?(envelope: unknown): Promise<unknown>
  storeSyncBackups?(envelope: unknown): Promise<unknown>
  schedulerSnapshot?(workspaceId?: string): Promise<TimerStill>
  schedulerExecute?(command: TimerCommand): Promise<TimerStill>
  knowledge?: import('./expertiseTenant').ExpertiseRelay
  readonly isElectron: boolean
  readonly isPackaged?: boolean
  readonly onboardingPresentation?: boolean
  readonly isConfigurationWindow?: boolean
  showConfigurationWindowMenu?(): Promise<void>
  openConfigurationWorkbench?(request: ConfigurationWorkbenchAsk): Promise<void>
  onConfigurationWorkbench?(ear: (request: ConfigurationWorkbenchAsk) => void): () => void
  minimize(): Promise<void>
  toggleMaximize(): Promise<boolean>
  close(): Promise<void>
  isMaximized(): Promise<boolean>
  isAlwaysOnTop?(): Promise<boolean>
  setAlwaysOnTop?(pinned: boolean): Promise<boolean>
  beginMove(point: ScreenPoint): Promise<boolean>
  move(point: ScreenPoint): void
  endMove(): void
  openExternal(url: string): Promise<void>
  /** Only copies a known built-in phrase by ID; cannot read the clipboard or send messages. */
  copyGenericPhrase?(id: string): Promise<void>
  copyModelIssueRequestId?(expectedIdent: string): Promise<void>
  backendSnapshot?(): Promise<BackendStill>
  backendExecute?(command: DesktopBackendCommand): Promise<BackendOutcome>
  onBackendEvent?(ear: (event: BackendOccasion) => void): () => void
  setStoreZoom?(input: import('./shopZoom').ShopZoomAsk): Promise<number>
  presentStore?(
    storeId: string,
    visible: boolean,
    layout?: 'default' | 'onboarding-login',
  ): Promise<void>
  /** 本机模拟顾客服务的状态；未启动时如实返回 running=false 与失败原因。 */
  simulatorStatus?(): Promise<SimulatorCondition>
  /** 在系统浏览器打开模拟顾客页；浏览器预览版不具备此能力。 */
  openSimulatorPage?(): Promise<SimulatorActionOutcome>
  openAssist?(target?: AssistUnlockTarget): Promise<void>
  assistState?(): Promise<AssistPaneMode>
  updateAssistPreferences?(
    patch: AssistPreferencesPatch,
    workspaceId: string,
  ): Promise<AssistPaneMode>
  onAssistState?(ear: (state: AssistPaneMode) => void): () => void
  onAssistNavigate?(ear: (target: AssistUnlockTarget) => void): () => void
  onAssistCloseRequest?(ear: () => void): () => void
  closeAssist?(): Promise<void>
  openMainSection?(section: AssistPrimaryBlock): Promise<void>
  openAssistConversation?(input: UnlockAssistDialogEntry): Promise<void>
  assistPlatformSnapshot?(): Promise<PlatformEntriesStill>
  refreshAssistPlatform?(input: RefreshAssistPlatformEntry): Promise<PlatformEntriesStill>
  openAssistPlatformItem?(input: UnlockAssistPlatformItemEntry): Promise<void>
  /** 仅源码运行的回复监控窗口存在；打包版由主进程 capability gate 完全不暴露。 */
  developerDebug?: DeveloperDebugRelay
}

export interface PaintFault {
  message: string
  component: string
  info: string
  stack: string
}
