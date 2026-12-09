import { bundledProjectRoot } from './bundledProjectRoot'
import { app, BrowserWindow, shell } from 'electron'
import path from 'node:path'
import { isExternalLink } from './policy'
import { isPainterBlobLink } from './painterBirthplace'
import { productName } from '../src/shared/label'

export const painterRoute = path.join(__dirname, '..', 'dist', 'index.html')

/**
 * `electron:dev` only rebuilds the main process and then runs Vite, so dist/ can
 * be absent or stale there. The source icon therefore comes from public/, while a
 * packaged app reads the copy that Vite places inside app.asar. Keeping the two
 * roots explicit prevents the window from silently falling back to the Electron
 * icon when dist/balong.ico is missing.
 */
export function resolveAppGlyphRoute(options: {
  packaged: boolean
  resourcesPath: string
  sourceRoot: string
}): string {
  return options.packaged
    ? path.join(options.resourcesPath, 'app.asar', 'dist', 'balong.ico')
    : path.join(options.sourceRoot, 'src', 'UI', 'public', 'balong.ico')
}

export const appGlyphRoute = resolveAppGlyphRoute({
  packaged: app?.isPackaged === true,
  resourcesPath: process.resourcesPath,
  sourceRoot: bundledProjectRoot,
})
const appWebContents = new Set<number>()
export const isAppWebContents = (id: number): boolean => appWebContents.has(id)

/**
 * 使用系统标题栏的子窗口（知识库、AI辅助中心、实时日志）。这些窗口由系统负责拖动和缩放，
 * 渲染端自绘拖动（win:begin-move → 连续 setPosition）对它们一律拒绝：Windows 缩放比例非 100% 时，
 * 对窗口反复 setPosition 会让窗口逐渐变宽，表现为「在空白处拖一下窗口往旁边扩展」。
 */
const nativeFramePanes = new WeakSet<BrowserWindow>()
export const hasNativeFrame = (win: BrowserWindow): boolean => nativeFramePanes.has(win)
const configurationPanes = new WeakSet<BrowserWindow>()
export const isConfigurationPane = (win: BrowserWindow): boolean => configurationPanes.has(win)

export function getDevLink(): string | undefined {
  const raw = process.env.VITE_DEV_SERVER_URL
  if (!raw) return undefined
  const url = new URL(raw)
  if (url.origin !== 'http://127.0.0.1:5173' || url.pathname !== '/' || url.search || url.hash)
    throw new Error('开发服务器必须使用 http://127.0.0.1:5173')
  return url.href
}

export function isTrustedPainter(url: string, devLink = getDevLink()): boolean {
  try {
    const current = new URL(url)
    if (devLink) return current.origin === new URL(devLink).origin
    return isPainterBlobLink(current.href, painterRoute)
  } catch {
    return false
  }
}

/** 生产启动与冒烟复用同一窗口及导航策略。 */
export function buildPane(
  options: {
    smoke?: boolean
    auxiliary?: boolean
    startMaximized?: boolean
    compact?: boolean
    native?: boolean
    startupAgreement?: boolean
    knowledge?: boolean
    configuration?: boolean
    parent?: BrowserWindow
    /** Source-only advanced log window; app.isPackaged remains the main-process authority. */
    developerDebug?: boolean
  } = {},
): BrowserWindow {
  const auxiliary = options.auxiliary === true
  const compact = options.compact === true
  const agreement = options.startupAgreement === true
  const configuration = options.configuration === true
  const native = Boolean(options.native || options.knowledge || agreement || configuration)
  const win = new BrowserWindow({
    width: agreement ? 740 : compact ? 340 : auxiliary ? 300 : 1440,
    height: agreement ? 620 : compact ? 300 : auxiliary ? 900 : 920,
    minWidth:
      options.knowledge || agreement
        ? 540
        : compact
          ? 340
          : auxiliary
            ? 300
            : configuration
              ? 900
              : 1160,
    maxWidth: auxiliary ? 300 : undefined,
    minHeight:
      options.knowledge || agreement
        ? 420
        : compact
          ? 300
          : auxiliary
            ? 420
            : configuration
              ? 600
              : 720,
    maximizable: !auxiliary && !compact && !agreement,
    resizable: !compact,
    parent: options.parent,
    skipTaskbar: compact,
    frame: native,
    autoHideMenuBar: native || auxiliary,
    show: false,
    backgroundColor: options.knowledge ? '#ffffff' : '#f4f6fb',
    title: agreement ? '使用前请阅读 · ' + productName : productName,
    icon: appGlyphRoute,
    webPreferences: {
      additionalArguments: [
        ...(app.isPackaged ? ['--balong-packaged'] : []),
        ...(configuration ? ['--balong-configuration-window'] : []),
      ],
      preload: path.join(
        __dirname,
        options.developerDebug && !app.isPackaged ? 'developer-preload.cjs' : 'preload.cjs',
      ),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      backgroundThrottling: false,
      ...(auxiliary ? { autoplayPolicy: 'no-user-gesture-required' as const } : {}),
      offscreen: options.smoke ?? false,
    },
  })
  const id = win.webContents.id
  appWebContents.add(id)
  if (native) nativeFramePanes.add(win)
  if (configuration) configurationPanes.add(win)
  if (native || auxiliary) win.removeMenu()
  win.webContents.once('destroyed', () => appWebContents.delete(id))
  if (!options.smoke && !auxiliary && !compact)
    win.once('ready-to-show', () => {
      if (options.startMaximized) win.maximize()
      win.show()
    })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!agreement && isExternalLink(url)) void shell.openExternal(url).catch(console.error)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (agreement || !isTrustedPainter(url)) event.preventDefault()
  })
  win.webContents.session.setPermissionRequestHandler((_contents, _permission, afterCall) =>
    afterCall(false),
  )
  return win
}

export async function haulPainter(win: BrowserWindow, route?: string): Promise<void> {
  const devLink = getDevLink()
  if (devLink) {
    const url = new URL(devLink)
    if (route) url.hash = route
    await win.loadURL(url.href)
  } else await win.loadFile(painterRoute, route ? { hash: route } : undefined)
}
