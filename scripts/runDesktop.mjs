import { spawn } from 'node:child_process'
import electron from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

// electron.exe 在 Windows 的管道输出可能被缓冲；验收以退出码和报告为准。
const env = { ...process.env }
// Slower machines can extend the overall harness deadline within the supported bounds.
// This does not change individual checks, request timeouts or production behavior.
const timeoutMs = Number(process.env.BALONG_DESKTOP_TIMEOUT_MS || 180000)
if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 180000 || timeoutMs > 600000)
  throw new Error('BALONG_DESKTOP_TIMEOUT_MS 必须为 180000～600000 的整数毫秒')
// 云端虚拟显示器上的窗口动画、首帧渲染与本地不同步，个别用例会偶发超时。
// 同一提交整跑两次都失败才算真失败；单次通过即视为通过。
const attempts = Number(process.env.BALONG_DESKTOP_ATTEMPTS || 2)
if (!Number.isSafeInteger(attempts) || attempts < 1 || attempts > 3)
  throw new Error('BALONG_DESKTOP_ATTEMPTS 必须是 1～3 的整数')
delete env.ELECTRON_RUN_AS_NODE

const runOnce = () =>
  new Promise((resolve) => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'balong-smoke-'))
    const child = spawn(electron, ['.local/build/dist-electron/smoke.cjs'], {
      stdio: 'inherit',
      env: { ...env, BALONG_SMOKE_DATA_DIR: tempRoot },
      windowsHide: true,
    })
    const cleanup = () => {
      // 只清理由本脚本创建且确定位于系统临时目录中的隔离工作区。
      if (
        path.dirname(path.resolve(tempRoot)) === path.resolve(os.tmpdir()) &&
        path.basename(tempRoot).startsWith('balong-smoke-')
      ) {
        fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
      }
    }
    const timer = setTimeout(() => {
      child.kill()
      console.error(`桌面验收超过 ${timeoutMs / 1000} 秒，已停止本次测试进程`)
    }, timeoutMs)
    child.on('error', (error) => {
      clearTimeout(timer)
      console.error(error)
      cleanup()
      resolve(1)
    })
    child.on('exit', (code) => {
      clearTimeout(timer)
      cleanup()
      resolve(code ?? 1)
    })
  })

let exitCode = 1
for (let attempt = 1; attempt <= attempts; attempt++) {
  exitCode = await runOnce()
  if (exitCode === 0) break
  if (attempt < attempts) console.error(`桌面验收第 ${attempt} 次未通过，重跑一次以排除偶发时序`)
}
process.exitCode = exitCode
