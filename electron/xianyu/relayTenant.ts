import { inspectXianyuChains } from './chainRows'
import { bundledProjectRoot } from '../bundledProjectRoot'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { WebContents } from 'electron'
import { decodeAnswerPayload, noticeOf, relayFault, withDeadline } from './relaySupport'
export type { XianyuRelayTransportFault } from './relaySupport'

/**
 * 闲鱼页面桥接的 Electron 侧传输层。
 *
 * 页面脚本通过 `window.ipc.postMessage` 返回结果。Electron 没有这个对象，
 * 所以先注入最小传输 shim：回包按 id 交给 executeJavaScript 返回的 Promise，
 * 事件类消息进入有界收件箱，再由宿主定时读取。
 *
 * 纪律与上游一致：只注入 goofish 页面；不碰 WebSocket；页面导航后重新注入，
 * 不把旧页面的消息当成新页面的事实。
 */

export interface XianyuRelayLogger {
  debug(message: string): void
  info(message: string): void
  warn(message: string): void
  error(message: string): void
}

const fallbackDefaultSummonDeadlineMs = 12_000
const inboxGapMs = 500
const inboxCap = 200

const ipcShim = `(function () {
  if (window.balongXianyuTransport) { return; }
  var api = { inbox: [], pending: {} };
  window.balongXianyuTransport = api;
  var ipc = window.ipc;
  if (!ipc || typeof ipc !== 'object') { ipc = {}; window.ipc = ipc; }
  ipc.postMessage = function (raw) {
    var msg;
    try { msg = JSON.parse(String(raw)); } catch (error) { return; }
    if (!msg || typeof msg !== 'object') { return; }
    if (msg.kind === 'reply' && typeof msg.id === 'number' && typeof api.pending[msg.id] === 'function') {
      var done = api.pending[msg.id];
      delete api.pending[msg.id];
      done(msg);
      return;
    }
    if (api.inbox.length < ${inboxCap}) { api.inbox.push(msg); }
  };
})();`

const modeExpression = `(function () {
  var api = window.balongXianyuTransport;
  var bridge = window.balongXianyuBridge;
  return {
    shim: !!(api && Array.isArray(api.inbox)),
    bridge: !!(bridge && typeof bridge.handle === 'function'),
    version: bridge && typeof bridge.v !== 'undefined' ? String(bridge.v) : ''
  };
})()`

const drainExpression = `(function () {
  var api = window.balongXianyuTransport;
  if (!api || !Array.isArray(api.inbox)) { return []; }
  return api.inbox.splice(0, 50);
})()`

interface SheetRelayNotice {
  kind?: unknown
  id?: unknown
  ok?: unknown
  data?: unknown
  threadStats?: { duplicateRows: number; resolvedRows: number; unsafeActive: boolean }
  threadRows?: ReturnType<typeof inspectXianyuChains>
  headerItemId?: string
  verifiedImageThread?: string
  err?: unknown
  name?: unknown
  reason?: unknown
  v?: unknown
}

// Read only the current chat header. Links in the message list can belong to older items.
export function skimChatHeaderItemIdent(): string {
  const ids = new Set<string>()
  const links = document.querySelectorAll<HTMLAnchorElement>(
    'main[class*="chat-main--"] > div > [class*="container--"] > [class^="left--"] > a[href]',
  )
  for (const link of Array.from(links)) {
    if (!link.querySelector('[class*="price--"]')) continue
    const url = new URL(link.href, location.href)
    const id = url.searchParams.get('id')
    if (url.origin === location.origin && url.pathname === '/item' && id && /^\d+$/.test(id))
      ids.add(id)
  }
  return ids.size === 1 ? [...ids][0]! : ''
}

