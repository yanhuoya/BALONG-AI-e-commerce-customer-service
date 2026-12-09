import {
  developerDebugDuct,
  type DeveloperDebugRelay,
  type DeveloperDebugGmAsk,
  type DeveloperDebugGmOutcome,
  type DeveloperDebugPtyConnectAsk,
  type DeveloperDebugPtyConnectOutcome,
  type DeveloperDebugPtyPayloadOccasion,
  type DeveloperDebugPtyExitOccasion,
  type DeveloperDebugPtyResizeAsk,
  type DeveloperDebugPtySessionAsk,
  type DeveloperDebugPtyInscribeAsk,
} from '../../src/shared/contracts/developerDebug'

interface RelayChoice {
  requested: boolean
  probe(): boolean
  invoke(channel: string, input: unknown): Promise<unknown>
  on(channel: string, ear: (value: unknown) => void): () => void
}

/** preload 只在主进程授权本窗口后才挂载固定方法；打包版没有 capability 通道。 */
export function buildDeveloperDebugRelay(options: RelayChoice): DeveloperDebugRelay | undefined {
  if (!options.requested) return undefined
  let available = false
  try {
    available = options.probe() === true
  } catch {
    // 打包版不注册 capability handler；即使命令行被追加参数也不能开启。
    available = false
  }
  if (!available) return undefined
  const call = <T>(channel: string, input: unknown) => options.invoke(channel, input) as Promise<T>
  return Object.freeze({
    gm: (input: DeveloperDebugGmAsk) => call<DeveloperDebugGmOutcome>(developerDebugDuct.gm, input),
    ptyConnect: (input: DeveloperDebugPtyConnectAsk) =>
      call<DeveloperDebugPtyConnectOutcome>(developerDebugDuct.ptyConnect, input),
    ptyWrite: async (input: DeveloperDebugPtyInscribeAsk) => {
      await options.invoke(developerDebugDuct.ptyWrite, input)
    },
    ptyResize: async (input: DeveloperDebugPtyResizeAsk) => {
      await options.invoke(developerDebugDuct.ptyResize, input)
    },
    ptyDisconnect: async (input: DeveloperDebugPtySessionAsk) => {
      await options.invoke(developerDebugDuct.ptyDisconnect, input)
    },
    onPtyData: (ear: (event: DeveloperDebugPtyPayloadOccasion) => void) =>
      options.on(developerDebugDuct.ptyData, (value) =>
        ear(value as DeveloperDebugPtyPayloadOccasion),
      ),
    onPtyExit: (ear: (event: DeveloperDebugPtyExitOccasion) => void) =>
      options.on(developerDebugDuct.ptyExit, (value) =>
        ear(value as DeveloperDebugPtyExitOccasion),
      ),
  })
}
