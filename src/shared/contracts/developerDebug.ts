import { z } from 'zod'

/**
 * 源码运行专属的调试桥。打包版既不注册这些通道，也不向 preload 暴露
 * `DesktopApi.developerDebug`；这里只定义窄请求，不提供 eval/exec 网关。
 */
export const legacyDeveloperDebugDuct = {
  capability: 'developer-debug:capability',
  gm: 'developer-debug:gm',
  ptyConnect: 'developer-debug:pty-connect',
  ptyWrite: 'developer-debug:pty-write',
  ptyResize: 'developer-debug:pty-resize',
  ptyDisconnect: 'developer-debug:pty-disconnect',
  ptyData: 'developer-debug:pty-data',
  ptyExit: 'developer-debug:pty-exit',
} as const

export const developerDebugDuct = {
  capability: 'developerDebug:capability',
  gm: 'developerDebug:gm',
  ptyConnect: 'developerDebug:ptyConnect',
  ptyWrite: 'developerDebug:ptyWrite',
  ptyResize: 'developerDebug:ptyResize',
  ptyDisconnect: 'developerDebug:ptyDisconnect',
  ptyData: 'developerDebug:ptyData',
  ptyExit: 'developerDebug:ptyExit',
} as const satisfies Record<keyof typeof legacyDeveloperDebugDuct, string>

const workspaceIdentSchema = z.string().uuid()
export const developerDebugGmAskSchema = z
  .object({
    workspaceId: workspaceIdentSchema,
    storeId: z.string().min(1).max(64).optional(),
    input: z.string().trim().min(1).max(500),
  })
  .strict()
export type DeveloperDebugGmAsk = z.infer<typeof developerDebugGmAskSchema>
export interface DeveloperDebugGmOutcome {
  ok: boolean
  text: string
}

export const developerDebugPtyConnectAskSchema = z
  .object({
    workspaceId: workspaceIdentSchema,
    cols: z.number().int().min(1).max(500),
    rows: z.number().int().min(1).max(500),
  })
  .strict()
export type DeveloperDebugPtyConnectAsk = z.infer<typeof developerDebugPtyConnectAskSchema>
export interface DeveloperDebugPtyConnectOutcome {
  sessionId: string
  cwd: string
  reconnected: boolean
  buffer: string
}

export const developerDebugPtyInscribeAskSchema = z
  .object({
    workspaceId: workspaceIdentSchema,
    sessionId: z.string().uuid(),
    data: z.string().max(64 * 1024),
  })
  .strict()
export type DeveloperDebugPtyInscribeAsk = z.infer<typeof developerDebugPtyInscribeAskSchema>

export const developerDebugPtyResizeAskSchema = z
  .object({
    workspaceId: workspaceIdentSchema,
    sessionId: z.string().uuid(),
    cols: z.number().int().min(1).max(500),
    rows: z.number().int().min(1).max(500),
  })
  .strict()
export type DeveloperDebugPtyResizeAsk = z.infer<typeof developerDebugPtyResizeAskSchema>

export const developerDebugPtySessionAskSchema = z
  .object({ workspaceId: workspaceIdentSchema, sessionId: z.string().uuid() })
  .strict()
export type DeveloperDebugPtySessionAsk = z.infer<typeof developerDebugPtySessionAskSchema>

export interface DeveloperDebugPtyPayloadOccasion {
  sessionId: string
  data: string
}
export interface DeveloperDebugPtyExitOccasion {
  sessionId: string
  exitCode?: number
  signal?: number
}

/** 渲染层只看到固定方法；不接触 node-pty、任意 IPC 通道或 Electron 对象。 */
export interface DeveloperDebugRelay {
  gm(input: DeveloperDebugGmAsk): Promise<DeveloperDebugGmOutcome>
  ptyConnect(input: DeveloperDebugPtyConnectAsk): Promise<DeveloperDebugPtyConnectOutcome>
  ptyWrite(input: DeveloperDebugPtyInscribeAsk): Promise<void>
  ptyResize(input: DeveloperDebugPtyResizeAsk): Promise<void>
  ptyDisconnect(input: DeveloperDebugPtySessionAsk): Promise<void>
  onPtyData(ear: (event: DeveloperDebugPtyPayloadOccasion) => void): () => void
  onPtyExit(ear: (event: DeveloperDebugPtyExitOccasion) => void): () => void
}
