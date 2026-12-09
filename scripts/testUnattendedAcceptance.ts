import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { loadImage } from '@napi-rs/canvas'
import { build as bundleElectron } from 'esbuild'
import electron from 'electron'
import { build as bundleRenderer } from 'vite'
import { desktopAssembleChoice, developerPreloadChoice } from './electronBuildOptions.mjs'
import { mediaPictureType } from '../electron/knowledge/mediaDump.ts'

const checks = [
  'dom-receive:buyer-text-and-image',
  'dom-review:wait-for-buyer-page-with-photo',
  'dom-review:confirm-without-private-history',
  'dom-send:no-echo-no-retry',
  'business:qc-buyer-media-and-knowledge-card',
  'product:training-and-approved-reply',
]

async function run(executable: string, args: string[], timeout: number, env = process.env) {
  const child = spawn(executable, args, { stdio: 'inherit', windowsHide: true, env })
  await new Promise<void>((resolve, reject) => {
    const watchdog = setTimeout(() => {
      child.kill()
      reject(Error(`命令运行超时 ${path.basename(executable)} ${args[0]}`))
    }, timeout)
    child.once('error', (error) => {
      clearTimeout(watchdog)
      reject(error)
    })
    child.once('exit', (code, beacon) => {
      clearTimeout(watchdog)
      if (code === 0) resolve()
      else reject(Error(`命令失败 ${path.basename(executable)} ${args[0]} (${code ?? beacon})`))
    })
  })
}

async function confirmExportedPicture(directory: string, expectedTallyCount: number) {
  const entries = await readdir(directory, { withFileTypes: true })
  const images = entries.filter((entry) => entry.isFile() && /\.(png|jpe?g)$/i.test(entry.name))
  const failures: string[] = []
  for (const { name } of images) {
    try {
      const bytes = await readFile(path.join(directory, name))
      const mime = /\.png$/i.test(name) ? 'image/png' : 'image/jpeg'
      assert.equal(mediaPictureType(bytes), mime, '后缀与文件格式不符')
      const image = await loadImage(bytes)
      assert.ok(image.width && image.height, '图片尺寸无效')
    } catch (error) {
      failures.push(`${name} ${String(error)}`)
    }
  }
  for (const entry of entries) {
    if (!entry.isDirectory() && !path.extname(entry.name))
      failures.push(`${entry.name} 缺少文件后缀`)
  }
  if (images.length !== expectedTallyCount)
    failures.push(`预期 ${expectedTallyCount} 张 PNG/JPEG，找到 ${images.length} 张`)
  if (failures.length) throw Error(failures.join('\n'))
}

const args = process.argv.slice(2)
const expertiseOnly = args[0] === '--knowledge-only'
const [oldSetup, newSetup, exportedPicture, count, extra] = args
if (
  process.platform !== 'win32' ||
  (expertiseOnly && args.length !== 1) ||
  (!expertiseOnly &&
    (!oldSetup || !newSetup || extra || (exportedPicture && !/^[1-9]\d*$/.test(count ?? ''))))
) {
  throw Error(
    '用法：node scripts/testUnattendedAcceptance.ts --knowledge-only 或传入旧版安装包 新版安装包 [素材副本目录 图片张数]',
  )
}
const base = path.resolve('.local/artifacts/unattended-acceptance')
await mkdir(base, { recursive: true })
const outcomeDir = await mkdtemp(path.join(base, 'run-'))
const report: Array<{ test: string; passed: boolean; error?: string }> = []

async function check(test: string, action: () => Promise<void>) {
  try {
    await action()
    report.push({ test, passed: true })
  } catch (error) {
    report.push({ test, passed: false, error: String(error) })
  }
  await writeFile(path.join(outcomeDir, 'report.json'), JSON.stringify(report, null, 2))
}

await check(expertiseOnly ? '买家图片与知识接待回归' : '本机业务与素材库回归', async () => {
  const files = expertiseOnly
    ? ['无人值守图文接待.test.ts', '买家图片跨轮追问.test.ts']
    : (await readdir('tests')).filter(
        (file) => file.endsWith('.test.ts') && file !== '首页打开.test.ts',
      )
  await run(
    process.execPath,
    ['node_modules/vitest/vitest.mjs', 'run', ...files.map((file) => `tests/${file}`)],
    90000,
  )
})

await check('隔离 Electron 收发', async () => {
  const bundleRoot = path.join(outcomeDir, 'desktop')
  const appDir = path.join(bundleRoot, 'dist-electron')
  await mkdir(bundleRoot)
  await symlink(path.resolve('vendor'), path.join(bundleRoot, 'vendor'), 'junction')
  await symlink(path.resolve('src'), path.join(bundleRoot, 'src'), 'junction')
  await bundleRenderer({ build: { outDir: path.join(bundleRoot, 'dist') } })
  await bundleElectron(desktopAssembleChoice({ outdir: appDir }))
  await bundleElectron(developerPreloadChoice(appDir))
  const env = {
    ...process.env,
    BALONG_DESKTOP_CHECKS: checks.join(','),
    BALONG_SMOKE_DATA_DIR: path.join(outcomeDir, 'profile'),
  }
  delete (env as NodeJS.ProcessEnv).ELECTRON_RUN_AS_NODE
  delete (env as NodeJS.ProcessEnv).VITE_DEV_SERVER_URL
  await run(electron, [path.join(appDir, 'smoke.cjs')], 110000, env)
})

if (!expertiseOnly)
  await check('Windows Sandbox 覆盖升级与店铺向导重启', () =>
    run(process.execPath, ['scripts/testWindowsUpgrade.mjs', oldSetup, newSetup], 380000),
  )
if (exportedPicture) {
  await check('原素材副本逐张解码', () =>
    confirmExportedPicture(path.resolve(exportedPicture), Number(count)),
  )
}

console.table(report)
console.log(`汇总报告 ${path.join(outcomeDir, 'report.json')}`)
if (report.some(({ passed }) => !passed)) process.exitCode = 1
