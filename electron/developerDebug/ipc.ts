import { enlistCompatibleSummon } from '../ipcCompatibility'
import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { isAppWebContents, isTrustedPainter } from '../panes'
import {
  developerDebugDuct,
  legacyDeveloperDebugDuct,
  developerDebugGmAskSchema,
  developerDebugPtyConnectAskSchema,
  developerDebugPtyResizeAskSchema,
  developerDebugPtySessionAskSchema,
  developerDebugPtyInscribeAskSchema,
} from '../../src/shared/contracts/developerDebug'
import type { DeveloperDebugDriver } from './driver'

interface EngineWithDebug {
  developerDebug?(): DeveloperDebugDriver | undefined
}
let liveDiscard: (() => void) | undefined
export function enlistDeveloperDebugIpc(options: {
  enabled: boolean
  runtime(): EngineWithDebug | undefined
}): () => void {
  liveDiscard?.()
  // app.isPackaged 为权威 gate：打包版不注册 capability 或任何开发通道。
  if (!options.enabled) return () => {}
  const detachResponders: Array<() => void> = []
  const canceller = (): DeveloperDebugDriver => {
    const value = options.runtime()?.developerDebug?.()
    if (!value) throw new Error('源码调试控制器未启用')
    return value
  }
  const authorize = (event: IpcMainInvokeEvent | IpcMainEvent) => {
    if (
      !event.senderFrame ||
      event.senderFrame !== event.sender.mainFrame ||
      !isAppWebContents(event.sender.id) ||
      !isTrustedPainter(event.senderFrame.url)
    )
      throw new Error('不允许的调试接口调用来源')
    let hash = ''
    try {
      hash = new URL(event.senderFrame.url).hash.split('?')[0] || ''
    } catch {
      throw new Error('不允许的调试接口调用来源')
    }
    if (hash !== '#/logs') throw new Error('调试接口只允许高级日志窗口')
    const value = canceller()
    if (value.ownerId() !== event.sender.id) throw new Error('调试接口只允许当前高级日志窗口')
    return value
  }
  type Responder = (
    event: IpcMainInvokeEvent,
    input: unknown,
    value: DeveloperDebugDriver,
  ) => unknown
  const register = (name: string, handle: Responder) => {
    detachResponders.push(
      enlistCompatibleSummon(ipcMain, name, async (event, input: unknown) => {
        const value = authorize(event)
        return handle(event, input, value)
      }),
    )
  }
  const capability = (event: IpcMainEvent) => {
    try {
      event.returnValue = Boolean(authorize(event))
    } catch {
      event.returnValue = false
    }
  }
  ipcMain.on(developerDebugDuct.capability, capability)
  ipcMain.on(legacyDeveloperDebugDuct.capability, capability)
  register(legacyDeveloperDebugDuct.gm, (event, input, value) => {
    const request = developerDebugGmAskSchema.parse(input)
    return value.gm(event.sender.id, request)
  })
  register(legacyDeveloperDebugDuct.ptyConnect, (event, input, value) => {
    const request = developerDebugPtyConnectAskSchema.parse(input)
    return value.ptyConnect(event.sender.id, request)
  })
  register(legacyDeveloperDebugDuct.ptyWrite, (event, input, value) => {
    const request = developerDebugPtyInscribeAskSchema.parse(input)
    value.ptyWrite(event.sender.id, request)
  })
  register(legacyDeveloperDebugDuct.ptyResize, (event, input, value) => {
    const request = developerDebugPtyResizeAskSchema.parse(input)
    value.ptyResize(event.sender.id, request)
  })
  register(legacyDeveloperDebugDuct.ptyDisconnect, (event, input, value) => {
    const request = developerDebugPtySessionAskSchema.parse(input)
    return value.ptyDisconnect(event.sender.id, request)
  })
  let discarded = false
  const discard2 = () => {
    if (discarded) return
    discarded = true
    ipcMain.removeListener(developerDebugDuct.capability, capability)
    ipcMain.removeListener(legacyDeveloperDebugDuct.capability, capability)
    for (const removeHandler of detachResponders) removeHandler()
    if (liveDiscard === discard2) liveDiscard = undefined
  }
  liveDiscard = discard2
  return discard2
}
