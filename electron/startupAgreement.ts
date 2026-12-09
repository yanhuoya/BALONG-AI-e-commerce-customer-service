import { enlistCompatibleSummon } from './ipcCompatibility'
import { ipcMain, type BrowserWindow } from 'electron'
import {
  startupAgreementDuct,
  startupAgreementRoute,
  startupAgreementVersion,
} from '../src/shared/contracts/startupAgreement'
import { persistStartupAgreement } from './startupAgreementMemo'
import { isTrustedPainter, haulPainter } from './panes'

export async function lingerForStartupAgreement(
  window: BrowserWindow,
  userData: string,
): Promise<boolean> {
  let accepted = false
  let finish: (value: boolean) => void = () => {}
  const decision = new Promise<boolean>((resolve) => {
    finish = resolve
  })
  const closed = () => finish(false)
  window.once('closed', closed)
  const removeHandler = enlistCompatibleSummon(
    ipcMain,
    startupAgreementDuct,
    (event, version: unknown, accept: unknown) => {
      const frame = event.senderFrame
      if (
        accepted ||
        typeof accept !== 'boolean' ||
        version !== startupAgreementVersion ||
        event.sender !== window.webContents ||
        !frame ||
        frame !== window.webContents.mainFrame ||
        !isTrustedPainter(frame.url) ||
        new URL(frame.url).hash !== '#' + startupAgreementRoute
      )
        throw new Error('无法确认当前协议，请重新打开软件')
      if (!accept) {
        window.close()
        return
      }
      persistStartupAgreement(userData)
      accepted = true
      finish(true)
    },
  )
  try {
    await haulPainter(window, startupAgreementRoute)
    return await decision
  } catch (error) {
    if (window.isDestroyed()) return false
    throw error
  } finally {
    removeHandler()
    window.removeListener('closed', closed)
  }
}
