import { simpleSigninAudits } from './simpleSigninAudits'
import { app, BrowserWindow, WebContentsView, ipcMain, screen, type Session } from 'electron'
import { emptyStill, type BackendStill } from '../src/shared/contracts/backend'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import os from 'node:os'
import { buildPane, painterRoute, haulPainter } from './panes'
import { buildExpertisePane } from './expertisePane'
import { enlistExpertiseIpc } from './expertiseIpc'
import { enlistDesktopIpc } from './ipc'
import { buildOnsiteEngine, requireAppFrame } from './onsiteEngine'
import { buildWorkspaceEngine } from './workspaceEngine'
import { enlistBusinessIpc } from './businessIpc'
import { AssessConsole } from './assessConsole'
import { enlistPlatformFeatureIpc } from './platformFeatureIpc'
import { enlistDeveloperDebugIpc } from './developerDebug/ipc'
import { developerDebugAudits } from './developerDebugAudits'
import { simulationOnboardingAudits } from './simulationOnboardingAudits'
import { businessAudits } from './businessAudits'
import { domSendAudits } from './domSendAudits'
import { pddManualAnswerAudit } from './pddManualAnswerAudit'
import { merchandiseAnswerAudit } from './merchandiseAnswerAudit'
import { simAudits } from './simAudits'
import { commonWordingAudits } from './commonWordingAudits'
import { hostedAudits } from './hostedAudits'

const isolatedRoot =
  process.env.BALONG_SMOKE_DATA_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'balong-smoke-'))
app.setPath('userData', path.join(isolatedRoot, 'electron'))

const selectedAudits = (process.env.BALONG_DESKTOP_CHECKS ?? '').split(',').filter(Boolean)
const output = path.resolve(
  '.local/artifacts',
  selectedAudits.length ? `desktop-selected-${Date.now()}` : 'desktop',
)
const routes = [
  ['dashboard', '/'],
  ['settings', '/settings'],
  ['runtime-logs', '/logs'],
  ['shop-manage', '/shop/manage'],
  ['shop-recharge', '/shop/recharge'],
  ['shop-home', '/shop/home'],
  ['media-library', '/shop/manage?panel=media'],
  ['sim-console', '/sim'],
  ['float-assist', '/float/assist'],
] as const
const panels = [
  'home',
  'shops',
  'goods',
  'desk',
  'transfer',
  'welcome',
  'auto',
  'image',
  'intent',
  'intent-doc',
  'intent-chat',
  'training',
  'kb',
  'banned',
  'workorder',
  'qc',
]
interface SheetParticular {
  nodes: number
  text: string
  errors: unknown[]
}
interface AuditOutcome {
  name: string
  route: string
  pass: boolean
  error?: string
}
const report: AuditOutcome[] = []

