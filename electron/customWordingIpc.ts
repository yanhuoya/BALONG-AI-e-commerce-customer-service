import { enlistCompatibleSummon } from './ipcCompatibility'
import { clipboard, ipcMain } from 'electron'
import { stillSchema } from '../src/shared/contracts/backend'
import { wordingReachSchema, wordingCopySchema } from '../src/shared/customerService/customWording'
import { requireAppFrame, type OnsiteEngine } from './onsiteEngine'
import { CustomWordingShop } from './customWordingShop'

/** The root is supplied by the owner, never by a renderer. Workspace membership is checked on every call. */
export function enlistCustomWordingIpc(
  runtime: Pick<OnsiteEngine, 'snapshot'>,
  getRoot: () => string,
): () => void {
  const names = ['list', 'save', 'remove', 'import', 'copy'] as const
  const detachResponders = names.map((name) =>
    enlistCompatibleSummon(ipcMain, `custom-phrases:${name}`, (event, rawReach, input: unknown) => {
      requireAppFrame(event)
      const scope = wordingReachSchema.parse(rawReach)
      const snapshot = stillSchema.parse(runtime.snapshot())
      if (
        !snapshot.workspaceId ||
        snapshot.workspaceId !== scope.workspaceId ||
        !snapshot.stores.some((row) => row.id === scope.storeId)
      )
        throw new Error('当前工作区或店铺已变化，请重新选择')
      const store = new CustomWordingShop(getRoot())
      if (name === 'list') return store.list(scope)
      if (name === 'copy') {
        const { id } = wordingCopySchema.parse(input)
        const row = store.list(scope).rows.find((row) => row.id === id)
        if (!row) throw new Error('话术不存在，请刷新后重试')
        clipboard.writeText(row.reply)
        return
      }
      // Store methods validate the complete unknown IPC payload before using it.
      if (name === 'save')
        return store.save(scope, input as Parameters<CustomWordingShop['save']>[1])
      if (name === 'remove')
        return store.remove(scope, input as Parameters<CustomWordingShop['remove']>[1])
      return store.import(scope, input as Parameters<CustomWordingShop['import']>[1])
    }),
  )
  return () => detachResponders.forEach((removeHandler) => removeHandler())
}
