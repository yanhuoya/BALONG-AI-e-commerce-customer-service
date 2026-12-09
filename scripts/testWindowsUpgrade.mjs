import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:net'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const guestRoot = 'C:\\BalongUpgrade'
const reportFile = 'report.json'
const storeName = '覆盖升级验收店'
const question = '覆盖升级后还能读取这条知识吗？'
const answer = '可以，读取的是旧版创建的内容。'
const onboardingName = '向导重启验收店'

async function poll(action, timeout, message) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    const result = await action()
    if (result) return result
    await delay(250)
  }
  throw Error(message)
}

async function cdp(target) {
  const socket = new WebSocket(target)
  await Promise.race([
    new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true })
      socket.addEventListener('error', () => reject(Error('无法连接验收进程')), { once: true })
    }),
    delay(5000, null, { ref: false }).then(() => {
      throw Error('验收连接超时')
    }),
  ])
  let sequence = 0
  const pending = new Map()
  const state = { callFrame: '' }
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data)
    if (message.method === 'Debugger.paused')
      state.callFrame = message.params.callFrames[0].callFrameId
    pending.get(message.id)?.(message)
  })
  function call(method, params = {}, timeout = 12000) {
    return new Promise((resolve, reject) => {
      const id = ++sequence
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(Error(`验收指令超时 ${method}`))
      }, timeout)
      pending.set(id, (message) => {
        clearTimeout(timer)
        pending.delete(id)
        if (message.error) reject(Error(message.error.message))
        else resolve(message.result)
      })
      socket.send(JSON.stringify({ id, method, params }))
    })
  }
  async function evaluate(expression, callFrameId, timeout) {
    const result = await call(
      callFrameId ? 'Debugger.evaluateOnCallFrame' : 'Runtime.evaluate',
      {
        expression,
        returnByValue: true,
        ...(callFrameId ? { callFrameId } : { awaitPromise: true }),
      },
      timeout,
    )
    if (result.exceptionDetails)
      throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
    return result.result?.value
  }
  return { call, evaluate, state, close: () => socket.close() }
}

async function reservePort() {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  await new Promise((resolve) => server.close(resolve))
  return port
}

