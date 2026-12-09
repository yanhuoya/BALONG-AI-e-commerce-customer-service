import type { PageProfile } from './hook-source'
import type { AccessMode } from './protocol'

/**
 * 平台画像：把"怎么找到页面、怎么开 CDP、用哪些选择器"从协议里剥离出来。
 *
 * 三个平台族：
 * - client-inject：千牛 / 京麦，官方客户端本身是 Chromium 系，用官方支持的
 *   `--remote-debugging-port` 打开 CDP，再用 DOM 读会话、用 DOM 事件发送；
 * - webview：拼多多 / 闲鱼 / 抖店，页面由 Electron WebContentsView 承载，
 *   用 `webContents.debugger`（就是 CDP）注入同一个 hook；
 * - 自建：任何实现 BCP/1 的第三方连接器都可以接进来，不要求是 Node。
 *
 * 选择器只是默认值：平台改版时改 JSON profile，不需要重新发版代码。
 */
export interface PlatformProfile {
  id: string
  name: string
  accessMode: AccessMode
  /** webview 平台的后台入口；client-inject 平台为空。 */
  entryUrl?: string
  /** 需要以该参数启动外部客户端才会打开 CDP；端口由调用方填。 */
  cdpLaunchArgs: string[]
  /** 用于在安装目录里找可执行文件（按顺序探测）。 */
  executableNames: string[]
  /** CDP 目标 URL/标题匹配；不区分大小写。 */
  targetPatterns: string[]
  page: PageProfile
}

const qianniuSelectors: PageProfile['selectors'] = {
  conversationItem: '[data-lt-conversation], [class*="conversation-item"], [class*="conv-item"]',
  conversationTitle: '[data-lt-title], [class*="title"], [class*="nick"]',
  conversationUnread: '[data-lt-unread], [class*="unread"], [class*="badge"]',
  messageList: '[data-lt-message-list], [class*="message-list"], [class*="msg-list"]',
  messageItem: '[data-lt-message], [class*="message-item"], [class*="msg-item"]',
  messageText: '[data-lt-text], [class*="content"], [class*="text"]',
  messageSelf: '[data-from="seller"], [class*="self"], [class*="right"]',
  messageOther: '[data-from="buyer"], [class*="other"], [class*="left"]',
  messageTime: '[data-lt-time], [class*="time"]',
  messageId: '[data-msg-id], [data-lt-msgid]',
  input: '[data-lt-input], textarea, [contenteditable="true"]',
  sendButton: '[data-lt-send], [class*="send-btn"], [class*="sendBtn"]',
  imageInput: '[data-lt-image-input], input[type="file"]',
  headerTitle: '[data-lt-header], [class*="chat-title"], [class*="header"]',
}

const jingmaiSelectors: PageProfile['selectors'] = {
  ...qianniuSelectors,
  conversationItem: '[data-lt-conversation], [class*="session-item"], [class*="conversation"]',
  messageList: '[data-lt-message-list], [class*="chat-content"], [class*="msg-list"]',
  messageItem: '[data-lt-message], [class*="msg-item"], [class*="message"]',
}

const webSelectors: PageProfile['selectors'] = {
  ...qianniuSelectors,
  conversationItem: '[data-lt-conversation], [class*="conversation"], [class*="session"]',
  messageItem: '[data-lt-message], [class*="message-item"], [class*="msg-item"]',
}

export const PLATFORM_PROFILES: Record<string, PlatformProfile> = {
  qianniu: {
    id: 'qianniu',
    name: '千牛（淘宝/天猫卖家工作台）',
    accessMode: 'client-inject',
    cdpLaunchArgs: ['--remote-debugging-port=0'],
    executableNames: ['AliWorkbench.exe'],
    targetPatterns: ['qianniu', 'alibaba', 'alicdn', 'taobao'],
    page: { id: 'qianniu', name: '千牛接待页', selectors: qianniuSelectors },
  },
  jingmai: {
    id: 'jingmai',
    name: '京麦（京东商家工作台）',
    accessMode: 'client-inject',
    cdpLaunchArgs: ['--remote-debugging-port=0'],
    executableNames: ['JMWorkbench.exe', 'JMAccountCenter.exe'],
    targetPatterns: ['jingmai', 'jd.com', 'jd desktop', '咚咚'],
    page: { id: 'jingmai', name: '京麦咚咚接待页', selectors: jingmaiSelectors },
  },
  'pdd-web': {
    id: 'pdd-web',
    name: '拼多多商家后台',
    accessMode: 'webview',
    entryUrl: 'https://mms.pinduoduo.com/',
    cdpLaunchArgs: [],
    executableNames: [],
    targetPatterns: ['pinduoduo', 'mms.pinduoduo'],
    page: { id: 'pdd-web', name: '拼多多接待页', selectors: webSelectors },
  },
  xianyu: {
    id: 'xianyu',
    name: '闲鱼网页版',
    accessMode: 'webview',
    entryUrl: 'https://www.goofish.com/im',
    cdpLaunchArgs: [],
    executableNames: [],
    targetPatterns: ['goofish', 'xianyu'],
    page: { id: 'xianyu', name: '闲鱼接待页', selectors: webSelectors },
  },
  doudian: {
    id: 'doudian',
    name: '抖店（精选联盟/抖音电商）',
    accessMode: 'client-inject',
    cdpLaunchArgs: ['--remote-debugging-port=0'],
    executableNames: ['抖店.exe', 'DouShop.exe'],
    targetPatterns: ['jinritemai', 'doudian', 'douyin'],
    page: { id: 'doudian', name: '抖店接待页', selectors: webSelectors },
  },
}

export function platformProfile(id: string): PlatformProfile | undefined {
  return PLATFORM_PROFILES[id]
}

export function withCdpPort(profile: PlatformProfile, port: number): string[] {
  return profile.cdpLaunchArgs.map((arg) =>
    arg.replace('--remote-debugging-port=0', `--remote-debugging-port=${port}`),
  )
}