class XianyuOccasionBus {
  #waiters: {
    name: string
    resolve(data: unknown): void
    reject(error: Error): void
    timer: NodeJS.Timeout
  }[] = []

  wait(name: string, deadlineMs: number): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const waiter = {
        name,
        resolve,
        reject,
        timer: setTimeout(() => {
          this.#waiters = this.#waiters.filter((item) => item !== waiter)
          reject(new Error(`闲鱼页面事件等待超时：${name}`))
        }, deadlineMs),
      }
      waiter.timer.unref?.()
      this.#waiters.push(waiter)
    })
  }

  dispatch(name: string, data: unknown): void {
    for (const waiter of [...this.#waiters]) {
      if (waiter.name !== name) continue
      clearTimeout(waiter.timer)
      this.#waiters = this.#waiters.filter((item) => item !== waiter)
      waiter.resolve(data)
    }
  }

  failAll(error: Error): void {
    for (const waiter of this.#waiters.splice(0)) {
      clearTimeout(waiter.timer)
      waiter.reject(error)
    }
  }
}

export class XianyuSheetRelay {
  readonly #webContents: WebContents
  readonly #logger: XianyuRelayLogger
  readonly #events = new XianyuOccasionBus()
  #threadStatus = ''
  #nextId = 1
  #injected = false
  #drainTimer: NodeJS.Timeout | undefined
  #draining = false
  #disposed = false
  #source: string | undefined
  #onLoad: () => void

  constructor(webContents: WebContents, logger: XianyuRelayLogger) {
    this.#webContents = webContents
    this.#logger = logger
    this.#onLoad = () => {
      // 导航后旧文档里的桥已经没了；下一次调用前重新注入，而不是沿用旧状态。
      this.#injected = false
      void this.ensureInjected().catch((error: unknown) => {
        this.#logger.debug(`闲鱼页面导航后注入未完成：${noticeOf(error)}`)
      })
    }
    webContents.on('did-finish-load', this.#onLoad)
    webContents.once('destroyed', () => this.dispose())
  }

  isAlive(): boolean {
    return !this.#disposed && !this.#webContents.isDestroyed()
  }

  getURL(): string {
    if (!this.isAlive()) return ''
    try {
      return this.#webContents.getURL()
    } catch {
      return ''
    }
  }

  focus(): void {
    if (!this.isAlive()) return
    this.#webContents.focus()
  }

  waitEvent(name: string, deadlineMs = 15_000): Promise<unknown> {
    return this.#events.wait(name, deadlineMs)
  }

