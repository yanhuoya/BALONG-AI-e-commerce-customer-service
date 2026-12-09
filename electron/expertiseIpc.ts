import { expertiseAskSchema } from '../src/shared/contracts/expertiseTenant'
import { z } from 'zod'
import type { ExpertisePaneKeeper } from './expertisePane'
interface IpcPort {
  handle(name: string, handler: (event: unknown, input: unknown) => unknown): void
  removeHandler(name: string): void
}
/** Authorize the actual main frame before decoding data; always resolve the current account. */
export function enlistExpertiseIpc(options: {
  ipc: IpcPort
  authorize(event: unknown): void
  authorizeHide?(event: unknown): void
  resolve(): { workspaceId: string; request(input: unknown): Promise<unknown> }
  window: ExpertisePaneKeeper
  windowFor?(event: unknown): ExpertisePaneKeeper | undefined
  clear?(
    workspaceId: string,
    token: string,
    confirmation: string,
  ): Promise<{ workspaceId: string; recovered: boolean; message: string }>
  restore?(
    workspaceId: string,
    token: string,
  ): Promise<{ workspaceId: string; recovered: boolean; message: string }>
}) {
  const responders: Record<string, (input: unknown, window: ExpertisePaneKeeper) => unknown> = {
    'knowledge:open': (input, window) => window.open(input),
    'knowledge:context': (_input, window) => window.context(),
    'knowledge:hide': (input, window) => window.hide(z.string().min(1).parse(input)),
    'knowledge:request': (input, window) => {
      const request = expertiseAskSchema.parse(input),
        current = options.resolve()
      if (current.workspaceId !== request.workspaceId) throw Error('知识库工作区已改变')
      if (request.operation === 'clear') {
        if (!options.clear) throw Error('清除服务尚未接入')
        const storeId = window.context().storeId
        return options
          .clear(request.workspaceId, request.token, request.confirmation)
          .then((result) => {
            if (options.resolve().workspaceId !== result.workspaceId)
              throw Error('清除后账号已再次改变')
            window.rebind(result.workspaceId, storeId)
            return { ...result, context: window.context() }
          })
      }
      if (request.operation === 'restore') {
        if (!options.restore) throw Error('恢复服务尚未接入')
        const storeId = window.context().storeId
        return options.restore(request.workspaceId, request.token).then((result) => {
          if (options.resolve().workspaceId !== result.workspaceId)
            throw Error('恢复后账号已再次改变')
          window.rebind(result.workspaceId, storeId)
          return { ...result, context: window.context() }
        })
      }
      return current.request(request).then((result) => {
        if (options.resolve().workspaceId !== request.workspaceId)
          throw Error('知识库工作区已改变，已丢弃旧结果')
        return result
      })
    },
  }
  for (const [name, handler] of Object.entries(responders))
    options.ipc.handle(name, (event, input) => {
      options.authorize(event)
      if (name === 'knowledge:hide') options.authorizeHide?.(event)
      return handler(input, options.windowFor?.(event) ?? options.window)
    })
  return () => Object.keys(responders).forEach((name) => options.ipc.removeHandler(name))
}
