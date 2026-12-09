import type { TimerRelay } from '../../../shared/contracts/timer'
import { getDesktop } from '@/shared/platform/desktop'
import { useEngineShop } from '../../../shared/state/engine'
export function getTimerWorkspaceIdent(): string {
  return useEngineShop().snapshot.workspaceId
}

/** Main UI remains explicit about missing preload wiring and browser preview. */
export function getTimerService(): TimerRelay | undefined {
  const desktop = getDesktop()
  if (!desktop.isElectron || !('schedulerSnapshot' in desktop) || !('schedulerExecute' in desktop))
    return undefined
  if (
    typeof desktop.schedulerSnapshot !== 'function' ||
    typeof desktop.schedulerExecute !== 'function'
  )
    return undefined
  return desktop as typeof desktop & TimerRelay
}
