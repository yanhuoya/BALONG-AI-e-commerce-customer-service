import { BrowserWindow, session, webContents } from 'electron'
import { shopSessionPartition } from './assistPlatformHost'

/** The workbench and auxiliary browser can use separate persistent sessions for the same shop. */
export async function wipeShopBrowserSessions(namespace: string, storeId: string): Promise<void> {
  const sessions = [
    session.fromPartition(shopSessionPartition(namespace, storeId)),
    session.fromPartition(shopSessionPartition(namespace, storeId, true)),
  ]
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed() && sessions.includes(win.webContents.session)) win.destroy()
  }
  for (const contents of webContents.getAllWebContents()) {
    if (!contents.isDestroyed() && sessions.includes(contents.session)) contents.close()
  }
  const results = await Promise.allSettled(
    sessions.map(async (target) => {
      await target.closeAllConnections()
      await target.clearData()
      await target.clearAuthCache()
      await target.cookies.flushStore()
    }),
  )
  if (results.some((result) => result.status === 'rejected'))
    throw new Error('店铺窗口已关闭，但登录数据清除失败，请重试「关闭并退出登录」')
}
