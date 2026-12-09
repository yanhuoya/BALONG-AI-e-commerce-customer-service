import type { ExtentRuleSetFrame } from '../../src/shared/contracts/extentRuleSet'
import type { ExtentRuleSetService } from './service'

export interface ExtentRuleSetWiring {
  service?: ExtentRuleSetService
  error: string
  resolve(
    storeId: string,
    productId: string,
    question: string,
    thread: unknown,
  ): Promise<ExtentRuleSetFrame | null>
  execute(
    action: string,
    payload: unknown,
  ): Promise<{ message: string; data: Record<string, unknown> }>
  removeStore(storeId: string): number
}

/**
 * Contain a corrupted/unsupported size-rules file to this domain. The rest of the local
 * runtime must still start; ordinary chat continues, while size questions and commands
 * fail closed with a clear recovery message instead of silently using no rules.
 */
export function buildExtentRuleSetWiring(
  buildService: () => ExtentRuleSetService,
): ExtentRuleSetWiring {
  let service: ExtentRuleSetService | undefined
  let error = ''
  try {
    service = buildService()
  } catch (cause) {
    error = cause instanceof Error ? cause.message : String(cause)
  }
  return {
    service,
    error,
    async resolve(storeId, productId, question, thread) {
      if (!service) return null
      return service.resolve(storeId, productId, question, thread)
    },
    async execute(action, payload) {
      if (!service) throw new Error(`尺码规则不可用：${error}`)
      return service.execute(action, payload)
    },
    removeStore(storeId) {
      if (!service) return 0
      return service.removeStore(storeId)
    },
  }
}
