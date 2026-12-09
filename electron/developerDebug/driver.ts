import { sendCompatibleOccasion } from '../ipcCompatibility'
import type { BrowserWindow, WebContents } from 'electron'
import type { LogRecord } from '../../src/shared/contracts/assess'
import {
  legacyDeveloperDebugDuct,
  type DeveloperDebugGmAsk,
  type DeveloperDebugGmOutcome,
  type DeveloperDebugPtyConnectAsk,
  type DeveloperDebugPtyConnectOutcome,
  type DeveloperDebugPtyResizeAsk,
  type DeveloperDebugPtySessionAsk,
  type DeveloperDebugPtyInscribeAsk,
} from '../../src/shared/contracts/developerDebug'
import { buildGmRosterBoard, type GmOnboardingPort, type GmShop } from './gm'
import { buildPopupPolicy } from './popupPolicy'
import { buildTerminalHost, type TerminalHost } from './pty'

export interface DeveloperDebugDriverChoice {
  workspaceId: string
  appVersion: string
  getLogWindow(): BrowserWindow | undefined
  isWorkspaceActive(): boolean
  stores(): GmShop[]
  logs(): LogRecord[]
  onboarding?: GmOnboardingPort
  getStoreWebContents(storeId: string): WebContents | null
  openExternal(url: string): Promise<unknown>
  ptyCwd(): string
}

/**
 * 唯一 owner 是当前高级日志窗口的服务主 frame。每个方法再次核对 owner 与
 * workspace；窗口重建会先结束旧终端，旧输出不会投递到新窗口。
 */
export function buildDeveloperDebugDriver(options: DeveloperDebugDriverChoice) {
  let owner: BrowserWindow | undefined
  let terminal: TerminalHost
  const cleanups = new Set<Promise<void>>()
  const haltHost = (host: TerminalHost) => {
    const cleanup = Promise.resolve(host.dispose())
    cleanups.add(cleanup)
    void cleanup.then(
      () => cleanups.delete(cleanup),
      () => {},
    )
  }
  const buildHost = (tiedHolder?: BrowserWindow): TerminalHost => {
    const host = buildTerminalHost({
      cwd: options.ptyCwd,
      onData: (event) => {
        const current = tiedHolder
        if (
          !current ||
          current !== owner ||
          current !== options.getLogWindow() ||
          terminal !== host ||
          current.isDestroyed() ||
          !options.isWorkspaceActive()
        )
          return
        sendCompatibleOccasion(current.webContents, legacyDeveloperDebugDuct.ptyData, event)
      },
      onExit: (event) => {
        const current = tiedHolder
        if (
          !current ||
          current !== owner ||
          current !== options.getLogWindow() ||
          terminal !== host ||
          current.isDestroyed() ||
          !options.isWorkspaceActive()
        )
          return
        sendCompatibleOccasion(current.webContents, legacyDeveloperDebugDuct.ptyExit, event)
      },
    })
    return host
  }
  terminal = buildHost()
  const popupPolicy = buildPopupPolicy({
    getStoreWebContents: options.getStoreWebContents,
    getOwnerWebContents: () => owner?.webContents ?? null,
    openExternal: options.openExternal,
  })
  const gm = buildGmRosterBoard({
    workspaceId: options.workspaceId,
    appVersion: options.appVersion,
    stores: options.stores,
    logs: options.logs,
    popup: popupPolicy,
    onboarding: options.onboarding,
  })
  function assertWorkspace(workspaceId: string) {
    if (!options.isWorkspaceActive()) throw new Error('工作区已变化，请重新打开高级日志')
    if (workspaceId !== options.workspaceId) throw new Error('工作区已变化，请重新打开高级日志')
  }
  function assertHolder(ownerId: number) {
    const current = owner
    if (!current || current.isDestroyed()) throw new Error('高级日志窗口已关闭')
    if (current.webContents.id !== ownerId) throw new Error('调试接口只允许当前高级日志窗口')
    if (current !== options.getLogWindow()) throw new Error('调试接口只允许当前高级日志窗口')
  }
  const ready = (workspaceId: string, ownerId: number) => {
    assertHolder(ownerId)
    assertWorkspace(workspaceId)
  }
  return {
    attach(window: BrowserWindow) {
      if (owner === window && !window.isDestroyed()) return
      haltHost(terminal)
      owner = window
      // 换 owner 后重建宿主，旧会话的 data/exit 回调永远不会指向新窗口。
      terminal = buildHost(window)
      window.once('closed', () => {
        if (owner !== window) return
        haltHost(terminal)
        owner = undefined
      })
    },
    ownerId(): number | undefined {
      return owner && owner === options.getLogWindow() && !owner.isDestroyed()
        ? owner.webContents.id
        : undefined
    },
    async gm(ownerId: number, request: DeveloperDebugGmAsk): Promise<DeveloperDebugGmOutcome> {
      ready(request.workspaceId, ownerId)
      const result = await gm.run(request)
      // 异步 seed/export 完成后再次核对 owner/workspace，旧窗口不能收到迟到结果。
      ready(request.workspaceId, ownerId)
      return result
    },
    async ptyConnect(
      ownerId: number,
      request: DeveloperDebugPtyConnectAsk,
    ): Promise<DeveloperDebugPtyConnectOutcome> {
      ready(request.workspaceId, ownerId)
      return terminal.connect({ ownerId, ...request })
    },
    ptyWrite(ownerId: number, request: DeveloperDebugPtyInscribeAsk): void {
      ready(request.workspaceId, ownerId)
      terminal.write({ ownerId, ...request })
    },
    ptyResize(ownerId: number, request: DeveloperDebugPtyResizeAsk): void {
      ready(request.workspaceId, ownerId)
      terminal.resize({ ownerId, ...request })
    },
    async ptyDisconnect(ownerId: number, request: DeveloperDebugPtySessionAsk): Promise<void> {
      ready(request.workspaceId, ownerId)
      await terminal.disconnect({ ownerId, ...request })
    },
    syncPopupPolicy(storeId: string) {
      popupPolicy.sync(storeId)
    },
    syncAllPopupPolicies() {
      for (const storeId of popupPolicy.modes().keys()) popupPolicy.sync(storeId)
    },
    dispose() {
      haltHost(terminal)
      owner = undefined
      return Promise.all([...cleanups]).then(() => {})
    },
  }
}
export type DeveloperDebugDriver = ReturnType<typeof buildDeveloperDebugDriver>
