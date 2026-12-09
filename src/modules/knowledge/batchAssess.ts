import type { ExpertiseRecord, ExpertiseRevision } from '../../shared/contracts/expertise'
export interface BatchAssessOutcome {
  entryId: string
  question: string
  target: string
  status: 'approved' | 'failed' | 'skipped'
  reason: string
}
/** Each item keeps its own optimistic revisions; one conflict cannot conceal prior successful writes. */
export async function publishExpertiseBatch(
  entries: ExpertiseRecord[],
  excluded: string[],
  publish: (draft: ExpertiseRevision) => Promise<unknown>,
  target: (entry: ExpertiseRecord) => Promise<string>,
): Promise<BatchAssessOutcome[]> {
  const results: BatchAssessOutcome[] = []
  for (const entry of entries) {
    const result: BatchAssessOutcome = {
      entryId: entry.id,
      question: entry.draft.question,
      target: entry.id,
      status: 'skipped',
      reason: '已排除，草稿保留',
    }
    try {
      result.target = await target(entry)
      if (!excluded.includes(entry.id)) {
        await publish(entry.draft)
        result.status = 'approved'
        result.reason = '已审核发布'
      }
    } catch (cause) {
      result.status = 'failed'
      result.reason = cause instanceof Error ? cause.message : String(cause)
    }
    results.push(result)
  }
  return results
}
