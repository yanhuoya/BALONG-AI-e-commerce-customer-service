import { z } from 'zod'
import type { ExtentRuleSetFrame } from '../../src/shared/contracts/extentRuleSet'
import type { ExtentProofResolver } from './frame'
import { captureExtentCanonicalAnswer, capturedExtentProof, withExtentAsk } from './askMode'

export type ExtentAnswerResolver = Pick<ExtentProofResolver, 'resolve'>

export interface ExtentAnswerOutcome extends Record<string, unknown> {
  reply: string
}

const assessFrameSchema = z.object({
  storeId: z.string().min(1).max(64),
  productId: z.string().max(100).optional(),
})
const chainSchema = z.array(
  z.object({
    from: z.string(),
    type: z.string().optional(),
    content: z.string(),
  }),
)

function selectionAnswer(evidence: ExtentRuleSetFrame): string {
  if (evidence.clarification) return evidence.clarification.slice(0, 600)
  if (evidence.eligibleLabels.length) {
    const labels = evidence.eligibleLabels.slice(0, 5).join('、')
    return `按本商品尺码表和你提供的测量值，建议优先核对 ${labels}；请以实际测量和商品说明为准。`
  }
  return '按本商品尺码表区间，当前测量值暂未匹配到可选规格；请核对测量值或提供具体尺码，我再按表核对。'
}

function lookUpAnswer(evidence: ExtentRuleSetFrame): string {
  return evidence.clarification || '当前商品目录暂时无法核对，请稍后重试。'
}

function wipeUnsafeFields(result: Record<string, unknown>, reply: string): ExtentAnswerOutcome {
  return {
    ...result,
    reply,
    images: [],
    videos: [],
    cardActions: [],
    couponName: '',
  }
}

/**
 * A positive selection request is rendered from the saved table, not from model prose.
 * This is a whitelist by construction: unknown labels such as "XL 最合适" and
 * "加大码更合适" cannot survive because the model text is not used as the recommendation.
 * Direct table lookups and ordinary chat keep the original model reply when the binding
 * is verified; a failed catalog lookup still cannot expose table facts.
 */
export function enforceExtentAnswer(
  evidence: ExtentRuleSetFrame,
  result: Record<string, unknown>,
): ExtentAnswerOutcome {
  const reply = typeof result.reply === 'string' ? result.reply : ''
  if (!evidence.selectionRequested && !evidence.tableQueryRequested) return { ...result, reply }
  if (evidence.bindingStatus !== 'valid') return wipeUnsafeFields(result, lookUpAnswer(evidence))
  if (!evidence.selectionRequested) return { ...result, reply }
  return wipeUnsafeFields(result, selectionAnswer(evidence))
}

export interface GuardableAnswerTenant {
  reply(input: unknown): Promise<unknown>
}

const staleNotice = '尺码规则已更新或停用，本次未采用旧尺码结论；请重新核对商品规则后再推荐。'
function staleOutcome(result: Record<string, unknown>): ExtentAnswerOutcome {
  return {
    ...result,
    reply: staleNotice,
    images: [],
    videos: [],
    cardActions: [],
    couponName: '',
  }
}

function frameEntry(input: unknown) {
  if (!input || typeof input !== 'object') return null
  const review = assessFrameSchema.safeParse(Reflect.get(input, 'reviewContext'))
  if (!review.success) return null
  const thread = chainSchema.safeParse(Reflect.get(input, 'thread'))
  if (!thread.success) return null
  const question =
    [...thread.data].reverse().find((message) => message.from === 'buyer')?.content ?? ''
  return { review: review.data, thread: thread.data, question }
}

/**
 * Wrap the existing AiClient instance so both reception and training pass through the
 * same post-generation guard without modifying vendor code or adding a send path.
 */
export function installExtentAnswerBarrier<T extends GuardableAnswerTenant>(
  client: T,
  resolver: ExtentAnswerResolver,
  options: { onGuardedReply?: (traceId: string, reply: string) => void } = {},
): T {
  const original = client.reply.bind(client)
  client.reply = async (input: unknown): Promise<unknown> => {
    return withExtentAsk(async () => {
      const result = await original(input)
      if (!result || typeof result !== 'object') return result
      const parsed = frameEntry(input)
      if (!parsed) return result
      const captured = capturedExtentProof()
      let current: ExtentRuleSetFrame | null = null
      try {
        current = await resolver.resolve(
          parsed.review.storeId,
          parsed.review.productId ?? '',
          parsed.question,
          parsed.thread,
        )
      } catch {
        current = null
      }
      // A rule disabled/rebound/versioned while the model was running must not use old labels.
      if (
        captured &&
        (!current ||
          current.ruleId !== captured.ruleId ||
          current.ruleVersion !== captured.ruleVersion)
      )
        return staleOutcome(result as Record<string, unknown>)
      if (!current) return result
      const guarded = enforceExtentAnswer(current, result as Record<string, unknown>)
      captureExtentCanonicalAnswer(guarded.reply)
      const traceId = guarded.traceId
      if (typeof traceId === 'string' && traceId) options.onGuardedReply?.(traceId, guarded.reply)
      return guarded
    })
  }
  return client
}
