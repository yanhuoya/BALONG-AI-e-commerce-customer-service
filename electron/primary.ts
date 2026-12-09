import './directNetwork'
import { app, BrowserWindow, dialog, screen, ipcMain } from 'electron'
import { buildAgentGateway } from './agent/gateway'
import { buildAgentService } from './agent/service'
import { ledgerStartupFailure } from './startupFailure'
import { buildExpertisePane } from './expertisePane'
import { protectExpertiseShut } from './expertiseShut'
import { enlistExpertiseIpc } from './expertiseIpc'
import { enlistDesktopIpc } from './ipc'
import { buildPane, getDevLink, haulPainter } from './panes'
import path from 'node:path'
import fs from 'node:fs'
import { buildOnsiteEngine, requireAppFrame } from './onsiteEngine'
import { enlistCustomWordingIpc } from './customWordingIpc'
import { enlistShopSyncIpc } from './shopSyncIpc'
import { enlistTimerIpc } from './timerIpc'
import { buildWorkspaceEngine } from './workspaceEngine'
import { enlistBusinessIpc } from './businessIpc'
import { enlistPlatformFeatureIpc } from './platformFeatureIpc'
import { enlistDeveloperDebugIpc } from './developerDebug/ipc'
import { productName } from '../src/shared/label'
import { resolveAppUserPayload, panesAppUserModelIdent } from './appIdentityMark'
import { buildAssistPaneKeeper, type AssistPaneKeeper } from './assistPane'
import { lingerForStartupAgreement } from './startupAgreement'
import { hasAcceptedStartupAgreement } from './startupAgreementMemo'

app.setName(productName)
// Match the AppUserModelID written into the installer shortcut (builder appId).
// Only packaged builds own that shortcut: applying it to a source run would make
// Windows group the dev window under an installed shortcut and use that shortcut's
// (possibly stale) icon instead of the window icon under verification.
if (app.isPackaged && process.platform === 'win32') app.setAppUserModelId(panesAppUserModelIdent)
// Set before the single-instance lock; preserve explicit isolated profiles used by packaged checks.
const userData = resolveAppUserPayload(
  app.getPath('appData'),
  app.commandLine.getSwitchValue('user-data-dir'),
)
// Electron setPath requires an existing directory, including on a fresh install.
fs.mkdirSync(userData, { recursive: true })
app.setPath('userData', userData)

let primaryPane: BrowserWindow | undefined
let startupPane: BrowserWindow | undefined
let expertiseShut: ReturnType<typeof protectExpertiseShut> | undefined
let configuration:
  | {
      window: BrowserWindow
      knowledge: ReturnType<typeof buildExpertisePane>
      ready: Promise<void>
    }
  | undefined
let runtime: ReturnType<typeof buildWorkspaceEngine> | undefined
let assist: AssistPaneKeeper | undefined
let shuttingDown = false
let restartTimetabled = false
const originParent =
  !app.isPackaged && process.send && getDevLink() ? process.send.bind(process) : undefined
const ownsInstance = app.requestSingleInstanceLock()
if (!ownsInstance || (originParent && !process.connected)) app.quit()
if (originParent) process.once('disconnect', () => app.quit())
app.on('second-instance', () => {
  const window = primaryPane ?? startupPane
  if (!window || window.isDestroyed()) return
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
})

function unlockPane(): void {
  const win = buildPane({ startMaximized: true })
  primaryPane = win
  expertiseShut = protectExpertiseShut(win, () => shuttingDown)
  shutConfigurationWith(win)
  void haulPainter(win).catch((error) => {
    console.error(error)
    dialog.showErrorBox('启动失败', '无法加载界面，请重新构建或检查开发服务器。')
    win.destroy()
  })
}

function embeddedExpertise(
  getPane: () => BrowserWindow | undefined,
  acknowledgeShut: () => boolean | undefined,
) {
  return buildExpertisePane({
    embedded: {
      publish: (context) => getPane()?.webContents.send('knowledge:context', context),
      open: (context) => {
        const win = getPane()
        if (!win || win.isDestroyed()) throw Error('配置窗口尚未就绪')
        win.webContents.send('knowledge:navigate', {
          workspaceId: context.workspaceId,
          target: context.tab === 'training' ? 'training' : 'library',
        })
        if (win.isMinimized()) win.restore()
        win.show()
        win.focus()
      },
      hide: (context) => {
        if (acknowledgeShut()) return
        getPane()?.webContents.send('knowledge:navigate', {
          workspaceId: context.workspaceId,
          target: 'home',
        })
      },
    },
    workspace: () => runtime!.snapshot().workspaceId,
    stores: () => runtime!.snapshot().stores.map((s) => s.id),
  })
}

