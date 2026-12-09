import { sendCompatibleOccasion } from './ipcCompatibility'
import type { BrowserWindow, Rectangle } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import {
  assistPreferencesPatchSchema,
  assistPreferencesSchema,
  fallbackDefaultAssistPreferences,
  type AssistUnlockTarget,
  type AssistPaneMode,
} from '../src/shared/contracts/assist'

export interface AssistWorkspace {
  id: string
  /** Stable verified identity supplied only by the main process, never renderer input. */
  identity: string
}
export function planAssistDock(area: Rectangle, minimum: number[], fullScreen: boolean) {
  const width = Math.min(300, area.width)
  const sharedWidth = area.width - width
  const canTile =
    !fullScreen &&
    sharedWidth >= Math.max(1, minimum[0] ?? 0) &&
    area.height >= Math.max(1, minimum[1] ?? 0)
  return {
    assist: { ...area, x: area.x + sharedWidth, width },
    owner: canTile ? { ...area, width: sharedWidth } : undefined,
  }
}

function sameBounds(left: Rectangle, right: Rectangle) {
  return (['x', 'y', 'width', 'height'] as const).every(
    (field) => Math.abs(left[field] - right[field]) <= 1,
  )
}

/** Owns the auxiliary window and its temporary arrangement with the invoking app window. */
export function buildAssistPaneKeeper(options: {
  rootDir: string
  getPrimary(): BrowserWindow | undefined
  getWorkspace(): AssistWorkspace
  create(): BrowserWindow
  load(win: BrowserWindow): Promise<void>
  workArea(parent: BrowserWindow): Rectangle
  changed?(state: AssistPaneMode): void
  opened?(): void
  closed?(): void
}) {
  let win: BrowserWindow | undefined
  let opening: Promise<void> | undefined
  let releasePrimary: (() => void) | undefined
  let owner: BrowserWindow | undefined
  let arrangement:
    | {
        ownerBounds: Rectangle
        assistBounds: Rectangle
        restore?: { bounds: Rectangle; maximized: boolean }
        removeListeners(): void
      }
    | undefined
  let applyingBounds = false
  let workspace = options.getWorkspace()
  let preferences = fallbackDefaultAssistPreferences()
  let waitingTarget: AssistUnlockTarget | undefined
  let painterPrimed = false
  let loaded = false
  let discarded = false
  const file = () =>
    path.join(
      options.rootDir,
      'assist-preferences',
      createHash('sha256').update(workspace.identity).digest('hex') + '.json',
    )
  function skimPreferences() {
    preferences = fallbackDefaultAssistPreferences()
    const target = file()
    if (!fs.existsSync(target)) return
    if (fs.statSync(target).size > 8192) throw new Error('辅助中心偏好配置过大，请检查本机文件')
    preferences = assistPreferencesSchema.parse({
      handoffSound: preferences.handoffSound,
      ticketSound: preferences.ticketSound,
      aftersaleSound: preferences.aftersaleSound,
      volume: preferences.volume,
      ...JSON.parse(fs.readFileSync(target, 'utf8')),
    })
  }
  function persist() {
    const target = file()
    fs.mkdirSync(path.dirname(target), { recursive: true })
    const temporary = target + '.' + randomUUID() + '.tmp'
    try {
      fs.writeFileSync(temporary, JSON.stringify(preferences), { mode: 0o600, flag: 'wx' })
      fs.renameSync(temporary, target)
    } finally {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary)
    }
  }
  const state = (caller?: BrowserWindow): AssistPaneMode => ({
    ...preferences,
    alertKinds: [...preferences.alertKinds],
    workspaceId: workspace.id,
    open: Boolean(win && !win.isDestroyed()),
    isAssistWindow: Boolean(caller && caller === win),
  })
  function broadcast() {
    if (win && !win.isDestroyed())
      sendCompatibleOccasion(win.webContents, 'assist:state-changed', state(win))
    options.changed?.(state())
  }
  function navigate(target: AssistUnlockTarget | undefined) {
    if (target && win && !win.isDestroyed()) win.webContents.send('assist:navigate', target)
  }
  function lineupNavigation(target: AssistUnlockTarget | undefined) {
    if (!target) return
    if (painterPrimed) {
      waitingTarget = undefined
      navigate(target)
    } else waitingTarget = target
  }
  function flushNavigation(caller: BrowserWindow | undefined) {
    if (!caller || caller !== win) return
    painterPrimed = true
    if (!waitingTarget) return
    const target = waitingTarget
    waitingTarget = undefined
    navigate(target)
  }
  function clearArrangement(restoreOwner: boolean) {
    const previous = arrangement
    arrangement = undefined
    if (!previous) return
    previous.removeListeners()
    if (
      !restoreOwner ||
      !previous.restore ||
      !win ||
      win.isDestroyed() ||
      !sameBounds(win.getBounds(), previous.assistBounds) ||
      !owner ||
      owner.isDestroyed() ||
      owner.isMaximized() ||
      owner.isFullScreen() ||
      !sameBounds(owner.getBounds(), previous.ownerBounds)
    )
      return
    owner.setBounds(previous.restore.bounds)
    if (previous.restore.maximized) owner.maximize()
  }
  function detach() {
    if (applyingBounds || !arrangement) return
    clearArrangement(false)
    preferences.docked = false
    broadcast()
  }
  function arrange(target: BrowserWindow) {
    const panel = win
    if (!panel || panel.isDestroyed() || target.isDestroyed()) return
    const previousRestore =
      owner === target &&
      arrangement &&
      !target.isMaximized() &&
      !target.isFullScreen() &&
      sameBounds(target.getBounds(), arrangement.ownerBounds) &&
      sameBounds(panel.getBounds(), arrangement.assistBounds)
        ? arrangement.restore
        : undefined
    // Restore a previously tiled app window when a second app window takes its place.
    clearArrangement(owner !== target)
    owner = target
    if (target.isMinimized()) target.restore()
    const area = options.workArea(target)
    const layout = planAssistDock(area, target.getMinimumSize(), target.isFullScreen())
    const restore = layout.owner
      ? (previousRestore ?? { bounds: target.getNormalBounds(), maximized: target.isMaximized() })
      : undefined
    applyingBounds = true
    try {
      if (layout.owner) {
        if (target.isMaximized()) target.unmaximize()
        target.setBounds(layout.owner)
      }
      panel.setBounds(layout.assist)
    } finally {
      applyingBounds = false
    }
    const ownerBounds = target.getBounds()
    const assistBounds = panel.getBounds()
    const reconcile = () => {
      if (
        target.isDestroyed() ||
        panel.isDestroyed() ||
        !sameBounds(target.getBounds(), ownerBounds) ||
        !sameBounds(panel.getBounds(), assistBounds)
      )
        detach()
    }
    // Native drag/resize can bypass the custom title-bar IPC (for example, Windows Snap).
    target.on('will-move', detach)
    target.on('will-resize', detach)
    target.on('move', reconcile)
    target.on('resize', reconcile)
    target.on('maximize', detach)
    target.on('enter-full-screen', detach)
    target.once('closed', detach)
    panel.on('will-move', detach)
    panel.on('will-resize', detach)
    panel.on('move', reconcile)
    panel.on('resize', reconcile)
    arrangement = {
      ownerBounds,
      assistBounds,
      restore,
      removeListeners() {
        target.removeListener('will-move', detach)
        target.removeListener('will-resize', detach)
        target.removeListener('move', reconcile)
        target.removeListener('resize', reconcile)
        target.removeListener('maximize', detach)
        target.removeListener('enter-full-screen', detach)
        target.removeListener('closed', detach)
        panel.removeListener('will-move', detach)
        panel.removeListener('will-resize', detach)
        panel.removeListener('move', reconcile)
        panel.removeListener('resize', reconcile)
      },
    }
    preferences.docked = true
    broadcast()
  }
  function destroy() {
    clearArrangement(true)
    owner = undefined
    releasePrimary?.()
    releasePrimary = undefined
    const previous = win
    win = undefined
    opening = undefined
    painterPrimed = false
    waitingTarget = undefined
    if (previous && !previous.isDestroyed()) previous.destroy()
    if (previous) {
      options.closed?.()
      broadcast()
    }
  }
  function syncWorkspace() {
    const next = options.getWorkspace()
    if (next.id === workspace.id && next.identity === workspace.identity) {
      if (!loaded) {
        skimPreferences()
        loaded = true
      }
      return
    }
    workspace = next
    loaded = false
    waitingTarget = undefined
    skimPreferences()
    loaded = true
    if (win && !win.isDestroyed()) {
      preferences.docked = Boolean(arrangement)
      win.setAlwaysOnTop(preferences.pinned)
    }
    broadcast()
  }
  function requireOwn(caller: BrowserWindow) {
    syncWorkspace()
    if (!win || win.isDestroyed() || caller !== win) throw new Error('此操作仅供辅助中心窗口使用')
  }
  return {
    state(caller?: BrowserWindow) {
      syncWorkspace()
      const current = state(caller)
      flushNavigation(caller)
      return current
    },
    get window() {
      return win
    },
    syncWorkspace,
    async open(target?: AssistUnlockTarget, caller?: BrowserWindow) {
      if (discarded) throw new Error('辅助中心服务已关闭')
      syncWorkspace()
      const primary = options.getPrimary()
      const parent = caller ?? primary
      if (!primary || !parent || primary.isDestroyed() || parent.isDestroyed())
        throw new Error('主工作台尚未就绪')
      if (opening) {
        lineupNavigation(target)
        arrange(parent)
        return opening
      }
      if (win && !win.isDestroyed()) {
        if (win.isMinimized()) win.restore()
        arrange(parent)
        win.show()
        win.focus()
        lineupNavigation(target)
        return
      }
      const next = options.create()
      win = next
      painterPrimed = false
      lineupNavigation(target)
      next.setAlwaysOnTop(preferences.pinned)
      next.on('close', (event) => {
        event.preventDefault()
        if (!next.webContents.isDestroyed())
          sendCompatibleOccasion(next.webContents, 'assist:request-close')
      })
      next.once('closed', () => {
        if (win !== next) return
        win = undefined
        opening = undefined
        painterPrimed = false
        waitingTarget = undefined
        clearArrangement(true)
        owner = undefined
        releasePrimary?.()
        releasePrimary = undefined
        options.closed?.()
        broadcast()
      })
      primary.once('closed', destroy)
      releasePrimary = () => primary.removeListener('closed', destroy)
      arrange(parent)
      const request: Promise<void> = options
        .load(next)
        .then(() => {
          if (discarded || win !== next || next.isDestroyed()) return
          next.show()
          next.focus()
          broadcast()
          options.opened?.()
        })
        .catch((error) => {
          if (win === next) destroy()
          throw error
        })
        .finally(() => {
          if (opening === request) opening = undefined
        })
      opening = request
      return request
    },
    update(caller: BrowserWindow, input: unknown) {
      requireOwn(caller)
      const patch = assistPreferencesPatchSchema.parse(input)
      const previous = preferences
      preferences = assistPreferencesSchema.parse({ ...preferences, ...patch })
      try {
        persist()
      } catch (error) {
        preferences = previous
        throw error
      }
      if (previous.pinned !== preferences.pinned) caller.setAlwaysOnTop(preferences.pinned)
      if (previous.docked !== preferences.docked) {
        if (preferences.docked) {
          const target = owner && !owner.isDestroyed() ? owner : options.getPrimary()
          if (target && !target.isDestroyed()) arrange(target)
        } else clearArrangement(false)
      }
      broadcast()
      return state(caller)
    },
    detachForDrag(caller: BrowserWindow) {
      if (caller === win || caller === owner) detach()
    },
    close(caller: BrowserWindow) {
      requireOwn(caller)
      destroy()
    },
    dispose() {
      discarded = true
      destroy()
    },
  }
}
export type AssistPaneKeeper = ReturnType<typeof buildAssistPaneKeeper>
