import { app, BrowserWindow, screen, session } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { buildAssistPaneKeeper } from './assistPane'
import { buildPane, haulPainter } from './panes'
import { enlistDesktopIpc } from './ipc'
import { enlistBusinessIpc } from './businessIpc'
import type { OnsiteEngine } from './onsiteEngine'
import { emptyStill, type DesktopBackendCommand } from '../src/shared/contracts/backend'

/** Real preload/IPC/Vue, synthetic isolated workspace only. No vendor runtime or external traffic. */
delete process.env.VITE_DEV_SERVER_URL
const isolated = fs.mkdtempSync(path.join(os.tmpdir(), 'balong-assist-integration-'))
app.setPath('userData', isolated)
const output = path.resolve('.local/artifacts/assist-integration')
const report: { name: string; pass: boolean; error?: string }[] = []
const wait = async (condition: () => boolean | Promise<boolean>, message: string) => {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (await condition()) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(message)
}
app.on('session-created', (ses) => {
  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_details, afterCall) =>
    afterCall({ cancel: true }),
  )
})
app
  .whenReady()
  .then(async () => {
    fs.mkdirSync(output, { recursive: true })
    // Initialize the blocked default session before loading any synthetic application windows.
    session.defaultSession.webRequest.onBeforeRequest(
      { urls: ['http://*/*', 'https://*/*'] },
      (_details, afterCall) => afterCall({ cancel: true }),
    )
    const snapshot = emptyStill()
    snapshot.workspaceId = randomUUID()
    snapshot.stores = [
      {
        id: 'synthetic-store',
        storeName: '隔离验证店铺',
        platform: 'sim-local',
        group: '',
        aiEnabled: true,
        runtime: { open: false, online: false },
      },
    ]
    const commands: DesktopBackendCommand[] = []
    let active = false
    const platformSnapshot = () => ({ workspaceId: snapshot.workspaceId, stores: [] })
    const runtime: OnsiteEngine = {
      knowledge: () => {
        throw Error('测试未接知识库')
      },
      platformLearning: () => {
        throw Error('该检查未接平台学习')
      },
      openPlatformLearningSource: async () => {
        throw Error('该检查未接平台学习原页')
      },
      platformOrders: () => {
        throw Error('该检查未接平台订单')
      },
      receptionOperations: () => {
        throw Error('该检查未接平台接待')
      },
      developerDebug: () => undefined,
      dataDirectory: () => {
        throw Error('窗口专项不访问私有目录')
      },
      storeSync: () => {
        throw Error('窗口专项不执行跨店同步')
      },
      scheduler: () => {
        throw Error('窗口专项不执行调度')
      },
      serviceRequest: async () => {
        throw Error('窗口专项不执行托管请求')
      },
      start: async () => {},
      snapshot: () => structuredClone(snapshot),
      execute: async (command) => {
        commands.push(command)
        throw new Error('窗口专项验证不执行业务命令')
      },
      subscribe: () => () => false,
      setStoreZoom: () => 100,
      presentStore: () => {},
      assistPlatformSnapshot: platformSnapshot,
      refreshAssistPlatform: async () => platformSnapshot(),
      openAssistPlatformItem: async () => {
        throw new Error('隔离验证不打开真实平台')
      },
      setAssistPlatformActive: (value) => {
        active = value
      },
      simulatorStatus: () => ({ running: false, port: 0, url: '', error: '' }),
      openSimulatorPage: async () => ({ ok: false, message: '窗口专项验证不运行模拟服务' }),
      dispose: async () => {},
    }
    const primary = buildPane({ smoke: true })
    let created = 0
    const manager = buildAssistPaneKeeper({
      rootDir: isolated,
      getPrimary: () => primary,
      getWorkspace: () => ({ id: snapshot.workspaceId, identity: 'synthetic-local' }),
      create: () => {
        created++
        return buildPane({ auxiliary: true })
      },
      load: (win) => haulPainter(win, '/float/assist'),
      workArea: (parent) => screen.getDisplayMatching(parent.getBounds()).workArea,
      opened: () => runtime.setAssistPlatformActive(true),
      closed: () => runtime.setAssistPlatformActive(false),
    })
    const discardDesktop = enlistDesktopIpc({
      assist: () => manager,
      primary: () => primary,
      runtime: () => runtime,
    })
    const discardBusiness = enlistBusinessIpc(runtime)
    const check = async (name: string, run: () => Promise<void>) => {
      try {
        await run()
        report.push({ name, pass: true })
      } catch (error) {
        report.push({ name, pass: false, error: String(error) })
      }
    }
    await haulPainter(primary, '/')
    await wait(
      () =>
        primary.webContents.executeJavaScript('Boolean(document.querySelector(".workbenchShell"))'),
      '主界面未挂载',
    )
    const initialLink = primary.webContents.getURL()
    await check('real-preload-opens-single-vue-sidebar-with-main-preserved', async () => {
      await primary.webContents.executeJavaScript('window.balongDesktop.openAssist()')
      await primary.webContents.executeJavaScript('window.balongDesktop.openAssist()')
      const auxiliary = manager.window!
      await wait(
        () =>
          auxiliary.webContents.executeJavaScript(
            'document.querySelectorAll("[data-assist-tab]").length === 3',
          ),
        '辅助中心三项导航未挂载',
      )
      assert.equal(
        await auxiliary.webContents.executeJavaScript(
          `Boolean(document.querySelector('[data-assist-tab="handoff"].active')) && Boolean(document.querySelector('[data-consult-status="pending"].active'))`,
        ),
        true,
      )
      assert.equal(created, 1)
      // Windows can round native bounds by one logical pixel at fractional display scaling.
      assert.ok(Math.abs(auxiliary.getBounds().width - 300) <= 1)
      assert.equal(primary.webContents.getURL(), initialLink)
      assert.equal(primary.isDestroyed(), false)
      assert.equal(
        await auxiliary.webContents.executeJavaScript(
          'window.balongDesktop.assistState().then(s=>s.isAssistWindow)',
        ),
        true,
      )
      assert.equal(
        await primary.webContents.executeJavaScript(
          'window.balongDesktop.assistState().then(s=>s.isAssistWindow)',
        ),
        false,
      )
      assert.deepEqual(
        await auxiliary.webContents.executeJavaScript(
          'Array.from(document.querySelectorAll("[data-assist-tab]")).map(n=>n.dataset.assistTab)',
        ),
        ['handoff', 'ticket', 'aftersale'],
      )
      assert.deepEqual(
        await auxiliary.webContents.executeJavaScript('window.__vueErrors || []'),
        [],
      )
      await new Promise((resolve) => setTimeout(resolve, 300))
      fs.writeFileSync(
        path.join(output, 'empty-sidebar.png'),
        (await auxiliary.webContents.capturePage()).toPNG(),
      )
    })
    await check('titlebar-click-rejoins-after-a-real-drag', async () => {
      const panel = manager.window!
      const before = panel.getBounds()
      const main = primary.getBounds()
      const start = { screenX: main.x + 20, screenY: main.y + 20 }
      assert.equal(
        await primary.webContents.executeJavaScript(
          `window.balongDesktop.beginMove(${JSON.stringify(start)})`,
        ),
        true,
      )
      assert.equal(manager.state().docked, true, '按下标题栏不会立即分离')
      await primary.webContents.executeJavaScript(
        `window.balongDesktop.move(${JSON.stringify({
          screenX: start.screenX + 24,
          screenY: start.screenY + 12,
        })})`,
      )
      await wait(() => !manager.state().docked, '拖动后未分离')
      await primary.webContents.executeJavaScript('window.balongDesktop.endMove()')
      assert.deepEqual(panel.getBounds(), before)
      const clickAlertButton = () =>
        primary.webContents.executeJavaScript(
          'document.querySelector(".titlebarAlertButton").click()',
        )
      // 云端虚拟显示器更窄：Electron 会把辅助窗口夹进工作区，右侧无法与主窗口齐平，
      // 此时以「dock 生效 + 贴住工作区右缘」为通过；本机仍走严格的边界对齐。
      const rejoined = () => {
        const left = primary.getBounds()
        const right = panel.getBounds()
        if (!manager.state().docked) return false
        if (Math.abs(left.x + left.width - right.x) <= 4) return true
        const work = screen.getDisplayMatching(right).workArea
        return right.x + right.width >= work.x + work.width - 8
      }
      const note = () =>
        `顶部按钮未将现有窗口重新贴齐：main=${JSON.stringify(primary.getBounds())} assist=${JSON.stringify(panel.getBounds())}`
      await clickAlertButton()
      try {
        await wait(rejoined, note())
      } catch {
        // 点击落点与窗口动画可能擦肩而过，再点一次仍不贴齐才算失败。
        await clickAlertButton()
        await wait(rejoined, note())
      }
      assert.equal(manager.window, panel)
    })
    await check('vue-toolbar-updates-pinning-and-docking-through-guarded-ipc', async () => {
      const auxiliary = manager.window!
      await auxiliary.webContents.executeJavaScript(
        'document.querySelector("[aria-label=浮窗置顶]").click()',
      )
      await wait(() => !manager.state().pinned, '置顶按钮未更新主进程')
      assert.equal(auxiliary.isAlwaysOnTop(), false)
      await auxiliary.webContents.executeJavaScript(
        'document.querySelector("[aria-label=吸附主窗口]").click()',
      )
      await wait(() => !manager.state().docked, '吸附按钮未更新主进程')
      const invalid = await auxiliary.webContents.executeJavaScript(
        `window.balongDesktop.updateAssistPreferences({volume:2},${JSON.stringify(snapshot.workspaceId)}).then(()=>false,()=>true)`,
      )
      assert.equal(invalid, true)
      assert.equal(
        await primary.webContents.executeJavaScript(
          `window.balongDesktop.updateAssistPreferences({pinned:false},${JSON.stringify(snapshot.workspaceId)}).then(()=>false,()=>true)`,
        ),
        true,
        '主窗不得修改辅助窗口偏好',
      )
    })
    await check('ticket-and-aftersale-voice-and-effect-preview', async () => {
      const auxiliary = manager.window!
      const contents = auxiliary.webContents
      contents.setAudioMuted(true)
      await contents.executeJavaScript(`(() => {
        window.__assistAudio = [];
        const startVoice = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function (...args) {
          this.addEventListener('ended', () => window.__assistAudio.push('voice'), { once: true });
          return startVoice.apply(this, args);
        };
        const startEffect = OscillatorNode.prototype.start;
        OscillatorNode.prototype.start = function (...args) {
          this.addEventListener('ended', () => window.__assistAudio.push('effect'), { once: true });
          return startEffect.apply(this, args);
        };
        document.querySelector('[aria-label="预警工单设置"]').click();
      })()`)
      const alerts = [
        { label: '工单提醒', phrase: '新工单', key: 'ticketSound' },
        { label: '售后提醒', phrase: '新售后', key: 'aftersaleSound' },
      ] as const
      let index = 0
      for (const { label, phrase, key } of alerts) {
        const selector = JSON.stringify(`[aria-label="${label}方式"]`)
        await wait(
          () => contents.executeJavaScript(`Boolean(document.querySelector(${selector}))`),
          `未找到${label}提示音选项`,
        )
        assert.deepEqual(
          await contents.executeJavaScript(
            `Array.from(document.querySelector(${selector}).options, option => option.textContent.trim())`,
          ),
          [`语音「${phrase}」`, '音效'],
        )
        for (const mode of ['voice', 'effect'] as const) {
          await contents.executeJavaScript(`(() => {
            const select = document.querySelector(${selector});
            select.value = ${JSON.stringify(mode)};
            select.dispatchEvent(new Event('change', { bubbles: true }));
          })()`)
          await wait(() => manager.state()[key] === mode, `${label}方式未保存`)
          await contents.executeJavaScript(
            `document.querySelector(${JSON.stringify(`[aria-label="试听${label}"]`)}).click()`,
            true,
          )
          await wait(
            () =>
              contents.executeJavaScript(
                `window.__assistAudio[${index}] === ${JSON.stringify(mode)}`,
              ),
            `${label}未播放所选提示音`,
          )
          index++
        }
      }
      assert.equal(manager.state().handoffSound, 'voice')
    })
    await check('untrusted-renderer-cannot-call-new-assist-channels', async () => {
      const untrusted = new BrowserWindow({
        show: false,
        webPreferences: {
          preload: path.join(__dirname, 'preload.cjs'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      })
      try {
        await untrusted.loadURL(
          'data:text/html,<html><body>Untrusted isolated fixture</body></html>',
        )
        const args = JSON.stringify({
          workspaceId: snapshot.workspaceId,
          storeId: 'synthetic-store',
          conversationId: 'synthetic-buyer',
          kind: 'ticket',
        })
        const rejected = await untrusted.webContents.executeJavaScript(
          `(async()=>{const api=window.balongDesktop; const value=${args}; const calls=[()=>api.openAssist(),()=>api.assistState(),()=>api.updateAssistPreferences({pinned:false},value.workspaceId),()=>api.closeAssist(),()=>api.openMainSection('settings'),()=>api.openAssistConversation({workspaceId:value.workspaceId,storeId:value.storeId,conversationId:value.conversationId}),()=>api.assistPlatformSnapshot(),()=>api.refreshAssistPlatform({workspaceId:value.workspaceId}),()=>api.openAssistPlatformItem({workspaceId:value.workspaceId,storeId:value.storeId,kind:'ticket'})]; return Promise.all(calls.map(call=>call().then(()=>false,error=>String(error).includes('不可信'))))})()`,
        )
        assert.deepEqual(rejected, Array(9).fill(true))
        assert.equal(created, 1)
      } finally {
        untrusted.destroy()
      }
    })
    await check('toolbar-and-system-close-directly-and-keep-ai-unchanged', async () => {
      const auxiliary = manager.window!
      assert.equal(active, true)
      auxiliary.minimize()
      assert.equal(active, true, '最小化不得停止辅助采集')
      await manager.open()
      // Closing can destroy this renderer before executeJavaScript returns.
      void auxiliary.webContents
        .executeJavaScript('document.querySelector("[aria-label=关闭预警工单]").click()')
        .catch(() => {})
      await wait(() => auxiliary.isDestroyed(), '点击右上角关闭后辅助窗口未直接关闭')
      assert.equal(active, false)

      await manager.open()
      const reopened = manager.window!
      await wait(
        () =>
          reopened.webContents.executeJavaScript(
            'Boolean(document.querySelector("[aria-label=关闭预警工单]"))',
          ),
        '重新打开辅助窗口后工具栏未挂载',
      )
      reopened.close()
      await wait(() => reopened.isDestroyed(), '系统关闭后辅助窗口未直接关闭')
      assert.equal(active, false)
      assert.equal(primary.isDestroyed(), false)
      assert.equal(snapshot.stores[0].aiEnabled, true, '关闭辅助窗口不得改变店铺AI')
      assert.deepEqual(commands, [], '窗口操作不得执行店铺AI或发送命令')
    })
    manager.dispose()
    discardDesktop()
    discardBusiness()
    primary.destroy()
    fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2))
    console.log(
      `辅助中心 preload/IPC/Vue 专项集成：${report.filter((row) => row.pass).length}/${report.length}`,
    )
    // 汇总行只说通过数，云端日志定位不到是哪一项失败，这里把失败项与原因一并打出来。
    for (const row of report.filter((item) => !item.pass))
      console.log(`辅助中心失败项 ${row.name}: ${String(row.error ?? '未知原因')}`)
    app.exit(report.every((row) => row.pass) ? 0 : 1)
  })
  .catch((error) => {
    fs.mkdirSync(output, { recursive: true })
    fs.writeFileSync(path.join(output, 'failure.txt'), String(error))
    console.error(error)
    app.exit(1)
  })