async function unlockConfiguration() {
  const owner = primaryPane
  if (!runtime || !owner || owner.isDestroyed() || shuttingDown) throw Error('配置中心尚未就绪')
  if (!configuration) {
    const window = buildPane({ configuration: true })
    const holderDisplay = screen.getDisplayMatching(owner.getBounds())
    const { workArea } =
      screen.getAllDisplays().find((display) => display.id !== holderDisplay.id) ?? holderDisplay
    const width = Math.min(workArea.width, 1440),
      height = Math.min(workArea.height, 920)
    window.setBounds({
      width,
      height,
      x: workArea.x + Math.floor((workArea.width - width) / 2),
      y: workArea.y + Math.floor((workArea.height - height) / 2),
    })
    const guard = protectExpertiseShut(window, () => shuttingDown)
    const knowledge = embeddedExpertise(() => window, guard.acknowledge)
    window.once('closed', () => {
      configuration = undefined
      knowledge.dispose()
    })
    const ready = haulPainter(window, '/shop/manage').catch((error: unknown) => {
      if (!window.isDestroyed()) window.destroy()
      throw error
    })
    configuration = { window, knowledge, ready }
  }
  const current = configuration
  await current.ready
  if (configuration !== current || current.window.isDestroyed()) return
  if (current.window.isMinimized()) current.window.restore()
  current.window.show()
  current.window.focus()
}

function shutConfigurationWith(owner: BrowserWindow) {
  let closing = false
  owner.on('close', (event) => {
    const window = configuration?.window
    if (event.defaultPrevented || shuttingDown || !window || window.isDestroyed()) return
    event.preventDefault()
    if (!closing) {
      closing = true
      window.once('closed', () => {
        closing = false
        if (!owner.isDestroyed()) owner.close()
      })
    }
    window.close()
  })
}

