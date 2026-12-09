/**
 * 页面会话：与一个平台页面通信的最小抽象。
 *
 * 只依赖两样公开标准：
 * - Chrome DevTools Protocol（CDP）的 `Target.*` / `Runtime.evaluate` / `Page.*`；
 * - 平台客户端的 `--remote-debugging-port`（Chromium/CEF/Electron 官方支持）。
 *
 * 这里不注入 DLL、不读进程内存、不 hook syscall。外部客户端（千牛、京麦）由
 * 启动参数打开 CDP；Electron 宿主内的 WebContentsView 也可以把 `webContents.debugger`
 * 适配成同一个接口，见 `ElectronDebuggerSession`。
 */
export interface PageTarget {
  id: string
  type: string
  title: string
  url: string
  webSocketDebuggerUrl?: string
}

export interface PageSession {
  /** 供日志使用的简短标识，不含凭据。 */
  readonly label: string
  evaluate(expression: string, options?: { awaitPromise?: boolean }): Promise<unknown>
  send(method: string, params?: Record<string, unknown>): Promise<unknown>
  close(): void
}

function recordOf(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function targetFrom(value: unknown): PageTarget | null {
  const record = recordOf(value)
  if (!record) return null
  const id = textOf(record.id)
  if (!id) return null
  const target: PageTarget = {
    id,
    type: textOf(record.type),
    title: textOf(record.title),
    url: textOf(record.url),
  }
  const socket = textOf(record.webSocketDebuggerUrl)
  if (socket) target.webSocketDebuggerUrl = socket
  return target
}

/** 读取本机 CDP 目标列表；只允许回环地址。 */
export async function fetchTargets(port: number, host = '127.0.0.1'): Promise<PageTarget[]> {
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(host)) {
    throw new Error('cdp_host_not_loopback')
  }
  const response = await fetch(`http://${host}:${port}/json/list`)
  if (!response.ok) throw new Error(`cdp_targets_http_${response.status}`)
  const payload: unknown = await response.json()
  if (!Array.isArray(payload)) throw new Error('cdp_targets_invalid')
  const targets: PageTarget[] = []
  for (const item of payload) {
    const target = targetFrom(item)
    if (target?.webSocketDebuggerUrl && target.type === 'page') targets.push(target)
  }
  return targets
}

/** 按 URL/标题模式挑页面；模式不区分大小写，空模式表表示不匹配任何页面。 */
export function selectTarget(
  targets: readonly PageTarget[],
  patterns: readonly string[],
): PageTarget | undefined {
  const needles = patterns.map((pattern) => pattern.toLowerCase()).filter(Boolean)
  if (!needles.length) return undefined
  const match = (target: PageTarget) => {
    const haystack = `${target.url} ${target.title}`.toLowerCase()
    return needles.some((needle) => haystack.includes(needle))
  }
  return targets.find(match)
}

interface PendingCall {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

/** CDP over WebSocket 客户端；Node ≥22 自带 WebSocket，无需第三方库。 */
export class CdpWebSocketSession implements PageSession {
  readonly label: string
  readonly #socket: WebSocket
  readonly #pending = new Map<number, PendingCall>()
  #sequence = 0
  #closed = false

  private constructor(socket: WebSocket, label: string) {
    this.#socket = socket
    this.label = label
    socket.addEventListener('message', (event) => this.#onMessage(event.data))
    socket.addEventListener('close', () => this.#failAll(new Error('cdp_socket_closed')))
    socket.addEventListener('error', () => this.#failAll(new Error('cdp_socket_error')))
  }

  static async open(options: {
    port: number
    patterns: readonly string[]
    host?: string
    timeoutMs?: number
  }): Promise<CdpWebSocketSession> {
    const timeoutMs = options.timeoutMs ?? 8000
    const targets = await fetchTargets(options.port, options.host)
    const target = selectTarget(targets, options.patterns)
    if (!target?.webSocketDebuggerUrl) throw new Error('cdp_target_not_found')
    const socket = new WebSocket(target.webSocketDebuggerUrl)
    await waitOpen(socket, timeoutMs)
    const session = new CdpWebSocketSession(socket, `${target.type}:${shorten(target.url)}`)
    await session.send('Runtime.enable')
    return session
  }

  async send(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    if (this.#closed) throw new Error('cdp_session_closed')
    const id = ++this.#sequence
    const reply = new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id)
        reject(new Error(`cdp_timeout:${method}`))
      }, 20_000)
      this.#pending.set(id, { resolve, reject, timer })
    })
    this.#socket.send(JSON.stringify({ id, method, params }))
    return reply
  }