app.commandLine.appendSwitch('disable-renderer-backgrounding')
// Windows CI may cover the host window while its attached login view still needs a compositor surface.
if (process.platform === 'win32')
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
app.commandLine.appendSwitch('force-device-scale-factor', '1')
app
  .whenReady()
  .then(async () => {
    fs.mkdirSync(output, { recursive: true })
    const discard2 = enlistDesktopIpc(),
      // WebContentsView 需要正常窗口的合成画面，离屏父窗口无法提供平台页截图。
      win = buildPane()
    const payloadDir = path.join(isolatedRoot, 'backend')
    let runtime = buildWorkspaceEngine({
      factory: () => buildOnsiteEngine({ dataDir: payloadDir, getWindow: () => win }),
    })
    let discardBusiness = enlistBusinessIpc(runtime)
    let discardFeatures = enlistPlatformFeatureIpc({ runtime, authorize: requireAppFrame })
    const expertisePane = buildExpertisePane({
      create: () => buildPane({ knowledge: true }),
      load: async (window, context) => {
        if (!(window instanceof BrowserWindow)) throw Error('知识库窗口不受信')
        await haulPainter(
          window,
          context.tab === 'training' ? '/knowledge?view=training' : '/knowledge',
        )
      },
      workspace: () => runtime.snapshot().workspaceId,
      stores: () => runtime.snapshot().stores.map((store) => store.id),
      workArea: () => screen.getDisplayMatching(win.getBounds()).workArea,
    })
    const discardExpertise = enlistExpertiseIpc({
      ipc: {
        handle: (name, handler) => ipcMain.handle(name, handler),
        removeHandler: (name) => ipcMain.removeHandler(name),
      },
      authorize: (event) => requireAppFrame(event as Electron.IpcMainInvokeEvent),
      resolve: () => ({
        workspaceId: runtime.snapshot().workspaceId,
        request: (input) => runtime.knowledge().request(input),
      }),
      window: expertisePane,
    })
    const discardDeveloperDebug = enlistDeveloperDebugIpc({
      enabled: !app.isPackaged,
      runtime: () => runtime,
    })
    let sheetSequence = 0
    let consoleFault: string[] = []
    win.webContents.on('console-message', (_event, level, message) => {
      if (level >= 3) consoleFault.push(message)
    })
    const check = async (name: string, route: string, run: () => Promise<void>) => {
      // 日常只执行明确选择的受影响流程；未设置时保留Release全量验收。
      if (selectedAudits.length && !selectedAudits.includes(name)) return
      console.log(`[smoke] start ${name}`)
      const watchdog = setTimeout(() => {
        report.push({ name, route, pass: false, error: '单项桌面验收超过60秒' })
        fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2))
        console.error(`[smoke] timeout ${name}`)
        app.exit(1)
      }, 60000)
      try {
        await run()
        report.push({ name, route, pass: true })
        console.log(`[smoke] pass ${name}`)
      } catch (error) {
        report.push({ name, route, pass: false, error: String(error) })
        console.log(`[smoke] fail ${name}: ${String(error)}`)
      } finally {
        clearTimeout(watchdog)
      }
      fs.writeFileSync(path.join(output, 'report-progress.json'), JSON.stringify(report, null, 2))
    }
    const lingerFor = async (condition: () => Promise<boolean> | boolean, message: string) => {
      for (let attempt = 0; attempt < 400; attempt++) {
        if (await condition()) return
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      throw new Error(message)
    }
    const ready = (contents = win.webContents) =>
      contents.executeJavaScript(
        // 遮挡窗口可能停止合成帧；内容就绪仍由下方 DOM 和错误断言验证。
        `new Promise(resolve => {
          const timer = setTimeout(resolve, 250);
          requestAnimationFrame(() => requestAnimationFrame(() => {
            clearTimeout(timer);
            resolve();
          }));
        })`,
      )
    const load = async (route: string) => {
      consoleFault = []
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
      // 相同 file URL 只改变 hash 时不会重载；每个用例使用独立文档，隔离弹窗和提示状态。
      await win.loadFile(painterRoute, { hash: route, query: { smoke: String(++sheetSequence) } })
      await ready()
      await new Promise((resolve) => setTimeout(resolve, 150))
      const inspectSheet = () =>
        win.webContents.executeJavaScript(
          `({ nodes: document.querySelectorAll('#app *').length, text: document.body.innerText, errors: window.__vueErrors || [] })`,
        ) as Promise<SheetParticular>
      let info = await inspectSheet()
      // The layout can mount before a redirected lazy route has any visible content.
      for (
        let attempt = 0;
        attempt < 100 && (info.nodes === 0 || info.text.trim().length <= 2);
        attempt++
      ) {
        await new Promise((resolve) => setTimeout(resolve, 50))
        await ready()
        info = await inspectSheet()
      }
      assert.deepEqual(info.errors, [], `${route} Vue 渲染错误`)
      assert.deepEqual(consoleFault, [], `${route} 控制台错误`)
      assert.ok(info.nodes > 0, `${route} 缺少主体`)
      assert.ok(info.text.trim().length > 2, `${route} 空白页面`)
    }
    for (const [name, route] of routes)
      await check(name, route, async () => {
        await load(route)
        if (name === 'runtime-logs') {
          const colors = await win.webContents.executeJavaScript(`(() => {
            const logConsole = document.querySelector('.logsWindow .console')
            const sessionList = document.querySelector('.logsWindow .sessionList')
            if (!logConsole || !sessionList) return null
            return {
              consoleBackground: getComputedStyle(logConsole).backgroundColor,
              consoleText: getComputedStyle(logConsole).color,
              sessionListBackground: getComputedStyle(sessionList).backgroundColor,
            }
          })()`)
          assert.deepEqual(colors, {
            consoleBackground: 'rgb(20, 30, 42)',
            consoleText: 'rgb(220, 230, 244)',
            sessionListBackground: 'rgb(255, 255, 255)',
          })
        }
        if (route === '/') {
          const brand = await win.webContents.executeJavaScript(
            `({ title: document.title, name: document.querySelector('.brandMarkCopy strong')?.textContent })`,
          )
          assert.equal(brand.title, '工作台 · 巴龙AI电商客服')
          assert.equal(brand.name, '巴龙AI电商客服')
        }
        if (route === '/shop/home') {
          // 旧营销首页已删除，只保留 URL 兼容；必须落到配置中心数据看板面板。
          const compat = (await win.webContents.executeJavaScript(
            `({ hash: location.hash, panels: document.querySelector('.shopMainPanelHost')?.children.length ?? 0 })`,
          )) as { hash: string; panels: number }
          assert.ok(compat.hash.includes('/shop/manage?panel=home'), '旧店铺首页未兼容跳转')
          assert.ok(compat.panels > 0, '旧店铺首页未落到数据看板面板')
        }
        if (name === 'dashboard' || name === 'shop-home') {
          assert.ok(
            await win.webContents.executeJavaScript(`(() => {
              const actions = [...document.querySelectorAll('.appSidebarFooter .footerActions')]
                .find(row => row.getClientRects().length > 0);
              if (!actions) return false;
              const [reserved, monitor] = actions.querySelectorAll('button');
              if (reserved?.textContent.trim() !== '功能预留' || !reserved.disabled || monitor?.getAttribute('aria-label') !== '回复监控') return false;
              const left = reserved.getBoundingClientRect();
              const right = monitor.getBoundingClientRect();
              // 侧栏折叠到窄宽度时底部会改单列排列，因此只要求两个按钮都可见且不重叠：
              // 宽侧栏并排、窄侧栏上下堆叠都算通过。
              const sameRow = right.left >= left.right - 1 && Math.abs(left.top - right.top) < 1;
              const stacked = right.top >= left.bottom - 1 && Math.abs(left.left - right.left) < 1;
              return left.width > 0 && right.width > 0 && (sameRow || stacked);
            })()`),
            '侧栏底部应并排显示禁用的功能预留和回复监控',
          )
        }
        if (name === 'media-library') {
          assert.ok(
            await win.webContents.executeJavaScript(`(() => {
              const toolbar = document.querySelector('.mediaToolbar');
              return toolbar?.querySelector('[aria-label="搜索文件名"]') &&
                [...toolbar.querySelectorAll('.mediaToolbarActions button')].map(button => button.textContent.trim()).join('|')
                  === '上传图片 / 视频|打开素材文件夹|刷新';
            })()`),
            '素材操作应和搜索框位于同一工具栏',
          )
          const [width, height] = win.getContentSize()
          try {
            win.setContentSize(1160, height)
            await lingerFor(
              () => win.webContents.executeJavaScript('innerWidth <= 1160'),
              '未切换到窄窗口',
            )
            assert.ok(
              await win.webContents.executeJavaScript(`(() => {
                const toolbar = document.querySelector('.mediaToolbar');
                return toolbar.scrollWidth <= toolbar.clientWidth;
              })()`),
              '窄窗口工具栏不应横向溢出',
            )
            fs.writeFileSync(
              path.join(output, 'media-library-narrow.png'),
              (await win.webContents.capturePage()).toPNG(),
            )
          } finally {
            win.setContentSize(width, height)
          }
        }
        const shot = await win.webContents.capturePage()
        assert.ok(!shot.isEmpty(), '截图为空')
        fs.writeFileSync(path.join(output, `${name}.png`), shot.toPNG())
      })
    for (const panel of panels)
      await check(`panel:${panel}`, '/shop/manage', async () => {
        await load(`/shop/manage?panel=${panel}`)
        const nodes = await win.webContents.executeJavaScript(
          `document.querySelector('.shopMainPanelHost')?.children.length`,
        )
        assert.ok(nodes > 0, `${panel} 面板未挂载`)
      })
    await check('dashboard:store-status-glass', '/', async () => {
      await load('/')
      assert.equal(
        await win.webContents.executeJavaScript(`(async () => {
          const tabs = document.querySelector('.sidebarShopToolbar .storeTabs');
          const glass = tabs.querySelector('.workbenchGlassSelection');
          const active = tabs.querySelector('button[aria-selected="true"]');
          const other = tabs.querySelector('button[aria-selected="false"]');
          const almost = (a, b) => Math.abs(a - b) < 1;
          const first = glass.getBoundingClientRect();
          if (glass.hidden || !almost(first.left, active.getBoundingClientRect().left)) return false;

          other.click();
          await Promise.resolve();
          if (other.getAttribute('aria-selected') !== 'true') return false;

          const motion = glass.getAnimations()[0];
          const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
          if (reduced ? Boolean(motion) : !motion) return false;
          if (motion) {
            motion.pause();
            motion.currentTime = 135;
            const middle = glass.getBoundingClientRect();
            const target = other.getBoundingClientRect();
            if (Math.abs(middle.left - first.left) < 1 ||
                Math.abs(middle.left - target.left) < 1) return false;
            motion.finish();
          }
          const end = glass.getBoundingClientRect();
          const target = other.getBoundingClientRect();
          if (!almost(end.left, target.left) || !almost(end.top, target.top) ||
              !almost(end.width, target.width) || !almost(end.height, target.height)) return false;

          const search = document.querySelector('.sidebarShopSearchToggle');
          search.click();
          await new Promise(requestAnimationFrame);
          if (search.getAttribute('aria-expanded') !== 'true' ||
              !document.activeElement.matches('#sidebar-shop-search input')) return false;
          search.click();
          await Promise.resolve();
          return search.getAttribute('aria-expanded') === 'false' &&
            other.getAttribute('aria-selected') === 'true';
        })()`),
        true,
        '侧栏玻璃应在两个状态间切换，搜索按钮应继续独立展开',
      )
    })
    await check('dashboard:batch-store-sessions', '/', async () => {
      const workspaceId = runtime.snapshot().workspaceId
      assert.ok(
        runtime.snapshot().stores.every((shop) => shop.platform === 'sim-local'),
        '批量店铺验收只允许本机模拟店铺',
      )
      const fixtures: string[] = []
      const offlineTab = "document.querySelector('.sidebarShopToolbar [role=tab]:last-child')"
      const onlineTab = "document.querySelector('.sidebarShopToolbar [role=tab]:first-of-type')"
      const action = (name: string) =>
        `Array.from(document.querySelectorAll('.sidebarAiControls button')).find(button => button.textContent.trim() === ${JSON.stringify(name)})`
      const modalButton = (name: string) =>
        `Array.from(document.querySelectorAll('.el-message-box button')).find(button => button.textContent.trim() === ${JSON.stringify(name)})`
      const fixtureStores = () =>
        runtime.snapshot().stores.filter((shop) => fixtures.includes(shop.id))
      try {
        for (const storeName of ['批量登录测试店一', '批量登录测试店二']) {
          const result = await runtime.execute({
            workspaceId,
            action: 'add-store',
            values: { platform: 'sim-local', storeName },
          })
          fixtures.push(String(result.data.id))
        }
        await load('/')
        await win.webContents.executeJavaScript(`${offlineTab}.click()`)
        await lingerFor(
          () =>
            win.webContents.executeJavaScript(
              `Boolean(${action('全部登录')}?.matches(':enabled'))`,
            ),
          '未登录页缺少全部登录',
        )
        assert.equal(
          await win.webContents.executeJavaScript(`Boolean(${action('全部开启 AI')})`),
          false,
        )
        assert.ok(fixtureStores().every((shop) => !shop.runtime.open))
        await win.webContents.executeJavaScript(`${action('全部登录')}.click()`)
        await lingerFor(
          () => fixtureStores().length === 2 && fixtureStores().every((shop) => shop.runtime.open),
          '全部登录未打开所有模拟店铺',
        )
        await win.webContents.executeJavaScript(`${onlineTab}.click()`)
        assert.equal(
          await win.webContents.executeJavaScript(`Boolean(${action('全部开启 AI')})`),
          true,
        )
        await win.webContents.executeJavaScript(`${offlineTab}.click()`)

        for (const decision of ['取消', '全部退出']) {
          await lingerFor(
            () =>
              win.webContents.executeJavaScript(
                `Boolean(${action('全部退出')}?.matches(':enabled'))`,
              ),
            '未登录页缺少可用的全部退出',
          )
          await win.webContents.executeJavaScript(`${action('全部退出')}.click()`)
          await lingerFor(
            () => win.webContents.executeJavaScript(`Boolean(${modalButton(decision)})`),
            '退出前未显示确认',
          )
          assert.ok(fixtureStores().every((shop) => shop.runtime.open))
          await win.webContents.executeJavaScript(`${modalButton(decision)}.click()`)
          await lingerFor(
            () => win.webContents.executeJavaScript(`!document.querySelector('.el-message-box')`),
            '退出确认没有关闭',
          )
          if (decision === '取消') assert.ok(fixtureStores().every((shop) => shop.runtime.open))
        }
        await lingerFor(
          () => fixtureStores().every((shop) => !shop.runtime.open && !shop.aiEnabled),
          '确认全部退出后模拟店铺仍打开',
        )
      } finally {
        for (const storeId of fixtures)
          await runtime.execute({
            workspaceId,
            action: 'remove-store',
            storeId,
            values: { confirmed: true },
          })
      }
    })
    await check('dashboard:window-button-hit-areas', '/', async () => {
      await load('/')
      const [width, height] = win.getContentSize()
      try {
        for (const viewportWidth of [width, 1160]) {
          win.setContentSize(viewportWidth, height)
          await lingerFor(
            () => win.webContents.executeJavaScript(`innerWidth === ${viewportWidth}`),
            '未切换到待检查的窗口宽度',
          )
          const result = await win.webContents.executeJavaScript(`(() => {
            const titlebar = document.querySelector('.workbenchTitlebar').getBoundingClientRect();
            const capsule = document.querySelector('.topHeaderCapsule').getBoundingClientRect();
            const brand = document.querySelector('.topBrandBlock').getBoundingClientRect();
            const actions = document.querySelector('.topActions').getBoundingClientRect();
            const alert = document.querySelector('.topActions .titlebarAlertButton');
            const buttons = [...document.querySelectorAll('.windowControls > button')];
            return {
              separateAlert: Boolean(alert && !document.querySelector('.topHeaderCapsule').contains(alert)) &&
                document.querySelector('.topNavigation').querySelectorAll('button').length === 2,
              centered: Math.abs((capsule.left + capsule.right) / 2 - innerWidth / 2) < 1,
              clearsControls: capsule.left > brand.right && capsule.right < actions.left,
              buttonAreas: buttons.map((button, index) => {
                const { left, right, top, bottom, width } = button.getBoundingClientRect();
                const corners = [[left + 2, top + 2], [right - 2, top + 2],
                  [left + 2, bottom - 2], [right - 2, bottom - 2]];
                return {
                  width,
                  fullHeight: Math.abs(top - titlebar.top) < 1 &&
                    Math.abs(bottom - titlebar.bottom) <= 1,
                  touchesNext: Math.abs(right - (buttons[index + 1]?.getBoundingClientRect().left ??
                    titlebar.right)) < 1,
                  cornersClickable: corners.every(([x, y]) =>
                    document.elementFromPoint(x, y)?.closest('button') === button),
                };
              }),
            };
          })()`)
          assert.equal(
            result.centered && result.clearsControls,
            true,
            `${viewportWidth}px 宽时顶部胶囊应居中且避开两侧控件`,
          )
          assert.equal(result.separateAlert, true, '预警工单应独立显示在右侧')
          assert.deepEqual(
            result.buttonAreas,
            Array.from({ length: 3 }, () => ({
              width: 46,
              fullHeight: true,
              touchesNext: true,
              cornersClickable: true,
            })),
            `${viewportWidth}px 宽时，窗口按钮热区应占满标题栏且连续到右边缘`,
          )
        }
      } finally {
        win.setContentSize(width, height)
      }
    })
    await check('config:consolidated-style', '/shop/manage', async () => {
      await load('/shop/manage')
      const nav = (await win.webContents.executeJavaScript(
        `document.querySelector('[aria-label="功能导航"]').innerText`,
      )) as string
      assert.match(nav, /接待质量\s+对话记录\s+AI训练场/)
      const select = (label: string) =>
        win.webContents.executeJavaScript(
          `Array.from(document.querySelectorAll('.siderNav button')).find(button => button.textContent.trim() === ${JSON.stringify(label)}).click()`,
        )
      await select('对话记录')
      await lingerFor(
        () =>
          win.webContents.executeJavaScript(
            `document.querySelector('.siderNav button.is-on')?.textContent.trim() === '对话记录' && document.querySelector('.knowledgeTop h1')?.textContent.trim() === '对话记录' && document.title.startsWith('对话记录 · ')`,
          ),
        '对话记录的菜单、页面与窗口标题应一致',
      )
      await select('AI训练场')
      await lingerFor(
        () =>
          win.webContents.executeJavaScript(
            `document.querySelector('.siderNav button.is-on')?.textContent.trim() === 'AI训练场' && document.querySelector('.knowledgeTop h1')?.textContent.trim() === 'AI训练场' && !document.querySelector('.knowledgeTabs')`,
          ),
        '侧栏未打开 AI训练场页面',
      )
      await select('知识库')
      await lingerFor(
        () =>
          win.webContents.executeJavaScript(
            `document.querySelector('.siderNav button.is-on')?.textContent.trim() === '知识库' && Boolean(document.querySelector('[data-testid="products-tab"].active')) && !document.querySelector('[data-testid="training-tab"]')`,
          ),
        '知识库未返回商品页或仍显示旧训练页签',
      )
      assert.ok(!nav.includes('模拟客服台') && !nav.includes('模型定制'))
      for (const label of ['登录账号', '软件偏好', '团队管理', '我的订单', '算力消耗'])
        assert.ok(!nav.includes(label))
      assert.equal(
        await win.webContents.executeJavaScript(`Boolean(document.querySelector('.sider-cs'))`),
        false,
      )
      assert.equal(
        await win.webContents.executeJavaScript(
          `Boolean(document.querySelector('.sider-recharge'))`,
        ),
        false,
      )
      const fixture = await runtime.execute({
        workspaceId: runtime.snapshot().workspaceId,
        action: 'add-store',
        values: { platform: 'sim-local', storeName: '隔离风格测试店' },
      })
      const fixtureShopIdent = String(fixture.data.id)
      try {
        const key = 'shop-onboarding-progress:v2:' + JSON.stringify(fixtureShopIdent)
        await win.webContents.executeJavaScript(
          `localStorage.setItem(${JSON.stringify(key)}, JSON.stringify({ phase: 'settings', position: 0 }))`,
        )
        await load('/shop/manage')
        const resume = `document.querySelector('[data-action="resume-onboarding"][aria-label^="隔离风格测试店"]:enabled')`
        await lingerFor(
          () => win.webContents.executeJavaScript(`Boolean(${resume})`),
          '未找到隔离店的继续引导按钮',
        )
        await win.webContents.executeJavaScript(`${resume}.click()`)
        const start = `document.querySelector('[data-start]:enabled')`
        await lingerFor(
          () => win.webContents.executeJavaScript(`Boolean(${start})`),
          '未找到开始配置按钮',
        )
        await win.webContents.executeJavaScript(`${start}.click()`)
        await lingerFor(
          () =>
            win.webContents.executeJavaScript(
              `Boolean(document.querySelector('textarea[aria-label="客服回复要求"]'))`,
            ),
          '进入客服风格后未找到客服回复要求',
        )
        assert.ok(
          await win.webContents.executeJavaScript(
            `document.querySelectorAll('[data-style]').length === 4 && !document.querySelector('[aria-label="回复字数上限"]')`,
          ),
        )
        assert.ok(runtime.snapshot().stores.every((store) => !store.aiEnabled))
        fs.writeFileSync(
          path.join(output, 'basic-settings-style.png'),
          (await win.webContents.capturePage()).toPNG(),
        )
      } finally {
        // This suite shares one isolated runtime; never leak this fixture into
        // subsequent business checks, even when a UI assertion fails.
        await runtime.execute({
          workspaceId: runtime.snapshot().workspaceId,
          action: 'remove-store',
          storeId: fixtureShopIdent,
          values: { confirmed: true },
        })
        assert.ok(!runtime.snapshot().stores.some((store) => store.id === fixtureShopIdent))
      }
    })
    await check('assist:glass-tabs', '/float/assist', async () => {
      await load('/float/assist')
      assert.equal(
        await win.webContents.executeJavaScript(`(async () => {
          const tabs = document.querySelector('.assistTabs');
          const glass = tabs.querySelector('.workbenchGlassSelection');
          const aftersale = tabs.querySelector('[data-assist-tab="aftersale"]');
          const start = glass.getBoundingClientRect().left;
          if (glass.hidden || tabs.querySelectorAll('[aria-pressed="true"]').length !== 1) return false;
          aftersale.click();
          await Promise.resolve();
          const motion = glass.getAnimations()[0];
          const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
          if (reduced ? Boolean(motion) : !motion) return false;
          const target = aftersale.getBoundingClientRect();
          if (motion) {
            motion.pause();
            motion.currentTime = 135;
            const middle = glass.getBoundingClientRect().left;
            if (middle <= start || middle >= target.left) return false;
            motion.finish();
          }
          return Math.abs(glass.getBoundingClientRect().left - target.left) < 1 &&
            Math.abs(glass.getBoundingClientRect().width - target.width) < 1 &&
            aftersale.getAttribute('aria-pressed') === 'true' &&
            tabs.querySelectorAll('[aria-pressed="true"]').length === 1 &&
            document.querySelector('.assistToolbar')?.textContent.includes('售后聚合') &&
            document.querySelector('.assistToolbar .assistShopFilter').getBoundingClientRect().right <=
              document.querySelector('.assistCenter').getBoundingClientRect().right;
        })()`),
        true,
        '预警、工单和售后应共用一个玻璃选中态，售后筛选应适配浮窗宽度',
      )
    })
    await check('redirect', '/float/messages', async () => {
      await load('/float/messages')
      assert.equal(await win.webContents.executeJavaScript('location.hash'), '#/float/assist')
    })
    await check('unknown-route', '/unknown', async () => {
      await load('/unknown')
      assert.equal(await win.webContents.executeJavaScript('location.hash'), '#/')
    })
    await check('dialogs-and-navigation', '/', async () => {
      await load('/')
      assert.ok(
        await win.webContents.executeJavaScript(
          `(async () => {
            const toggle = document.querySelector('.sidebarShopSearchToggle');
            if (!toggle) return false;
            toggle.click();
            await new Promise(requestAnimationFrame);
            const search = document.querySelector('.sidebarShopSearch input[aria-label="搜索账号或平台"]');
            return search?.getBoundingClientRect().width > 0 && !document.querySelector('.storeAddBtn');
          })()`,
        ),
        '侧栏搜索按钮应能展开搜索框，且侧栏不再有添加店铺加号',
      )
      assert.equal(
        await win.webContents.executeJavaScript(
          `document.querySelectorAll('.el-overlay:not([style*="display: none"])').length`,
        ),
        0,
      )
      await win.webContents.executeJavaScript(
        `document.querySelector('[data-action="add-shop"]').click()`,
      )
      await ready()
      const qianniuAvailability = runtime
        .snapshot()
        .capabilities.platforms.find((item) => item.id === 'qianniu')?.availability
      assert.ok(
        qianniuAvailability === 'ready' ||
          qianniuAvailability === 'addon-missing' ||
          qianniuAvailability === 'not-ready',
      )
      // 千牛已改开源接入：状态文案是「未检测到客户端 / 待开启 / 已开通」，
      // 不再是旧私有加载项时代的「缺少加载项」。
      const qianniuCondition =
        qianniuAvailability === 'ready'
          ? '已开通'
          : qianniuAvailability === 'not-ready'
            ? '待开启'
            : '未检测到客户端'
      assert.ok(
        await win.webContents.executeJavaScript(
          `(() => {
            const dialog = document.querySelector('.addShopDialog');
            const card = id => dialog?.querySelector('[data-platform="' + id + '"]');
            // 接入状态随本机能力变化（已开通 / 网页后台 / 待开启 / 未检测到客户端 / 未开通），
            // 这里校验卡片结构与关键平台都在，具体文案由 capabilities 推导后单独核对千牛。
            const statuses = ['已开通', '网页后台', '待开启', '未检测到客户端', '未开通'];
            const hasStatus = id => {
              const node = card(id);
              return Boolean(node) && statuses.some(text => node.textContent.includes(text));
            };
            return dialog && dialog.querySelectorAll('[data-platform]').length === 9
              && ['pdd-web', 'xianyu', 'qianniu', 'doudian-web'].every(hasStatus)
              && !card('doudian-client') && !card('pdd-client')
              && card('qianniu').textContent.includes('千牛客户端')
              && card('qianniu').textContent.includes(${JSON.stringify(qianniuCondition)})
              && dialog.querySelector('button[type="submit"]').disabled
              && !dialog.querySelector('[aria-pressed="true"]')
              && !dialog.querySelector('input[aria-label="店铺名称"]');
          })()`,
        ),
        '平台选择应准确显示接入状态，默认不选且禁止直接提交',
      )
      await lingerFor(
        () =>
          win.webContents.executeJavaScript(
            `Boolean(document.querySelector('.addShopDialog')) && !document.querySelector('.addShopDialog')?.closest('.dialog-fade-enter-active')`,
          ),
        '添加店铺弹窗应完成入场动画',
      )
      fs.writeFileSync(
        path.join(output, 'add-platform-dialog.png'),
        (await win.capturePage()).toPNG(),
      )
      await win.webContents.executeJavaScript(
        `document.querySelector('[aria-label="取消添加店铺"]').click()`,
      )
      await ready()
      for (let attempt = 0; attempt < 100; attempt++) {
        if (
          await win.webContents.executeJavaScript(
            `document.querySelectorAll('.el-overlay:not([style*="display: none"])').length === 0`,
          )
        )
          break
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      assert.equal(
        await win.webContents.executeJavaScript(
          `document.querySelectorAll('.el-overlay:not([style*="display: none"])').length`,
        ),
        0,
        '取消后弹窗应关闭且不执行添加',
      )
      await win.webContents.executeJavaScript(
        `Array.from(document.querySelectorAll('.topNavigation button')).find(b => b.textContent.includes('配置中心')).click()`,
      )
      await ready()
      await lingerFor(
        () => win.webContents.executeJavaScript("location.hash === '#/shop/manage'"),
        '配置中心路由应完成切换',
      )
      assert.equal(
        await win.webContents.executeJavaScript(`document.querySelectorAll('.el-message').length`),
        0,
        '导航不应触发业务占位提示',
      )
    })
    await check('config:embedded-workbench', '/', async () => {
      await load('/')
      const capsuleLeft = () =>
        win.webContents.executeJavaScript(
          "document.querySelector('.topHeaderCapsule').getBoundingClientRect().left",
        )
      const workbenchLeft = await capsuleLeft()
      const configurationButton = await win.webContents.executeJavaScript(`(() => {
        globalThis.__configHeader = document.querySelector('.workbenchTitlebar');
        const rect = document.querySelectorAll('.topNavigation button')[1].getBoundingClientRect();
        return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
      })()`)
      win.focus()
      win.webContents.focus()
      win.webContents.sendInputEvent({
        type: 'mouseDown',
        button: 'left',
        clickCount: 1,
        ...configurationButton,
      })
      try {
        await lingerFor(
          () =>
            win.webContents.executeJavaScript(`(() => {
              const nav = document.querySelector('.topNavigation');
              const glass = nav.querySelector('.workbenchGlassSelection');
              const surface = glass.querySelector('.workbenchGlassSurface');
              if (!nav.querySelectorAll('button')[1].matches(':active')) return false;
              const ratio = surface.getBoundingClientRect().width / glass.getBoundingClientRect().width;
              const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
              return reduced ? Math.abs(ratio - 1) < .01 : ratio > 1.07;
            })()`),
          '按下配置中心按钮时应先放大玻璃表面',
        )
      } finally {
        win.webContents.sendInputEvent({
          type: 'mouseUp',
          button: 'left',
          clickCount: 1,
          ...configurationButton,
        })
      }
      await lingerFor(
        () =>
          win.webContents.executeJavaScript(`(() => {
            const active = document.querySelector('.topNavigation button.active');
            const glass = document.querySelector('.topNavigation .workbenchGlassSelection');
            return active?.textContent.includes('配置中心') && glass && !glass.hidden;
          })()`),
        '配置中心的玻璃选中态未出现',
      )
      assert.equal(
        await win.webContents.executeJavaScript(`(() => {
          const nav = document.querySelector('.topNavigation');
          const [previous, active] = nav.querySelectorAll('button');
          const glass = nav.querySelector('.workbenchGlassSelection');
          const start = previous.getBoundingClientRect();
          const target = active.getBoundingClientRect();
          const motion = glass.getAnimations()[0];
          if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
            return !motion && Math.abs(glass.getBoundingClientRect().left - target.left) < 1;
          }
          if (!motion) return false;
          motion.pause();
          motion.currentTime = 135;
          const middle = glass.getBoundingClientRect();
          motion.finish();
          const end = glass.getBoundingClientRect();
          return middle.left > start.left && middle.left < target.left &&
            middle.width > target.width + 1 &&
            Math.abs(end.left - target.left) < 1 && Math.abs(end.width - target.width) < 1;
        })()`),
        true,
        '同一玻璃块应滑动、拉伸并对齐选中入口，同时遵循减少动态效果设置',
      )
      await lingerFor(
        () =>
          win.webContents.executeJavaScript(`(() => {
            const glass = document.querySelector('.topNavigation .workbenchGlassSelection');
            const surface = glass.querySelector('.workbenchGlassSurface');
            return Math.abs(surface.getBoundingClientRect().width - glass.getBoundingClientRect().width) < .1;
          })()`),
        '松开后放大的玻璃表面应恢复正常尺寸',
      )
      await ready()
      await lingerFor(
        () =>
          win.webContents.executeJavaScript(
            "Boolean(document.querySelector('.shopManage .shell'))",
          ),
        '配置中心页面未挂载',
      )
      assert.equal(
        await win.webContents.executeJavaScript(`(() => {
        const header = document.querySelector('.workbenchTitlebar');
        const configuration = document.querySelector('.shopManage');
        const sidebar = document.querySelector('.storeSidebar');
        return header === globalThis.__configHeader && document.querySelectorAll('.workbenchTitlebar').length === 1
          && configuration && !configuration.querySelector('.topbar')
          && !/返回工作台|商品自动学习|官网/.test(configuration.textContent)
          && getComputedStyle(sidebar).display === 'none'
          && document.querySelector('.topNavigation button.active').textContent.includes('配置中心')
          && configuration.getBoundingClientRect().top >= header.getBoundingClientRect().bottom - 1
          && configuration.getBoundingClientRect().bottom <= innerHeight + 1
          && configuration.querySelector('.shell').getBoundingClientRect().height > 300;
      })()`),
        true,
        '配置中心应共用原顶栏并适配剩余高度',
      )
      assert.equal(await capsuleLeft(), workbenchLeft, '切换到配置中心时顶部导航左缘应保持固定')
      fs.writeFileSync(
        path.join(output, 'embedded-configuration.png'),
        (await win.capturePage()).toPNG(),
      )
      await win.webContents.executeJavaScript(
        `document.querySelectorAll('.topNavigation button')[0].click()`,
      )
      await lingerFor(
        () => win.webContents.executeJavaScript("!document.querySelector('.shopManage')"),
        '配置中心页面未退出',
      )
      assert.equal(await capsuleLeft(), workbenchLeft, '切回接待中心时顶部导航左缘应保持固定')
      assert.equal(
        await win.webContents.executeJavaScript(
          `document.querySelector('.workbenchTitlebar') === globalThis.__configHeader && !document.querySelector('.shopManage') && getComputedStyle(document.querySelector('.storeSidebar')).display !== 'none'`,
        ),
        true,
      )
      await load('/shop/manage?panel=shops')
      await lingerFor(
        () =>
          win.webContents.executeJavaScript(
            "Boolean(document.querySelector('.shopManage .sider'))",
          ),
        '配置中心侧栏未挂载',
      )
      assert.equal(
        await win.webContents.executeJavaScript(
          `document.querySelectorAll('.workbenchTitlebar').length === 1 && Boolean(document.querySelector('.shopManage .sider'))`,
        ),
        true,
        '直接配置链接也应使用工作台外壳',
      )

      assert.equal(
        await win.webContents.executeJavaScript(`(async () => {
          const filters = document.querySelector('.shopStatusFilters');
          const glass = filters?.querySelector('.workbenchGlassSelection');
          const target = filters?.querySelectorAll('button')[1];
          if (!glass || glass.hidden || !target) return false;
          const start = glass.getBoundingClientRect().left;
          target.click();
          await Promise.resolve();
          const motion = glass.getAnimations()[0];
          const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
          if (reduced ? Boolean(motion) : !motion) return false;
          const destination = target.getBoundingClientRect();
          if (motion) {
            motion.pause();
            motion.currentTime = 135;
            const middle = glass.getBoundingClientRect().left;
            if (middle <= start || middle >= destination.left) return false;
            motion.finish();
          }
          return filters.querySelectorAll('[aria-pressed="true"]').length === 1 &&
            target.getAttribute('aria-pressed') === 'true' &&
            Math.abs(glass.getBoundingClientRect().left - destination.left) < 1;
        })()`),
        true,
        '店铺登录状态筛选应共用一个玻璃选中块',
      )
    })
    await check('add-store-direct-login', '/', async () => {
      await load('/')
      const [originalWidth, originalHeight] = win.getContentSize()
      const sessions = new Set<Session>()
      let storeId = ''
      const onSession = (ses: Session) => {
        // 只在此隔离用例创建店铺时拦截新分区，所有 HTTPS 响应都留在本机。
        ses.protocol.handle(
          'https',
          () =>
            new Response(
              '<!doctype html><html><body><h1>离线平台登录夹具</h1><input aria-label="夹具登录账号"></body></html>',
              { headers: { 'content-type': 'text/html; charset=utf-8' } },
            ),
        )
        sessions.add(ses)
      }
      const snapshot = () =>
        win.webContents.executeJavaScript(
          'window.balongDesktop.backendSnapshot()',
        ) as Promise<BackendStill>
      const execute = async (action: 'close-store' | 'remove-store') => {
        const s = await snapshot()
        await win.webContents.executeJavaScript(
          `window.balongDesktop.backendExecute(${JSON.stringify({ action, storeId, values: { confirmed: true }, workspaceId: s.workspaceId })})`,
        )
      }
      const before = new Set((await snapshot()).stores.map((store) => store.id))
      app.on('session-created', onSession)
      try {
        win.setContentSize(Math.min(originalWidth, 1160), originalHeight)
        await win.webContents.executeJavaScript(
          `document.querySelector('[data-action="add-shop"]').click()`,
        )
        await ready()
        await win.webContents.executeJavaScript(
          `document.querySelector('[data-platform="pdd-web"]').click()`,
        )
        await lingerFor(
          async () =>
            win.webContents.executeJavaScript(
              `!document.querySelector('.addShopDialog button[type="submit"]').disabled`,
            ),
          '选中平台后添加按钮未启用',
        )
        await win.webContents.executeJavaScript(
          `document.querySelector('.addShopDialog button[type="submit"]').click()`,
        )
        await lingerFor(async () => {
          const added = (await snapshot()).stores.find((store) => !before.has(store.id))
          storeId = added?.id || ''
          return Boolean(added?.runtime.open)
        }, '添加后没有打开平台店铺')
        const store = (await snapshot()).stores.find((row) => row.id === storeId)
        assert.equal(store?.platform, 'pdd-web')
        assert.equal(store?.aiEnabled, false)
        await lingerFor(
          async () =>
            win.webContents.executeJavaScript(
              `!Array.from(document.querySelectorAll('.addShopDialog')).some(el => el.getBoundingClientRect().width && el.getBoundingClientRect().height)`,
            ),
          '添加后弹窗未收起',
        )
        assert.equal(
          await win.webContents.executeJavaScript(
            `Boolean(document.querySelector('.shopSetupPage'))`,
          ),
          false,
          '登录完成前不能显示新手引导',
        )
        const view = win.contentView.children.find(
          (child) => child instanceof WebContentsView && child.webContents !== win.webContents,
        )
        assert.ok(view instanceof WebContentsView, '登录 WebContentsView 未建立')
        // 当前 Electron View 没有可见性 getter；平台呈现器只在显示时赋予这组布局尺寸。
        await lingerFor(
          () => view.getBounds().width > 0 && view.getBounds().height > 0,
          '登录视图未铺排',
        )
        // 新店九步引导在顶栏下方固定预留 144px 步骤条；登录页顶边因此是 216 而不是旧的 72。
        const [contentWidth, contentHeight] = win.getContentSize()
        assert.deepEqual(
          view.getBounds(),
          { x: 300, y: 216, width: contentWidth - 300, height: contentHeight - 216 },
          '九步引导应为登录页让出步骤条高度',
        )
        assert.ok(view.webContents.getURL().startsWith('https://'), '平台入口地址未加载')
        assert.ok(
          (await view.webContents.executeJavaScript('document.body.innerText')).includes(
            '离线平台登录夹具',
          ),
          '应显示本机拦截的登录内容',
        )
        assert.ok(sessions.size > 0, '必须实际拦截独立店铺分区')
        const guide = (await win.webContents.executeJavaScript(`(() => {
          const header = document.querySelector('.newStoreHeader');
          if (!header) return null;
          const rect = header.getBoundingClientRect();
          const sidebar = document.querySelector('.storeSidebar');
          const titlebar = document.querySelector('.workbenchTitlebar');
          const steps = Array.from(header.querySelectorAll('.newStoreSteps .wizardStep'));
          return {
            rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
            sidebarWidth: Math.round(sidebar.getBoundingClientRect().right),
            titlebarHeight: Math.round(titlebar.getBoundingClientRect().bottom),
            steps: steps.map((node) => node.textContent.replace(/[0-9✓—\\s]/g, '')),
            current: steps.findIndex((node) => node.getAttribute('aria-current') === 'step'),
            confirm: header.querySelector('.loginConfirm')?.textContent || '',
            setupPage: Boolean(document.querySelector('.shopSetupPage')),
            sidebarActive: !sidebar.closest('[inert]'),
            headerActive: !titlebar.closest('[inert]'),
          };
        })()`)) as {
          rect: { x: number; y: number; width: number; height: number }
          sidebarWidth: number
          titlebarHeight: number
          steps: string[]
          current: number
          confirm: string
          setupPage: boolean
          sidebarActive: boolean
          headerActive: boolean
        }
        assert.ok(guide, '添加店铺后没有显示九步引导')
        assert.equal(guide.rect.x, guide.sidebarWidth, '引导左侧应对齐店铺栏')
        assert.equal(guide.rect.width, contentWidth - guide.sidebarWidth, '引导应占满店铺区域')
        assert.ok(
          guide.rect.y >= guide.titlebarHeight && guide.rect.y - guide.titlebarHeight <= 8,
          '引导应位于顶栏下方且保留工作台间距',
        )
        assert.equal(
          guide.rect.y + guide.rect.height,
          view.getBounds().y,
          '引导底部应接合原生登录页',
        )
        assert.deepEqual(guide.steps, [
          '登录',
          '读取商品',
          '开始配置',
          '客服风格',
          '物流与发货',
          '接待设置',
          '售后政策',
          '确认信息',
          '完成',
        ])
        assert.equal(guide.current, 0, '登录应为当前步骤')
        assert.ok(guide.confirm.includes('请在下方完成平台登录'))
        assert.equal(guide.setupPage, false, '九步引导期间不能显示旧基础设置页')
        assert.equal(guide.sidebarActive, true, '引导应保留左侧店铺栏')
        assert.equal(guide.headerActive, true, '引导应保留顶部导航')
        const auditSigninButton = async () => {
          const button = (await win.webContents.executeJavaScript(`(() => {
            const node = document.querySelector('.loginConfirm button');
            const rect = node.getBoundingClientRect();
            const x = Math.round(rect.left + rect.width / 2);
            const hit = [rect.top + 4, rect.bottom - 4].every(y => node.contains(document.elementFromPoint(x, y)));
            return { x, y: Math.round(rect.top + rect.height / 2), bottom: rect.bottom, hit };
          })()`)) as { x: number; y: number; bottom: number; hit: boolean }
          assert.ok(
            button.hit && button.bottom + 5 <= view.getBounds().y,
            '登录确认按钮及焦点描边必须完整位于原生店铺页上方',
          )
          return { x: button.x, y: button.y }
        }
        await auditSigninButton()
        await ready(view.webContents)
        fs.writeFileSync(
          path.join(output, 'add-store-login-view.png'),
          (await view.webContents.capturePage()).toPNG(),
        )
        fs.writeFileSync(
          path.join(output, 'add-store-direct-login.png'),
          (await win.capturePage()).toPNG(),
        )
        assert.equal(
          await win.webContents.executeJavaScript(
            `document.querySelectorAll('.newStoreHeader button.wizardStep:enabled, .newStoreTitle button:enabled').length`,
          ),
          0,
          '登录引导不应允许跳转或跳过',
        )
        assert.equal(view.getBounds().y, 216, '登录步骤应继续为平台页预留位置')
        const zoomTrigger = "document.querySelector('.platformZoomTrigger')"
        const zoomEntries = "document.querySelectorAll('.platformZoomMenu [role=menuitem]')"
        assert.equal(
          await win.webContents.executeJavaScript(
            `${zoomTrigger}.querySelector('.platformZoomLabel').innerText`,
          ),
          '网页缩放',
        )
        const chooseZoom = async (percent: number) => {
          await win.webContents.executeJavaScript(`${zoomTrigger}.click()`)
          await lingerFor(
            () =>
              win.webContents.executeJavaScript(
                `Array.from(${zoomEntries}).some(item => item.getBoundingClientRect().height > 0)`,
              ),
            '网页缩放菜单未打开',
          )
          assert.equal(await win.webContents.executeJavaScript(`${zoomEntries}.length`), 6)
          if (percent === 125) {
            await new Promise((resolve) => setTimeout(resolve, 200))
            fs.writeFileSync(
              path.join(output, 'platform-zoom.png'),
              (await win.capturePage()).toPNG(),
            )
          }
          await win.webContents.executeJavaScript(
            `Array.from(${zoomEntries}).find(item => item.firstElementChild.textContent === '${percent}%').click()`,
          )
          await lingerFor(
            () => Math.round(view.webContents.getZoomFactor() * 100) === percent,
            '店铺原生页面未应用所选缩放',
          )
          await lingerFor(
            () =>
              win.webContents.executeJavaScript(
                `${zoomTrigger}.getAttribute('aria-label').endsWith('${percent}%')`,
              ),
            '缩放按钮未显示所选比例',
          )
        }
        await chooseZoom(125)
        await chooseZoom(100)
        win.setContentSize(1160, originalHeight)
        await lingerFor(
          () => win.webContents.executeJavaScript('innerWidth === 1160'),
          '未进入窄窗口布局',
        )
        assert.equal(
          await win.webContents.executeJavaScript(`(() => {
            const capsule = document.querySelector('.topHeaderCapsule').getBoundingClientRect();
            const alert = document.querySelector('.titlebarAlertButton');
            const zoom = ${zoomTrigger};
            const windowButtons = document.querySelector('.windowControls');
            return capsule.right < alert.getBoundingClientRect().left &&
              alert.getBoundingClientRect().right < zoom.getBoundingClientRect().left &&
              zoom.getBoundingClientRect().right < windowButtons.getBoundingClientRect().left &&
              alert.textContent.includes('预警工单') &&
              getComputedStyle(zoom.querySelector('.platformZoomLabel')).display === 'none';
          })()`),
          true,
          '窄窗口应保留预警工单文字，右侧各个控件之间无重叠',
        )
        win.setContentSize(Math.max(originalWidth, 1600), originalHeight)
        await ready()
        const point = await auditSigninButton()
        win.webContents.sendInputEvent({
          type: 'mouseDown',
          button: 'left',
          clickCount: 1,
          ...point,
        })
        win.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...point })
        await lingerFor(
          () =>
            win.webContents.executeJavaScript(
              `document.querySelector('.loginConfirm [role="alert"]')?.textContent.includes('尚未确认登录') === true`,
            ),
          '离线夹具中点击确认应显示未登录提示',
        )
        await auditSigninButton()

        // 同一隔离店铺切到正常接待布局后，原生页必须接到标题栏底边。
        for (const width of new Set([1160, Math.max(1440, originalWidth)])) {
          win.setContentSize(width, originalHeight)
          await lingerFor(
            () => win.webContents.executeJavaScript(`innerWidth === ${width}`),
            '未切换到待检查的接待页宽度',
          )
          runtime.presentStore(storeId, true, 'default')
          const titlebarBottom = await win.webContents.executeJavaScript(
            "document.querySelector('.workbenchTitlebar').getBoundingClientRect().bottom",
          )
          const bounds = view.getBounds()
          assert.equal(bounds.y, Math.round(titlebarBottom), '接待页顶部应贴合标题栏底边')
          assert.equal(bounds.y + bounds.height, win.getContentSize()[1], '接待页应铺满剩余高度')
        }
      } finally {
        app.removeListener('session-created', onSession)
        if (!storeId)
          storeId = (await snapshot()).stores.find((store) => !before.has(store.id))?.id || ''
        try {
          if (storeId) {
            await execute('close-store')
            await execute('remove-store')
          }
        } finally {
          for (const ses of sessions) ses.protocol.unhandle('https')
          win.setContentSize(originalWidth, originalHeight)
        }
      }
    })
    await check('reply-monitor:compact-window', '/replyMonitor', async () => {
      await load('/')
      await runtime.execute({
        workspaceId: runtime.snapshot().workspaceId,
        action: 'open-reply-monitor',
        values: {},
      })
      const monitor = BrowserWindow.getAllWindows().find((item) =>
        item.webContents.getURL().endsWith('#/replyMonitor'),
      )
      assert.ok(monitor, '必须打开小型回复监控')
      try {
        for (let i = 0; i < 80; i++) {
          if (
            (await monitor.webContents.executeJavaScript('document.body.innerText')).includes(
              '回复监控',
            )
          )
            break
          await new Promise((resolve) => setTimeout(resolve, 50))
        }
        const text = (await monitor.webContents.executeJavaScript(
          'document.body.innerText',
        )) as string
        assert.ok(text.includes('回复监控'))
        assert.ok(text.includes('高级日志'))
        assert.equal(monitor.getParentWindow(), win)
        assert.equal(monitor.isAlwaysOnTop(), false, '不可置顶覆盖其他应用')
        const bounds = monitor.getBounds(),
          parent = win.getContentBounds()
        assert.equal(bounds.width, 340)
        assert.equal(bounds.height, Math.min(400, parent.height - 24))
        const topArrangement: { title: number; product: number; messagesTop: number } =
          await monitor.webContents.executeJavaScript(`
            ({
              title: document.querySelector('.replyMonitor header').getBoundingClientRect().height,
              product: document.querySelector('[data-product]').getBoundingClientRect().height,
              messagesTop: document.querySelector('[data-zone="bubbles"]').getBoundingClientRect().top
            })
          `)
        assert.ok(topArrangement.title <= 32, '监控标题栏应保持紧凑')
        assert.ok(topArrangement.product <= 32, '商品摘要应保持紧凑')
        assert.ok(topArrangement.messagesTop <= 114, '顶部应为聊天记录留出空间')
        assert.ok(Math.abs(bounds.x - parent.x - 12) <= 2)
        assert.ok(Math.abs(bounds.y + bounds.height - parent.y - parent.height + 12) <= 2)
        const image = await monitor.webContents.capturePage()
        fs.writeFileSync(path.join(output, 'reply-monitor.png'), image.toPNG())
      } finally {
        monitor.destroy()
      }
    })
    await check('desktop-ipc', '/', async () => {
      await load('/')
      win.setPosition(120, 120)
      const start = win.getPosition()
      assert.equal(
        await win.webContents.executeJavaScript(
          `window.balongDesktop.beginMove({screenX:NaN,screenY:10})`,
        ),
        false,
      )
      assert.equal(
        await win.webContents.executeJavaScript(
          `window.balongDesktop.beginMove({screenX:${start[0] + 200},screenY:${start[1] + 20}})`,
        ),
        true,
      )
      await win.webContents.executeJavaScript(
        `window.balongDesktop.move({screenX:${start[0] + 260},screenY:${start[1] + 80}})`,
      )
      await new Promise((resolve) => setTimeout(resolve, 100))
      assert.deepEqual(win.getPosition(), [start[0] + 60, start[1] + 60])
      await win.webContents.executeJavaScript('window.balongDesktop.endMove()')
      await win.webContents.executeJavaScript(
        `window.balongDesktop.move({screenX:800,screenY:800})`,
      )
      await new Promise((resolve) => setTimeout(resolve, 50))
      assert.deepEqual(win.getPosition(), [start[0] + 60, start[1] + 60], '结束拖动后不能继续移动')
      const rejected = await win.webContents.executeJavaScript(
        `window.balongDesktop.openExternal('javascript:alert(1)').then(() => false, () => true)`,
      )
      assert.equal(rejected, true)
      assert.equal(await win.webContents.executeJavaScript(`typeof window.require`), 'undefined')
    })
    await simulationOnboardingAudits({ win, runtime, load, check, outputDir: output })
    await commonWordingAudits({ win, load, check })
    await simpleSigninAudits({ win, load, check })
    await check('business:review-failure-details', '/logs', async () => {
      const state = emptyStill()
      state.stores.push({
        id: 'review-test-shop',
        storeName: '发送审核测试店',
        platform: 'sim-local',
        group: '',
        aiEnabled: true,
        runtime: { online: true, open: true, authenticated: true },
      })
      const review = new AssessConsole(
        () => state,
        () => {},
      )
      try {
        const decision = review.propose({
          storeId: state.stores[0].id,
          uid: 'review-test-buyer',
          text: '本地模拟回复',
          thread: [{ from: 'buyer', content: '模拟买家询问', ts: 100 }],
          isCurrent: () => true,
          getHistory: async () => ({ known: true, messages: [] }),
        })
        state.stores[0].runtime.online = false
        assert.equal(await decision, false)
        state.stores[0].runtime.online = true
        const log = review.snapshot().logs.find((entry) => entry.reviewFailure)
        assert.ok(log)
        discardBusiness()
        discardBusiness = enlistBusinessIpc({
          ...runtime,
          snapshot: () => ({ ...runtime.snapshot(), review: review.snapshot() }),
        })
        await load('/logs')
        const rowPicker = JSON.stringify(`[data-log-id="${log.id}"]`)
        const details = `document.querySelector(${rowPicker})?.querySelector('.messageDetailsButton')`
        await lingerFor(
          () => win.webContents.executeJavaScript(`Boolean(${details})`),
          '发送审核日志未显示',
        )
        await win.webContents.executeJavaScript(`${details}.click()`)
        await lingerFor(
          () =>
            win.webContents.executeJavaScript(`
              (() => {
                const detail = document.querySelector(${rowPicker})?.querySelector('[aria-label="发送审核详情"]')
                const flags = Array.from(detail?.querySelectorAll('li') ?? [])
                return detail?.textContent.includes('platform_chat_not_ready') &&
                  detail.textContent.includes('等待确认时') &&
                  flags.some(flag => flag.textContent.includes('聊天在线') && flag.lastElementChild?.textContent === '否')
              })()
            `),
          '展开后未显示发生当时的错误码、阶段和离线状态',
        )
        await ready()
        fs.writeFileSync(
          path.join(output, 'review-failure-details.png'),
          (await win.webContents.capturePage()).toPNG(),
        )
      } finally {
        review.dispose()
        discardBusiness()
        discardBusiness = enlistBusinessIpc(runtime)
      }
    })
    await businessAudits({
      win,
      dataDir: payloadDir,
      check,
      load,
      knowledge: (input) => runtime.knowledge().request(input),
      knowledgeRepository: () => runtime.knowledge().repository,
      restart: async () => {
        discardBusiness()
        discardFeatures()
        await runtime.dispose()
        runtime = buildWorkspaceEngine({
          factory: () => buildOnsiteEngine({ dataDir: payloadDir, getWindow: () => win }),
        })
        discardBusiness = enlistBusinessIpc(runtime)
        discardFeatures = enlistPlatformFeatureIpc({ runtime, authorize: requireAppFrame })
        await load('/settings')
      },
    })
    if (!selectedAudits.length || selectedAudits.some((name) => name.startsWith('managed:')))
      await hostedAudits({
        win,
        dataDir: payloadDir,
        outputDir: output,
        original: runtime,
        load,
        check,
        bind(next) {
          discardBusiness()
          discardFeatures()
          discardBusiness = enlistBusinessIpc(next)
          discardFeatures = enlistPlatformFeatureIpc({
            runtime: next,
            authorize: requireAppFrame,
          })
        },
      })
    await domSendAudits(check)
    await check('pdd:manual-reply-source', '/fixture/pdd', () => pddManualAnswerAudit())
    await simAudits({ win, check, load })
    await check('product:training-and-approved-reply', '/shop/manage?panel=training', () =>
      merchandiseAnswerAudit({
        win,
        load,
        knowledge: (input) => runtime.knowledge().request(input),
        repository: runtime.knowledge().repository,
      }),
    )
    if (!selectedAudits.length || selectedAudits.includes('business:developer-console'))
      await developerDebugAudits({ win, runtime, check, outputDir: output, load })
    for (const name of selectedAudits) {
      if (!report.some((result) => result.name === name))
        report.push({ name, route: '', pass: false, error: '指定验收项不存在或未运行' })
    }
    const failure = report.some((result) => !result.pass)
    fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2))
    discard2()
    discardBusiness()
    discardFeatures()
    discardDeveloperDebug()
    discardExpertise()
    expertisePane.dispose()
    await runtime.dispose()
    win.destroy()
    console.log(
      `桌面验收：${report.filter((r) => r.pass).length}/${report.length} 通过；报告 ${output}`,
    )
    app.exit(failure ? 1 : 0)
  })
  .catch((error) => {
    fs.mkdirSync(output, { recursive: true })
    fs.writeFileSync(path.join(output, 'failure.txt'), String(error))
    console.error(error)
    app.exit(1)
  })
