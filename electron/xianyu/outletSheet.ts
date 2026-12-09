import type { BrowserWindow, WebContents } from 'electron'
import { z } from 'zod'
import type { XianyuRelay } from './connector'

class XianyuVerificationRequired extends Error {}

const blockedSheets = new WeakMap<WebContents, Map<string, BrowserWindow>>()

export function xianyuItemLink(productId: string) {
  if (!/^\d+$/.test(productId)) throw Error('闲鱼商品编号无效')
  const url = new URL('https://www.goofish.com/item')
  url.searchParams.set('id', productId)
  return url
}

export function xianyuRecordLink(vendorIdent: string) {
  if (!/^\d+$/.test(vendorIdent)) throw Error('闲鱼卖家编号无效')
  const url = new URL('https://www.goofish.com/personal')
  url.searchParams.set('userId', vendorIdent)
  return url
}

async function buildOutletSheet(source: WebContents, url: URL, show: boolean) {
  const { BrowserWindow } = await import('electron')
  const { appGlyphRoute } = await import('../panes')
  if (source.isDestroyed() || url.origin !== 'https://www.goofish.com')
    throw Error('请先打开并登录当前闲鱼店铺')
  const win = new BrowserWindow({
    show,
    icon: appGlyphRoute,
    width: 1200,
    height: 900,
    webPreferences: {
      session: source.session,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  })
  const close = () => {
    if (!win.isDestroyed()) win.destroy()
  }
  source.once('destroyed', close)
  win.once('closed', () => source.removeListener('destroyed', close))
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  return win
}

export async function unlockXianyuVerificationSheet(source: WebContents, url: URL) {
  const existing = blockedSheets.get(source)?.get(url.href)
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore()
    existing.show()
    existing.focus()
    return
  }
  const win = await buildOutletSheet(source, url, true)
  if (!rememberBlockedSheet(source, url, win)) {
    const current = blockedSheets.get(source)?.get(url.href)
    current?.show()
    current?.focus()
    return
  }
  try {
    await win.loadURL(url.href)
  } catch (error) {
    if (!win.isDestroyed()) win.destroy()
    throw error
  }
}

function rememberBlockedSheet(source: WebContents, url: URL, window: BrowserWindow) {
  const pages = blockedSheets.get(source) ?? new Map<string, BrowserWindow>()
  // Keep one hidden page but leave any verification the user has opened in place.
  for (const page of pages.values()) if (!page.isDestroyed() && !page.isVisible()) page.destroy()
  const existing = pages.get(url.href)
  if (existing && !existing.isDestroyed()) {
    window.destroy()
    return false
  }
  pages.set(url.href, window)
  blockedSheets.set(source, pages)
  window.once('closed', () => {
    if (pages.get(url.href) === window) pages.delete(url.href)
  })
  return true
}

export async function auditOutletSession(
  bridge: XianyuRelay,
  vendorIdent: string,
  beacon: AbortSignal,
) {
  beacon.throwIfAborted()
  const state = z.object({ loggedIn: z.boolean(), needles: z.array(z.string()) }).parse(
    await bridge.invoke('sessionState', {
      cookie: 'unb',
      needles: ['请完成安全验证', '请滑动验证'],
    }),
  )
  if (state.needles.length)
    throw new XianyuVerificationRequired('闲鱼要求人工验证，请完成后继续导入')
  if (!state.loggedIn) throw Error('请先登录当前闲鱼店铺')
  const identity = z
    .object({ found: z.boolean(), value: z.string() })
    .parse(await bridge.invoke('cookieValue', { name: 'unb' }))
  if (!identity.found || identity.value !== vendorIdent)
    throw Error('闲鱼店铺身份已变化，请重新读取')
}

/** Open a read-only platform page in the shop session without navigating the chat window. */
export async function withOutletSheet<T>(
  source: WebContents,
  buildRelay: (wc: WebContents) => XianyuRelay,
  url: URL,
  read: (page: WebContents, bridge: XianyuRelay) => Promise<T>,
  beacon: AbortSignal,
) {
  beacon.throwIfAborted()
  const win = await buildOutletSheet(source, url, false)
  const close = () => {
    if (!win.isDestroyed()) win.destroy()
  }
  const page = win.webContents
  let bridge: XianyuRelay | undefined
  let retained = false
  try {
    beacon.throwIfAborted()
    beacon.addEventListener('abort', close, { once: true })
    bridge = buildRelay(page)
    await win.loadURL(url.href)
    return await read(page, bridge)
  } catch (error) {
    if (error instanceof XianyuVerificationRequired && !beacon.aborted && !win.isDestroyed()) {
      retained = rememberBlockedSheet(source, url, win)
    }
    throw error
  } finally {
    beacon.removeEventListener('abort', close)
    bridge?.dispose?.()
    if (!retained) close()
  }
}
