import { contextBridge, ipcRenderer } from 'electron'
import { toDesktopAction } from '../src/shared/contracts/backend'
import type { DesktopApi } from '../src/shared/contracts/desktop'
import type { PlatformStudyTransport } from '../src/shared/contracts/platformStudy'
import { buildCustomWordingPreload } from './customWordingPreload'
import { buildDeveloperDebugRelay } from './developerDebug/preload'
import { developerDebugDuct } from '../src/shared/contracts/developerDebug'

const api: DesktopApi = {
  decideStartupAgreement: (version, accept) =>
    ipcRenderer.invoke('app:decideStartupAgreement', version, accept),
  checkForUpdates: (manual) => ipcRenderer.invoke('app:checkUpdates', manual),
  isElectron: true,
  isPackaged: process.argv.includes('--balong-packaged'),
  onboardingPresentation: true,
  isConfigurationWindow: process.argv.includes('--balong-configuration-window'),
  showConfigurationWindowMenu: () => ipcRenderer.invoke('configuration:windowMenu'),
  openConfigurationWorkbench: (request) =>
    ipcRenderer.invoke('configuration:openWorkbench', request),
  onConfigurationWorkbench: (ear) => {
    const handler = (_event: Electron.IpcRendererEvent, request: Parameters<typeof ear>[0]) =>
      ear(request)
    ipcRenderer.on('configuration:workbench', handler)
    return () => ipcRenderer.removeListener('configuration:workbench', handler)
  },
  knowledge: Object.freeze<import('../src/shared/contracts/expertiseTenant').ExpertiseRelay>({
    onNavigate: (ear) => {
      const handler = (_event: Electron.IpcRendererEvent, input: Parameters<typeof ear>[0]) =>
        ear(input)
      ipcRenderer.on('knowledge:navigate', handler)
      return () => ipcRenderer.removeListener('knowledge:navigate', handler)
    },
    request: (input) => ipcRenderer.invoke('knowledge:request', input),
    open: (input) => ipcRenderer.invoke('knowledge:open', input),
    context: () => ipcRenderer.invoke('knowledge:context'),
    hide: (workspaceId) => ipcRenderer.invoke('knowledge:hide', workspaceId),
    onContext: (ear) => {
      const handler = (
        _event: Electron.IpcRendererEvent,
        context: import('../src/shared/contracts/expertiseTenant').ExpertisePaneFrame,
      ) => ear(context)
      ipcRenderer.on('knowledge:context', handler)
      return () => ipcRenderer.removeListener('knowledge:context', handler)
    },
    onCloseRequest: (ear) => {
      const handler = () => ear()
      ipcRenderer.on('knowledge:closeRequest', handler)
      return () => ipcRenderer.removeListener('knowledge:closeRequest', handler)
    },
  }),
  managedBusinessRequest: (input) => ipcRenderer.invoke('managed:businessRequest', input),
  platformLearning: Object.freeze<PlatformStudyTransport>({
    openSource: (input) => ipcRenderer.invoke('platformLearning:openSource', input),
    snapshot: (input) => ipcRenderer.invoke('platformLearning:snapshot', input),
    start: (input) => ipcRenderer.invoke('platformLearning:start', input),
    pause: (input) => ipcRenderer.invoke('platformLearning:pause', input),
    resume: (input) => ipcRenderer.invoke('platformLearning:resume', input),
    cancel: (input) => ipcRenderer.invoke('platformLearning:cancel', input),
    review: (input) => ipcRenderer.invoke('platformLearning:review', input),
  }),
  platformOrderRequest: (input) => ipcRenderer.invoke('platformOrders:request', input),
  receptionSnapshot: (workspaceId) => ipcRenderer.invoke('reception:snapshot', workspaceId),
  receptionExecute: (input) => ipcRenderer.invoke('reception:execute', input),
  openManagedCheckout: (input) => ipcRenderer.invoke('managed:openCheckout', input),
  customPhrases: buildCustomWordingPreload((channel, ...args) =>
    ipcRenderer.invoke(channel, ...args),
  ),
  storeSyncPreview: (envelope) => ipcRenderer.invoke('storeSync:preview', envelope),
  storeSyncApply: (envelope) => ipcRenderer.invoke('storeSync:apply', envelope),
  storeSyncRollback: (envelope) => ipcRenderer.invoke('storeSync:rollback', envelope),
  storeSyncBackups: (envelope) => ipcRenderer.invoke('storeSync:backups', envelope),
  schedulerSnapshot: (workspaceId) => ipcRenderer.invoke('scheduler:snapshot', workspaceId),
  schedulerExecute: (command) => ipcRenderer.invoke('scheduler:execute', command),
  minimize: () => ipcRenderer.invoke('win:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('win:toggleMaximize'),
  close: () => ipcRenderer.invoke('win:close'),
  isMaximized: () => ipcRenderer.invoke('win:isMaximized'),
  isAlwaysOnTop: () => ipcRenderer.invoke('win:isAlwaysOnTop'),
  setAlwaysOnTop: (pinned) => ipcRenderer.invoke('win:setAlwaysOnTop', pinned),
  beginMove: (point) => ipcRenderer.invoke('win:beginMove', point),
  move: (point) => ipcRenderer.send('win:move', point),
  endMove: () => ipcRenderer.send('win:endMove'),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  copyGenericPhrase: (id) => ipcRenderer.invoke('app:copyGenericPhrase', id),
  backendSnapshot: () => ipcRenderer.invoke('business:snapshot'),
  backendExecute: (command) =>
    ipcRenderer.invoke('business:execute', { ...command, action: toDesktopAction(command.action) }),
  copyModelIssueRequestId: (expectedIdent) =>
    ipcRenderer.invoke('business:copyModelIssueRequestId', expectedIdent),
  onBackendEvent: (ear) => {
    const receive = (
      _event: Electron.IpcRendererEvent,
      value: import('../src/shared/contracts/backend').BackendOccasion,
    ) => ear(value)
    ipcRenderer.on('business:event', receive)
    return () => ipcRenderer.removeListener('business:event', receive)
  },
  setStoreZoom: (input) => ipcRenderer.invoke('business:storeZoom', input),
  presentStore: (storeId, visible, layout) =>
    ipcRenderer.invoke('business:presentStore', {
      storeId,
      visible,
      ...(layout ? { layout } : {}),
    }),
  simulatorStatus: () => ipcRenderer.invoke('sim:status'),
  openSimulatorPage: () => ipcRenderer.invoke('sim:openPage'),
  openAssist: (target) => ipcRenderer.invoke('assist:open', target),
  assistState: () => ipcRenderer.invoke('assist:state'),
  updateAssistPreferences: (patch, workspaceId) =>
    ipcRenderer.invoke('assist:updatePreferences', { patch, workspaceId }),
  closeAssist: () => ipcRenderer.invoke('assist:close'),
  openMainSection: (section) => ipcRenderer.invoke('assist:openMainSection', section),
  openAssistConversation: (input) => ipcRenderer.invoke('assist:openConversation', input),
  assistPlatformSnapshot: () => ipcRenderer.invoke('assist:platformSnapshot'),
  refreshAssistPlatform: (input) => ipcRenderer.invoke('assist:platformRefresh', input),
  openAssistPlatformItem: (input) => ipcRenderer.invoke('assist:platformOpenItem', input),
  onAssistState: (ear) => {
    const receive = (
      _event: Electron.IpcRendererEvent,
      state: import('../src/shared/contracts/assist').AssistPaneMode,
    ) => ear(state)
    ipcRenderer.on('assist:stateChanged', receive)
    return () => ipcRenderer.removeListener('assist:stateChanged', receive)
  },
  onAssistNavigate: (ear) => {
    const receive = (
      _event: Electron.IpcRendererEvent,
      target: import('../src/shared/contracts/assist').AssistUnlockTarget,
    ) => ear(target)
    ipcRenderer.on('assist:navigate', receive)
    return () => ipcRenderer.removeListener('assist:navigate', receive)
  },
  onAssistCloseRequest: (ear) => {
    const receive = () => ear()
    ipcRenderer.on('assist:requestClose', receive)
    return () => ipcRenderer.removeListener('assist:requestClose', receive)
  },
}
declare const __SOURCE_DEVELOPER_PRELOAD__: boolean
const developerDebug =
  typeof __SOURCE_DEVELOPER_PRELOAD__ !== 'undefined' && __SOURCE_DEVELOPER_PRELOAD__
    ? buildDeveloperDebugRelay({
        requested: true,
        probe: () => ipcRenderer.sendSync(developerDebugDuct.capability) === true,
        invoke: (channel, input) => ipcRenderer.invoke(channel, input),
        on: (channel, ear) => {
          const receive = (_event: Electron.IpcRendererEvent, value: unknown) => ear(value)
          ipcRenderer.on(channel, receive)
          return () => ipcRenderer.removeListener(channel, receive)
        },
      })
    : undefined
if (developerDebug) api.developerDebug = developerDebug
contextBridge.exposeInMainWorld('balongDesktop', Object.freeze(api))
