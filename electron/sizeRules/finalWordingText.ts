import type { ExtentRuleSetFrame } from '../../src/shared/contracts/extentRuleSet'

export type FinalChoice = {
  canonical?: string
  /** Welcome text for the version claimed by this send. */
  greeting?: string
}

/** A store length limit can shorten the captured recommendation to a prefix. */
export function extentFinalWordingTextCause(
  evidence: ExtentRuleSetFrame,
  text: string,
  options: FinalChoice = {},
): string {
  if (!evidence.selectionRequested || evidence.bindingStatus !== 'valid') return ''
  const expected = options.canonical?.trim()
  if (!expected) return '缺少本次尺码生成证据，旧候选已失效；请重新生成'
  let actual = text.trim()
  const hail = options.greeting?.trim() ?? ''
  if (hail && actual.startsWith(`${hail}\n`)) actual = actual.slice(hail.length + 1).trim()
  return actual && expected.startsWith(actual) ? '' : '最终回复与已选尺码不一致，未采用；请重新生成'
}
