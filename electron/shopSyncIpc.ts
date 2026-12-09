import { enlistCompatibleSummon } from './ipcCompatibility'
import type { IpcMain, IpcMainInvokeEvent } from 'electron'
import type { buildShopSync } from './shopSyncService'
import { syncEnvelopeSchema } from '../src/shared/contracts/shopSync'

/** Public assembly injects requireAppFrame; platform frames must never pass this guard. */
export function enlistShopSyncIpc(options: {
  ipcMain: Pick<IpcMain, 'handle' | 'removeHandler'>
  authorize: (event: IpcMainInvokeEvent) => unknown
  resolveCurrent: () => { workspaceId: string; service: ReturnType<typeof buildShopSync> }
  changed?: () => void
}): () => void {
  const { ipcMain, authorize, resolveCurrent } = options
  const channels = [
    'store-sync:preview',
    'store-sync:apply',
    'store-sync:rollback',
    'store-sync:backups',
  ] as const
  const detachResponders = channels.map((channel) =>
    enlistCompatibleSummon(ipcMain, channel, async (event, raw: unknown) => {
      authorize(event)
      const envelope = syncEnvelopeSchema.parse(raw),
        current = resolveCurrent()
      if (envelope.workspaceId !== current.workspaceId) throw Error('工作区已切换，请刷新后再操作')
      let result: unknown
      try {
        if (channel === 'store-sync:backups') {
          if (envelope.input !== undefined) throw Error('备份列表不接受额外参数')
          result = current.service.backups()
        } else if (channel === 'store-sync:preview')
          result = await current.service.preview(envelope.input)
        else if (channel === 'store-sync:apply')
          result = await current.service.apply(envelope.input)
        else result = await current.service.rollback(envelope.input)
        const latest = resolveCurrent()
        if (latest.workspaceId !== current.workspaceId || latest.service !== current.service)
          throw Error('工作区已切换，已丢弃旧同步结果')
        return result
      } finally {
        if (channel === 'store-sync:apply' || channel === 'store-sync:rollback') options.changed?.()
      }
    }),
  )
  return () => {
    for (const removeHandler of detachResponders) removeHandler()
  }
}
