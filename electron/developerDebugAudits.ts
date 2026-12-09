import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { BrowserWindow } from 'electron'
import { bundledProjectRoot } from './bundledProjectRoot'
import type { BackendStill, BackendCommand } from '../src/shared/contracts/backend'

interface AuditEngine {
  snapshot(): BackendStill
  execute(command: BackendCommand): Promise<unknown>
}
interface AuditChoice {
  win: BrowserWindow
  runtime: AuditEngine
  check(name: string, route: string, run: () => Promise<void>): Promise<void>
  outputDir: string
  load(route: string): Promise<void>
}
const sleep = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds))
async function lingerFor<T>(
  read: () => Promise<T> | T,
  accept: (value: T) => boolean,
  label: string,
) {
  const deadline = Date.now() + 8000
  let value = await read()
  while (!accept(value)) {
    if (Date.now() > deadline) throw new Error(`等待超时：${label}`)
    await sleep(80)
    value = await read()
  }
  return value
}
const panesAt = (win: BrowserWindow, route: string) =>
  BrowserWindow.getAllWindows().filter(
    (candidate) =>
      !candidate.isDestroyed() &&
      candidate !== win &&
      candidate.webContents.getURL().endsWith('#' + route),
  )

export async function developerDebugAudits(options: AuditChoice) {
  await options.check('business:developer-console', '/logs', async () => {
    const created: BrowserWindow[] = []
    try {
      await options.load('/')
      const primaryRelay = await options.win.webContents.executeJavaScript(
        'typeof window.balongDesktop.developerDebug',
      )
      assert.equal(primaryRelay, 'undefined', '主工作台 preload 不得暴露源码调试桥')
      const workspaceId = options.runtime.snapshot().workspaceId
      const open = (action: 'open-reply-monitor' | 'open-runtime-logs') =>
        options.runtime.execute({ workspaceId, action, values: {} })
      await open('open-reply-monitor')
      const monitor = await lingerFor(
        () => panesAt(options.win, '/replyMonitor')[0],
        Boolean,
        '回复监控窗口',
      )
      created.push(monitor!)
      assert.equal(monitor!.getBounds().width, 340)
      assert.equal(monitor!.getParentWindow(), options.win)
      assert.equal(
        await monitor!.webContents.executeJavaScript('typeof window.balongDesktop.developerDebug'),
        'undefined',
      )
      assert.equal(
        await monitor!.webContents.executeJavaScript(
          'Boolean(document.querySelector(\'[data-action="developer-toggle"]\'))',
        ),
        false,
      )
      await open('open-runtime-logs')
      let logs = await lingerFor(() => panesAt(options.win, '/logs')[0], Boolean, '高级日志窗口')
      created.push(logs!)
      assert.equal(
        await logs!.webContents.executeJavaScript('typeof window.balongDesktop.developerDebug'),
        'object',
      )
      await lingerFor(
        () =>
          logs!.webContents.executeJavaScript("Boolean(document.querySelector('#tab-commands'))"),
        Boolean,
        '高级日志 GM / CMD 标签',
      )
      await logs!.webContents.executeJavaScript("document.querySelector('#tab-commands').click()")
      await lingerFor(
        () =>
          logs!.webContents.executeJavaScript(`(() => {
            const panel = document.querySelector('[data-debug-panel="gm"]');
            return panel?.offsetHeight > 0 &&
              panel.querySelectorAll('[data-gm-preset]').length === 5 &&
              !panel.querySelector('input, textarea, [contenteditable]') &&
              !document.querySelector('[data-terminal-status]');
          })()`),
        Boolean,
        'GM 预设按钮和未挂载的 CMD 终端',
      )
      const clickPreset = async (id: string, name: string) => {
        await logs!.webContents.executeJavaScript(
          `document.querySelector('[data-gm-preset="' + ${JSON.stringify(id)} + '"]').click()`,
        )
        await lingerFor(
          () =>
            logs!.webContents.executeJavaScript(
              `Boolean(document.querySelector('[data-gm-preset-output]')?.textContent.trim()) &&
              document.querySelector('.gmResult header strong').textContent.trim() === ${JSON.stringify(name)}`,
            ),
          Boolean,
          'GM 顺序执行 ' + id,
        )
      }
      await clickPreset('status', '运行状态')
      const status = await logs!.webContents.executeJavaScript(
        "document.querySelector('[data-gm-preset-output]').textContent",
      )
      assert.match(status, /源码调试/)
      await clickPreset('breakpoints', '流程停点')
      await clickPreset('logs', '最近运行日志')
      assert.equal(
        await logs!.webContents.executeJavaScript(`(() => {
          const target = document.querySelector('[data-gm-store]');
          const popup = document.querySelector('[data-gm-preset=pdd-popup]');
          return popup.disabled === !target.selectedOptions[0]?.text.includes('(pdd-web)');
        })()`),
        true,
      )
      const stale = await logs!.webContents
        .executeJavaScript(`window.balongDesktop.developerDebug.gm({
        workspaceId: '00000000-0000-4000-8000-000000000000', input: 'status'
      }).then(() => false, error => String(error).includes('工作区已变化'))`)
      assert.equal(stale, true)
      fs.writeFileSync(
        path.join(options.outputDir, 'developer-console.png'),
        (await logs!.capturePage()).toPNG(),
      )
      const lastOutput = await logs!.webContents.executeJavaScript(
        "document.querySelector('[data-gm-preset-output]').textContent",
      )
      await logs!.webContents.executeJavaScript("document.querySelector('#tab-logs').click()")
      await logs!.webContents.executeJavaScript("document.querySelector('#tab-commands').click()")
      assert.equal(
        await logs!.webContents.executeJavaScript(
          "document.querySelector('[data-gm-preset-output]').textContent",
        ),
        lastOutput,
        '切换标签应保留当前诊断结果',
      )
      await logs!.webContents.executeJavaScript(
        'document.querySelector(\'[data-debug-tab="cmd"]\').click()',
      )
      await lingerFor(
        () =>
          logs!.webContents.executeJavaScript(
            "Boolean(document.querySelector('.terminalToolbar button'))",
          ),
        Boolean,
        'CMD 连接按钮',
      )
      assert.equal(
        await logs!.webContents.executeJavaScript(
          "document.querySelector('[data-terminal-status]')?.dataset.terminalStatus",
        ),
        'idle',
        '进入 CMD 标签不能自动连接',
      )
      await logs!.webContents.executeJavaScript(
        "document.querySelector('.terminalToolbar button').click()",
      )
      await lingerFor(
        () =>
          logs!.webContents.executeJavaScript(
            "document.querySelector('[data-terminal-status]')?.dataset.terminalStatus",
          ),
        (value) => value === 'connected',
        'CMD 连接',
      )
      await lingerFor(
        () =>
          logs!.webContents.executeJavaScript(
            "Boolean(document.querySelector('.xterm-helper-textarea'))",
          ),
        Boolean,
        'xterm 输入区域',
      )
      // Exercise xterm's actual input -> renderer bridge -> ConPTY path, not only direct IPC.
      await logs!.webContents.executeJavaScript(`(() => {
        window.__balongKeyboardText = '';
        window.__balongKeyboardOff = window.balongDesktop.developerDebug.onPtyData(
          (event) => { window.__balongKeyboardText += event.data; },
        );
        document.querySelector('.xterm-helper-textarea').focus();
      })()`)
      await logs!.webContents.insertText('echo BALONG_KEYBOARD_OK')
      logs!.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' })
      logs!.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' })
      await lingerFor(
        () =>
          logs!.webContents.executeJavaScript(
            "window.__balongKeyboardText.split('BALONG_KEYBOARD_OK').length",
          ),
        (value) => value >= 3,
        'xterm 键盘输入与真实 CMD 回显',
      )
      await logs!.webContents.executeJavaScript('void window.__balongKeyboardOff()')
      const result = await logs!.webContents.executeJavaScript(`(async () => {
        const api = window.balongDesktop.developerDebug;
        const snapshot = await window.balongDesktop.backendSnapshot();
        const session = await api.ptyConnect({ workspaceId: snapshot.workspaceId, cols: 100, rows: 30 });
        window.__balongPtyText = '';
        const off = api.onPtyData((event) => {
          if (event.sessionId === session.sessionId) window.__balongPtyText += event.data;
        });
        await api.ptyWrite({ workspaceId: snapshot.workspaceId, sessionId: session.sessionId, data: 'chcp 65001>nul & echo BALONG_CMD_OK & echo 中文测试\\r' });
        await new Promise((resolve) => setTimeout(resolve, 1200));
        await api.ptyWrite({ workspaceId: snapshot.workspaceId, sessionId: session.sessionId, data: 'echo arrow-one\\r' });
        await new Promise((resolve) => setTimeout(resolve, 350));
        await api.ptyWrite({ workspaceId: snapshot.workspaceId, sessionId: session.sessionId, data: '\\x1b[A\\r' });
        await new Promise((resolve) => setTimeout(resolve, 550));
        await api.ptyResize({ workspaceId: snapshot.workspaceId, sessionId: session.sessionId, cols: 120, rows: 40 });
        await api.ptyWrite({ workspaceId: snapshot.workspaceId, sessionId: session.sessionId, data: 'ping -n 20 127.0.0.1 >nul\\r' });
        await new Promise((resolve) => setTimeout(resolve, 350));
        await api.ptyWrite({ workspaceId: snapshot.workspaceId, sessionId: session.sessionId, data: '\\x03' });
        await new Promise((resolve) => setTimeout(resolve, 350));
        await api.ptyWrite({ workspaceId: snapshot.workspaceId, sessionId: session.sessionId, data: 'echo CTRL_C_OK\\r' });
        await new Promise((resolve) => setTimeout(resolve, 700));
        const text = window.__balongPtyText;
        off();
        return { sessionId: session.sessionId, text, cwd: session.cwd };
      })()`)
      assert.ok(result.text.includes('BALONG_CMD_OK'), '真实 CMD 输出缺失')
      assert.ok(result.text.includes('中文测试'), '中文输出缺失')
      assert.ok(result.text.split('arrow-one').length >= 3, '方向键历史未回放')
      assert.ok(result.text.includes('CTRL_C_OK'), 'Ctrl+C 后命令未继续')
      assert.equal(
        path.resolve(result.cwd).toLowerCase(),
        bundledProjectRoot.toLowerCase(),
        'CMD 默认目录不是源码项目根',
      )
      assert.equal(
        result.cwd.toLowerCase().includes('dist-electron'),
        false,
        'CMD 默认目录不能是构建输出目录',
      )
      fs.writeFileSync(
        path.join(options.outputDir, 'developer-cmd.png'),
        (await logs!.capturePage()).toPNG(),
      )
      await logs!.webContents.executeJavaScript("document.querySelector('#tab-logs').click()")
      await logs!.webContents.executeJavaScript("document.querySelector('#tab-commands').click()")
      const preserved = await logs!.webContents.executeJavaScript(`(async () => {
        const api = window.balongDesktop.developerDebug;
        const snapshot = await window.balongDesktop.backendSnapshot();
        const session = await api.ptyConnect({ workspaceId: snapshot.workspaceId, cols: 100, rows: 30 });
        return session.sessionId;
      })()`)
      assert.equal(preserved, result.sessionId, '切换日志标签不能重新创建 CMD shell')
      const oldSession = result.sessionId as string
      const oldIdent = logs!.id
      logs!.destroy()
      created.pop()
      await lingerFor(
        () => panesAt(options.win, '/logs').every((window) => window.id !== oldIdent),
        Boolean,
        '关闭高级日志',
      )
      await open('open-runtime-logs')
      logs = await lingerFor(() => panesAt(options.win, '/logs')[0], Boolean, '重新打开高级日志')
      created.push(logs!)
      await lingerFor(
        () =>
          logs!.webContents.executeJavaScript("Boolean(document.querySelector('#tab-commands'))"),
        Boolean,
        '重新打开的高级日志命令标签',
      )
      await logs!.webContents.executeJavaScript("document.querySelector('#tab-commands').click()")
      await lingerFor(
        () =>
          logs!.webContents.executeJavaScript(
            "Boolean(document.querySelector('[data-gm-preset=status]')?.offsetHeight)",
          ),
        Boolean,
        '重新打开的 GM 面板',
      )
      assert.equal(
        await logs!.webContents.executeJavaScript(
          "Boolean(document.querySelector('[data-gm-preset-output]'))",
        ),
        false,
        '新窗口不能复用旧 GM 结果',
      )
      const reopened = await logs!.webContents.executeJavaScript(`(async () => {
        const api = window.balongDesktop.developerDebug;
        const snapshot = await window.balongDesktop.backendSnapshot();
        const session = await api.ptyConnect({ workspaceId: snapshot.workspaceId, cols: 80, rows: 24 });
        const stale = await api.ptyWrite({ workspaceId: snapshot.workspaceId, sessionId: ${JSON.stringify(
          oldSession,
        )}, data: 'echo stale\\r' }).then(() => 'accepted', (error) => String(error.message || error));
        return { sessionId: session.sessionId, stale };
      })()`)
      assert.notEqual(reopened.sessionId, oldSession, '新窗口不能复用旧终端会话')
      assert.match(reopened.stale, /会话/, '旧会话输入必须被拒绝')
    } finally {
      for (const window of created) if (!window.isDestroyed()) window.destroy()
      for (const window of panesAt(options.win, '/logs'))
        if (!window.isDestroyed()) window.destroy()
    }
  })
}
