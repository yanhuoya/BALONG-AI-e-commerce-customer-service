import type { ExpertiseErrand } from './contracts/expertise'

/** Work needing user recovery must not be hidden behind terminal history. */
export function isRecoverableExpertiseErrand(job: Pick<ExpertiseErrand, 'status' | 'progress'>) {
  return (
    ['queued', 'running', 'paused', 'needs-confirmation'].includes(job.status) ||
    (job.status === 'failed' &&
      (job.progress.total === null || job.progress.completed < job.progress.total))
  )
}
