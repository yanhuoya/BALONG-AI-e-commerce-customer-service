import { enlistCompatibleSummon } from './ipcCompatibility'
import {
  BrowserWindow,
  Menu,
  app,
  clipboard,
  ipcMain,
  dialog,
  net,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron'
import { commonWording } from '../src/shared/customerService/library'
import { isExternalLink, isScreenPoint } from './policy'
import { isTrustedPainter, isAppWebContents } from './panes'
import { hasNativeFrame, haulPainter } from './panes'
import type { AssistPaneKeeper } from './assistPane'
import type { OnsiteEngine } from './onsiteEngine'
import { z } from 'zod'
import { buildAppRefreshChecker } from './appRefresh'
import { askGithubSheet } from './appRefreshSheet'
import {
  assistUnlockTargetSchema,
  assistPreferencesPatchSchema,
} from '../src/shared/contracts/assist'
import { buildAssistDialogNavigator } from './assistDialog'
import {
  unlockAssistPlatformItemSchema,
  refreshAssistPlatformSchema,
} from '../src/shared/contracts/platformEntries'
import { configurationWorkbenchSchema } from '../src/shared/contracts/configurationPane'

/** 每个窗口独立持有拖动状态；仅顶层可信渲染页可使用桌面能力。 */
export function enlistDesktopIpc(
  options: {
    assist?: () => AssistPaneKeeper | undefined
    primary?: () => BrowserWindow | undefined
    runtime?: () => OnsiteEngine | undefined
    configuration?: () => BrowserWindow | undefined
    openConfiguration?: () => Promise<void>
  } = {},
): () => void {
  const moves = new Map<number, { dx: number; dy: number }>()
  const auditForUpdates = buildAppRefreshChecker(
    app.getVersion(),
    (input, seed2) => net.fetch(input instanceof URL ? input.href : input, seed2),
    askGithubSheet,
  )
  const openConversation = buildAssistDialogNavigator({
    runtime: () => options.runtime?.(),
    primary: () => options.primary?.(),
    load: haulPainter,
  })
  const observed = new Set<number>()
  const originPane = (event: IpcMainEvent | IpcMainInvokeEvent) => {
    if (
      event.senderFrame !== event.sender.mainFrame ||
      !event.senderFrame ||
      !isAppWebContents(event.sender.id) ||
      !isTrustedPainter(event.senderFrame.url)
    )
      throw new Error('不可信的桌面接口调用来源')
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win || win.isDestroyed()) throw new Error('窗口已关闭')
    if (!observed.has(win.id)) {
      observed.add(win.id)
      win.once('closed', () => {
        moves.delete(win.id)
        observed.delete(win.id)
      })
    }
    return win
  }
  const responders = {
    'configuration:window-menu': (event: IpcMainInvokeEvent) => {
      const owner = originPane(event)
      const open = options.openConfiguration
      if (owner !== options.primary?.() || !open) throw new Error('配置中心窗口尚未就绪')
      Menu.buildFromTemplate([
        {
          label: '在新窗口打开',
          click: () => {
            void open().catch(() => {
              if (!owner.isDestroyed())
                void dialog.showMessageBox(owner, {
                  type: 'error',
                  message: '无法打开配置中心，请重试。',
                })
            })
          },
        },
      ]).popup({ window: owner })
    },
    'configuration:open-workbench': (event: IpcMainInvokeEvent, input: unknown) => {
      const caller = originPane(event)
      if (caller !== options.configuration?.()) throw new Error('只能由配置中心窗口返回主工作台')
      const request = configurationWorkbenchSchema.parse(input)
      const snapshot = options.runtime?.()?.snapshot()
      const primary = options.primary?.()
      if (!snapshot || !primary || primary.isDestroyed()) throw new Error('主工作台尚未就绪')
      if (snapshot.workspaceId !== request.workspaceId) throw new Error('工作区已切换，请重新操作')
      if ('storeId' in request && !snapshot.stores.some((store) => store.id === request.storeId))
        throw new Error('店铺已移除，请刷新后重试')
      if (primary.isMinimized()) primary.restore()
      primary.show()
      primary.focus()
      primary.webContents.send('configuration:workbench', request)
    },
    'app:check-updates': (event: IpcMainInvokeEvent, manual: unknown) => {
      originPane(event)
      return auditForUpdates(z.boolean().parse(manual))
    },
    'assist:open-conversation': (event: IpcMainInvokeEvent, input: unknown) => {
      originPane(event)
      return openConversation(input)
    },
    'assist:open': async (event: IpcMainInvokeEvent, input: unknown) => {
      const caller = originPane(event)
      if (caller !== options.primary?.() && caller !== options.configuration?.())
        throw new Error('只能从主工作台或配置中心打开预警工单')
      const manager = options.assist?.()
      if (!manager) throw new Error('辅助中心尚未就绪')
      await manager.open(
        input === undefined ? undefined : assistUnlockTargetSchema.parse(input),
        caller,
      )
    },
    'assist:state': (event: IpcMainInvokeEvent) => {
      const caller = originPane(event)
      const manager = options.assist?.()
      if (!manager) throw new Error('辅助中心尚未就绪')
      return manager.state(caller)
    },
    'assist:update-preferences': (event: IpcMainInvokeEvent, input: unknown) => {
      const caller = originPane(event)
      const value = z
        .object({ workspaceId: z.string(), patch: assistPreferencesPatchSchema })
        .strict()
        .parse(input)
      const manager = options.assist?.()
      if (!manager || manager.state().workspaceId !== value.workspaceId)
        throw new Error('工作区已切换，请重新打开辅助中心')
      return manager.update(caller, value.patch)
    },
    'assist:close': (event: IpcMainInvokeEvent) => {
      const caller = originPane(event)
      const manager = options.assist?.()
      if (!manager) throw new Error('辅助中心尚未就绪')
      manager.close(caller)
    },
    'assist:open-main-section': async (event: IpcMainInvokeEvent, input: unknown) => {
      originPane(event)
      z.literal('settings').parse(input)
      const primary = options.primary?.()
      if (!primary || primary.isDestroyed()) throw new Error('主工作台尚未就绪')
      await haulPainter(primary, '/settings')
      if (primary.isMinimized()) primary.restore()
      primary.show()
      primary.focus()
    },
    'assist:platform-snapshot': (event: IpcMainInvokeEvent) => {
      originPane(event)
      const runtime = options.runtime?.()
      if (!runtime) throw new Error('平台读取服务尚未就绪')
      return runtime.assistPlatformSnapshot()
    },
    'assist:platform-refresh': (event: IpcMainInvokeEvent, input: unknown) => {
      originPane(event)
      const runtime = options.runtime?.()
      if (!runtime) throw new Error('平台读取服务尚未就绪')
      return runtime.refreshAssistPlatform(refreshAssistPlatformSchema.parse(input))
    },
    'assist:platform-open-item': (event: IpcMainInvokeEvent, input: unknown) => {
      originPane(event)
      const runtime = options.runtime?.()
      if (!runtime) throw new Error('平台读取服务尚未就绪')
      return runtime.openAssistPlatformItem(unlockAssistPlatformItemSchema.parse(input))
    },
    'app:copy-generic-phrase': (event: IpcMainInvokeEvent, id: unknown) => {
      originPane(event)
      const phrase =
        typeof id === 'string' && id.length <= 64
          ? commonWording.find((row) => row.id === id)
          : undefined
      if (!phrase) throw new Error('通用话术不存在，请刷新后重试')
      // Sandboxed renderers cannot read the clipboard or write arbitrary data through this IPC.
      clipboard.writeText(phrase.reply)
    },
    'win:minimize': (event: IpcMainInvokeEvent) => {
      originPane(event).minimize()
    },
    'win:toggle-maximize': (event: IpcMainInvokeEvent) => {
      const win = originPane(event)
      if (win.isMaximized()) win.unmaximize()
      else win.maximize()
      return win.isMaximized()
    },
    'win:close': (event: IpcMainInvokeEvent) => {
      originPane(event).close()
    },
    'win:is-always-on-top': (event: IpcMainInvokeEvent) => originPane(event).isAlwaysOnTop(),
    'win:set-always-on-top': (event: IpcMainInvokeEvent, pinned: unknown) => {
      const win = originPane(event)
      win.setAlwaysOnTop(z.boolean().parse(pinned))
      return win.isAlwaysOnTop()
    },
    'win:is-maximized': (event: IpcMainInvokeEvent) => originPane(event).isMaximized(),
    'win:begin-move': (event: IpcMainInvokeEvent, point: unknown) => {
      const win = originPane(event)
      if (!isScreenPoint(point) || hasNativeFrame(win) || win.isMaximized() || win.isFullScreen()) {
        moves.delete(win.id)
        return false
      }
      const [x, y] = win.getPosition()
      moves.set(win.id, { dx: point.screenX - x, dy: point.screenY - y })
      return true
    },
    'app:open-external': async (event: IpcMainInvokeEvent, url: unknown) => {
      originPane(event)
      if (!isExternalLink(url)) throw new Error('仅允许有效的 HTTP(S) 外部链接')
      await shell.openExternal(url)
    },
  }
  const detachResponders = Object.entries(responders).map(([channel, handler]) =>
    enlistCompatibleSummon(ipcMain, channel, handler),
  )
  const move = (event: IpcMainEvent, point: unknown) => {
    try {
      const win = originPane(event),
        state = moves.get(win.id)
      if (!state || !isScreenPoint(point)) return
      const x = Math.round(point.screenX - state.dx)
      const y = Math.round(point.screenY - state.dy)
      const [left, top] = win.getPosition()
      if (left === x && top === y) return
      options.assist?.()?.detachForDrag(win)
      win.setPosition(x, y)
    } catch {
      /* send 没有返回值；不可信来源不能使主进程退出。 */
    }
  }
  const end = (event: IpcMainEvent) => {
    try {
      moves.delete(originPane(event).id)
    } catch {
      /* 同上。 */
    }
  }
  ipcMain.on('win:move', move)
  ipcMain.on('win:endMove', end)
  ipcMain.on('win:end-move', end)
  return () => {
    for (const removeHandler of detachResponders) removeHandler()
    ipcMain.removeListener('win:move', move)
    ipcMain.removeListener('win:endMove', end)
    ipcMain.removeListener('win:end-move', end)
    moves.clear()
  }
}
