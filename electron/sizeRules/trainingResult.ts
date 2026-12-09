import type { ExtentRuleSetFrame } from '../../src/shared/contracts/extentRuleSet'
import { extentFinalWordingTextCause, type FinalChoice } from './finalWordingText'

/** Verify the returned training text against the captured recommendation after the shop length limit. */
export function adoptExtentTrainingResult(
  evidence: ExtentRuleSetFrame,
  data: Record<string, unknown>,
  currentCause: string,
  options: FinalChoice = {},
): Record<string, unknown> {
  if (currentCause) throw new Error(currentCause)
  const reply = typeof data.reply === 'string' ? data.reply : ''
  const reason = extentFinalWordingTextCause(evidence, reply, options)
  if (reason) throw new Error(reason)
  return data
}
