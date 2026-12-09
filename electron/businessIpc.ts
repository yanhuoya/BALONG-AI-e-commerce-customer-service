import { shopZoomSchema } from '../src/shared/contracts/shopZoom'
import { BrowserWindow, clipboard, ipcMain, shell, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { requireAppFrame, type OnsiteEngine } from './onsiteEngine'
import { isAppWebContents, isConfigurationPane, isTrustedPainter } from './panes'
import { toHostedServiceFailure } from './hostedServiceFault'
import type { HostedServiceReplyBack } from '../src/shared/contracts/hostedServiceFault'
import {
  hostedBusinessAskSchema,
  hostedCheckoutAskSchema,
} from '../src/shared/contracts/hostedBusiness'

/** 平台页面没有本应用 preload，且不在应用窗口集合中，不能访问配置与密钥接口。 */
export function enlistBusinessIpc(runtime: OnsiteEngine): () => void {
  const enlistedDuct: string[] = []
  function handle<Args extends unknown[]>(
    channel: string,
    handler: (event: IpcMainInvokeEvent, ...args: Args) => unknown,
    legacyDuct?: string,
  ) {
    ipcMain.handle(channel, handler)
    enlistedDuct.push(channel)
    if (legacyDuct) {
      ipcMain.handle(legacyDuct, handler)
      enlistedDuct.push(legacyDuct)
    }
  }
  const assertHostedWorkspace = (workspaceId: string) => {
    const snapshot = runtime.snapshot()
    if (
      snapshot.workspaceId !== workspaceId ||
      snapshot.managed.active.mode !== 'managed' ||
      snapshot.managed.restartRequired ||
      snapshot.managed.session.status !== 'signed_in'
    )
      throw new Error('托管账号工作区已改变或未登录，请刷新后重试')
  }
  handle(
    'managed:businessRequest',
    async (event, input: unknown) => {
      requireAppFrame(event)
      const { workspaceId, request } = hostedBusinessAskSchema.parse(input)
      assertHostedWorkspace(workspaceId)
      const before = runtime.snapshot().managed
      let result: HostedServiceReplyBack
      try {
        result = { ok: true, data: await runtime.serviceRequest(request.endpoint, request) }
      } catch (cause) {
        result = { ok: false, error: toHostedServiceFailure(cause) }
      }
      const after = runtime.snapshot()
      if (
        after.workspaceId !== workspaceId ||
        after.managed.active.mode !== 'managed' ||
        after.managed.restartRequired ||
        after.managed.active.apiOrigin !== before.active.apiOrigin ||
        after.managed.active.portalOrigin !== before.active.portalOrigin ||
        (after.managed.session.account &&
          after.managed.session.account.userId !== before.session.account?.userId)
      )
        throw new Error('托管账号工作区已改变，请刷新后重试')
      // A 401/403 terminal transition belongs to this request. Keep its typed failure;
      // successful business data still requires the original signed-in workspace.
      if (result.ok) assertHostedWorkspace(workspaceId)
      return result
    },
    'managed:business-request',
  )
  handle(
    'managed:openCheckout',
    async (event, input: unknown) => {
      requireAppFrame(event)
      const request = hostedCheckoutAskSchema.parse(input)
      assertHostedWorkspace(request.workspaceId)
      await shell.openExternal(request.url)
    },
    'managed:open-checkout',
  )
  handle('business:snapshot', (event) => {
    requireAppFrame(event)
    return runtime.snapshot()
  })
  handle('business:execute', (event, command: Parameters<OnsiteEngine['execute']>[0]) => {
    requireAppFrame(event)
    return runtime.execute(command)
  })
  handle(
    'business:copyModelIssueRequestId',
    (event, expectedIdent: unknown) => {
      requireAppFrame(event)
      const requestId = runtime.snapshot().modelIssue?.context?.requestId
      if (!requestId || expectedIdent !== requestId)
        throw new Error('暂停请求编号已更新，请重新查看')
      clipboard.writeText(requestId)
    },
    'business:copy-model-issue-request-id',
  )
  handle(
    'business:storeZoom',
    (event, input: unknown) => {
      if (isConfigurationPane(requireAppFrame(event))) throw Error('请在主工作台调整网页缩放')
      return runtime.setStoreZoom(shopZoomSchema.parse(input))
    },
    'business:store-zoom',
  )
  handle(
    'business:presentStore',
    (event, input) => {
      if (isConfigurationPane(requireAppFrame(event))) throw Error('请在主工作台打开店铺')
      const value = z
        .object({
          storeId: z.string().max(64),
          visible: z.boolean(),
          layout: z.enum(['default', 'onboarding-login']).optional(),
        })
        .strict()
        .parse(input)
      runtime.presentStore(value.storeId, value.visible, value.layout)
    },
    'business:present-store',
  )
  // 模拟顾客页的状态与启动入口：只返回端口/地址，页面口令留在主进程内存与用户复制的那条链接里。
  handle('sim:status', (event) => {
    requireAppFrame(event)
    return runtime.simulatorStatus()
  })
  handle(
    'sim:openPage',
    (event) => {
      requireAppFrame(event)
      return runtime.openSimulatorPage()
    },
    'sim:open-page',
  )
  const off = runtime.subscribe((event) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed() && isAppWebContents(win.webContents.id)) {
        // 仅应用自建的可信页面接收业务通知，平台页面不接收。
        try {
          const url = win.webContents.getURL()
          if (isTrustedPainter(url)) win.webContents.send('business:event', event)
        } catch {
          /* 窗口关闭与事件广播允许并发发生。 */
        }
      }
    }
  })
  return () => {
    off()
    for (const channel of enlistedDuct) ipcMain.removeHandler(channel)
  }
}
