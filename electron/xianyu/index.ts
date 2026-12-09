import type { WebContents } from 'electron'
import { buildXianyuSheetRelay, type XianyuRelayLogger } from './relayTenant'
import { buildXianyuConnector, type XianyuConnector, type XianyuShop } from './connector'

export { XIANYU_PLATFORM_ID, XIANYU_PLATFORM_NAME, xianyuPicker } from './connector'
export type {
  XianyuConnector,
  XianyuFailure,
  XianyuOnsiteNotice,
  XianyuNoticeOccasion,
  XianyuOutcome,
} from './connector'
export type { XianyuRelayLogger } from './relayTenant'

/** 厂商 logger 与本地 logger 只有四个方法名相同；缺方法时静默，不因日志失败阻断业务。 */
export function relayLogger(source: unknown, prefix: string): XianyuRelayLogger {
  const call = (name: 'debug' | 'info' | 'warn' | 'error', message: string) => {
    if (!source || typeof source !== 'object') return
    const fn = Reflect.get(source, name)
    if (typeof fn !== 'function') return
    try {
      fn.call(source, `[${prefix}] ${message}`)
    } catch {
      /* 日志永远不能影响平台调用 */
    }
  }
  return {
    debug: (message) => call('debug', message),
    info: (message) => call('info', message),
    warn: (message) => call('warn', message),
    error: (message) => call('error', message),
  }
}

/**
 * 创建闲鱼适配器：页面由厂商 ShopWindowManager 建好（EntryUrl 在 desk-v1 中已是
 * goofish.com/im），这里只按当前 WebContents 建桥。页面被替换或重新打开时，
 * 适配器会丢弃旧桥并重新注入，不把旧页面的消息当成新页面的事实。
 */
export function buildXianyuPlatformConnector(options: {
  store: XianyuShop
  getWebContents: () => WebContents | null
  logger?: unknown
  onAuthenticated?: () => void
}): XianyuConnector {
  const logger = relayLogger(options.logger, 'xianyu')
  return buildXianyuConnector({
    store: options.store,
    getWebContents: options.getWebContents,
    createBridge: (webContents) => {
      // Host layout hides the IM view while other pages are open. Keep its timers and
      // rendering callbacks running without showing or focusing it.
      if (webContents === options.getWebContents()) webContents.setBackgroundThrottling(false)
      return buildXianyuSheetRelay(webContents, logger)
    },
    logger,
    onAuthenticated: options.onAuthenticated,
  })
}
