import type { TimerRelay, TimerCommand, TimerStill } from '../src/shared/contracts/timer'

/** Merge this small whitelist into the existing contextBridge object. */
export function buildTimerPreload(
  summon: (channel: string, ...args: unknown[]) => Promise<unknown>,
): TimerRelay {
  return {
    schedulerSnapshot: (workspaceId) =>
      summon('scheduler:snapshot', workspaceId) as Promise<TimerStill>,
    schedulerExecute: (command: TimerCommand) =>
      summon('scheduler:execute', command) as Promise<TimerStill>,
  }
}
