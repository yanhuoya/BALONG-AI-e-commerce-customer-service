import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { ReceptionTimer } from './timerEngine'
import type { TimerChore, TimerChoreEntry } from '../src/shared/contracts/timer'

/** The path is supplied only by the workspace owner, never by renderer commands. */
export function buildBlobTimer(options: {
  workspaceId: string
  directory: string
  timedTasksEnabled?: boolean
  capability?: (task: TimerChore) => string
  validateTask: (task: TimerChoreEntry) => void
}) {
  const storage = buildAutopilotShop(options.directory, 'reception-scheduler.json')
  return new ReceptionTimer({
    workspaceId: options.workspaceId,
    timedTasksEnabled: options.timedTasksEnabled,
    capability: options.capability,
    validateTask: options.validateTask,
    load: storage.load,
    save: storage.save,
  })
}

/** Only fixed domain filenames; never exposed to IPC. Domain constructors validate loaded data. */
export function buildAutopilotShop(
  directory: string,
  filename: 'reception-scheduler.json' | 'reception-rules.json',
) {
  const path = join(directory, filename)
  mkdirSync(directory, { recursive: true })
  return {
    load: (): unknown =>
      existsSync(path) ? JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')) : undefined,
    save: (state: unknown) => {
      const temporary = `${path}.${randomUUID()}.tmp`
      try {
        writeFileSync(temporary, JSON.stringify(state), {
          encoding: 'utf8',
          flag: 'wx',
          flush: true,
        })
        renameSync(temporary, path)
      } finally {
        rmSync(temporary, { force: true })
      }
    },
  }
}