async function targets(port, endpoint) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/${endpoint}`, {
      signal: AbortSignal.timeout(1000),
    })
    return response.ok ? await response.json() : []
  } catch {
    return []
  }
}

async function openApp(exe, profile, image, version, inspect) {
  const mainPort = await reservePort()
  const rendererPort = await reservePort()
  const app = spawn(
    exe,
    [
      `--user-data-dir=${profile}`,
      `--remote-debugging-port=${rendererPort}`,
      `--inspect-brk=127.0.0.1:${mainPort}`,
      '--disable-gpu',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  )
  let output = ''
  app.stderr.on('data', (chunk) => {
    output = (output + chunk.toString()).slice(-5000)
  })
  let main, renderer
  try {
    const mainTarget = await poll(
      async () => (await targets(mainPort, 'json/list'))[0],
      25000,
      '安装后的程序主进程未启动',
    )
    main = await cdp(mainTarget.webSocketDebuggerUrl)
    await main.call('Debugger.enable')
    await main.call('Runtime.runIfWaitingForDebugger')
    const frame = await poll(() => main.state.callFrame, 10000, '未能准备隔离文件选择器')
    const runtime = await main.evaluate(
      `(() => {
      const electron = require('electron');
      globalThis.__upgradeApp = electron.app;
      electron.dialog.showOpenDialog = async () => ({canceled:false,filePaths:[${JSON.stringify(image)}]});
      return { version: electron.app.getVersion(), profile: electron.app.getPath('userData'), exe:process.execPath };
    })()`,
      frame,
    )
    assert.equal(runtime.version, version)
    assert.equal(runtime.profile.toLowerCase(), profile.toLowerCase())
    assert.equal(runtime.exe.toLowerCase(), exe.toLowerCase())
    await main.call('Debugger.resume')

    const ready = await poll(
      async () => {
        const pages = await targets(rendererPort, 'json/list')
        for (const page of pages.filter(
          ({ url, type }) =>
            type === 'page' && url.startsWith('file:') && url.includes('index.html'),
        )) {
          const client = await cdp(page.webSocketDebuggerUrl)
          let available = false
          try {
            available = await client.evaluate(
              `(() => {
          const consent = [...document.querySelectorAll('button')].find(button => button.textContent.trim() === '同意并继续');
          if (consent && !consent.disabled) consent.click();
          const desktop = window.balongDesktop ?? Object.keys(window)
            .filter(key => key.endsWith('Desktop'))
            .map(key => window[key])
            .find(api => typeof api?.backendSnapshot === 'function' && api.knowledge);
          if (!desktop?.knowledge || !document.querySelector('#app')?.children.length || location.hash.includes('startup-agreement')) return false;
          window.__balongUpgradeDesktop = desktop;
          return true;
        })()`,
              undefined,
              2000,
            )
          } catch {
            // The renderer target can be replaced while the startup agreement closes.
          }
          if (available) return client
          client.close()
        }
        return null
      },
      35000,
      `v${version} 未进入工作台`,
    )
    renderer = ready
    const result = await inspect(renderer.evaluate, app.pid)
    await main.evaluate('setTimeout(() => globalThis.__upgradeApp.quit(), 100); true')
    renderer.close()
    renderer = undefined
    // Node's inspector keeps the process alive until the debugger disconnects.
    main.close()
    main = undefined
    await poll(() => app.exitCode !== null, 8000, '验收应用未正常退出')
    assert.equal(app.exitCode, 0, '验收应用异常退出')
    return result
  } catch (error) {
    if (output) console.error(`v${version} 应用诊断输出\n${output}`)
    throw error
  } finally {
    renderer?.close()
    if (main && app.exitCode === null) {
      await main
        .evaluate('setTimeout(() => globalThis.__upgradeApp.quit(), 100); true')
        .catch(() => {})
      main.close()
      main = undefined
      await poll(() => app.exitCode !== null, 8000, '应用未退出').catch(() => app.kill())
    }
    main?.close()
    if (app.exitCode === null) app.kill()
  }
}

function guideControls(evaluate) {
  const wait = (expression, message) => poll(() => evaluate(expression), 10000, message)
  const click = async (selector) => {
    const button = `document.querySelector(${JSON.stringify(selector)})`
    await wait(`Boolean(${button} && !${button}.disabled)`, `按钮不可用：${selector}`)
    await evaluate(`void ${button}.click()`)
  }
  const step = (label) =>
    wait(
      `document.querySelector('.newStoreSteps [aria-current="step"]')?.lastElementChild.textContent.trim() === ${JSON.stringify(label)}`,
      `向导未停留在「${label}」`,
    )
  async function selectStep(label) {
    await wait(
      `(() => {
        const target = [...document.querySelectorAll('.newStoreSteps button:enabled')]
          .find(item => item.lastElementChild.textContent.trim() === ${JSON.stringify(label)});
        if (!target) return false;
        target.click();
        return true;
      })()`,
      `顶部步骤不可点击：「${label}」`,
    )
    await step(label)
  }
  const snapshot = () => evaluate('window.__balongUpgradeDesktop.backendSnapshot()')
  const checkpoint = (id) =>
    evaluate(
      `JSON.parse(localStorage.getItem(${JSON.stringify('shop-onboarding-progress:v2:' + JSON.stringify(id))}))`,
    )
  return { click, step, selectStep, snapshot, checkpoint, wait }
}

async function startOnboarding(evaluate, pid) {
  const ui = guideControls(evaluate)
  await ui.click('[data-action="add-shop"], [aria-label="添加店铺"]')
  await ui.click('.addShopOptionsToggle')
  await ui.click('[aria-label="本机模拟店铺入口"]')
  await evaluate(`(() => {
    const input = document.querySelector('input[aria-label="店铺名称"]');
    input.value = ${JSON.stringify(onboardingName)};
    input.dispatchEvent(new Event('input', {bubbles:true}));
  })()`)
  await ui.click('.addShopDialog button[type="submit"]')
  await ui.click('.loginConfirm button')
  await ui.step('读取商品')
  await ui.selectStep('售后政策')
  const state = await ui.snapshot()
  const store = state.stores.find((row) => row.storeName === onboardingName)
  assert.equal(store?.platform, 'sim-local')
  assert.equal(store.aiEnabled, false)
  assert.deepEqual(await ui.checkpoint(store.id), {
    phase: 'settings',
    position: 4,
    productsPending: true,
  })
  return { pid, storeId: store.id, workspaceId: state.workspaceId }
}

async function reopenOnboarding(evaluate, pid, previous) {
  assert.notEqual(pid, previous.pid, '必须由新的应用进程恢复向导')
  const ui = guideControls(evaluate)
  const state = await ui.snapshot()
  assert.notEqual(state.workspaceId, previous.workspaceId)
  const matching = state.stores.filter((row) => row.storeName === onboardingName)
  assert.equal(matching.length, 1)
  assert.equal(matching[0].id, previous.storeId)
  assert.equal(matching[0].aiEnabled, false)
  await evaluate(`void (location.hash = '/shop/manage?panel=shops')`)
  await ui.click(`.shopCard[data-store="${previous.storeId}"] [data-action="resume-onboarding"]`)
  await ui.step('售后政策')
  assert.equal((await ui.checkpoint(previous.storeId)).productsPending, true)
  await ui.selectStep('读取商品')
  await ui.wait(
    `document.querySelector('.catalogStart [data-onboarding-start]:enabled')?.textContent.trim() === '选择资料文件'`,
    '回到读取商品后应能继续导入',
  )
  assert.deepEqual(await ui.checkpoint(previous.storeId), {
    phase: 'import',
    position: 4,
    productsPending: true,
  })
  return { storeId: previous.storeId, resumedStep: '售后政策', freshProcess: true }
}

async function runGuest() {
  const config = JSON.parse(readFileSync(path.join(guestRoot, 'config.json'), 'utf8'))
  const installDir = path.join(process.env.LOCALAPPDATA, 'BalongUpgradeInstall')
  const profile = path.join(process.env.LOCALAPPDATA, 'BalongUpgradeProfile')
  const executable = path.join(installDir, 'BalongAI.exe')
  const image = path.join(guestRoot, 'upgrade-fixture.png')
  const checks = []
  let phase = '启动隔离环境'
  const advance = (label) => {
    phase = label
    console.log(label)
  }
  try {
    const install = (folder, setup) => {
      const result = spawnSync(path.join('C:\\', folder, setup), ['/S', `/D=${installDir}`], {
        timeout: 120000,
      })
      if (result.error) throw result.error
      assert.equal(result.status, 0, `安装程序 ${setup} 返回错误`)
      assert.ok(existsSync(executable), `未安装到指定目录 ${installDir}`)
    }
    advance('安装旧版')
    install('BalongOld', config.oldFile)
    advance('启动旧版')
    const seed = await openApp(executable, profile, image, config.oldVersion, async (evaluate) => {
      advance('在旧版建立店铺')
      const { workspaceId } = await evaluate('window.__balongUpgradeDesktop.backendSnapshot()')
      const created = await evaluate(
        `window.__balongUpgradeDesktop.backendExecute(${JSON.stringify({
          workspaceId,
          action: 'add-store',
          values: { platform: 'sim-local', storeName },
        })})`,
      )
      const storeId = created.data.id
      const request = (value) =>
        evaluate(
          `window.__balongUpgradeDesktop.knowledge.request(${JSON.stringify({ workspaceId, ...value })})`,
        )
      advance('在旧版保存知识草稿')
      const entry = await request({
        operation: 'command',
        command: {
          type: 'save-draft',
          draft: { scope: { kind: 'store', storeId }, question, answer },
        },
      })
      advance('在旧版导入图片素材')
      await request({ operation: 'library-import' })
      const assets = await request({ operation: 'library-list' })
      const asset = assets.find(({ name }) => name === 'upgrade-fixture.png')
      advance('正常退出旧版')
      return { storeId, entryId: entry.id, assetId: asset.id }
    })
    assert.ok(seed.storeId && seed.entryId && seed.assetId)
    advance('覆盖安装新版')
    install('BalongNew', config.newFile)
    advance('通过新版读取旧版数据')
    const actual = await openApp(executable, profile, image, config.newVersion, (evaluate) =>
      evaluate(`(async () => {
      const desktop = window.__balongUpgradeDesktop;
      const current = await desktop.backendSnapshot();
      const seed = ${JSON.stringify(seed)};
      const request = (value) => desktop.knowledge.request({workspaceId:current.workspaceId,...value});
      const store = current.stores.find(({id}) => id === seed.storeId);
      const entries = await request({operation:'query',query:{type:'entries',page:{storeId:seed.storeId}}});
      const entry = entries.items.find(({draft}) => draft.id === seed.entryId);
      const asset = (await request({operation:'library-list'})).find(({id}) => id === seed.assetId);
      const data = await request({operation:'asset',assetId:seed.assetId});
      return {storeName:store?.storeName, platform:store?.platform, aiEnabled:store?.aiEnabled, question:entry?.draft.question, answer:entry?.draft.answer, asset:asset?.name, data,
        stores:current.stores.filter(({storeName}) => storeName === ${JSON.stringify(storeName)}).length,
        entries:entries.items.filter(({draft}) => draft.question === ${JSON.stringify(question)}).length,
        assets:(await request({operation:'library-list'})).filter(({name}) => name === 'upgrade-fixture.png').length,
      };
    })()`),
    )
    assert.deepEqual(actual, {
      storeName,
      platform: 'sim-local',
      aiEnabled: false,
      question,
      answer,
      asset: 'upgrade-fixture.png',
      data: `data:image/png;base64,${readFileSync(image).toString('base64')}`,
      stores: 1,
      entries: 1,
      assets: 1,
    })
    checks.push({ test: 'Windows 安装包覆盖升级', passed: true })
    advance('在新版进入未完成的店铺向导')
    const previous = await openApp(executable, profile, image, config.newVersion, startOnboarding)
    advance('重启新版后恢复店铺向导')
    const recovery = await openApp(executable, profile, image, config.newVersion, (evaluate, pid) =>
      reopenOnboarding(evaluate, pid, previous),
    )
    checks.push({ test: '店铺向导中途重启', passed: true, ...recovery })
    writeFileSync(
      path.join(guestRoot, reportFile),
      JSON.stringify(
        { passed: true, from: config.oldVersion, to: config.newVersion, checks },
        null,
        2,
      ),
    )
  } catch (error) {
    writeFileSync(
      path.join(guestRoot, reportFile),
      JSON.stringify(
        { passed: false, phase, checks, error: String(error.stack ?? error) },
        null,
        2,
      ),
    )
    process.exitCode = 1
  }
}

const xml = (value) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

async function runHost([oldSetup, newSetup]) {
  if (process.platform !== 'win32') throw Error('覆盖升级验收运行于 Windows Sandbox')
  const inputs = [oldSetup, newSetup].map((file) => {
    const resolved = path.resolve(file ?? '')
    const filename = path.basename(resolved)
    const version = /^BalongAI-Setup-(.+)-win-x64\.exe$/i.exec(filename)?.[1]
    if (!version || !existsSync(resolved))
      throw Error(`需要两个现有的 x64 BalongAI 安装包，找不到 ${resolved}`)
    return { directory: path.dirname(resolved), filename, version }
  })
  const [old, newer] = inputs
  assert.notEqual(old.version, newer.version, '旧版和新版必须是不同版本')
  const root = path.resolve('.local/artifacts/windows-upgrade')
  mkdirSync(root, { recursive: true })
  const work = mkdtempSync(path.join(root, 'run-'))
  copyFileSync(fileURLToPath(import.meta.url), path.join(work, 'upgrade.mjs'))
  copyFileSync(process.execPath, path.join(work, 'node.exe'))
  copyFileSync(
    'tests/fixtures/knowledgeIngestion/image.png',
    path.join(work, 'upgrade-fixture.png'),
  )
  writeFileSync(
    path.join(work, 'config.json'),
    JSON.stringify({
      oldFile: old.filename,
      newFile: newer.filename,
      oldVersion: old.version,
      newVersion: newer.version,
    }),
  )
  writeFileSync(
    path.join(work, 'Run.cmd'),
    `@echo off\r\n"${guestRoot}\\node.exe" "${guestRoot}\\upgrade.mjs" --guest > "${guestRoot}\\guest.log" 2>&1\r\nshutdown.exe /s /t 0\r\n`,
  )
  const mapping = (host, guest, readOnly) =>
    `<MappedFolder><HostFolder>${xml(host)}</HostFolder><SandboxFolder>${xml(guest)}</SandboxFolder><ReadOnly>${readOnly}</ReadOnly></MappedFolder>`
  const sandbox = path.join(work, 'upgrade.wsb')
  writeFileSync(
    sandbox,
    `<Configuration><Networking>Disable</Networking><vGPU>Disable</vGPU><MappedFolders>${mapping(old.directory, 'C:\\BalongOld', true)}${mapping(newer.directory, 'C:\\BalongNew', true)}${mapping(work, guestRoot, false)}</MappedFolders><LogonCommand><Command>${guestRoot}\\Run.cmd</Command></LogonCommand></Configuration>`,
  )
  const tool = spawn('WindowsSandbox.exe', [sandbox], { stdio: 'ignore' })
  let startupFailure
  tool.once('error', (error) => {
    startupFailure = error
  })
  const report = path.join(work, reportFile)
  console.log(`Windows Sandbox 验收报告将写入 ${report}`)
  const result = await poll(
    () => {
      if (startupFailure) throw startupFailure
      if (tool.exitCode && !existsSync(report))
        throw Error(`Windows Sandbox 退出码 ${tool.exitCode}`)
      if (!existsSync(report)) return null
      try {
        return JSON.parse(readFileSync(report, 'utf8'))
      } catch {
        return null
      }
    },
    360000,
    `Windows Sandbox 未返回结果。查看 ${path.join(work, 'guest.log')}`,
  )
  console.log(result)
  assert.equal(result.passed, true, `${result.phase}\n${result.error}`)
}

// The host entry only launches Windows Sandbox. The installer entry is staged in the guest.
if (process.argv[2] === '--guest') {
  assert.equal(path.dirname(fileURLToPath(import.meta.url)).toLowerCase(), guestRoot.toLowerCase())
  await runGuest()
} else {
  await runHost(process.argv.slice(2))
}
