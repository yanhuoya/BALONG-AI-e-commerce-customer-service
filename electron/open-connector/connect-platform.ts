import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import {
  CdpWebSocketSession,
  ElectronDebuggerSession,
  fetchTargets,
  type ElectronDebuggerLike,
  type PageTarget,
} from './page-session'
import { OpenConnectorHost } from './connector-host'
import type { OpenPageConnector } from './page-connector'
import { withCdpPort, type PlatformProfile } from './platforms'

/**
 * 用开源通道接一个"客户端型"平台（千牛、京麦、抖店）。
 *
 * 与原来的私有加载项逐项对应：
 * | 原来 | 现在 |
 * | --- | --- |
 * | qn.exe 注入器 + qnpy-service 边车（31201/31200） | `--remote-debugging-port` + CDP |
 * | Inject.exe + JmMsg.dll 注入 + 19995 私有 TCP | `--remote-debugging-port` + CDP |
 * | 私有帧协议（CRLFCRLF / 私有路由表） | BCP/1（HTTP + JSON + SSE） |
 *
 * 全流程只用公开标准：子进程启动参数、DevTools Protocol、DOM。
 */
export interface ClientConnectorOptions {
  profile: PlatformProfile
  /** 显式可执行文件；缺省时按 platform.executableNames + installRoots 探测。 */
  executable?: string
  installRoots?: string[]
  /** CDP 端口；默认 9333，只绑回环。 */
  cdpPort?: number
  /** BCP 服务端口；默认随机，绑 127.0.0.1。 */
  servicePort?: number
  token?: string
  version?: string
  /** 客户端已经带 CDP 端口在跑时，只连接、不重启。 */
  attachOnly?: boolean
  timeoutMs?: number
}

export interface ClientConnector {
  host: OpenConnectorHost
  adapter: OpenPageConnector
  url: string
  token: string
  port: number
  cdpPort: number
  target: PageTarget
  close(): Promise<void>
}

const DEFAULT_CDP_PORT = 9333
const DEFAULT_TIMEOUT_MS = 60_000

/** 在常见安装根目录里按文件名探测客户端可执行文件。 */
export function findExecutable(
  names: readonly string[],
  roots: readonly string[],
): string | undefined {
  for (const root of roots) {
    for (const name of names) {
      const candidate = path.join(root, name)
      if (existsSync(candidate)) return candidate
    }
  }
  return undefined
}

export interface WebviewConnectorOptions {
  profile: PlatformProfile
  /** Electron `webContents.debugger`（或其等价实现）。 */
  webContents: ElectronDebuggerLike
  label?: string
  servicePort?: number
  token?: string
  version?: string
}

export interface WebviewConnector {
  host: OpenConnectorHost
  adapter: OpenPageConnector
  url: string
  token: string
  port: number
  close(): Promise<void>
}

/**
 * webview 平台接入：拼多多、闲鱼、抖店这类由 Electron `WebContentsView` 承载的页面。
 *
 * 仍然只用公开标准：Electron 的 `webContents.debugger` 就是 CDP 客户端，
 * 注入方式与外部客户端完全一致（`Page.addScriptToEvaluateOnNewDocument`）。
 */
export async function connectWebviewPlatform(
  options: WebviewConnectorOptions,
): Promise<WebviewConnector> {
  const session = new ElectronDebuggerSession(
    options.webContents,
    options.label ?? `webview:${options.profile.id}`,
  )
  const host = new OpenConnectorHost({
    profile: options.profile,
    session,
    token: options.token,
    port: options.servicePort,
    version: options.version,
  })
  try {
    await host.injectHook()
    const started = await host.start()
    const closeHost = host.close.bind(host)
    return {
      host,
      adapter: host.connector,
      url: started.url,
      token: started.token,
      port: started.port,
      close: closeHost,
    }
  } catch (error) {
    await host.close()
    throw error
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitForTarget(
  port: number,
  patterns: readonly string[],
  timeoutMs: number,
): Promise<PageTarget> {
  const deadline = Date.now() + timeoutMs
  let lastError = 'cdp_target_not_found'
  while (Date.now() < deadline) {
    try {
      const targets = await fetchTargets(port)
      const match =
        targets.find((target) => {
          const haystack = `${target.url} ${target.title}`.toLowerCase()
          return patterns.some((pattern) => haystack.includes(pattern.toLowerCase()))
        }) ?? (targets.length === 1 ? targets[0] : undefined)
      if (match?.webSocketDebuggerUrl) return match
      lastError = `cdp_target_not_found:${targets.length}`
    } catch (error) {
      lastError = error instanceof Error ? error.message : 'cdp_targets_unavailable'
    }
    await delay(500)
  }
  throw new Error(lastError)
}

export async function connectClientPlatform(
  options: ClientConnectorOptions,
): Promise<ClientConnector> {
  const cdpPort = options.cdpPort ?? DEFAULT_CDP_PORT
  if (!Number.isInteger(cdpPort) || cdpPort < 1024 || cdpPort > 65535) {
    throw new Error('cdp_port_invalid')
  }
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  let child: ChildProcess | undefined

  if (!options.attachOnly) {
    const executable =
      options.executable ??
      findExecutable(options.profile.executableNames, options.installRoots ?? [])
    if (!executable) throw new Error('client_executable_not_found')
    // 只加官方调试参数；不改客户端安装目录、不注入 DLL、不改注册表。
    child = spawn(executable, withCdpPort(options.profile, cdpPort), {
      detached: false,
      stdio: 'ignore',
      windowsHide: false,
    })
  }

  const target = await waitForTarget(cdpPort, options.profile.targetPatterns, timeoutMs)
  const session = await CdpWebSocketSession.open({
    port: cdpPort,
    patterns: options.profile.targetPatterns,
  })
  const host = new OpenConnectorHost({
    profile: options.profile,
    session,
    token: options.token,
    port: options.servicePort,
    version: options.version,
  })
  try {
    await host.injectHook()
    const started = await host.start()
    const closeHost = host.close.bind(host)
    return {
      host,
      adapter: host.connector,
      url: started.url,
      token: started.token,
      port: started.port,
      cdpPort,
      target,
      close: async () => {
        await closeHost()
        if (child && child.exitCode === null) child.kill()
      },
    }
  } catch (error) {
    await host.close()
    if (child && child.exitCode === null) child.kill()
    throw error
  }
}