app
  .whenReady()
  .then(async () => {
    if (!ownsInstance || (originParent && !process.connected)) return
    if (!hasAcceptedStartupAgreement(userData)) {
      startupPane = buildPane({ startupAgreement: true })
      if (originParent && process.connected) originParent('balong:source-agreement')
      if (!(await lingerForStartupAgreement(startupPane, userData))) {
        app.quit()
        return
      }
    }
    primaryPane = buildPane({ startMaximized: true })
    startupPane?.destroy()
    startupPane = undefined
    const discard2 = enlistDesktopIpc({
      assist: () => assist,
      primary: () => primaryPane,
      runtime: () => runtime,
      configuration: () => configuration?.window,
      openConfiguration: unlockConfiguration,
    })
    app.once('will-quit', discard2)
    expertiseShut = protectExpertiseShut(primaryPane, () => shuttingDown)
    shutConfigurationWith(primaryPane)
    // 独立目录，绝不自动迁移或复用其他客服软件的数据和平台登录态。
    runtime = buildWorkspaceEngine({
      restartAfterKnowledgeClearFailure: () => {
        if (shuttingDown || restartTimetabled) return
        // Electron retains the current source path/profile/arguments; graceful quit
        // drains runtime services before the replacement instance can take the lock.
        if (originParent) {
          if (process.connected) originParent('balong:source-relaunch')
        } else app.relaunch()
        restartTimetabled = true
        app.quit()
      },
      factory: () =>
        buildOnsiteEngine({
          dataDir: path.join(app.getPath('userData'), 'local-runtime'),
          getWindow: () => primaryPane,
        }),
    })
    const discardBusiness = enlistBusinessIpc(runtime)
    const discardPlatformFeatures = enlistPlatformFeatureIpc({
      runtime,
      authorize: requireAppFrame,
    })
    app.once('will-quit', discardPlatformFeatures)
    // app.isPackaged is the sole authority: no controller, IPC or preload bridge in a packaged app.
    const discardDeveloperDebug = enlistDeveloperDebugIpc({
      enabled: !app.isPackaged,
      runtime: () => runtime,
    })
    app.once('will-quit', discardDeveloperDebug)
    const expertisePane = embeddedExpertise(
      () => primaryPane,
      () => expertiseShut?.acknowledge(),
    )
    const discardExpertise = enlistExpertiseIpc({
      ipc: {
        handle: (name, handler) => ipcMain.handle(name, handler),
        removeHandler: (name) => ipcMain.removeHandler(name),
      },
      authorize: (event) => requireAppFrame(event as Electron.IpcMainInvokeEvent),
      authorizeHide: (event) => {
        const sender = (event as Electron.IpcMainInvokeEvent).sender
        if (sender !== primaryPane?.webContents && sender !== configuration?.window.webContents)
          throw Error('只能由所属窗口关闭内嵌知识库')
      },
      windowFor: (event) =>
        (event as Electron.IpcMainInvokeEvent).sender === configuration?.window.webContents
          ? configuration?.knowledge
          : undefined,
      resolve: () => {
        const current = runtime!
        return {
          workspaceId: current.snapshot().workspaceId,
          request: (input) => current.knowledge().request(input),
        }
      },
      window: expertisePane,
      restore: (workspaceId, token) => runtime!.restoreKnowledge(workspaceId, token),
      clear: (workspaceId, token, confirmation) =>
        runtime!.clearKnowledge(workspaceId, token, confirmation),
    })
    app.once('will-quit', () => {
      discardExpertise()
      expertisePane.dispose()
    })
    const liveEngine = runtime
    const discardWording = enlistCustomWordingIpc(liveEngine, () =>
      path.join(liveEngine.dataDirectory(), 'custom-phrases'),
    )
    const discardSync = enlistShopSyncIpc({
      ipcMain,
      authorize: requireAppFrame,
      resolveCurrent: () => ({
        workspaceId: liveEngine.snapshot().workspaceId,
        service: liveEngine.storeSync(),
      }),
    })
    const discardTimer = enlistTimerIpc({
      requireAppFrame,
      resolveCurrent: () => liveEngine.scheduler(),
    })
    app.once('will-quit', () => {
      discardWording()
      discardSync()
      discardTimer()
    })
    app.once('will-quit', discardBusiness)
    await runtime.start({ clearPreviousDailyLimit: true })
    const agentService = buildAgentService({ version: app.getVersion(), runtime: () => runtime! })
    try {
      const agentGateway = await buildAgentGateway({
        directory: app.getPath('userData'),
        call: agentService.call,
        connectorPath: app.isPackaged
          ? path.join(process.resourcesPath, 'ai-interface', 'balong-mcp.cjs')
          : path.join(__dirname, 'balong-mcp.cjs'),
      })
      app.once('will-quit', () => {
        void agentGateway.close()
      })
    } catch {
      console.error('本机AI接口未启动，请检查资料目录权限或重启；桌面业务继续可用。')
    }
    assist = buildAssistPaneKeeper({
      rootDir: path.join(app.getPath('userData'), 'local-runtime'),
      getPrimary: () => primaryPane,
      getWorkspace: () => {
        if (!runtime) throw new Error('工作区尚未就绪')
        const snapshot = runtime.snapshot()
        const active = snapshot.managed.active
        return {
          id: snapshot.workspaceId,
          identity:
            active.mode === 'local'
              ? 'local'
              : JSON.stringify([
                  active.apiOrigin,
                  active.portalOrigin,
                  snapshot.managed.session.account?.userId ?? 'signed-out',
                ]),
        }
      },
      create: () => buildPane({ auxiliary: true }),
      load: (win) => haulPainter(win, '/float/assist'),
      workArea: (parent) => screen.getDisplayMatching(parent.getBounds()).workArea,
      opened: () => runtime?.setAssistPlatformActive(true),
      closed: () => runtime?.setAssistPlatformActive(false),
    })
    const offAssistWorkspace = runtime.subscribe(() => {
      try {
        assist?.syncWorkspace()
      } catch {
        /* A damaged auxiliary preference must not interrupt the store runtime. Opening the panel reports it. */
      }
    })
    app.once('will-quit', () => {
      offAssistWorkspace()
      assist?.dispose()
    })
    await haulPainter(primaryPane)
    // The source launcher owns this parent IPC pipe. No renderer or packaged app
    // can request a restart through it.
    if (originParent && process.connected) {
      process.on('message', (message) => {
        if (message !== 'balong:source-restart' || shuttingDown || restartTimetabled) return
        restartTimetabled = true
        if (!primaryPane || primaryPane.isDestroyed()) {
          app.quit()
          return
        }
        primaryPane.once('closed', () => app.quit())
        primaryPane.close()
      })
      originParent('balong:source-ready')
    }
    app.on('activate', () => {
      if (!BrowserWindow.getAllWindows().length) unlockPane()
    })
  })
  .catch((error) => {
    console.error(error)
    ledgerStartupFailure(error, {
      showErrorBox: dialog.showErrorBox,
      exit: (code) => app.exit(code),
    })
  })
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', (event) => {
  if (shuttingDown || !runtime) return
  event.preventDefault()
  shuttingDown = true
  // Whole-application shutdown is not an auxiliary-only close request.
  assist?.dispose()
  void runtime.dispose().finally(() => app.quit())
})
