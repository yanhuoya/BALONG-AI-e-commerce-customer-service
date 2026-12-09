import type { ExpertiseAssemblyPort } from '../expertiseEngine'
import type {
  ExpertiseAssemblyEntry,
  ExpertiseAssemblyOutcome,
  ExpertiseAssemblyCapabilities,
} from '../../src/shared/contracts/expertiseAssembly'
export interface ExpertiseAssemblyResponder {
  handles(input: ExpertiseAssemblyEntry): boolean
  request(
    input: ExpertiseAssemblyEntry,
  ): Promise<ExpertiseAssemblyOutcome[keyof ExpertiseAssemblyOutcome]>
  capabilities(storeId: string): Promise<Partial<ExpertiseAssemblyCapabilities>>
  removeStore(storeId: string): void
  /** Resolve only after aborted workers can no longer write store data. */
  quiesceStore?(storeId: string): Promise<void>
  dispose(): void
}
/** Exactly one runtime registration; source/learning and daily handlers attach behind this dispatcher. */
export function buildExpertiseAssemblyCoordinator() {
  const responders: ExpertiseAssemblyResponder[] = []
  let closed = false
  function cleanup(action: (handler: ExpertiseAssemblyResponder) => void) {
    const errors: unknown[] = []
    for (const handler of responders)
      try {
        action(handler)
      } catch (cause) {
        errors.push(cause)
      }
    if (errors.length) throw new AggregateError(errors, '知识任务清理未全部成功')
  }
  const port: ExpertiseAssemblyPort & { register(handler: ExpertiseAssemblyResponder): void } = {
    register(handler) {
      if (closed) throw Error('知识任务已关闭')
      responders.push(handler)
    },
    async request<T extends ExpertiseAssemblyEntry>(
      input: T,
    ): Promise<ExpertiseAssemblyOutcome[T['action']]> {
      if (closed) throw Error('知识任务已关闭')
      if (input.action === 'capabilities') {
        const value: ExpertiseAssemblyCapabilities = {
          catalog: false,
          collect: false,
          import: false,
          learn: false,
          dailyCheck: false,
          reason: '',
        }
        const reasons: string[] = []
        for (const handler of responders) {
          const capabilities = await handler.capabilities(input.storeId)
          for (const key of ['catalog', 'collect', 'import', 'learn', 'dailyCheck'] as const)
            value[key] ||= capabilities[key] === true
          if (capabilities.reason) reasons.push(capabilities.reason)
        }
        value.reason = reasons.join('；')
        return value as ExpertiseAssemblyOutcome[T['action']]
      }
      const handler = responders.find((handler) => handler.handles(input))
      if (!handler) throw Error('此知识任务能力尚未接入')
      return (await handler.request(input)) as ExpertiseAssemblyOutcome[T['action']]
    },
    removeStore(storeId) {
      cleanup((handler) => handler.removeStore(storeId))
    },
    async quiesceStore(storeId) {
      const results = await Promise.allSettled(
        responders.map((handler) => handler.quiesceStore?.(storeId) ?? Promise.resolve()),
      )
      const errors = results.flatMap((result) =>
        result.status === 'rejected' ? [result.reason] : [],
      )
      if (errors.length) throw new AggregateError(errors, '知识任务未能完全停止')
    },
    dispose() {
      if (closed) return
      closed = true
      cleanup((handler) => handler.dispose())
    },
  }
  return port
}
