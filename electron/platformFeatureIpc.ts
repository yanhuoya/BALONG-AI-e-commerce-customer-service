import { enlistCompatibleSummon } from './ipcCompatibility'
import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import type { OnsiteEngine } from './onsiteEngine'
import {
  platformStudyStillAskSchema,
  platformStudyBeginSchema,
  platformStudyChoreAskSchema,
  platformStudyAssessSchema,
  platformStudyStillSchema,
  platformStudyUnlockOriginSchema,
} from '../src/shared/contracts/platformStudy'
import {
  purchaseAskSchema,
  platformPurchaseStillSchema,
} from '../src/shared/contracts/platformPurchase'
import {
  receptionCommandSchema,
  decodeReceptionStill,
} from '../src/shared/contracts/platformAction'

/** Fixed operations only; platform pages have neither this preload nor an authorized application frame. */
export function enlistPlatformFeatureIpc(options: {
  runtime: OnsiteEngine
  authorize(event: IpcMainInvokeEvent): unknown
}) {
  const detachResponders: Array<() => void> = []
  const sameWorkspace = (workspaceId: string) => {
    if (options.runtime.snapshot().workspaceId !== workspaceId)
      throw Error('工作区已变化，请刷新后重试')
  }
  const register = (name: string, handle: (input: unknown) => Promise<unknown>) => {
    detachResponders.push(
      enlistCompatibleSummon(ipcMain, name, (event, input: unknown) => {
        options.authorize(event)
        return handle(input)
      }),
    )
  }
  for (const operation of ['snapshot', 'start', 'pause', 'resume', 'cancel', 'review'] as const) {
    register(`platform-learning:${operation}`, async (input) => {
      const schema =
        operation === 'snapshot'
          ? platformStudyStillAskSchema
          : operation === 'start'
            ? platformStudyBeginSchema
            : operation === 'review'
              ? platformStudyAssessSchema
              : platformStudyChoreAskSchema
      const request = schema.parse(input)
      sameWorkspace(request.workspaceId)
      const value = await options.runtime.platformLearning()[operation](request)
      sameWorkspace(request.workspaceId)
      return platformStudyStillSchema.parse(value)
    })
  }
  register('platform-learning:open-source', async (input) => {
    const request = platformStudyUnlockOriginSchema.parse(input)
    sameWorkspace(request.workspaceId)
    await options.runtime.openPlatformLearningSource(request)
    sameWorkspace(request.workspaceId)
  })
  register('platform-orders:request', async (input) => {
    const request = purchaseAskSchema.parse(input)
    sameWorkspace(request.workspaceId)
    const value = await options.runtime.platformOrders().execute(request)
    sameWorkspace(request.workspaceId)
    return platformPurchaseStillSchema.parse(value)
  })
  register('reception:snapshot', async (input) => {
    const workspaceId = z.string().uuid().parse(input)
    sameWorkspace(workspaceId)
    const value = await options.runtime.receptionOperations().snapshot()
    sameWorkspace(workspaceId)
    return decodeReceptionStill(value)
  })
  register('reception:execute', async (input) => {
    const request = receptionCommandSchema.parse(input)
    sameWorkspace(request.workspaceId)
    const value = await options.runtime.receptionOperations().execute(request)
    sameWorkspace(request.workspaceId)
    return decodeReceptionStill(value)
  })
  return () => {
    for (const removeHandler of detachResponders) removeHandler()
  }
}
