import type { ExtentRuleSetFrame } from '../../src/shared/contracts/extentRuleSet'
import { extentProofFromNotice } from './implant'
import { extentFinalWordingTextCause } from './finalWordingText'

export interface ExtentNomineeProposal {
  traceId?: string
  invalidReason?(): string
  isCurrent(): boolean
}

export interface ExtentNomineeBarrier {
  capture(traceId: string, messages: unknown): void
  captureReply(traceId: string, reply: string): void
  attach(proposal: ExtentNomineeProposal): void
  finalTextReason(proposal: { traceId?: string; text: string }, hail?: string): string
}

const capturedCap = 1000
const EXPIRED = '尺码证据已过期或无法确认，旧候选已失效；请重新生成。'

/**
 * Every reply trace has an explicit entry: evidence or null (no size rule).
 * Older entries are evicted; an unknown AI trace is not treated as "no evidence".
 * Welcome/non-model paths without a traceId remain unaffected.
 */
export function buildExtentNomineeBarrier(options: {
  currentReason(evidence: ExtentRuleSetFrame): string
}): ExtentNomineeBarrier {
  const captured = new Map<string, ExtentRuleSetFrame | null>()
  const canonical = new Map<string, string>()
  const affixed = new WeakSet<object>()
  return {
    capture(traceId, messages) {
      captured.delete(traceId)
      captured.set(traceId, extentProofFromNotice(messages))
      canonical.delete(traceId)
      while (captured.size > capturedCap) {
        const oldest = captured.keys().next().value
        if (!oldest) break
        captured.delete(oldest)
        canonical.delete(oldest)
      }
    },
    captureReply(traceId, reply) {
      if (!captured.has(traceId)) return
      canonical.set(traceId, reply)
    },
    attach(proposal) {
      if (!proposal.traceId || affixed.has(proposal)) return
      affixed.add(proposal)
      if (!captured.has(proposal.traceId)) {
        proposal.invalidReason = () => EXPIRED
        proposal.isCurrent = () => false
        return
      }
      const evidence = captured.get(proposal.traceId)
      if (!evidence) return
      const previousCurrent = proposal.isCurrent.bind(proposal)
      const previousCause = proposal.invalidReason?.bind(proposal)
      const reason = () => {
        const inherited = previousCause?.() || ''
        if (inherited) return inherited
        try {
          return options.currentReason(evidence)
        } catch (error) {
          return `尺码规则不可用：${error instanceof Error ? error.message : String(error)}；旧候选已失效。`
        }
      }
      proposal.invalidReason = reason
      proposal.isCurrent = () => previousCurrent() && !reason()
    },
    finalTextReason(proposal, hail = '') {
      if (!proposal.traceId) return ''
      if (!captured.has(proposal.traceId)) return EXPIRED
      const evidence = captured.get(proposal.traceId)
      return evidence
        ? extentFinalWordingTextCause(evidence, proposal.text, {
            canonical: canonical.get(proposal.traceId),
            greeting: hail,
          })
        : ''
    },
  }
}
