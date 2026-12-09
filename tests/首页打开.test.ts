import { spawn } from 'node:child_process'
import { test, expect } from 'vitest'

test('桌面应用能正常打开工作台首页', async () => {
  const npmExecRoute = process.env.npm_execpath
  const command = npmExecRoute ? process.execPath : process.platform === 'win32' ? 'npm.cmd' : 'npm'
  const args = npmExecRoute ? [npmExecRoute, 'run', 'test:desktop'] : ['run', 'test:desktop']
  const result = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
    (resolve, reject) => {
      const child = spawn(command, args, {
        cwd: process.cwd(),
        env: { ...process.env, BALONG_DESKTOP_CHECKS: 'dashboard' },
        stdio: 'inherit',
        windowsHide: true,
        shell: !npmExecRoute && process.platform === 'win32',
      })
      child.once('error', reject)
      child.once('exit', (code, beacon) => resolve({ code, signal: beacon }))
    },
  )
  expect(result).toEqual({ code: 0, signal: null })
}, 300_000)
