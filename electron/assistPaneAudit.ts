import { app, BrowserWindow, screen } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { buildAssistPaneKeeper, planAssistDock } from './assistPane'
import { buildPane, hasNativeFrame } from './panes'

// Targeted native window verification only: no store runtime, credentials, platform traffic or AI.
const isolated = fs.mkdtempSync(path.join(os.tmpdir(), 'balong-assist-native-'))
app.setPath('userData', isolated)
// Several independent window groups are checked in one process.
app.on('window-all-closed', () => {})
const output = path.resolve('.local/artifacts/assistWindow')
const report: { name: string; pass: boolean; error?: string }[] = []
const wait = async (condition: () => boolean) => {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error('原生窗口状态等待超时')
}
app
  .whenReady()
  .then(async () => {
    fs.mkdirSync(output, { recursive: true })
    const primary = new BrowserWindow({ width: 1000, height: 700, show: false })
    let created = 0,
      active = false
    let workspace = { id: 'native-local', identity: 'local' }
    const manager = buildAssistPaneKeeper({
      rootDir: isolated,
      getPrimary: () => primary,
      getWorkspace: () => workspace,
      create: () => {
        created++
        return buildPane({ auxiliary: true })
      },
      load: async (win) => {
        await win.loadURL(
          'data:text/html;charset=utf-8,' +
            encodeURIComponent(
              '<!doctype html><html><body style="margin:0;background:#eef6ff;color:#26364c;font:14px sans-serif"><h3>AI 辅助中心 · 隔离窗口验收</h3><p>不加载店铺，不访问网络</p></body></html>',
            ),
        )
      },
      workArea: (parent) => screen.getDisplayMatching(parent.getBounds()).workArea,
      opened: () => {
        active = true
      },
      closed: () => {
        active = false
      },
    })
    const check = async (name: string, run: () => Promise<void> | void) => {
      try {
        await run()
        report.push({ name, pass: true })
      } catch (error) {
        report.push({ name, pass: false, error: String(error) })
      }
    }
    await check('single-300px-window', async () => {
      await manager.open()
      await manager.open()
      assert.equal(created, 1)
      assert.equal(hasNativeFrame(manager.window!), false)
      assert.ok(Math.abs(manager.window!.getBounds().width - 300) <= 1)
      assert.equal(manager.window?.isDestroyed(), false)
      assert.equal(manager.state(manager.window).isAssistWindow, true)
      assert.equal(manager.state(primary).isAssistWindow, false)
    })
    const near = (one: number, two: number) => Math.abs(one - two) <= 1
    function isTiled(owner: BrowserWindow) {
      const left = owner.getBounds()
      const right = manager.window!.getBounds()
      const area = screen.getDisplayMatching(left).workArea
      return (
        near(left.x, area.x) &&
        near(right.x + right.width, area.x + area.width) &&
        near(left.x + left.width, right.x) &&
        near(left.y, right.y) &&
        near(left.height, right.height) &&
        near(right.height, area.height)
      )
    }
    await check('native-docking-independent-moves-and-pinning', async () => {
      const win = manager.window!
      await wait(() => isTiled(primary) && manager.state().docked)
      const before = win.getBounds()
      const main = primary.getBounds()
      primary.setPosition(main.x + 30, main.y + 15)
      await wait(() => !manager.state().docked)
      assert.deepEqual(win.getBounds(), before, '拖动主窗口时预警窗留在原位')
      await manager.open()
      await wait(() => isTiled(primary) && manager.state().docked)
      const beforeAuxMove = primary.getBounds()
      const aux = win.getBounds()
      win.setPosition(aux.x - 40, aux.y)
      await wait(() => !manager.state().docked)
      assert.deepEqual(primary.getBounds(), beforeAuxMove, '拖动预警窗时主窗口留在原位')
      await manager.open()
      await wait(() => isTiled(primary) && manager.state().docked)
      manager.update(win, { pinned: false })
      assert.equal(win.isAlwaysOnTop(), false)
      manager.update(win, { pinned: true })
      await wait(() => win.isAlwaysOnTop())
      assert.ok(Math.abs(win.getBounds().width - 300) <= 1)
      assert.equal(manager.state().docked, true)
    })
    await check('small-display-fallback-and-second-display-coordinates', () => {
      const small = { x: -1280, y: 40, width: 1280, height: 680 }
      assert.deepEqual(planAssistDock(small, [1160, 720], false), {
        owner: undefined,
        assist: { x: -300, y: 40, width: 300, height: 680 },
      })
      const larger = { x: -1920, y: 40, width: 1920, height: 1000 }
      assert.deepEqual(planAssistDock(larger, [1160, 720], false).owner, {
        x: -1920,
        y: 40,
        width: 1620,
        height: 1000,
      })
      assert.equal(planAssistDock(larger, [1160, 720], true).owner, undefined)
    })
    await check('minimize-keeps-collection-active', async () => {
      manager.window!.minimize()
      assert.equal(active, true)
      await manager.open()
      assert.equal(created, 1)
    })
    await check('workspace-preferences-isolated', () => {
      const win = manager.window!
      const localWorkspace = workspace
      assert.equal(manager.state().volume, 1)
      manager.update(win, { soundEnabled: true, volume: 0.2 })
      const account = { id: 'native-account', identity: 'account' }
      workspace = account
      manager.syncWorkspace()
      assert.equal(manager.state().soundEnabled, false)
      assert.equal(manager.state().volume, 1)

      workspace = localWorkspace
      manager.syncWorkspace()
      assert.equal(manager.state().volume, 0.2)

      const preferencesDirectory = path.join(isolated, 'assist-preferences')
      const [filename] = fs.readdirSync(preferencesDirectory)
      const savedPreferences = path.join(preferencesDirectory, filename)
      const olderPreferences = JSON.parse(fs.readFileSync(savedPreferences, 'utf8'))
      delete olderPreferences.volume
      fs.writeFileSync(savedPreferences, JSON.stringify(olderPreferences))
      workspace = account
      manager.syncWorkspace()
      workspace = localWorkspace
      manager.syncWorkspace()
      assert.equal(manager.state().soundEnabled, true)
      assert.equal(manager.state().volume, 1)
    })
    await check('close-confirmation-and-reopen', async () => {
      const win = manager.window!
      win.close()
      assert.equal(win.isDestroyed(), false, '系统关闭应等界面确认')
      manager.close(win)
      assert.equal(active, false)
      assert.equal(primary.isDestroyed(), false)
      await manager.open()
      assert.equal(created, 2)
      primary.destroy()
      assert.equal(manager.window, undefined)
      assert.equal(active, false)
    })
    await check('invoking-configuration-owner-and-maximized-restore', async () => {
      const main = new BrowserWindow({ width: 1000, height: 700, show: false })
      let count = 0
      const secondary = new BrowserWindow({ width: 960, height: 650, show: false })
      const separate = buildAssistPaneKeeper({
        rootDir: isolated,
        getPrimary: () => main,
        getWorkspace: () => workspace,
        create: () => {
          count++
          return buildPane({ auxiliary: true })
        },
        load: async (win) => {
          await win.loadURL(
            'data:text/html;charset=utf-8,' + encodeURIComponent('<p>window arrangement</p>'),
          )
        },
        workArea: (owner) => screen.getDisplayMatching(owner.getBounds()).workArea,
      })
      try {
        const mainOriginal = main.getBounds()
        secondary.show()
        secondary.maximize()
        await wait(() => secondary.isMaximized())
        await separate.open(undefined, secondary)
        await separate.open(undefined, secondary)
        assert.equal(count, 1)
        assert.equal(secondary.isMaximized(), false)
        assert.deepEqual(main.getBounds(), mainOriginal)
        const bounds = secondary.getBounds()
        assert.ok(near(bounds.x + bounds.width, separate.window!.getBounds().x))
        separate.close(separate.window!)
        await wait(() => secondary.isMaximized())
      } finally {
        separate.dispose()
        if (!main.isDestroyed()) main.destroy()
        if (!secondary.isDestroyed()) secondary.destroy()
      }
    })
    manager.dispose()
    fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2))
    console.log(`辅助浮窗专项验收：${report.filter((row) => row.pass).length}/${report.length}`)
    app.exit(report.every((row) => row.pass) ? 0 : 1)
  })
  .catch((error) => {
    fs.mkdirSync(output, { recursive: true })
    fs.writeFileSync(path.join(output, 'failure.txt'), String(error))
    console.error(error)
    app.exit(1)
  })