  async ensureInjected(): Promise<void> {
    const webContents = this.#liveWebContents()
    this.#assertOrigin(webContents)
    if (this.#injected) {
      const probe = (await webContents.executeJavaScript(modeExpression, false)) as
        | { shim?: unknown; bridge?: unknown }
        | undefined
      if (probe?.shim === true && probe.bridge === true) {
        this.#startDrain()
        return
      }
    }
    await webContents.executeJavaScript(this.#bridgeSource(), false)
    const state = (await webContents.executeJavaScript(modeExpression, false)) as
      | { shim?: unknown; bridge?: unknown; version?: unknown }
      | undefined
    if (state?.shim !== true || state.bridge !== true) {
      throw relayFault('闲鱼页面桥接注入未生效；页面可能已改版或被安全策略拦截', 'bridge_transport')
    }
    this.#injected = true
    this.#startDrain()
    this.#logger.info(`闲鱼页面桥接已注入 v${String(state.version ?? '')}`)
  }

  async invoke(
    op: string,
    args: Record<string, unknown> = {},
    deadlineMs = fallbackDefaultSummonDeadlineMs,
    options?: { isCurrent?: () => boolean },
  ): Promise<unknown> {
    if (options?.isCurrent && !options.isCurrent())
      throw relayFault('发送授权已失效', 'bridge_rejected')
    const webContents = this.#liveWebContents()
    if (!this.#injected) await this.ensureInjected()
    if (options?.isCurrent && !options.isCurrent())
      throw relayFault('发送授权已失效', 'bridge_rejected')
    this.#assertOrigin(webContents)
    const id = this.#nextId++
    const request = JSON.stringify({ id, op, args })
    const inspect = args.buyerIdAttr === 'data-balong-thread'
    const picker3 = [
      args.conversationItem,
      args.conversationNick,
      args.conversationActive,
      args.paneNick,
    ]
    const key = args.expectedBuyer ?? args.target
    const expression = `(function () {
      return new Promise(function (resolve, reject) {
        var api = window.balongXianyuTransport;
        var bridge = window.balongXianyuBridge;
        if (!api || !bridge || typeof bridge.handle !== 'function') {
          reject(new Error('xianyu_bridge_missing'));
          return;
        }
        var rows = ${inspect ? `(${inspectXianyuChains.toString()})(...${JSON.stringify(picker3)})` : 'null'};
        if (rows && rows.blocked.includes(${JSON.stringify(key ?? '')})) {
          resolve({kind:'reply', id:${id}, ok:false, err:'同名会话缺少唯一标识'});
          return;
        }
        if (rows && rows.unsafeActive && ${JSON.stringify(op === 'readChat' || op === 'activeBuyer' || !!args.expectedBuyer)}) {
          resolve({kind:'reply', id:${id}, ok:${!args.expectedBuyer}, err:'聊天区尚未确认目标会话',
            data:{count:-2,activeCount:-2,nick:null,buyerNick:null,messages:[]}});
          return;
        }
        var timer = setTimeout(function () {
          if (api.pending[${id}]) {
            delete api.pending[${id}];
            reject(new Error('xianyu_bridge_timeout'));
          }
        }, ${deadlineMs});
        api.pending[${id}] = function (message) {
          clearTimeout(timer);
          ${op === 'readChat' ? `message.headerItemId = (${skimChatHeaderItemIdent.toString()})(); message.verifiedImageThread = rows && rows.verifiedImageThread;` : ''}
          if (rows) message.threadStats = {duplicateRows:rows.duplicateRows,resolvedRows:rows.resolvedRows,unsafeActive:rows.unsafeActive};
          ${op === 'pendingChats' ? 'message.threadRows = rows;' : ''}
          resolve(message);
        };
        try {
          bridge.handle(${JSON.stringify(request)});
        } catch (error) {
          if (api.pending[${id}]) {
            delete api.pending[${id}];
            clearTimeout(timer);
            reject(error);
          }
        }
      });
    })()`
    let reply: unknown
    try {
      reply = await withDeadline(
        webContents.executeJavaScript(expression, false),
        deadlineMs + 4_000,
        `闲鱼页面调用 ${op}`,
      )
    } catch (error) {
      // 页面导航或注入丢失：标记为未注入，下一次调用重新注入并重试一次。
      this.#injected = false
      if (/xianyu_bridge_missing|xianyu_bridge_timeout/.test(noticeOf(error))) {
        this.#logger.debug(`闲鱼页面调用 ${op} 未拿到响应：${noticeOf(error)}`)
      }
      throw relayFault(`闲鱼页面调用失败（${op}）：${noticeOf(error)}`, 'bridge_transport')
    }
    const message = reply as SheetRelayNotice | undefined
    if (!message || message.kind !== 'reply' || message.id !== id) {
      throw relayFault(`闲鱼页面回包异常（${op}）`, 'bridge_transport')
    }
    if (message.ok !== true) {
      throw relayFault(
        typeof message.err === 'string' && message.err ? message.err : `闲鱼页面拒绝调用（${op}）`,
        'bridge_rejected',
      )
    }
    if (message.threadStats) {
      const { duplicateRows, resolvedRows } = message.threadStats
      const status = `${resolvedRows}/${duplicateRows}`
      if (duplicateRows && status !== this.#threadStatus)
        this.#logger.info(`闲鱼列表同名会话已区分 ${status} 条`)
      this.#threadStatus = status
    }
    const data = decodeAnswerPayload(message.data)
    if (op === 'pendingChats' && data && typeof data === 'object' && message.threadRows) {
      const { previews, blocked, duplicateRows, resolvedRows } = message.threadRows
      const pending = Reflect.get(data, 'pending')
      return {
        ...data,
        previews,
        duplicateRows,
        resolvedRows,
        pending: Array.isArray(pending) ? pending.filter((uid) => !blocked.includes(uid)) : [],
      }
    }
    if (op === 'readChat' && data && typeof data === 'object') {
      // The upstream headinfo cache may still belong to the previously opened conversation.
      // Keep its title only if the visible header independently confirms the item ID.
      const id = message.headerItemId
      const verifiedPictureChain = message.verifiedImageThread
      if (id)
        return {
          ...data,
          productId: id,
          verifiedImageThread: verifiedPictureChain,
          product: Reflect.get(data, 'productId') === id ? Reflect.get(data, 'product') : '',
        }
      const messages: unknown = Reflect.get(data, 'messages')
      const card = Array.isArray(messages)
        ? [...messages].reverse().find((m) => m?.isProduct && m.side === 'left')
        : undefined
      return {
        ...data,
        verifiedImageThread: verifiedPictureChain,
        productId: card?.productId || '',
        product: card?.productTitle || '',
      }
    }
    return data
  }

  dispose(): void {
    if (this.#disposed) return
    this.#disposed = true
    if (this.#drainTimer) clearInterval(this.#drainTimer)
    this.#drainTimer = undefined
    try {
      this.#webContents.removeListener('did-finish-load', this.#onLoad)
    } catch {
      /* 页面已销毁时无需清理监听 */
    }
    this.#events.failAll(new Error('闲鱼页面已关闭'))
  }

  #liveWebContents(): WebContents {
    if (!this.isAlive()) throw relayFault('闲鱼店铺页面尚未打开', 'bridge_transport')
    return this.#webContents
  }

  #assertOrigin(webContents: WebContents): void {
    let url: URL
    try {
      url = new URL(webContents.getURL())
    } catch {
      throw relayFault('闲鱼页面地址不可识别', 'bridge_transport')
    }
    if (
      url.protocol !== 'https:' ||
      !(url.hostname === 'goofish.com' || url.hostname.endsWith('.goofish.com'))
    ) {
      throw relayFault(`拒绝向非闲鱼页面注入桥接：${url.origin}`, 'bridge_transport')
    }
  }

  #bridgeSource(): string {
    if (!this.#source) {
      const file = path.join(bundledProjectRoot, 'vendor', 'xianyu-bridge', 'bridge.js')
      try {
        this.#source = `${ipcShim}\n;${readFileSync(file, 'utf8')}`
      } catch {
        throw relayFault('闲鱼桥接脚本缺失，请重新安装或构建', 'bridge_transport')
      }
    }
    return this.#source
  }

  #startDrain(): void {
    if (this.#drainTimer || this.#disposed) return
    this.#drainTimer = setInterval(() => {
      void this.#drainInbox()
    }, inboxGapMs)
    this.#drainTimer.unref?.()
  }

  async #drainInbox(): Promise<void> {
    if (this.#draining || this.#disposed || this.#webContents.isDestroyed()) return
    this.#draining = true
    try {
      const messages = (await this.#webContents.executeJavaScript(
        drainExpression,
        false,
      )) as unknown
      if (!Array.isArray(messages)) return
      for (const raw of messages) {
        const message = raw as SheetRelayNotice
        const kind = typeof message?.kind === 'string' ? message.kind : ''
        if (kind === 'event') {
          const name = typeof message.name === 'string' ? message.name : ''
          if (name) this.#events.dispatch(name, message.data)
        } else if (kind === 'ready') {
          this.#logger.debug(`闲鱼页面桥接就绪 v${String(message.v ?? '')}`)
        } else if (kind === 'alarm') {
          this.#logger.warn(`闲鱼页面桥接告警：${String(message.reason ?? '')}`)
        }
      }
    } catch {
      // 导航或页面销毁期间读收件箱失败是预期情况；下一次注入会重启通道。
    } finally {
      this.#draining = false
    }
  }
}

export function buildXianyuSheetRelay(
  webContents: WebContents,
  logger: XianyuRelayLogger,
): XianyuSheetRelay {
  return new XianyuSheetRelay(webContents, logger)
}
