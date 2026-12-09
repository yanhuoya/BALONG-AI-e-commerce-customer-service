import { compatibleUiPreference } from '../src/shared/platform/uiPreferences'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { IpcMain } from 'electron'
import { expect, it, vi } from 'vitest'
import { enlistCompatibleSummon } from '../electron/ipcCompatibility'
import { agentRingSchema } from '../src/shared/contracts/agent'
import { commandSchema, toDesktopAction } from '../src/shared/contracts/backend'
import { LedgeringLedger } from '../electron/ledgeringLedger'

it('uses the same IPC handler for the current and legacy channel names', () => {
  const registry: Pick<IpcMain, 'handle' | 'removeHandler'> = {
    handle: vi.fn(),
    removeHandler: vi.fn(),
  }
  const handler = vi.fn()
  const discard2 = enlistCompatibleSummon(registry, 'platform-learning:open-source', handler)

  expect(registry.handle).toHaveBeenCalledWith('platformLearning:openSource', handler)
  expect(registry.handle).toHaveBeenCalledWith('platform-learning:open-source', handler)

  discard2()
  expect(registry.removeHandler).toHaveBeenCalledWith('platformLearning:openSource')
  expect(registry.removeHandler).toHaveBeenCalledWith('platform-learning:open-source')
})

it('loads older reporting events and keeps their event fingerprints stable', () => {
  const directory = mkdtempSync(join(tmpdir(), 'balong-reporting-compat-'))
  try {
    const file = join(directory, 'ledger.json')
    const now = new Date(2026, 11, 7, 12).getTime()
    const at = now - 1_000
    const storeId = 'store1'
    const platform = 'sim-local'
    const key = createHash('sha256')
      .update(JSON.stringify([storeId, platform, 'buyer-message', 'message1']))
      .digest('hex')
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        observedSince: at,
        truncated: false,
        events: [{ key, kind: 'buyer-message', at, simulated: true }],
      }),
    )
    const ledger = new LedgeringLedger(file, () => now)
    expect(ledger.report(at, now).simulated.buyerMessage).toBe(1)
    expect(ledger.record({ id: 'message1', storeId, platform, at, kind: 'buyerMessage' })).toBe(
      false,
    )
    expect(ledger.record({ id: 'message2', storeId, platform, at, kind: 'buyerMessage' })).toBe(
      true,
    )
    expect(
      JSON.parse(readFileSync(file, 'utf8')).events.map((event: { kind: string }) => event.kind),
    ).toEqual(['buyer-message', 'buyer-message'])
    expect(new LedgeringLedger(file, () => now).report(at, now).simulated.buyerMessage).toBe(2)
  } finally {
    rmSync(directory, { recursive: true })
  }
})

it('accepts current and previous agent tool names using the same strict argument schema', () => {
  expect(agentRingSchema.parse({ tool: 'balong_status', args: {} })).toEqual({
    tool: 'balongStatus',
    args: {},
  })
  expect(agentRingSchema.parse({ tool: 'balongStatus', args: {} }).tool).toBe('balongStatus')
  expect(agentRingSchema.safeParse({ tool: 'balong_status', args: { extra: 1 } }).success).toBe(
    false,
  )
})

it('validates both desktop command spellings before calling the legacy runtime', () => {
  const workspaceId = '00000000-0000-4000-8000-000000000001'
  const action = toDesktopAction('add-store')
  expect(action).toBe('addStore')
  expect(commandSchema.parse({ workspaceId, action }).action).toBe('add-store')
  expect(commandSchema.parse({ workspaceId, action: 'add-store' }).action).toBe('add-store')
  expect(commandSchema.safeParse({ workspaceId, action: 'unknownAction' }).success).toBe(false)
})

it('preserves older onboarding checkpoints and keeps both versions in sync', () => {
  const suffix = 'v2:"compatibilityStore"'
  const oldTokenKey = 'shop-onboarding-progress:' + suffix
  const newTokenKey = 'shopOnboardingProgress:' + suffix
  try {
    localStorage.setItem(oldTokenKey, 'old')
    const preference = compatibleUiPreference('shopOnboardingProgress', suffix)
    expect(preference.read()).toBe('old')
    preference.write('current')
    expect(localStorage.getItem(oldTokenKey)).toBe('current')
    expect(localStorage.getItem(newTokenKey)).toBe('current')
    preference.remove()
    expect(preference.read()).toBeNull()
    expect(localStorage.getItem(oldTokenKey)).toBeNull()
    expect(localStorage.getItem(newTokenKey)).toBeNull()
  } finally {
    localStorage.removeItem(oldTokenKey)
    localStorage.removeItem(newTokenKey)
  }
})
