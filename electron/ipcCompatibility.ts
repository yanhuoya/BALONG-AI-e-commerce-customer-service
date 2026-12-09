import type { IpcMain } from 'electron'

type SummonRosterBoard = Pick<IpcMain, 'handle' | 'removeHandler'>

function toCamelDuct(legacyDuct: string): string {
  return legacyDuct.replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase())
}

/** Keep the old spelling on the same authorized handler during the migration. */
export function enlistCompatibleSummon(
  ipcMain: SummonRosterBoard,
  legacyDuct: string,
  handler: Parameters<IpcMain['handle']>[1],
): () => void {
  const channel = toCamelDuct(legacyDuct)
  ipcMain.handle(channel, handler)
  if (channel !== legacyDuct) {
    try {
      ipcMain.handle(legacyDuct, handler)
    } catch (error) {
      ipcMain.removeHandler(channel)
      throw error
    }
  }
  return () => {
    ipcMain.removeHandler(channel)
    if (channel !== legacyDuct) ipcMain.removeHandler(legacyDuct)
  }
}
export function sendCompatibleOccasion(
  contents: Pick<Electron.WebContents, 'send'>,
  legacyDuct: string,
  ...args: unknown[]
): void {
  const channel = toCamelDuct(legacyDuct)
  contents.send(channel, ...args)
  if (channel !== legacyDuct) contents.send(legacyDuct, ...args)
}
