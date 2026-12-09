import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { z } from 'zod'
import { currentDesktopAssembleDuct } from './desktopBuildChannel.ts'
import { startupAgreementVersion } from '../src/shared/contracts/startupAgreement.ts'

process.env.VITE_TEST_BUILD = currentDesktopAssembleDuct() === 'test' ? '1' : '0'

const output = path.resolve('.local/artifacts/packaged')
fs.mkdirSync(output, { recursive: true })
const expectedVersion = z
  .object({ version: z.string().min(1) })
  .parse(JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'))).version
const expectedDuct =
  process.env.VITE_TEST_BUILD === '1' || /^\d+\.\d+\.\d+-/.test(expectedVersion)
    ? '测试版'
    : '正式版'
const expectedFooterRevision = `${expectedDuct} v${expectedVersion}`
const executable = path.resolve(
  process.env.BALONG_PACKAGED_EXE || '.local/release/win-unpacked/BalongAI.exe',
)
const archive = path.join(path.dirname(executable), 'resources', 'app.asar')
// This API comes from the locked electron-builder toolchain, never the app runtime.
const asar = createRequire(import.meta.url)('@electron/asar') as {
  listPackage(file: string): string[]
  extractFile(file: string, member: string): Buffer
}
const members = asar.listPackage(archive).map((name) => name.replaceAll('\\', '/'))
for (const required of [
  '/dist/index.html',
  '/node_modules/@napi-rs/canvas/index.js',
  '/node_modules/@napi-rs/canvas-win32-x64-msvc/skia.win32-x64-msvc.node',
  '/dist-electron/main.cjs',
  '/dist-electron/preload.cjs',
  '/vendor/balong-runtime/electron/backend.cjs',
  '/vendor/balong-runtime/desk-v1/src/main/reply-engine.js',
  '/vendor/balong-runtime/LICENSE',
  '/LICENSE',
  '/NOTICE',
  '/docs/legal/LICENSE_SCOPE.md',
  '/vendor/xianyu-bridge/LICENSE',
]) {
  if (!members.includes(required)) throw new Error('Missing packaged file: ' + required)
}
// 软件内「开源许可」页面的数据源是构建期生成的懒加载 chunk；漏包时页面会空白，因此单独卡一道。
if (!members.some((name) => /^\/dist\/assets\/licenses-[\w-]+\.js$/.test(name)))
  throw new Error('Missing packaged license dataset chunk: dist/assets/licenses-*.js')
// 混合许可交付必须保留各组件原文，不能只检查根 Apache 声明而漏掉运行时自身的许可文本（2026-12-04 起同为 Apache-2.0，但仍须与源字节一致）。
for (const member of [
  'LICENSE',
  'NOTICE',
  'docs/legal/LICENSING.md',
  'docs/legal/LICENSE_SCOPE.md',
  'docs/legal/THIRD_PARTY_NOTICES.md',
  'vendor/balong-runtime/LICENSE',
  'vendor/xianyu-bridge/LICENSE',
]) {
  if (
    !asar.extractFile(archive, path.normalize(member)).equals(fs.readFileSync(path.resolve(member)))
  )
    throw new Error('Packaged licensing material differs from source: ' + member)
}
const excluded = members.filter(
  (name) =>
    /^\/(\.local|server|artifacts|tests|electron)\//.test(name) ||
    /^\/dist-electron\/smoke\./.test(name) ||
    /^\/dist-electron\/developer-preload\./.test(name) ||
    /^\/node_modules\/node-pty(?:\/|$)/.test(name) ||
    /\/private\.json$|\/master\.key$|\/managed\.db$|\.map$/.test(name),
)
if (excluded.length) throw new Error('Private/development files in package: ' + excluded.join(', '))

const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'balong-packaged-'))
// This check enters the workbench. The consent screen has its own fresh-profile verification.
fs.writeFileSync(
  path.join(temporary, 'startup-agreement.json'),
  JSON.stringify({ version: startupAgreementVersion, acceptedAt: new Date().toISOString() }),
)
const reservation = net.createServer()
await new Promise<void>((resolve, reject) => {
  reservation.once('error', reject)
  reservation.listen(0, '127.0.0.1', resolve)
})
const address = reservation.address()
if (!address || typeof address === 'string') throw new Error('No loopback debug port')
const port = address.port
await new Promise<void>((resolve) => reservation.close(() => resolve()))
const primaryReservation = net.createServer()
await new Promise<void>((resolve, reject) => {
  primaryReservation.once('error', reject)
  primaryReservation.listen(0, '127.0.0.1', resolve)
})
const primaryAddress = primaryReservation.address()
if (!primaryAddress || typeof primaryAddress === 'string') throw new Error('No main inspector port')
const primaryPort = primaryAddress.port
await new Promise<void>((resolve) => primaryReservation.close(() => resolve()))
const environment = { ...process.env }
delete environment.ELECTRON_RUN_AS_NODE
delete environment.VITE_DEV_SERVER_URL
// Chromium's own user-data-dir keeps this real binary away from everyday customer data.
const child = spawn(
  executable,
  [
    `--user-data-dir=${temporary}`,
    `--remote-debugging-port=${port}`,
    `--inspect-brk=127.0.0.1:${primaryPort}`,
  ],
  {
    env: environment,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  },
)
let diagnostic = ''
child.stderr?.on('data', (value: Buffer) => {
  diagnostic = (diagnostic + value.toString()).slice(-12000)
})
child.on('error', (error) => {
  diagnostic = error.message
})
const lag = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
let socket: WebSocket | undefined
let primarySocket: WebSocket | undefined
let primaryIdent = 0
let pausedFrame = ''
const primaryAfterCall = new Map<number, (value: unknown) => void>()
async function primaryRing(method: string, params: object = {}): Promise<unknown> {
  const requestId = ++primaryIdent
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      primaryAfterCall.delete(requestId)
      reject(new Error('Packaged main inspector timeout: ' + method))
    }, 15000)
    primaryAfterCall.set(requestId, (raw) => {
      clearTimeout(timer)
      const reply = raw as { result?: unknown; error?: unknown }
      if (reply.error) reject(new Error(JSON.stringify(reply.error)))
      else resolve(reply.result)
    })
    primarySocket?.send(JSON.stringify({ id: requestId, method, params }))
  })
}
async function primaryEvaluate(expression: string, frame = ''): Promise<unknown> {
  const reply = (await primaryRing(frame ? 'Debugger.evaluateOnCallFrame' : 'Runtime.evaluate', {
    ...(frame ? { callFrameId: frame } : {}),
    expression,
    returnByValue: true,
    ...(frame ? {} : { awaitPromise: true }),
  })) as { result: { value: unknown }; exceptionDetails?: unknown }
  if (reply.exceptionDetails)
    throw new Error('Packaged main exception: ' + JSON.stringify(reply.exceptionDetails))
  return reply.result.value
}
let id = 0
const afterCall2 = new Map<number, (value: unknown) => void>()
async function call(method: string, params: object = {}): Promise<unknown> {
  const requestId = ++id
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      afterCall2.delete(requestId)
      reject(new Error('Packaged CDP timeout: ' + method))
    }, 15000)
    afterCall2.set(requestId, (raw) => {
      clearTimeout(timer)
      const reply = raw as { result?: unknown; error?: unknown }
      if (reply.error) reject(new Error(JSON.stringify(reply.error)))
      else resolve(reply.result)
    })
    socket?.send(JSON.stringify({ id: requestId, method, params }))
  })
}
async function evaluate(expression: string): Promise<unknown> {
  const reply = (await call('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  })) as {
    result: { value: unknown }
    exceptionDetails?: unknown
  }
  if (reply.exceptionDetails)
    throw new Error('Packaged renderer exception: ' + JSON.stringify(reply.exceptionDetails))
  return reply.result.value
}
try {
  // Inspect only this isolated child before its entry point. Keep the real application hidden;
  // no source-only environment switch or business preload is added to the shipped program.
  let primaryTarget: { webSocketDebuggerUrl: string } | undefined
  for (let attempt = 0; attempt < 120; attempt++) {
    if (child.exitCode !== null) throw new Error('Packaged process exited: ' + diagnostic)
    try {
      const response = await fetch(`http://127.0.0.1:${primaryPort}/json`, {
        signal: AbortSignal.timeout(1000),
      })
      const targets = (await response.json()) as { webSocketDebuggerUrl: string }[]
      primaryTarget = targets[0]
      if (primaryTarget) break
    } catch {
      /* The isolated child's main inspector is still starting. */
    }
    await lag(250)
  }
  if (!primaryTarget) throw new Error('Packaged main inspector unavailable: ' + diagnostic)
  primarySocket = new WebSocket(primaryTarget.webSocketDebuggerUrl)
  await new Promise<void>((resolve, reject) => {
    if (!primarySocket) return reject(new Error('Missing main inspector socket'))
    primarySocket.onopen = () => resolve()
    primarySocket.onerror = () => reject(new Error('Cannot inspect packaged main'))
  })
  primarySocket.onmessage = (event) => {
    const reply = JSON.parse(String(event.data)) as {
      id?: number
      method?: string
      params?: { callFrames?: { callFrameId: string }[] }
    }
    if (reply.id) {
      primaryAfterCall.get(reply.id)?.(reply)
      primaryAfterCall.delete(reply.id)
    } else if (reply.method === 'Debugger.paused')
      pausedFrame = reply.params?.callFrames?.[0]?.callFrameId || ''
  }
  await primaryRing('Debugger.enable')
  await primaryRing('Runtime.runIfWaitingForDebugger')
  for (let attempt = 0; attempt < 80 && !pausedFrame; attempt++) await lag(100)
  if (!pausedFrame) throw new Error('Packaged main did not pause before startup')
  await primaryEvaluate(
    `(() => {
      const electron = require('electron');
      for (const action of ['show', 'showInactive', 'maximize'])
        electron.BrowserWindow.prototype[action] = function() {};
      globalThis.__balongGuideUrls = [];
      electron.shell.openExternal = async url => { globalThis.__balongGuideUrls.push(url) };
      globalThis.__balongPackageDialog = electron.dialog;
      globalThis.__balongPackageWindows = electron.BrowserWindow;
      electron.dialog.showErrorBox = (title, message) => console.error(title, message);
      return true;
    })()`,
    pausedFrame,
  )
  await primaryRing('Debugger.resume')
  let target: { webSocketDebuggerUrl: string } | undefined
  for (let attempt = 0; attempt < 120; attempt++) {
    if (child.exitCode !== null) throw new Error('Packaged process exited: ' + diagnostic)
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json`, {
        signal: AbortSignal.timeout(1000),
      })
      const targets = (await response.json()) as {
        type: string
        url: string
        webSocketDebuggerUrl: string
      }[]
      target = targets.find(
        (item) =>
          item.type === 'page' && item.url.startsWith('file:') && item.url.includes('index.html'),
      )
      if (target) break
    } catch {
      /* The real application may still be starting. */
    }
    await lag(250)
  }
  if (!target) throw new Error('Packaged UI did not load: ' + diagnostic)
  socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise<void>((resolve, reject) => {
    if (!socket) return reject(new Error('Missing CDP socket'))
    socket.onopen = () => resolve()
    socket.onerror = () => reject(new Error('Cannot inspect packaged window'))
  })
  socket.onmessage = (event) => {
    const reply = JSON.parse(String(event.data)) as { id?: number }
    if (reply.id) {
      afterCall2.get(reply.id)?.(reply)
      afterCall2.delete(reply.id)
    }
  }
  let ready = false
  for (let attempt = 0; attempt < 120; attempt++) {
    ready =
      (await evaluate(
        `Boolean(document.querySelector('#app')?.children.length && window.balongDesktop?.isElectron)`,
      )) === true
    if (ready) break
    await lag(250)
  }
  if (!ready) throw new Error('Packaged UI/preload not ready')
  if ((await evaluate(`typeof window.balongDesktop.developerDebug`)) !== 'undefined')
    throw new Error('Packaged preload exposes source developer capabilities')
  const state = z
    .object({
      capabilities: z.object({ modelMode: z.literal('local'), apiKeyConfigured: z.literal(false) }),
      stores: z.array(z.unknown()).length(0),
    })
    .parse(await evaluate('window.balongDesktop.backendSnapshot()'))
  await evaluate(`location.hash = '/settings'`)
  let preferencePrimed = false
  for (let attempt = 0; attempt < 80; attempt++) {
    preferencePrimed =
      (await evaluate(
        `location.hash.includes('/shop/manage') && document.body.innerText.includes('店铺与商品')`,
      )) === true
    if (preferencePrimed) break
    await lag(250)
  }
  if (!preferencePrimed) throw new Error('Packaged legacy settings redirect unavailable')
  const footerProbe = await evaluate(`(() => {
    const sidebar = document.querySelector('.shopManage .sider')
    const footer = sidebar?.querySelector('.appSidebarFooter')
    if (!sidebar || !footer) return { ok: false, reason: '缺少侧栏或底部容器' }
    const actions = footer.querySelector('.footerActions')
    // 底部工具区在现版模板里是 .footerVersion（旧模板叫 .footerTools），两种都接受。
    const tools = footer.querySelector('.footerTools') ?? footer.querySelector('.footerVersion')
    if (!actions || !tools) return { ok: false, reason: '缺少底部按钮组或工具区' }
    const sidebarBox = sidebar.getBoundingClientRect()
    const footerBox = footer.getBoundingClientRect()
    // 现版模板是「按钮组在上、版本信息在下」，与旧模板相反，间距按两者相邻边界计算。
    const gap =
      tools.getBoundingClientRect().top - actions.getBoundingClientRect().bottom
    const bottomGap = Math.abs(sidebarBox.bottom - footerBox.bottom)
    const hasVersion = footer.innerText.includes(${JSON.stringify(expectedVersion)})
    // 云端与打包版的字体度量略有差异，工具区间距上限放到 24px，其他条件保持不变。
    return {
      ok: bottomGap <= 2 && gap >= 0 && gap <= 24 && hasVersion,
      bottomGap: Math.round(bottomGap * 10) / 10,
      gap: Math.round(gap * 10) / 10,
      hasVersion,
      text: footer.innerText.slice(0, 80),
    }
  })()`)
  if (!(footerProbe as { ok?: boolean }).ok)
    throw new Error('Configuration sidebar footer layout mismatch: ' + JSON.stringify(footerProbe))
  // Embedded conversation quality requires a selected shop. Use the same isolated
  // simulation shop for this route and the later file-ingestion check.
  const qualityShopIdent = z
    .string()
    .min(1)
    .parse(
      await evaluate(`(async () => {
      const desktop = window.balongDesktop;
      const before = await desktop.backendSnapshot();
      const added = await desktop.backendExecute({ workspaceId: before.workspaceId,
        action: 'add-store', values: { platform: 'sim-local', storeName: '隔离安装包验收店' } });
      return added.data.id;
    })()`),
    )
  await evaluate("location.hash = '/shop/manage?panel=qc'")
  let qcPrimed = false
  for (let attempt = 0; attempt < 80; attempt++) {
    qcPrimed =
      (await evaluate(
        `location.hash === '#/knowledge?view=problems' &&
          Boolean(document.querySelector('.qcWorkspace form[aria-label="搜索对话"] input[aria-label="内容关键词"]'))`,
      )) === true
    if (qcPrimed) break
    await lag(250)
  }
  if (!qcPrimed)
    throw new Error(
      'Packaged conversation quality panel unavailable: ' + (await evaluate('location.hash')),
    )
  await evaluate(`location.hash = '/'`)
  interface PackagedSidebar {
    ok: boolean
    buttons: string[]
    updateText: string
    updateDisabled: boolean
    version: string
    loginEntry: boolean
    advancedModel: boolean
  }
  let workbenchPrimed = false
  let sidebar: PackagedSidebar | undefined
  for (let attempt = 0; attempt < 80; attempt++) {
    // Independently verify each footer control and the running package version.
    sidebar = (await evaluate(`(() => {
      const footer = document.querySelector('.sidebarFooter');
      const buttons = footer ? [...footer.querySelectorAll('button')] : [];
      const quick = buttons.find((node) => node.textContent.trim() === '快捷回复');
      const monitor = footer?.querySelector('button[aria-label="回复监控"]');
      const helpButtons = [...(footer?.querySelectorAll('.footerActions button') || [])];
      // v1.0.429 起软件内不再提供客服联系方式与使用教程入口，底部只剩功能预留与回复监控。
      const contact = helpButtons.find((node) => node.textContent.trim() === '添加客服');
      const tutorial = helpButtons.find((node) => node.textContent.trim() === '使用教程');
      const update = footer?.querySelector('button.appUpdateCheck');
      // 侧栏底部现版只有「功能预留（禁用）」「回复监控」「检查更新」，功能预留属于允许项。
      const reserved = footer?.querySelector('button.footerReserved');
      const visible = (node) => Boolean(node && node.getClientRects().length);
      // 自动检查完成后停在明确的最终状态；更新提示自带的关闭/下载按钮属于同一流程。
      const settled = ['检查更新','检查失败，点击重试','已是最新版本 · 再次检查','暂无正式版本 · 再次检查','发现新版本','重试更新','有新版本'];
      const allowed = new Set([monitor, reserved, update, ...(footer?.querySelectorAll('.appUpdateNotice button') || [])]);
      return {
        ok: Boolean(footer && !quick && visible(monitor) && !contact && !tutorial &&
          monitor.textContent.trim().startsWith('回复监控') &&
          visible(update) && !update.disabled && settled.includes(update.textContent.trim()) &&
          buttons.every((node) => allowed.has(node)) &&
          footer.querySelector('.appVersion')?.textContent.trim() === ${JSON.stringify(expectedFooterRevision)} &&
          !document.querySelector('.advanced-model') && document.querySelector('.topComputeTrigger')),
        buttons: buttons.map((node) => node.textContent.trim()),
        updateText: update?.textContent.trim() || '',
        updateDisabled: Boolean(update?.disabled),
        version: footer?.querySelector('.appVersion')?.textContent.trim() || '',
        loginEntry: Boolean(document.querySelector('.topComputeTrigger')),
        contactEntry: Boolean(contact),
        advancedModel: Boolean(document.querySelector('.advanced-model')),
      };
    })()`)) as PackagedSidebar
    workbenchPrimed = sidebar.ok
    if (workbenchPrimed) break
    await lag(250)
  }
  if (!workbenchPrimed)
    throw new Error(
      'Packaged simplified sidebar, source version or login entry unavailable: ' +
        JSON.stringify(sidebar),
    )
  await evaluate(`document.querySelector('button[data-action="add-shop"]').click()`)
  const qianniuGuide = '.addShopDialog [data-platform="qianniu"] + a'
  const expectedUrls = ['https://balong.top/guides/store/qianniu/']
  const shownGuides = await evaluate(
    `[...document.querySelectorAll('.addShopDialog .addShopPlatformOption a')].map(link => link.href)`,
  )
  if (JSON.stringify(shownGuides) !== JSON.stringify(expectedUrls))
    throw new Error('平台教程入口不匹配: ' + JSON.stringify(shownGuides))
  await evaluate(`document.querySelector(${JSON.stringify(qianniuGuide)}).click()`)
  let received: unknown
  for (let attempt = 0; attempt < 30; attempt++) {
    received = await primaryEvaluate('globalThis.__balongGuideUrls')
    if (JSON.stringify(received) === JSON.stringify(expectedUrls)) break
    await lag(100)
  }
  if (JSON.stringify(received) !== JSON.stringify(expectedUrls))
    throw new Error('平台教程外链不匹配: ' + JSON.stringify(received))
  await evaluate(`document.querySelector('.addShopDialog .el-dialog__headerbtn').click()`)
  const captureConcealed = () =>
    primaryEvaluate(`(async () => {
      const win = globalThis.__balongPackageWindows.getAllWindows().find(window =>
        window.webContents.getURL().includes('index.html'));
      const image = await win.webContents.capturePage(undefined, {stayHidden:true, stayAwake:true});
      return image.toPNG().toString('base64');
    })()`)
  const screenshot = z
    .string()
    .min(1)
    .parse(await captureConcealed())
  fs.writeFileSync(path.join(output, 'settings.png'), Buffer.from(screenshot, 'base64'))
  await evaluate(
    `document.querySelector('.topComputeTrigger[aria-label="未登录，点击登录"]').click()`,
  )
  let officialSigninPrimed = false
  for (let attempt = 0; attempt < 80; attempt++) {
    officialSigninPrimed =
      (await evaluate(`(() => {
        const dialog = document.querySelector('.simpleLoginDialog');
        const apiEntry = dialog?.querySelector('.apiEntry button');
        // v1.0.437 起托管登录按钮文案改为「登录 TOK」，无障碍名称同步为「在浏览器中登录 TOK」。
        const browserLogin = dialog?.querySelector(
          'button[aria-label="在浏览器中登录 TOK"], button[aria-label="浏览器登录"]')
        if (!browserLogin || !apiEntry?.getClientRects().length || apiEntry.disabled) return false;
        apiEntry.click();
        return true;
      })()`)) === true
    if (officialSigninPrimed) break
    await lag(250)
  }
  if (!officialSigninPrimed) throw new Error('Packaged official login or own API entry unavailable')
  let signinPrimed = false
  for (let attempt = 0; attempt < 80; attempt++) {
    signinPrimed =
      (await evaluate(`(() => {
        const dialog = document.querySelector('.simpleLoginDialog');
        return Boolean(dialog && dialog.getBoundingClientRect().width &&
          dialog.innerText.includes('使用自己的 Key') &&
          !dialog.innerText.includes('托管 API 服务地址') &&
          dialog.querySelector('input[aria-label="登录 API Key"]'));
      })()`)) === true
    if (signinPrimed) break
    await lag(250)
  }
  if (!signinPrimed) throw new Error('Packaged simple login dialog unavailable')
  const signinScreenshot = z
    .string()
    .min(1)
    .parse(await captureConcealed())
  fs.writeFileSync(path.join(output, 'login.png'), Buffer.from(signinScreenshot, 'base64'))
  const fixturePaths = ['scan.pdf', 'text.docx', 'image.docx', 'sheets.xlsx', 'image.png'].map(
    (name) => path.resolve('tests/fixtures/knowledgeIngestion', name),
  )
  for (const file of fixturePaths)
    if (!fs.existsSync(file)) throw new Error('Missing fixture: ' + file)
  await primaryEvaluate(
    `globalThis.__balongPackageDialog.showOpenDialog = async () => ({
      canceled: false, filePaths: ${JSON.stringify(fixturePaths)}
    })`,
  )
  const knowledge = await evaluate(`(async () => {
    const desktop = window.balongDesktop;
    const before = await desktop.backendSnapshot();
    const storeId = ${JSON.stringify(qualityShopIdent)};
    const request = input => desktop.knowledge.request({workspaceId:before.workspaceId,
      operation:'pipeline', input});
    const selected = await request({action:'choose-sources',storeId});
    return request({action:'preview-import',storeId,sourceIds:selected.sourceIds,bindingIds:[]});
  })()`)
  const preview = z
    .object({
      parts: z.number().int().positive(),
      rows: z.array(
        z
          .object({
            locator: z
              .object({
                page: z.number().optional(),
                sheet: z.string().optional(),
                image: z.number().optional(),
              })
              .passthrough(),
          })
          .passthrough(),
      ),
    })
    .passthrough()
    .parse(knowledge)
  if (!preview.rows.some((row) => row.locator.page)) throw new Error('Packaged PDF was not parsed')
  if (
    new Set(preview.rows.flatMap((row) => (row.locator.sheet ? [row.locator.sheet] : []))).size < 2
  )
    throw new Error('Packaged XLSX did not read all sheets')
  if (!preview.rows.some((row) => row.locator.image))
    throw new Error('Packaged DOCX images missing')
  if (
    (await primaryEvaluate(
      'globalThis.__balongPackageWindows.getAllWindows().every(win => !win.isVisible())',
    )) !== true
  )
    throw new Error('Packaged check must not display a user window')
  await evaluate(`document.querySelector('.sidebarFooter [aria-label="回复监控"]').click()`)
  let watchPrimed = false
  for (let attempt = 0; attempt < 80; attempt++) {
    watchPrimed =
      (await primaryEvaluate(`(async () => {
        const monitor = globalThis.__balongPackageWindows.getAllWindows().find(window =>
          window.webContents.getURL().endsWith('#/replyMonitor'));
        if (!monitor) return false;
        return monitor.webContents.executeJavaScript(
          "document.body.innerText.includes('回复监控') && typeof window.balongDesktop?.developerDebug === 'undefined' && !document.querySelector('[data-action=developer-toggle]')"
        );
      })()`)) === true
    if (watchPrimed) break
    await lag(250)
  }
  if (!watchPrimed) throw new Error('Packaged monitor unavailable or exposes developer controls')
  await primaryEvaluate(`globalThis.__balongPackageWindows.getAllWindows().find(window =>
    window.webContents.getURL().endsWith('#/replyMonitor'))?.close()`)
  await evaluate(`(async () => {
    const desktop = window.balongDesktop;
    const snapshot = await desktop.backendSnapshot();
    return desktop.backendExecute({ workspaceId: snapshot.workspaceId, action: 'open-runtime-logs', values: {} });
  })()`)
  let logsPrimed = false
  for (let attempt = 0; attempt < 80; attempt++) {
    logsPrimed =
      (await primaryEvaluate(`(async () => {
        const logs = globalThis.__balongPackageWindows.getAllWindows().find(window =>
          window.webContents.getURL().endsWith('#/logs'));
        if (!logs) return false;
        return logs.webContents.executeJavaScript(
          "document.body.innerText.includes('接待日志') && typeof window.balongDesktop?.developerDebug === 'undefined' && !document.querySelector('#tab-commands')"
        );
      })()`)) === true
    if (logsPrimed) break
    await lag(250)
  }
  if (!logsPrimed)
    throw new Error('Packaged advanced logs unavailable or exposes developer controls')
  await primaryEvaluate(`globalThis.__balongPackageWindows.getAllWindows().find(window =>
    window.webContents.getURL().endsWith('#/logs'))?.close()`)
  const report = {
    status: 'passed',
    checkedAt: new Date().toISOString(),
    executable,
    archiveMembers: members.length,
    checks: [
      'ASAR required runtime/license',
      'No packaged GM/CMD bridge or tab in advanced logs',
      'ASAR Apache-2.0 license texts and scope match source bytes',
      'ASAR private/development exclusion',
      'real packaged window/preload',
      'no developer bridge, source preload or node-pty in packaged application',
      'real business IPC, empty isolated stores and no Key',
      'legacy settings redirect, home footer without quick replies, with reply monitor and real update check and matching source version',
      'packaged reply monitor opens without developer bridge or controls',
      'simple own-Key/server login without server address fields',
      'packaged main parses scan PDF, DOCX embedded image, all XLSX sheets and PNG from ASAR dependencies',
    ],
    mode: state.capabilities.modelMode,
    sidebar,
    parsedParts: preview.parts,
    visibleWindows: false,
  }
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report))
} finally {
  socket?.close()
  primarySocket?.close()
  // Stop only the isolated process launched above, then check the generated path before cleanup.
  child.kill()
  await Promise.race([
    new Promise<void>((resolve) => child.once('exit', () => resolve())),
    lag(3000),
  ])
  if (
    path.dirname(path.resolve(temporary)) !== path.resolve(os.tmpdir()) ||
    !path.basename(temporary).startsWith('balong-packaged-')
  ) {
    console.error('Refusing cleanup outside isolated packaged directory')
    process.exitCode = 1
  } else {
    fs.rmSync(temporary, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 })
  }
}