  async evaluate(expression: string, options: { awaitPromise?: boolean } = {}): Promise<unknown> {
    const raw = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: options.awaitPromise ?? false,
      userGesture: false,
    })
    return readEvaluate(raw)
  }

  close(): void {
    this.#closed = true
    this.#failAll(new Error('cdp_session_closed'))
    try {
      this.#socket.close()
    } catch {
      // 关闭已断开的 socket 是幂等操作，无需上报。
    }
  }

  #onMessage(data: unknown): void {
    if (typeof data !== 'string') return
    let payload: unknown
    try {
      payload = JSON.parse(data)
    } catch {
      return
    }
    const record = recordOf(payload)
    if (!record) return
    const id = typeof record.id === 'number' ? record.id : 0
    if (!id) return
    const pending = this.#pending.get(id)
    if (!pending) return
    this.#pending.delete(id)
    clearTimeout(pending.timer)
    const error = recordOf(record.error)
    if (error) {
      pending.reject(new Error(`cdp_error:${textOf(error.message) || 'unknown'}`))
      return
    }
    pending.resolve(record.result)
  }

  #failAll(error: Error): void {
    for (const [id, pending] of this.#pending) {
      clearTimeout(pending.timer)
      pending.reject(error)
      this.#pending.delete(id)
    }
  }
}

/** 把 Electron 的 `webContents.debugger` 适配成 PageSession（webview 平台用）。 */
export interface ElectronDebuggerLike {
  attach(version: string): void
  detach(): void
  isAttached(): boolean
  sendCommand(method: string, params?: Record<string, unknown>): Promise<unknown>
}

export class ElectronDebuggerSession implements PageSession {
  readonly label: string
  private readonly debuggerApi: ElectronDebuggerLike
  #closed = false

  constructor(debuggerApi: ElectronDebuggerLike, label: string) {
    this.debuggerApi = debuggerApi
    this.label = label
    if (!debuggerApi.isAttached()) debuggerApi.attach('1.3')
  }

  async send(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    if (this.#closed) throw new Error('cdp_session_closed')
    return this.debuggerApi.sendCommand(method, params)
  }

  async evaluate(expression: string, options: { awaitPromise?: boolean } = {}): Promise<unknown> {
    const raw = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: options.awaitPromise ?? false,
    })
    return readEvaluate(raw)
  }

  close(): void {
    this.#closed = true
    if (this.debuggerApi.isAttached()) {
      try {
        this.debuggerApi.detach()
      } catch {
        // 页面已销毁时 detach 会抛，按幂等处理。
      }
    }
  }
}

function readEvaluate(raw: unknown): unknown {
  const record = recordOf(raw)
  if (!record) throw new Error('cdp_evaluate_invalid')
  const exception = recordOf(record.exceptionDetails)
  if (exception) {
    const description =
      textOf(recordOf(exception.exception)?.description) || textOf(exception.text) || 'exception'
    throw new Error(`cdp_evaluate_exception:${description.slice(0, 200)}`)
  }
  const result = recordOf(record.result)
  if (!result) throw new Error('cdp_evaluate_invalid')
  if ('value' in result) return result.value
  if (result.type === 'undefined') return undefined
  const unserializable = result.unserializableValue
  if (typeof unserializable === 'string') return unserializable
  return null
}

function waitOpen(socket: WebSocket, timeoutMs: number): Promise<void> {
  if (socket.readyState === WebSocket.OPEN) return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('cdp_connect_timeout')), timeoutMs)
    const done = () => {
      clearTimeout(timer)
      resolve()
    }
    socket.addEventListener('open', done, { once: true })
    socket.addEventListener(
      'error',
      () => {
        clearTimeout(timer)
        reject(new Error('cdp_connect_failed'))
      },
      { once: true },
    )
  })
}

function shorten(url: string): string {
  return url.length > 80 ? `${url.slice(0, 77)}...` : url
}
