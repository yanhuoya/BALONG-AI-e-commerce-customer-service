import { sightVerificationPicturePayloadLink } from './sightModelVerification'
import { hasNativeFrame } from './panes'
import { execFile } from 'node:child_process'
import { BrowserWindow, safeStorage, session } from 'electron'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { guessFrameToken, modelNoticeSchema } from './frameShrink'
import { AnswerOrigins } from './answerOrigins'
import {
  fallbackDefaultAnswerCadence,
  outletReceptionKeywordsScreen,
} from '../src/shared/contracts/backend'
import type { BackendStill, BackendOutcome, CommandEntry } from '../src/shared/contracts/backend'
import type { ExpertiseRelay, ExpertiseParticular } from '../src/shared/contracts/expertiseTenant'
import type { ExpertiseSheet, ExpertiseMerchandiseCard } from '../src/shared/contracts/expertise'
import type { ExpertiseVault } from './knowledge'
import { receptionCenterName } from '../src/shared/label'

type Check = (name: string, route: string, run: () => Promise<void>) => Promise<void>
/** 全部使用临时工作区、合成文字和本机 HTTP，不打开真实店铺或调用真实模型。 */
export async function businessAudits(options: {
  win: BrowserWindow
  dataDir: string
  check: Check
  load: (route: string) => Promise<void>
  restart: () => Promise<void>
  knowledge: ExpertiseRelay['request']
  knowledgeRepository: () => ExpertiseVault
}) {
  const { win, dataDir: payloadDir, check, load, restart } = options
  const snapshot = () =>
    win.webContents.executeJavaScript(
      'window.balongDesktop.backendSnapshot()',
    ) as Promise<BackendStill>
  const execute = async (command: CommandEntry): Promise<BackendOutcome> => {
    const current = await snapshot()
    return win.webContents.executeJavaScript(
      `window.balongDesktop.backendExecute(${JSON.stringify({ ...command, values: command.values ?? {}, workspaceId: current.workspaceId })})`,
    )
  }
  const wait = async (expression: string, target = win) => {
    for (let attempt = 0; attempt < 80; attempt++) {
      if (await target.webContents.executeJavaScript(expression)) return
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    throw new Error('等待界面状态超时：' + expression)
  }
  async function selectSetupStep(label: string) {
    const controls = await win.webContents.executeJavaScript(`(() => {
      const steps = [...document.querySelectorAll('.wizardStep')]
      const current = steps.findIndex(step => step.getAttribute('aria-current') === 'step')
      const target = steps.findIndex(step => step.lastElementChild.textContent.trim() === ${JSON.stringify(label)})
      return { current, target, clickable: steps[target]?.matches('button:enabled') === true }
    })()`)
    assert.ok(controls.target >= 0 && controls.current >= 0, '缺少当前步骤或目标步骤')
    if (controls.clickable) {
      const button = `document.querySelectorAll('button.wizardStep')[${controls.target}]`
      await wait(`Boolean(${button} && !${button}.disabled)`)
      await win.webContents.executeJavaScript(`${button}.click()`)
      return
    }
    for (let index = controls.current; index !== controls.target; ) {
      const forward = index < controls.target
      const picker2 = forward
        ? index === 2
          ? '[data-start]'
          : index === 6
            ? '[data-save]'
            : '[data-next]'
        : index === 7
          ? '.finishActions button:first-child'
          : '[data-back]'
      const button = `document.querySelector(${JSON.stringify(picker2)})`
      await wait(`Boolean(${button} && !${button}.disabled)`)
      await win.webContents.executeJavaScript(`${button}.click()`)
      index += forward ? 1 : -1
      await wait(
        `document.querySelectorAll('.wizardStep')[${index}]?.getAttribute('aria-current') === 'step'`,
      )
    }
  }
  const clickWordingText = (picker2: string, text: string) =>
    win.webContents.executeJavaScript(
      `(() => {const node=Array.from(document.querySelectorAll(${JSON.stringify(picker2)})).find(el=>el.textContent.trim()===${JSON.stringify(text)}); if(!node) throw Error('缺少可点击项：'+${JSON.stringify(text)}); node.click()})()`,
    )
  const chooseSelect = async (label: string, option: string) => {
    await win.webContents.executeJavaScript(
      `(() => {const field=document.querySelector(${JSON.stringify(`[aria-label="${label}"]`)}); const root=field?.closest('.el-select'); if(!root) throw Error('缺少下拉框：'+${JSON.stringify(label)}); root.querySelector('.el-select__wrapper').click()})()`,
    )
    await wait(
      `Array.from(document.querySelectorAll('.el-select-dropdown__item')).some(node => node.textContent.trim()===${JSON.stringify(option)})`,
    )
    await clickWordingText('.el-select-dropdown__item', option)
  }
  const chooseRadio = (label: string, text: string) =>
    win.webContents.executeJavaScript(
      `(() => {const group=document.querySelector(${JSON.stringify(`[aria-label="${label}"]`)}); if(!group) throw Error('缺少选项组：'+${JSON.stringify(label)}); const node=Array.from(group.querySelectorAll('.el-radio')).find(el=>el.textContent.trim()===${JSON.stringify(text)}); if(!node) throw Error('缺少选项：'+${JSON.stringify(text)}); node.click()})()`,
    )
  // These offline policy fixtures resume at configuration, without opening a real merchant session.
  async function seedPreferenceProgress(id: string) {
    const key = 'shop-onboarding-progress:v2:' + JSON.stringify(id)
    await win.webContents.executeJavaScript(
      `localStorage.setItem(${JSON.stringify(key)}, JSON.stringify({ phase: 'settings', position: 0 }))`,
    )
  }
  const setEntry = (label: string, value: string) =>
    win.webContents.executeJavaScript(
      `(() => {const input = document.querySelector(${JSON.stringify(`input[aria-label="${label}"]`)}) || document.querySelector(${JSON.stringify(`textarea[aria-label="${label}"]`)}); if(!input) throw Error('input missing'); input.value=${JSON.stringify(value)}; input.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    )
  let shopA = '',
    shopB = '',
    oldWorkspace = '',
    productId = ''
  const calls: Record<string, unknown>[] = []
  const primaryCredential: string[] = []
  const server = createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) {
      body += chunk
      if (body.length > 150000) {
        response.writeHead(413)
        response.end()
        return
      }
    }
    const decodedBody = JSON.parse(body) as Record<string, unknown>
    primaryCredential.push(String(request.headers.authorization || ''))
    calls.push(decodedBody)
    const packedUp = JSON.stringify(decodedBody.messages)
    const content = packedUp.includes('[上下文压缩]')
      ? '历史记录摘要：买家咨询商品，尚未新增任何售后承诺。'
      : packedUp.includes('身高170cm，体重60kg，推荐什么尺码')
        ? JSON.stringify({ reply: 'XL 最合适', sizeLabel: 'XL' })
        : JSON.stringify({ reply: '本机模型夹具回复' })
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ choices: [{ message: { content } }] }))
  })
  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    assert.ok(address && typeof address !== 'string')
    const baseUrl = `http://127.0.0.1:${address.port}/v1`
    await check('business:runtime-log-controls', '/logs', async () => {
      await load('/')
      await execute({ action: 'open-runtime-logs' })
      const popup = BrowserWindow.getAllWindows().find((candidate) =>
        candidate.webContents.getURL().endsWith('#/logs'),
      )
      assert.ok(popup && hasNativeFrame(popup), '日志窗口应使用系统标题栏')
      const lingerForLog = (expression: string) => wait(expression, popup)
      const evaluate = (script: string) => popup.webContents.executeJavaScript(script)
      const originalPinned = popup.isAlwaysOnTop()
      assert.equal(originalPinned, false, '接待日志默认不置顶')
      await lingerForLog("Boolean(document.querySelector('.logsHeader'))")
      await lingerForLog(
        "[...document.querySelectorAll('.logsHeader button')].some(b => !b.disabled && (b.textContent.trim() === '置顶' || b.textContent.trim() === '取消置顶'))",
      )
      const clickPin = () =>
        evaluate(
          "[...document.querySelectorAll('.logsHeader button')].find(b=>b.textContent.trim()==='置顶'||b.textContent.trim()==='取消置顶').click()",
        )
      try {
        await clickPin()
        for (let i = 0; i < 50 && popup.isAlwaysOnTop() === originalPinned; i++)
          await new Promise((r) => setTimeout(r, 20))
        assert.equal(popup.isAlwaysOnTop(), !originalPinned)
        await lingerForLog(
          `document.querySelector('.logsHeader [aria-pressed]').getAttribute('aria-pressed')===${JSON.stringify(String(!originalPinned))}`,
        )
        await clickPin()
        for (let i = 0; i < 50 && popup.isAlwaysOnTop() !== originalPinned; i++)
          await new Promise((r) => setTimeout(r, 20))
        assert.equal(popup.isAlwaysOnTop(), originalPinned)
        await lingerForLog(
          "![...document.querySelectorAll('.logsHeader button')].find(b=>b.textContent.trim()==='清除日志').disabled",
        )
        await evaluate(
          "[...document.querySelectorAll('.logsHeader button')].find(b=>b.textContent.trim()==='清除日志').click()",
        )
        await lingerForLog("document.body.innerText.includes('已清除')")
        assert.equal((await snapshot()).review.logs.length, 0)
        if (process.platform === 'win32' && process.env.BALONG_NATIVE_LOG_DRAG === '1') {
          if (popup.isMaximized()) popup.unmaximize()
          popup.setBounds({ x: 80, y: 80, width: 1200, height: 800 })
          popup.setAlwaysOnTop(true)
          popup.show()
          popup.focus()
          await new Promise((r) => setTimeout(r, 500))
          const before = popup.getPosition()
          const handle = popup.getNativeWindowHandle().readUInt32LE(0).toString()
          await new Promise<void>((resolve, reject) =>
            execFile(
              'python',
              [
                '-c',
                'from pywinauto import Desktop; import sys,win32gui; w=Desktop(backend="win32").window(handle=int(sys.argv[1])).wrapper_object(); w.set_focus(); win32gui.SetWindowPos(w.handle,-1,0,0,0,0,0x43); w.drag_mouse_input(src=(250,12),dst=(330,72),absolute=False)',
                handle,
              ],
              { timeout: 20000, windowsHide: true },
              (error) => (error ? reject(error) : resolve()),
            ),
          )
          const after = popup.getPosition()
          assert(
            Math.abs(after[0] - before[0]) >= 40 && Math.abs(after[1] - before[1]) >= 30,
            `native titlebar drag did not move the actual window: ${before} -> ${after}`,
          )
        }
        fs.mkdirSync(path.resolve('.local/artifacts/runtime-log-controls'), { recursive: true })
        fs.writeFileSync(
          path.resolve('.local/artifacts/runtime-log-controls/native.png'),
          (await popup.webContents.capturePage()).toPNG(),
        )
      } finally {
        popup.destroy()
      }
    })
    await check('business:ui-add-store', '/', async () => {
      await load('/')
      // 默认只展示真实平台，模拟店铺和可选名称位于按需展开的更多选项。
      await win.webContents.executeJavaScript(
        `document.querySelector('[data-action="add-shop"]').click()`,
      )
      await wait(`Boolean(document.querySelector('.addShopDialog [data-platform]'))`)
      const dialog = (await win.webContents.executeJavaScript(`(() => {
        const dialog = document.querySelector('.addShopDialog');
        return {
          platforms: Array.from(dialog.querySelectorAll('[data-platform]')).map((node) => node.getAttribute('data-platform')),
          nameInput: Boolean(dialog.querySelector('input[aria-label="店铺名称"]')),
          simulatedEntry: Boolean(document.querySelector('[aria-label="本机模拟店铺入口"]')),
          submitDisabled: dialog.querySelector('button[type="submit"]').disabled,
        };
      })()`)) as {
        platforms: (string | null)[]
        nameInput: boolean
        simulatedEntry: boolean
        submitDisabled: boolean
      }
      assert.deepEqual(dialog.platforms, [
        'pdd-web',
        'doudian-web',
        'jd',
        'qianfan',
        'dewu',
        'kuaishou',
        'wechat',
        'qianniu',
        'xianyu',
      ])
      assert.equal(dialog.platforms.includes('sim-local'), false, '模拟店铺不列入真实平台')
      assert.equal(dialog.simulatedEntry, false, '未展开更多选项时不显示模拟入口')
      assert.equal(dialog.nameInput, false, '默认无需输入店名')
      assert.equal(dialog.submitDisabled, true, '未选平台不能提交')
      await win.webContents.executeJavaScript(
        `document.querySelector('[aria-label="取消添加店铺"]').click()`,
      )
      await wait(
        `!Array.from(document.querySelectorAll('.addShopDialog')).some(el => el.getBoundingClientRect().width && el.getBoundingClientRect().height)`,
      )
      // 业务用例需要两个互不串店的合成店铺记录，
      // 因此只经仅测试的 runtime 命令建立离线记录，不打开平台也不访问平台登录页。
      const s = await snapshot()
      oldWorkspace = s.workspaceId
      shopA = String(
        (
          await execute({
            action: 'add-store',
            values: { platform: 'pdd-web', storeName: '隔离测试甲店' },
          })
        ).data.id,
      )
      shopB = String(
        (
          await execute({
            action: 'add-store',
            values: { platform: 'pdd-web', storeName: '隔离测试乙店' },
          })
        ).data.id,
      )
      const created = await snapshot()
      assert.equal(created.stores.length, 2, '双店夹具应只包含两个合成店铺')
      assert.ok(
        created.stores.every((store) => store.platform === 'pdd-web' && !store.aiEnabled),
        '合成店铺只建离线记录且不自动开启 AI',
      )
      await load('/shop/manage?panel=shops')
      await wait(`document.querySelectorAll('.shopCard[data-store]').length === 2`)
      const cards = (await win.webContents.executeJavaScript(
        `Array.from(document.querySelectorAll('.shopCard[data-store]')).map((card) => ({ id: card.getAttribute('data-store'), text: card.textContent }))`,
      )) as { id: string | null; text: string }[]
      assert.deepEqual(
        cards.map((card) => card.id).sort(),
        [shopA, shopB].sort(),
        '店铺列表应显示两个合成店铺',
      )
      assert.ok(cards.some((card) => card.text.includes('隔离测试甲店')))
      assert.ok(cards.some((card) => card.text.includes('隔离测试乙店')))
    })
    await check('business:ui-product-save', '/shop/manage', async () => {
      assert.ok(shopA)
      await execute({ action: 'select-store', storeId: shopA })
      await load('/shop/manage?panel=goods')
      await wait(
        `Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='新增商品知识'&&!b.disabled)`,
      )
      await win.webContents.executeJavaScript(
        `Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='新增商品知识').click()`,
      )
      await wait(`Boolean(document.querySelector('input[aria-label="商品名称"]'))`)
      await setEntry('商品编号', 'fixture-sku')
      await setEntry('商品名称', '隔离测试门锁')
      await setEntry('商品说明', '仅甲店知识 NFC 识别资料')
      await win.webContents.executeJavaScript(
        `document.querySelector('.el-dialog form button[type="submit"]').click()`,
      )
      await wait(
        `document.body.innerText.includes('隔离测试门锁') && document.querySelectorAll('.el-overlay:not([style*="display: none"])').length === 0`,
      )
      const result = await execute({
        action: 'list-products',
        storeId: shopA,
        values: { offset: 0, limit: 20 },
      })
      const items = result.data.items as { id: string; version: number }[]
      assert.equal(items.length, 1)
      productId = items[0].id
      assert.equal((await execute({ action: 'list-products', storeId: shopB })).data.total, 0)
      await assert.rejects(
        execute({
          action: 'remove-product',
          storeId: shopB,
          values: { id: productId, version: items[0].version, confirmed: true },
        }),
      )
    })
    await check('business:csv-preview-and-conflict', '/shop/manage', async () => {
      const csv = 'productId,title,description\nfixture-csv,CSV测试,仅用于隔离测试'
      const preview = await execute({
        action: 'preview-product-import',
        storeId: shopA,
        values: { csv },
      })
      assert.equal((await execute({ action: 'list-products', storeId: shopA })).data.total, 1)
      await execute({
        action: 'import-products',
        storeId: shopA,
        values: { csv, revision: preview.data.revision, mode: 'skip', confirmed: true },
      })
      await assert.rejects(
        execute({
          action: 'import-products',
          storeId: shopA,
          values: { csv, revision: preview.data.revision, mode: 'replace', confirmed: true },
        }),
      )
      assert.equal((await execute({ action: 'list-products', storeId: shopA })).data.total, 2)
    })
    await check('business:model-settings-and-training', '/settings', async () => {
      // 自定义本机HTTP夹具直接走正式配置命令；生产登录入口仅提供厂商预设。
      await execute({
        action: 'save-model-settings',
        values: {
          baseUrl,
          model: 'fixture-custom-multimodal',
          apiKey: safeStorage.isEncryptionAvailable() ? 'fixture-only-not-a-provider-key' : '',
          testConnection: true,
        },
      })
      assert.ok(calls.length >= 1)
      const s = await snapshot()
      assert.equal(s.config.ai.baseUrl, baseUrl)
      assert.equal(s.capabilities.vision.supported, true)
      assert.equal(s.capabilities.vision.model, 'fixture-custom-multimodal')
      assert.equal(s.capabilities.modelMode, 'local')
      assert.ok(!JSON.stringify(s).includes('fixture-only-not-a-provider-key'))
      if (safeStorage.isEncryptionAvailable())
        assert.ok(
          !fs
            .readFileSync(path.join(payloadDir, 'secrets.json'), 'utf8')
            .includes('fixture-only-not-a-provider-key'),
        )
      // A legacy save is a draft. Exercise explicit review before expecting it in real model context.
      const products = (await options.knowledge({
        workspaceId: s.workspaceId,
        operation: 'query',
        query: { type: 'products', page: { storeId: shopA } },
      })) as ExpertiseSheet<ExpertiseMerchandiseCard>
      const product = products.items.find((item) => item.binding.productId === 'fixture-sku')
      assert.ok(product)
      const detail = (await options.knowledge({
        workspaceId: s.workspaceId,
        operation: 'query',
        query: { type: 'detail', canonicalId: product.canonical.id, storeId: shopA },
      })) as ExpertiseParticular
      const draft = detail.entries.find((entry) => entry.draft.answer.includes('仅甲店知识'))?.draft
      assert.ok(draft)
      const beforeAssess = calls.length
      await assert.rejects(
        execute({
          action: 'start-training',
          storeId: shopA,
          values: { question: '门锁支持 NFC 吗', productId: 'fixture-sku', history: [] },
        }),
        /已启用的有效商品/,
      )
      assert.equal(calls.length, beforeAssess, '未审核商品不能发起模型调用')
      await options.knowledge({
        workspaceId: s.workspaceId,
        operation: 'command',
        command: {
          type: 'publish',
          review: {
            entryId: draft.id,
            expectedDraftRevision: draft.revision,
            expectedSourceRevisions: Object.fromEntries(
              draft.sourceRefs.map((ref) => [ref.sourceId, ref.revision]),
            ),
          },
        },
      })
      const training = await execute({
        action: 'start-training',
        storeId: shopA,
        values: { question: '门锁支持 NFC 吗', productId: 'fixture-sku', history: [] },
      })
      assert.equal(training.data.reply, '本机模型夹具回复')
      assert.ok(JSON.stringify(calls.at(-1)).includes('仅甲店知识'))
      const debug = (await snapshot()).review.traces.at(-1)
      assert.ok(debug)
      assert.ok(debug.messages.includes('仅甲店知识'))
      assert.ok(debug.messages.includes('最近对话'))
      assert.equal(debug.model, 'fixture-custom-multimodal')
      assert.equal(debug.reply, '本机模型夹具回复')
      assert.ok(typeof debug.durationMs === 'number' && debug.durationMs >= 0)
      assert.equal(typeof debug.startedAt, 'number')
      assert.equal(typeof debug.completedAt, 'number')
      assert.ok(
        !JSON.stringify((await snapshot()).review).includes('fixture-only-not-a-provider-key'),
      )
    })
    await check('business:reply-pacing-settings', '/', async () => {
      // 单独选择本用例时前面的路由检查不会加载文档；先装载应用页面，preload 快照才可用。
      await load('/')
      const initialShops = await snapshot()
      if (!initialShops.stores.length) {
        await execute({
          action: 'add-store',
          values: { platform: 'sim-local', storeName: '间隔验证店' },
        })
      }
      await seedPreferenceProgress((await snapshot()).stores[0]!.id)
      await load('/shop/manage?panel=shops')
      await wait(`Boolean(document.querySelector('[data-action="resume-onboarding"]'))`)
      await win.webContents.executeJavaScript(
        `document.querySelector('[data-action="resume-onboarding"]').click()`,
      )
      await wait(`Boolean(document.querySelector('[data-start]:enabled'))`)
      // 介绍图的 complete 标记与步骤渲染都是异步的，云端首帧更慢；
      // 先等到条件成立再断言，避免把「还没画完」当成步骤状态错误。
      const introReady = `
        (() => {
          const steps = [...document.querySelectorAll('button.wizardStep')]
          return steps[2]?.getAttribute('aria-current') === 'step' &&
            steps.filter(step => step.disabled).map(step => steps.indexOf(step)).join(',') === '0,2,8' &&
            !document.querySelector('.newStoreTitle button:enabled') &&
            document.querySelector('.introArt img')?.complete === true
        })()
      `
      await wait(introReady)
      assert.equal(await win.webContents.executeJavaScript(introReady), true)
      await wait(
        `Boolean(document.querySelector('.workbenchShell.setupIntroView')) && Boolean(document.querySelector('.introArt img')?.naturalWidth)`,
      )
      win.show()
      win.focus()
      await new Promise((resolve) => setTimeout(resolve, 350))
      fs.mkdirSync(path.resolve('.local/artifacts/desktop'), { recursive: true })
      fs.writeFileSync(
        path.resolve('.local/artifacts/desktop/shop-setup-intro.png'),
        (await win.capturePage()).toPNG(),
      )
      await selectSetupStep('客服风格')
      await wait(`Boolean(document.querySelector('.replyPacing .el-select'))`)
      const footer = await win.webContents.executeJavaScript(
        `document.querySelector('.sidebarFooter').innerText`,
      )
      assert.doesNotMatch(footer, /快捷回复/)
      assert.doesNotMatch(footer, /设置|定时任务/)
      // 桌面检查可能在同一数据目录重复运行，先把节奏显式恢复为默认随机模式。
      const cadenceShopIdent = (await snapshot()).stores[0]!.id
      const before = (await snapshot()).pacingByStore[cadenceShopIdent]!
      await execute({
        action: 'save-config',
        screenId: 'REPLY_PACING',
        storeId: cadenceShopIdent,
        values: {
          ...fallbackDefaultAnswerCadence,
          expected: before,
        },
      })
      const initialCadence = (await snapshot()).pacingByStore[cadenceShopIdent]!
      assert.deepEqual(initialCadence, fallbackDefaultAnswerCadence)
      assert.match(
        await win.webContents.executeJavaScript(
          `document.querySelector('.replyPacing .pacingCurrent').title`,
        ),
        /2～4 秒随机/,
      )
      assert.equal(
        await win.webContents.executeJavaScript(
          `Boolean(document.querySelector('[aria-label="随机间隔下限（秒）"]'))`,
        ),
        false,
      )
      // 旧版固定秒数只保留审计：设置页保存新节奏不得改写它。
      const legacyGap = (await snapshot()).config.reply.perUidMinIntervalMs
      await execute({
        action: 'save-config',
        screenId: 'REPLY_PACING',
        storeId: cadenceShopIdent,
        values: {
          mode: 'custom',
          customMinSeconds: 5,
          customMaxSeconds: 9,
          expected: initialCadence,
        },
      })
      await wait(
        `document.querySelector('.replyPacing .pacingCurrent').title.includes('5～9 秒随机')`,
      )
      await wait(`Boolean(document.querySelector('[aria-label="随机间隔下限（秒）"]'))`)
      assert.equal((await snapshot()).config.reply.perUidMinIntervalMs, legacyGap)
      const persistedCadence = (await snapshot()).pacingByStore[cadenceShopIdent]!
      await assert.rejects(
        execute({
          action: 'save-config',
          screenId: 'REPLY_PACING',
          storeId: cadenceShopIdent,
          values: {
            mode: 'custom',
            customMinSeconds: 9,
            customMaxSeconds: 5,
            expected: persistedCadence,
          },
        }),
      )
      await assert.rejects(
        execute({
          action: 'save-config',
          screenId: 'REPLY_PACING',
          storeId: cadenceShopIdent,
          values: {
            mode: 'custom',
            customMinSeconds: 1,
            customMaxSeconds: 3601,
            expected: persistedCadence,
          },
        }),
      )
      fs.mkdirSync(path.resolve('.local/artifacts/desktop'), { recursive: true })
      fs.writeFileSync(
        path.resolve('.local/artifacts/desktop/reply-pacing-settings.png'),
        (await win.webContents.capturePage()).toPNG(),
      )
      await load('/shop/manage?panel=shops')
    })
    await check('business:setup-reception-migration', '/', async () => {
      await load('/')
      const previousShopIdent = (await snapshot()).selection.storeId
      const fixture = await execute({
        action: 'add-store',
        values: { platform: 'sim-local', storeName: '接待迁移验证店' },
      })
      const storeId = String(fixture.data.id)
      try {
        await execute({ action: 'select-store', storeId })
        const progressTokenKey = 'shop-onboarding-progress:v2:' + JSON.stringify(storeId)
        await win.webContents.executeJavaScript(
          `localStorage.setItem(${JSON.stringify(progressTokenKey)}, JSON.stringify({phase: 'import', position: 0}))`,
        )
        await load('/shop/manage?panel=shops')
        await wait(`Boolean(document.querySelector('[data-action="resume-onboarding"]'))`)
        await win.webContents.executeJavaScript(
          `document.querySelector(${JSON.stringify(`.shopCard[data-store="${storeId}"] [data-action="resume-onboarding"]`)}).click()`,
        )
        await wait(`Boolean(document.querySelector('.wizardStep[aria-current="step"]'))`)
        const labels = await win.webContents.executeJavaScript(
          `Array.from(document.querySelectorAll('.wizardStep')).map(el => el.innerText)`,
        )
        assert.equal(labels.length, 9)
        assert.match(labels[4], /物流与发货/)
        assert.match(labels[5], /接待设置/)
        const stepLabels = '.newStoreSteps button:enabled > span:last-child'
        await wait(
          `document.querySelector('.newStoreSteps [aria-current="step"]').lastElementChild.textContent === '读取商品'`,
        )
        const point = (await win.webContents.executeJavaScript(`(() => {
          const button = [...document.querySelectorAll('.newStoreSteps button:enabled')].find(item => item.lastElementChild.textContent === '售后政策')
          if (!button) throw Error('读取商品页不能直接点击售后政策')
          const rect = button.lastElementChild.getBoundingClientRect()
          const x = Math.floor(rect.x + rect.width / 2), y = Math.floor(rect.y + rect.height / 2)
          if (!button.contains(document.elementFromPoint(x, y))) throw Error('售后政策点击区域被遮挡')
          return {x, y}
        })()`)) as { x: number; y: number }
        win.webContents.focus()
        win.webContents.sendInputEvent({
          type: 'mouseDown',
          button: 'left',
          clickCount: 1,
          ...point,
        })
        win.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...point })
        await wait(
          `document.querySelector('.newStoreSteps [aria-current="step"]').lastElementChild.textContent === '售后政策'`,
        )
        assert.equal(
          await win.webContents.executeJavaScript(`(() => {
            const cashback = document.querySelector('[data-policy-topic="cashback"]')
            return cashback?.querySelector('.el-radio.is-checked')?.textContent.trim() === '否'
              && !cashback.querySelector('[aria-label="返现金额"]')
          })()`),
          true,
          '新店好评返现默认选否且不显示返现金额',
        )
        assert.equal(
          await win.webContents.executeJavaScript(
            `[...document.querySelectorAll('.newStoreSteps .wizardStep.passed')].map(node => node.lastElementChild.textContent).join(',')`,
          ),
          '登录',
        )
        await clickWordingText(stepLabels, '确认信息')
        await wait(`Boolean(document.querySelector('.finishActions button:last-child'))`)
        await clickWordingText('.finishActions button', '确认并保存')
        await wait(
          `document.querySelector('.wizardError')?.textContent.includes('请至少选择一个发货地')`,
        )
        assert.equal(
          await win.webContents.executeJavaScript(
            `document.querySelector('.newStoreSteps [aria-current="step"]').lastElementChild.textContent`,
          ),
          '物流与发货',
        )
        await wait(`Boolean(document.querySelector('[aria-label="发货时效"]'))`)
        for (const label of ['发货地', '常用快递', '支持指定快递', '提供运费险', '其他发货说明'])
          assert.equal(
            await win.webContents.executeJavaScript(
              `Boolean(document.querySelector('[aria-label="${label}"]'))`,
            ),
            true,
          )
        await chooseSelect('发货地', '浙江')
        await chooseSelect('常用快递', '顺丰速运')
        await chooseRadio('支持指定快递', '否')
        await chooseRadio('发货时效', '24小时内')
        await chooseRadio('提供运费险', '否')
        await clickWordingText(stepLabels, '确认信息')
        await clickWordingText('.finishActions button', '确认并保存')
        await wait(
          `document.querySelector('.newStoreContent')?.textContent.includes('请先完成商品读取或导入，再确认保存')`,
        )
        await wait(`Boolean(document.querySelector('.newStoreContent [data-onboarding-start]'))`)
        await selectSetupStep('接待设置')
        await wait(`Boolean(document.querySelector('textarea[aria-label="文字欢迎语"]'))`)
        assert.deepEqual(
          await win.webContents.executeJavaScript(
            `Array.from(document.querySelectorAll('.receptionSettings .runtimePage h1'), heading => heading.textContent.trim())`,
          ),
          ['进店欢迎', '转人工设置'],
        )
        assert.equal(
          await win.webContents.executeJavaScript(
            `document.querySelectorAll('.receptionSettings .runtimeStoreSelect').length`,
          ),
          0,
        )
        await wait(`Boolean(document.querySelector('.shopKeywordActions button:last-child'))`)
        assert.equal(
          await win.webContents.executeJavaScript(`(() => {
          const [left, right] = [...document.querySelectorAll('.shopKeywordActions button')].map(node => node.getBoundingClientRect())
          return right.left >= left.right && right.top === left.top && !document.querySelector('.receptionSettings .receptionAdvanced .receptionRules')
        })()`),
          true,
          '转接客服与关键词同排，页面不再展开规则',
        )
        await win.webContents.executeJavaScript(
          `document.querySelector('.shopKeywordActions button:last-child').click()`,
        )
        await wait(
          `Boolean(document.querySelector('.transferRuleDialog [aria-label="转接客服"]:disabled'))`,
        )
        await wait(`(() => {
          const overlay = document.querySelector('.transferRuleDialog')?.closest('.el-overlay')
          return !!overlay && !overlay.classList.contains('dialog-fade-enter-active') && getComputedStyle(overlay).opacity === '1'
        })()`)
        assert.equal(
          await win.webContents.executeJavaScript(`
          document.querySelector('.transferRuleDialog button[type="submit"]').disabled
        `),
          true,
          '没有可转接客服时不能保存',
        )
        fs.mkdirSync(path.resolve('.local/artifacts/desktop'), { recursive: true })
        fs.writeFileSync(
          path.resolve('.local/artifacts/desktop/setup-transfer-dialog.png'),
          (await win.webContents.capturePage()).toPNG(),
        )
        await clickWordingText('.transferRuleDialog button', '取消')
        await wait(`!document.querySelector('.transferRuleDialog .rulesForm')`)
        await setEntry('文字欢迎语', '隔离接待欢迎语')
        await clickWordingText(stepLabels, '读取商品')
        await wait(`Boolean(document.querySelector('.newStoreContent [data-onboarding-start]'))`)
        await clickWordingText(stepLabels, '接待设置')
        await wait(
          `document.querySelector('textarea[aria-label="文字欢迎语"]')?.value === '隔离接待欢迎语'`,
        )
        await win.webContents.executeJavaScript(`document.querySelector('[data-next]').click()`)
        await wait(`Boolean(document.querySelector('[data-save]'))`)
        await win.webContents.executeJavaScript(`document.querySelector('[data-back]').click()`)
        await wait(`Boolean(document.querySelector('textarea[aria-label="文字欢迎语"]'))`)
        assert.equal(
          await win.webContents.executeJavaScript(
            `document.querySelector('textarea[aria-label="文字欢迎语"]').value`,
          ),
          '隔离接待欢迎语',
        )
        await win.webContents.executeJavaScript(
          `document.querySelector('.receptionSettings .welcomeTextForm').requestSubmit()`,
        )
        await wait(
          `window.balongDesktop.backendSnapshot().then(state => state.welcomeByStore[${JSON.stringify(storeId)}]?.text === '隔离接待欢迎语')`,
        )
        assert.equal((await snapshot()).welcomeByStore[storeId]?.text, '隔离接待欢迎语')
        fs.mkdirSync(path.resolve('.local/artifacts/desktop'), { recursive: true })
        fs.writeFileSync(
          path.resolve('.local/artifacts/desktop/setup-reception-migration.png'),
          (await win.webContents.capturePage()).toPNG(),
        )
        await load('/shop/manage?panel=shops')
        await wait(`!document.querySelector('.shopSetupPage')`)
        assert.equal(
          await win.webContents.executeJavaScript(
            `Array.from(document.querySelectorAll('.siderNav button')).some(el => ['转接人工','进店欢迎'].includes(el.textContent.trim()))`,
          ),
          false,
        )
      } finally {
        // Reception saves increment per-store revisions; isolate those writes
        // from the business fixtures whose original revisions are tested later.
        await execute({ action: 'remove-store', storeId, values: { confirmed: true } })
        const after = await snapshot()
        assert.ok(!after.stores.some((store) => store.id === storeId))
        if (previousShopIdent && after.stores.some((store) => store.id === previousShopIdent)) {
          await execute({ action: 'select-store', storeId: previousShopIdent })
        }
      }
    })
    await check('business:transfer-settings-shortcut', '/shop/manage?panel=shops', async () => {
      await load('/')
      const previousShopIdent = (await snapshot()).selection.storeId
      const storeName = '转接人工定位验证店'
      const fixture = await execute({
        action: 'add-store',
        values: { platform: 'sim-local', storeName },
      })
      const storeId = String(fixture.data.id)
      const progressTokenKey = 'shop-onboarding-progress:v2:' + JSON.stringify(storeId)
      let linkedShop = ''
      const button = (picker2: string) =>
        `document.querySelector(${JSON.stringify(`.shopCard[data-store="${storeId}"] ${picker2}`)})`
      const liveStep =
        'document.querySelector(\'.newStoreSteps [aria-current="step"]\')?.lastElementChild?.textContent.trim()'
      const startReady = `${liveStep} === '开始配置' && Boolean(document.querySelector('.shopSetupPage [data-start]:enabled'))`
      try {
        await execute({ action: 'open-store', storeId })
        await win.webContents.executeJavaScript(
          `localStorage.setItem(${JSON.stringify(progressTokenKey)}, JSON.stringify({ phase: 'complete', position: 5 }))`,
        )
        await load('/shop/manage?panel=shops')
        const basics = button('[data-action="basic-settings"]')
        await wait(`Boolean(${basics})`)
        assert.equal(
          await win.webContents.executeJavaScript(
            `Boolean(document.querySelector('.shopCard :is([data-action="reception-settings"], [data-panel="image"], [data-panel="transfer"], [data-panel="welcome"])'))`,
          ),
          false,
        )
        fs.mkdirSync(path.resolve('.local/artifacts/desktop'), { recursive: true })
        fs.writeFileSync(
          path.resolve('.local/artifacts/desktop/shop-configuration-entry.png'),
          (await win.webContents.capturePage()).toPNG(),
        )
        await win.webContents.executeJavaScript(`${basics}.click()`)
        await wait(startReady)
        await load('/shop/manage?panel=shops')
        win.webContents.send('configuration:workbench', {
          action: 'reception-settings',
          workspaceId: (await snapshot()).workspaceId,
          storeId,
        })
        await wait(startReady)
        assert.equal(
          await win.webContents.executeJavaScript(
            `document.querySelector('.newStoreTitle strong')?.textContent.trim()`,
          ),
          storeName,
        )
        assert.equal(
          await win.webContents.executeJavaScript(
            `JSON.parse(localStorage.getItem(${JSON.stringify(progressTokenKey)})).phase`,
          ),
          'complete',
        )
        for (const section of ['transfer', 'welcome']) {
          await load(`/shop/manage?panel=${section}`)
          await wait(
            `${liveStep} === '接待设置' && document.activeElement?.hasAttribute('data-${section}-settings')`,
          )
        }
        const linked = await execute({
          action: 'add-store',
          values: { platform: 'sim-local', storeName: '转接人工复用验证店' },
        })
        linkedShop = String(linked.data.id)
        await execute({ action: 'open-store', storeId: linkedShop })
        await execute({
          action: 'link-shop-config',
          storeId: linkedShop,
          values: { sourceStoreId: storeId },
        })
        const linkedTokenKey = 'shop-onboarding-progress:v2:' + JSON.stringify(linkedShop)
        await win.webContents.executeJavaScript(
          `localStorage.setItem(${JSON.stringify(linkedTokenKey)}, JSON.stringify({ phase: 'complete', position: 5 }))`,
        )
        await load('/shop/manage?panel=shops')
        const linkedCard = `document.querySelector(${JSON.stringify(`.shopCard[data-store="${linkedShop}"]`)})`
        await wait(`Boolean(${linkedCard}?.querySelector('.shopReuseSource'))`)
        assert.deepEqual(
          await win.webContents.executeJavaScript(`(() => {
            const card = ${linkedCard};
            const reception = card.querySelector('.receptionGroup');
            return {
              source: reception.querySelector('.shopReuseSource')?.textContent.trim(),
              editButtons: reception.querySelectorAll('button').length,
              knowledgeButton: Boolean(card.querySelector('button[data-panel="goods"]')),
              sourceButtons: ${button('.receptionGroup')}?.querySelectorAll('button').length,
            };
          })()`),
          {
            source: `复用「${storeName}」店铺配置`,
            editButtons: 0,
            knowledgeButton: true,
            sourceButtons: 2,
          },
        )
        assert.equal((await snapshot()).configSourceByStore[linkedShop], storeId)
        await execute({
          action: 'unlink-shop-config',
          storeId: linkedShop,
          values: { sourceStoreId: storeId },
        })
        await wait(
          `!${linkedCard}?.querySelector('.shopReuseSource') && ${linkedCard}?.querySelectorAll('.receptionGroup button').length === 2`,
        )
      } finally {
        if (linkedShop)
          await execute({
            action: 'remove-store',
            storeId: linkedShop,
            values: { confirmed: true },
          })
        await execute({ action: 'remove-store', storeId, values: { confirmed: true } })
        if (
          previousShopIdent &&
          (await snapshot()).stores.some((store) => store.id === previousShopIdent)
        )
          await execute({ action: 'select-store', storeId: previousShopIdent })
      }
    })
    await check('business:shop-setup-reuse', '/', async () => {
      const log = (step: string) => console.log(`[shop-setup-reuse] ${step}`)
      await load('/')
      const previousShopIdent = (await snapshot()).selection.storeId
      const created: string[] = []
      try {
        const source = String(
          (
            await execute({
              action: 'add-store',
              values: { platform: 'sim-local', storeName: '复用来源测试店' },
            })
          ).data.id,
        )
        const target = String(
          (
            await execute({
              action: 'add-store',
              values: { platform: 'pdd-web', storeName: '复用目标测试店' },
            })
          ).data.id,
        )
        created.push(source, target)
        log('stores-created')
        const initial = await snapshot()
        const keywords = {
          keywords: ['来源转接'],
          handoffEnabled: true,
          manualKeywords: ['来源接管'],
          manualEnabled: false,
        }
        const interval = { mode: 'custom', customMinSeconds: 4, customMaxSeconds: 8 }
        await execute({
          action: 'save-config',
          screenId: outletReceptionKeywordsScreen,
          storeId: source,
          values: { expected: initial.receptionKeywordsByStore[source], next: keywords },
        })
        await execute({
          action: 'save-config',
          screenId: 'REPLY_PACING',
          storeId: source,
          values: { ...interval, expected: initial.pacingByStore[source] },
        })
        const separate = await snapshot()
        assert.deepEqual(separate.receptionKeywordsByStore[source], keywords)
        assert.deepEqual(separate.pacingByStore[source], interval)
        assert.deepEqual(
          separate.receptionKeywordsByStore[target],
          initial.receptionKeywordsByStore[target],
        )
        assert.deepEqual(separate.pacingByStore[target], initial.pacingByStore[target])
        await execute({
          action: 'save-welcome',
          storeId: target,
          values: { text: '目标原欢迎', enabled: true, version: 0 },
        })
        await execute({
          action: 'save-welcome',
          storeId: source,
          values: { text: '来源欢迎语', enabled: true, version: 0 },
        })

        // 通过真实向导配置来源店：风格、物流并最终统一保存。
        log('source-welcome-saved')
        await seedPreferenceProgress(source)
        await load('/shop/manage?panel=shops')
        await wait(
          `Boolean(document.querySelector(${JSON.stringify(`.shopCard[data-store="${source}"] [data-action="resume-onboarding"]`)}))`,
        )
        await win.webContents.executeJavaScript(
          `document.querySelector(${JSON.stringify(`.shopCard[data-store="${source}"] [data-action="resume-onboarding"]`)}).click()`,
        )
        log('source-wizard-open')
        await wait(`Boolean(document.querySelector('.wizardStep[aria-current="step"]'))`)
        await selectSetupStep('客服风格')
        await wait(`Boolean(document.querySelector('[data-style="practical"]'))`)
        await win.webContents.executeJavaScript(
          `document.querySelector('[data-style="practical"]').click()`,
        )

        await selectSetupStep('物流与发货')
        await wait(`Boolean(document.querySelector('[aria-label="发货地"]'))`)
        await chooseSelect('发货地', '浙江')
        await chooseSelect('常用快递', '顺丰速运')
        await chooseRadio('支持指定快递', '否')
        await chooseRadio('发货时效', '24小时内')
        await chooseRadio('提供运费险', '否')
        await selectSetupStep('售后政策')
        await wait(`Boolean(document.querySelector('[data-save]'))`)
        log('source-save-click')
        await win.webContents.executeJavaScript(`document.querySelector('[data-save]').click()`)
        await wait(`Boolean(document.querySelector('.finishActions button'))`)
        await clickWordingText('.finishActions button', '确认并保存')
        await wait(`document.body.innerText.includes('设置完成')`)
        await clickWordingText('.newStoreContent button', `返回${receptionCenterName}`)
        await wait(`!document.querySelector('.shopSetupPage')`)
        log('source-saved')
        const originBefore = await snapshot()
        const profilesBefore = await execute({ action: 'list-model-profiles' })
        const originRecordIdent = (profilesBefore.data.bindings as Record<string, string>)[source]
        assert.ok(originRecordIdent)
        const originCue = (profilesBefore.data.profiles as { id: string; prompt: string }[]).find(
          (row) => row.id === originRecordIdent,
        )?.prompt
        assert.ok(originCue)
        const originMerchandise = (await options.knowledge({
          workspaceId: originBefore.workspaceId,
          operation: 'command',
          command: {
            type: 'save-canonical',
            canonical: { title: '复用来源学习商品', code: 'REUSE-SOURCE' },
          },
        })) as import('../src/shared/contracts/expertise').CanonicalMerchandise
        await options.knowledge({
          workspaceId: originBefore.workspaceId,
          operation: 'command',
          command: {
            type: 'bind-product',
            binding: {
              canonicalId: originMerchandise.id,
              storeId: source,
              productId: 'reuse-source-product',
              title: originMerchandise.title,
            },
          },
        })

        await seedPreferenceProgress(target)
        const unlockTarget = async () => {
          await load('/shop/manage?panel=shops')
          const button = JSON.stringify(
            '.shopCard[data-store="' + target + '"] [data-action="resume-onboarding"]',
          )
          await wait('!!document.querySelector(' + button + ')')
          await win.webContents.executeJavaScript('document.querySelector(' + button + ').click()')
          await wait('!!document.querySelector(".shopSetupPage")')
        }
        await unlockTarget()
        await wait('!!document.querySelector("[data-reuse-open]:enabled")')
        await win.webContents.executeJavaScript(
          'document.querySelector("[data-reuse-open]").click()',
        )
        await wait('!!document.querySelector(".reuseDialog")')
        await win.webContents.executeJavaScript(
          'document.querySelector("[data-reuse-source] .el-select__wrapper").click()',
        )
        const option =
          'Array.from(document.querySelectorAll(".el-select-dropdown__item")).find(el => el.textContent.includes("复用来源测试店"))'
        await wait('!!' + option)
        await win.webContents.executeJavaScript(option + '.click()')
        await wait('!!document.querySelector("[data-reuse-source-name]")')
        await win.webContents.executeJavaScript(
          'document.querySelector("[data-reuse-confirm] input")?.click()',
        )
        await wait('!!document.querySelector("[data-reuse-apply]:enabled")')
        await win.webContents.executeJavaScript(
          'document.querySelector("[data-reuse-apply]").click()',
        )
        await wait('!!document.querySelector("[data-cancel-config-reuse]")')
        await wait('!document.querySelector("[data-start]")')
        assert.equal(
          await win.webContents.executeJavaScript(
            'document.querySelector(".introCopy h1").textContent.trim()',
          ),
          '本店正在复用「复用来源测试店」的基础设置',
        )

        const linked = await snapshot()
        assert.equal(linked.configSourceByStore[target], source)
        assert.equal(linked.welcomeByStore[target]?.text, '来源欢迎语')
        assert.deepEqual(linked.pacingByStore[target], interval)
        assert.deepEqual(linked.receptionKeywordsByStore[target], keywords)
        const dialog =
          'Array.from(document.querySelectorAll(".el-dialog")).find(el => el.innerText.includes("无法修改店铺配置"))'
        for (const label of ['客服风格', '物流与发货', '接待设置', '售后政策']) {
          await selectSetupStep(label)
          await wait('!!' + dialog)
          const contents = await win.webContents.executeJavaScript(dialog + '.innerText')
          assert.ok(
            contents.includes('复用来源测试店') &&
              contents.includes('开始配置') &&
              contents.includes('取消复用'),
          )
          const overlayOnTop = await win.webContents.executeJavaScript(
            '(() => { const el = ' +
              dialog +
              '; const rect = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)); })()',
          )
          assert.equal(overlayOnTop, true)
          await clickWordingText('.el-dialog button', '我知道了')
          await wait('!' + dialog)
        }
        await clickWordingText('.linkedTopic', '客服风格')
        await wait(
          `(() => {
            const overlay = (${dialog})?.closest('.el-overlay')
            if (!overlay || overlay.getAnimations({ subtree: true }).some(a => a.playState === 'running')) return false
            const button = overlay.querySelector('.el-dialog__footer .el-button--primary')
            if (!button) return false
            const rect = button.getBoundingClientRect()
            return button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
          })()`,
        )
        fs.mkdirSync(path.resolve('.local/artifacts/desktop'), { recursive: true })
        fs.writeFileSync(
          path.resolve('.local/artifacts/desktop/shop-setup-reuse-source-dialog.png'),
          (await win.webContents.capturePage()).toPNG(),
        )
        await clickWordingText('.el-dialog button', '前往来源店铺的基础设置')
        await wait('!' + dialog)
        await wait(
          'document.querySelector(".newStoreTitle strong")?.textContent.trim() === "复用来源测试店" && !!document.querySelector(".shopSetupPage [data-start]")',
        )
        assert.deepEqual(
          await win.webContents.executeJavaScript(
            'Array.from(document.querySelectorAll(".newStoreSteps .wizardStep"), el => el.lastElementChild.textContent.trim())',
          ),
          [
            '登录',
            '读取商品',
            '开始配置',
            '客服风格',
            '物流与发货',
            '接待设置',
            '售后政策',
            '确认信息',
            '完成',
          ],
        )
        await selectSetupStep('客服风格')
        await wait(
          `!!document.querySelector('.shopSetupPage [data-style="practical"][aria-pressed="true"]:enabled')`,
        )
        await selectSetupStep('读取商品')
        await wait(
          'Array.from(document.querySelectorAll(".newStoreContent button")).some(button => button.textContent.trim() === "前往商品学习页")',
        )
        await win.webContents.executeJavaScript(
          `new Promise(resolve => {
            const timer = setTimeout(resolve, 250)
            requestAnimationFrame(() => requestAnimationFrame(() => {
              clearTimeout(timer)
              resolve()
            }))
          })`,
        )
        fs.writeFileSync(
          path.resolve('.local/artifacts/desktop/shop-setup-reuse-source-learning.png'),
          (await win.webContents.capturePage()).toPNG(),
        )
        await clickWordingText('.newStoreContent button', '前往商品学习页')
        await wait(
          `window.balongDesktop.knowledge.context().then(context => context?.storeId === ${JSON.stringify(source)} && context.tab === 'products')`,
        )
        let studyPane: BrowserWindow | undefined
        for (let attempt = 0; !studyPane && attempt < 80; attempt++) {
          studyPane = BrowserWindow.getAllWindows().find(
            (window) =>
              window !== win &&
              window.isVisible() &&
              window.webContents.getURL().includes('#/knowledge'),
          )
          if (!studyPane) await new Promise((resolve) => setTimeout(resolve, 50))
        }
        assert.ok(studyPane, '商品学习窗口未打开')
        await wait(
          `document.querySelector('[data-testid="knowledge-store"]')?.dataset.storeId === ${JSON.stringify(source)} &&
            Boolean(document.querySelector('[data-testid="products-tab"].active'))`,
          studyPane,
        )
        studyPane.destroy()
        assert.equal((await snapshot()).configSourceByStore[target], source)
        await assert.rejects(
          execute({ action: 'save-welcome', storeId: target, values: { text: '应拒绝' } }),
          /复用来源测试店/,
        )
        await assert.rejects(execute({ action: 'start-training', storeId: target }), /无法修改/)
        await assert.rejects(
          execute({ action: 'remove-store', storeId: source, values: { confirmed: true } }),
          /正在复用/,
        )
        await execute({
          action: 'save-welcome',
          storeId: source,
          values: {
            text: '来源已更新的欢迎语',
            enabled: true,
            version: linked.welcomeByStore[source].version,
          },
        })
        assert.equal((await snapshot()).welcomeByStore[target]?.text, '来源已更新的欢迎语')

        await restart()
        assert.equal((await snapshot()).configSourceByStore[target], source)
        await load('/shop/manage?panel=shops')
        const linkedReception = `document.querySelector(${JSON.stringify(`.shopCard[data-store="${target}"] .receptionGroup`)})`
        await wait(
          `${linkedReception}?.querySelector('.shopReuseSource')?.textContent.includes('复用来源测试店')`,
        )
        assert.deepEqual(
          await win.webContents.executeJavaScript(
            `Array.from(${linkedReception}.querySelectorAll('button'), button => button.dataset.action)`,
          ),
          ['resume-onboarding'],
        )
        await unlockTarget()
        await wait('!!document.querySelector("[data-cancel-config-reuse]:enabled")')
        await win.webContents.executeJavaScript(
          'document.querySelector("[data-cancel-config-reuse]").click()',
        )
        await wait('!!document.querySelector(".cancelConfigReuseBox")')
        await clickWordingText('.cancelConfigReuseBox button', '取消复用')
        await wait(`!!document.querySelector('[data-style="practical"][aria-pressed="true"]')`)
        const detached = await snapshot()
        assert.equal(detached.configSourceByStore[target], undefined)
        assert.equal(detached.welcomeByStore[target]?.text, '来源已更新的欢迎语')
        assert.deepEqual(detached.pacingByStore[target], interval)
        assert.deepEqual(detached.receptionKeywordsByStore[target], keywords)

        await selectSetupStep('物流与发货')
        await wait(`!!document.querySelector('[aria-label="发货地"]')`)
        const shipping = await win.webContents.executeJavaScript(
          'document.querySelector(".shippingCard").innerText',
        )
        assert.ok(shipping.includes('浙江') && shipping.includes('顺丰速运'))
        await execute({
          action: 'save-welcome',
          storeId: target,
          values: {
            text: '目标独立欢迎语',
            enabled: true,
            version: detached.welcomeByStore[target].version,
          },
        })
        const independent = await snapshot()
        assert.equal(independent.welcomeByStore[target]?.text, '目标独立欢迎语')
        assert.equal(independent.welcomeByStore[source]?.text, '来源已更新的欢迎语')
        assert.ok(!originBefore.stores.find((s) => s.id === source)?.aiEnabled)
        fs.mkdirSync(path.resolve('.local/artifacts/desktop'), { recursive: true })
        fs.writeFileSync(
          path.resolve('.local/artifacts/desktop/shop-setup-reuse.png'),
          (await win.webContents.capturePage()).toPNG(),
        )
      } finally {
        await win.webContents.executeJavaScript(
          `document.querySelector('.shopSetupPage [data-dismiss]')?.click()`,
        )
        for (const window of BrowserWindow.getAllWindows())
          if (window !== win && window.webContents.getURL().includes('#/knowledge'))
            window.destroy()
        for (const storeId of created.reverse())
          await execute({ action: 'remove-store', storeId, values: { confirmed: true } })
        const after = await snapshot()
        assert.ok(created.every((storeId) => !after.stores.some((store) => store.id === storeId)))
        if (previousShopIdent && after.stores.some((store) => store.id === previousShopIdent)) {
          await execute({ action: 'select-store', storeId: previousShopIdent })
        }
      }
    })
    await check('business:context-compression-16k-to-8k', '/logs', async () => {
      const before = calls.length
      const previousTraces = new Set((await snapshot()).review.traces.map((trace) => trace.id))
      await execute({
        action: 'start-training',
        storeId: shopA,
        values: {
          question: '上下文压缩测试最后诉求',
          history: Array.from({ length: 16 }, (_, i) => ({
            from: i % 2 ? 'seller' : 'buyer',
            content: i < 12 ? '订单资料与未解决事项记录。'.repeat(110) : `最近原文${i}`,
          })),
        },
      })
      assert.equal(calls.length - before, 2, '应依次调用摘要与最终回复')
      const wire = modelNoticeSchema.parse(calls.at(-1)?.messages)
      assert.ok(guessFrameToken(wire) <= 8192)
      assert.ok(JSON.stringify(wire).includes('上下文压缩测试最后诉求'))
      const traces = (await snapshot()).review.traces.filter(
        (trace) => !previousTraces.has(trace.id),
      )
      const final = traces.find((trace) => trace.purpose === 'reply' && trace.storeId === shopA)
      assert.equal(final?.compression?.triggered, true)
      assert.ok((final?.compression?.beforeTokens || 0) >= 16384)
      assert.ok((final?.compression?.afterTokens || Infinity) <= 8192)
      assert.ok(traces.some((t) => t.purpose === 'compression'))
      await load('/logs')
      assert.ok(final)
      await win.webContents.executeJavaScript(`document.querySelector('#tab-logs').click()`)
      const sessionTokenKey = JSON.stringify([final.storeId, final.uid])
      await win.webContents.executeJavaScript(
        `Array.from(document.querySelectorAll('[data-session-key]')).find(row => row.dataset.sessionKey === ${JSON.stringify(sessionTokenKey)})?.click()`,
      )
      await wait(
        `Array.from(document.querySelectorAll('[data-trace-id]')).some(row => row.dataset.traceId === ${JSON.stringify(final.id)})`,
      )
      await win.webContents.executeJavaScript(
        `Array.from(document.querySelectorAll('[data-trace-id]')).find(row => row.dataset.traceId === ${JSON.stringify(final.id)})?.querySelector('.messageDetailsButton').click()`,
      )
      await wait(`Boolean(document.querySelector('.messageDetail .traceCard'))`)
      assert.equal(
        await win.webContents.executeJavaScript(
          `Array.from(document.querySelectorAll('article.logsCard')).some(card => card.querySelector('.trace-timing')?.textContent.includes('AI 回复耗时') && card.textContent.includes('上下文压缩测试最后诉求') && card.textContent.includes('已压缩'))`,
        ),
        true,
      )
      await win.webContents.executeJavaScript(
        `Array.from(document.querySelectorAll('.traceCard')).find(card => card.textContent.includes('上下文压缩测试最后诉求') && card.textContent.includes('已压缩'))?.querySelector('.traceTechnical > summary')?.click()`,
      )
      await win.webContents.executeJavaScript(
        `new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`,
      )
      const shot = await win.webContents.capturePage()
      fs.writeFileSync(
        path.resolve('.local/artifacts/desktop/contextCompression.png'),
        shot.toPNG(),
      )
    })
    await check('business:logs-floating-window', '/', async () => {
      await load('/')
      await win.webContents.executeJavaScript(
        `document.querySelector('[aria-label="回复监控"]').click()`,
      )
      let monitor: BrowserWindow | undefined
      for (let i = 0; i < 400; i++) {
        monitor = BrowserWindow.getAllWindows().find(
          (w) => w !== win && w.webContents.getURL().endsWith('#/replyMonitor'),
        )
        if (
          monitor &&
          !monitor.webContents.isLoading() &&
          (await monitor.webContents.executeJavaScript(
            `Boolean(document.querySelector('[data-action="logs"]'))`,
          ))
        )
          break
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      assert.ok(monitor, '回复监控没有创建')
      await monitor.webContents.executeJavaScript(
        `document.querySelector('[data-action="logs"]').click()`,
      )
      const traceIds = (await snapshot()).review.traces.map((trace) => trace.id)
      assert.ok(traceIds.length > 0, '日志悬浮窗需要已有的隔离训练记录')
      let popup: BrowserWindow | undefined
      for (let i = 0; i < 400; i++) {
        popup = BrowserWindow.getAllWindows().find(
          (w) => w !== win && w.webContents.getURL().includes('/logs'),
        )
        if (popup && !popup.webContents.isLoading()) break
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      assert.ok(popup, '日志悬浮窗没有创建')
      try {
        for (let i = 0; i < 400 && !popup.isVisible(); i++)
          await new Promise((resolve) => setTimeout(resolve, 50))
        assert.equal(popup.isVisible(), true, '日志悬浮窗应在20秒内显示')
        assert.equal(popup.isAlwaysOnTop(), false, '接待日志默认不置顶')
        const ready = `document.querySelector('.logsHeader h1')?.textContent.trim() === '接待日志' && Array.from(document.querySelectorAll('[role="tab"]')).some(tab => tab.textContent.startsWith('发送确认（'))`
        for (let i = 0; i < 400; i++) {
          if (await popup.webContents.executeJavaScript(ready)) break
          await new Promise((resolve) => setTimeout(resolve, 50))
        }
        assert.equal(
          await popup.webContents.executeJavaScript(ready),
          true,
          '日志悬浮窗应在20秒内挂载AI发送确认页面',
        )
        await execute({ action: 'open-runtime-logs' })
        assert.equal(
          BrowserWindow.getAllWindows().filter((w) => w.webContents.getURL().includes('/logs'))
            .length,
          1,
        )
        const shot = await popup.webContents.capturePage()
        fs.writeFileSync(path.resolve('.local/artifacts/desktop/logs-floating.png'), shot.toPNG())
        await assert.rejects(
          execute({ action: 'review-reply', values: { id: randomUUID(), approve: true } }),
        )
      } finally {
        popup.destroy()
      }
      const remainingTraces = new Set((await snapshot()).review.traces.map((trace) => trace.id))
      assert.ok(
        traceIds.every((id) => remainingTraces.has(id)),
        '关窗不应清除本次运行日志',
      )
    })
    await check('business:generic-phrases-in-actual-model-context', '/shop/manage', async () => {
      const before = calls.length
      await execute({
        action: 'start-training',
        storeId: shopA,
        values: { question: '物流不动了', history: [] },
      })
      assert.equal(calls.length, before + 1, '短上下文不额外发起话术模型请求')
      const body = JSON.stringify(calls.at(-1))
      assert.ok(body.includes('[通用客服表达参考]'))
      assert.ok(body.includes('物流未更新'))
      assert.ok(body.includes('不是商品、订单或商家政策知识'))
      const traces = (await snapshot()).review.traces
      assert.ok(
        traces.some((trace) => JSON.stringify(trace.messages).includes('[通用客服表达参考]')),
      )
    })
    await check('business:automation-fallback-settings', '/shop/manage', async () => {
      await load('/shop/manage?panel=auto')
      const card = 'document.querySelector("section.automationFallback")'
      const input = `${card}?.querySelector('.el-input-number input')`
      const toast =
        'document.querySelector(".el-message--success")?.textContent.includes("保存成功")'
      await wait(`${input}?.value === '100' && !${input}.disabled`)
      assert.doesNotMatch(
        await win.webContents.executeJavaScript(`${card}.innerText`),
        /保存配置|载入最新配置/,
      )
      await win.webContents.executeJavaScript(
        `${card}.querySelector('.el-input-number__increase').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))`,
      )
      await wait(toast)
      assert.equal((await snapshot()).config.reply.automationFallback.seconds, 101)
      await win.webContents.executeJavaScript(`(() => {
        const textarea = ${card}.querySelector('textarea')
        textarea.focus()
        textarea.value = '您好，稍等一下'
        textarea.dispatchEvent(new Event('input', { bubbles: true }))
        textarea.blur()
      })()`)
      await wait(
        `window.balongDesktop.backendSnapshot().then(s => s.config.reply.automationFallback.text === '您好，稍等一下')`,
      )
      const saved = (await snapshot()).config.reply.automationFallback
      await win.webContents.executeJavaScript(`${card}.querySelector('[role="switch"]').click()`)
      await wait(
        `window.balongDesktop.backendSnapshot().then(s => s.config.reply.automationFallback.enabled === ${!saved.enabled})`,
      )
      assert.equal((await snapshot()).config.reply.automationFallback.seconds, 101)
    })

    await check('business:welcome-timing-settings', '/shop/manage', async () => {
      // 保留拼多多媒体规则范围，在隔离店铺会话使用本机合成页面。
      // A selected standalone check has no previous route to initialize the preload bridge.
      await load('/')
      const previousShopIdent = (await snapshot()).selection.storeId
      const fixture = await execute({
        action: 'add-store',
        values: { platform: 'pdd-web', storeName: '欢迎设置验证店' },
      })
      const storeId = String(fixture.data.id)
      const fixtureContract = session.fromPartition(`persist:balong-local-${storeId}`).protocol
      fixtureContract.handle('https', ({ url }) =>
        url === 'https://mms.pinduoduo.com/chat-merchant/index.html'
          ? new Response('<!doctype html><title>欢迎设置离线夹具</title>', {
              headers: { 'content-type': 'text/html; charset=utf-8' },
            })
          : new Response(null, { status: 503 }),
      )
      try {
        await execute({ action: 'select-store', storeId })
        await seedPreferenceProgress(storeId)
        await load('/shop/manage?panel=shops')
        const resume = JSON.stringify(
          `.shopCard[data-store="${storeId}"] [data-action="resume-onboarding"]`,
        )
        await wait(`Boolean(document.querySelector(${resume}))`)
        await win.webContents.executeJavaScript(`document.querySelector(${resume}).click()`)
        await wait(`Boolean(document.querySelector('.newStoreSteps [aria-current="step"]'))`)
        await selectSetupStep('接待设置')
        await wait(
          `Boolean(document.querySelector('.wizardFields:not([inert]) textarea[aria-label="文字欢迎语"]'))`,
        )
        assert.ok(
          await win.webContents.executeJavaScript(
            `Array.from(document.querySelectorAll('.receptionSettings h1')).some((el) => el.textContent === '进店欢迎')`,
          ),
        )
        assert.equal(
          await win.webContents.executeJavaScript(
            `document.body.innerText.includes('此配置在新会话首次 AI')`,
          ),
          false,
        )
        assert.equal(
          await win.webContents.executeJavaScript(
            `Array.from(document.querySelectorAll('.receptionSettings button')).some((button) => button.textContent === '载入最新配置')`,
          ),
          false,
        )
        assert.equal(
          await win.webContents.executeJavaScript(
            `Boolean(document.querySelector('.welcomeToggle[data-no-drag]'))`,
          ),
          true,
        )
        assert.equal(
          await win.webContents.executeJavaScript(
            `document.querySelector('.welcomePanel').querySelectorAll('input[aria-label^="欢迎延迟"]').length`,
          ),
          0,
        )
        win.webContents.focus()
        await win.webContents.executeJavaScript(`(() => {
          const input = document.querySelector('textarea[aria-label="文字欢迎语"]')
          input.focus()
          if (document.activeElement !== input) throw Error('欢迎语输入框未获得焦点')
          input.value = '文字欢迎夹具'
          input.dispatchEvent(new Event('input', { bubbles: true }))
        })()`)
        // The hidden Electron window can lose native focus before Chromium emits blur.
        // Dispatch the same DOM event after the input update, then check the actual save.
        await win.webContents.executeJavaScript(`(() => {
          const input = document.querySelector('textarea[aria-label="文字欢迎语"]')
          input.dispatchEvent(new FocusEvent('blur'))
          input.blur()
        })()`)
        await wait(
          `window.balongDesktop.backendSnapshot().then((s) => s.welcomeByStore[${JSON.stringify(storeId)}]?.text === '文字欢迎夹具')`,
        )
        await win.webContents.executeJavaScript(
          `document.querySelector('.welcomeToggle input[aria-label="启用本店新会话欢迎"]').click()`,
        )
        await wait(
          `window.balongDesktop.backendSnapshot().then((s) => s.welcomeByStore[${JSON.stringify(storeId)}]?.enabled === true)`,
        )
        const saved = await snapshot()
        const welcome = saved.welcomeByStore[storeId]
        assert.equal(welcome?.enabled, true)
        assert.equal(welcome?.text, '文字欢迎夹具')
        assert.ok(
          await win.webContents.executeJavaScript(
            `Array.from(document.querySelectorAll('.el-message')).some((el)=>el.textContent.includes('保存成功'))`,
          ),
        )
        assert.equal(
          await win.webContents.executeJavaScript(
            `Array.from(document.querySelector('.welcomePanel').querySelectorAll('button')).some((el)=>['保存配置','保存接待规则'].includes(el.textContent.trim()))`,
          ),
          false,
        )
        // 外部更新模拟另一窗口保存：当前草稿必须保留，只能点“重新载入”才替换。
        await execute({
          action: 'save-welcome',
          storeId,
          values: {
            text: '外部更新欢迎',
            enabled: true,
            version: welcome!.version,
            delayMinSeconds: 5,
            delayMaxSeconds: 9,
          },
        })
        const panel = `document.querySelector('[aria-label="文字欢迎语"]').closest('.runtimePage')`
        await wait(`${panel}.innerText.includes('配置已更新')`)
        assert.equal(
          await win.webContents.executeJavaScript(
            `${panel}.querySelector('textarea[aria-label="文字欢迎语"]').value`,
          ),
          '文字欢迎夹具',
        )
        assert.equal(
          await win.webContents.executeJavaScript(
            `Array.from(${panel}.querySelectorAll('button')).some((button) => button.textContent === '重新载入')`,
          ),
          true,
        )
        await win.webContents.executeJavaScript(
          `Array.from(${panel}.querySelectorAll('button')).find((button) => button.textContent === '重新载入').click()`,
        )
        await wait(
          `${panel}.querySelector('textarea[aria-label="文字欢迎语"]').value === '外部更新欢迎'`,
        )
        const mediaSummary = `Array.from(${panel}.querySelectorAll('details > summary')).find(el=>el.textContent.trim().includes('欢迎图片与视频'))`
        assert.equal(
          await win.webContents.executeJavaScript(`(${mediaSummary}).parentElement.open`),
          false,
        )
        await win.webContents.executeJavaScript(`(${mediaSummary}).click()`)
        // 只验证规则保存，不准备、批准或执行任何媒体发送。
        const mediaStill = `window.balongDesktop.receptionSnapshot(${JSON.stringify(saved.workspaceId)})`
        await win.webContents.executeJavaScript(
          `Array.from(${panel}.querySelectorAll('button')).find(el=>el.textContent.trim()==='添加媒体').click()`,
        )
        await wait(`Boolean(${panel}.querySelector('input[type="url"]'))`)
        await win.webContents.executeJavaScript(
          `(() => {const input=${panel}.querySelector('input[type="url"]'); input.value='https://example.invalid/welcome.png'; input.dispatchEvent(new Event('input',{bubbles:true})); input.focus(); input.blur()})()`,
        )
        await wait(
          `${mediaStill}.then(s=>s.rules.some(rule=>rule.storeId===${JSON.stringify(storeId)}&&rule.actions.some(action=>action.url==='https://example.invalid/welcome.png')))`,
        )
        await win.webContents.executeJavaScript(
          `Array.from(${panel}.querySelectorAll('button')).find(el=>el.textContent.trim()==='移除此媒体').click()`,
        )
        await wait(
          `${mediaStill}.then(s=>!s.rules.some(rule=>rule.storeId===${JSON.stringify(storeId)}&&rule.trigger==='visitor'))`,
        )
        await win.webContents.executeJavaScript(
          `${panel}.scrollIntoView({block:'center'}); new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`,
        )
        fs.mkdirSync(path.resolve('.local/artifacts/desktop'), { recursive: true })
        fs.writeFileSync(
          path.resolve('.local/artifacts/desktop/welcome-timing-settings.png'),
          (await win.webContents.capturePage()).toPNG(),
        )
        await selectSetupStep('售后政策')
        await wait(`Boolean(document.querySelector('.afterSalesForm .conditionalField textarea'))`)
        const layout = await win.webContents.executeJavaScript(`(() => {
          const row = Array.from(document.querySelectorAll('.afterSalesForm .fieldSection')).find(el => el.querySelector('textarea'))
          const options = row.querySelector('.el-radio-group').getBoundingClientRect()
          const input = row.querySelector('textarea').getBoundingClientRect()
          return { width: row.clientWidth, left: input.left, right: options.right }
        })()`)
        if (layout.width >= 700)
          assert.ok(layout.left >= layout.right, '宽屏售后说明应位于是/否选项右侧')
      } finally {
        try {
          await execute({ action: 'remove-store', storeId, values: { confirmed: true } })
        } finally {
          fixtureContract.unhandle('https')
        }
        const after = await snapshot()
        assert.ok(!after.stores.some((store) => store.id === storeId))
        if (previousShopIdent && after.stores.some((store) => store.id === previousShopIdent))
          await execute({ action: 'select-store', storeId: previousShopIdent })
      }
    })
    await check('business:knowledge-profiles-welcome-vision', '/shop/manage', async () => {
      const pack = await execute({
        action: 'save-intent-pack',
        values: {
          name: '隔离问答',
          enabled: true,
          storeIds: [shopA],
          productIds: [],
          entries: [
            { question: '保修多久', keywords: ['保修'], answer: '仅本店测试知识', enabled: true },
          ],
        },
      })
      assert.equal(pack.data.version, 1)
      const profile = await execute({
        action: 'save-model-profile',
        values: { name: '测试规则', prompt: 'fixture-only-system-rule', maxReplyChars: 200 },
      })
      const profiles = await execute({ action: 'list-model-profiles' })
      await execute({
        action: 'bind-model-profile',
        storeId: shopA,
        values: { profileId: profile.data.id, revision: profiles.data.revision },
      })
      await execute({
        action: 'save-welcome',
        storeId: shopA,
        values: { text: '欢迎测试', enabled: true, version: 0 },
      })
      await assert.rejects(
        execute({
          action: 'save-welcome',
          storeId: shopA,
          values: { text: '旧版本', enabled: true, version: 0 },
        }),
      )
      await execute({
        action: 'save-vision-settings',
        storeId: shopA,
        values: { enabled: true, version: 0 },
      })
      const result = await execute({
        action: 'start-training',
        storeId: shopA,
        values: {
          question: '图中是什么',
          images: [sightVerificationPicturePayloadLink()],
          history: [],
        },
      })
      assert.equal(result.data.reply, '本机模型夹具回复')
      const captured = JSON.stringify(calls.at(-1))
      assert.ok(captured.includes('data:image/png;base64,'))
      assert.equal(calls.at(-1)?.model, 'fixture-custom-multimodal')
      assert.ok(captured.includes('fixture-only-system-rule'))
      const s = await snapshot()
      assert.equal(s.stores.find((row) => row.id === shopA)?.aiEnabled, false)
      assert.equal(s.welcomeByStore[shopA].version, 1)
      await load('/shop/manage?panel=image')
      await wait(
        `document.querySelector('.modelFacts')?.textContent.includes('fixture-custom-multimodal')`,
      )
      assert.equal(
        await win.webContents.executeJavaScript(
          `document.body.innerText.includes('请在模型设置连接 Qwen3-VL')`,
        ),
        false,
      )
      const sightSwitch = await win.webContents.executeJavaScript(
        `Boolean(document.querySelector('.imageSettings .el-switch:not(.is-disabled)'))`,
      )
      assert.equal(sightSwitch, true)
      const shot = await win.webContents.capturePage()
      fs.writeFileSync(
        path.resolve('.local/artifacts/desktop/image-current-model.png'),
        shot.toPNG(),
      )
    })
    await check('business:cross-shop-product-graph', '/knowledge', async () => {
      await load('/')
      const source = await execute({
        action: 'add-store',
        values: { platform: 'sim-local', storeName: '米配匠示例店' },
      })
      const target = await execute({
        action: 'add-store',
        values: { platform: 'sim-local', storeName: '五金示例店' },
      })
      const third = await execute({
        action: 'add-store',
        values: { platform: 'sim-local', storeName: '配件示例店' },
      })
      const sourceId = String(source.data.id)
      const targetId = String(target.data.id)
      const { workspaceId } = await snapshot()
      const repo = options.knowledgeRepository()
      const suggestedTitle = '小米智能门锁 M30 原装锁芯'
      const linkedTitle = '手机支架替换螺丝'
      const first = repo.saveCanonical({ title: suggestedTitle, code: 'DOOR-LEFT' })
      const second = repo.saveCanonical({ title: suggestedTitle, code: 'DOOR-RIGHT' })
      const shared = repo.saveCanonical({ title: linkedTitle, code: 'PHONE-SCREW' })
      for (const [storeId, canonical, productId] of [
        [sourceId, first, 'DOOR-001'],
        [targetId, second, 'DOOR-102'],
        [sourceId, shared, 'PHONE-001'],
        [targetId, shared, 'PHONE-105'],
        [String(third.data.id), shared, 'PHONE-107'],
      ] as const) {
        repo.bindProduct({ storeId, canonicalId: canonical.id, productId, title: canonical.title })
      }
      await execute({ action: 'select-store', storeId: sourceId })
      await load('/knowledge')
      const storeControl = '[data-testid="knowledge-store"]'
      await wait(`Boolean(document.querySelector('${storeControl}'))`)
      if (
        (await win.webContents.executeJavaScript(
          `document.querySelector('${storeControl}').dataset.storeId`,
        )) !== sourceId
      ) {
        const option = JSON.stringify(`.knowledgeStoreOption[data-store-id="${sourceId}"]`)
        await win.webContents.executeJavaScript(
          `document.querySelector('.knowledgeStoreSelect .el-select__wrapper').click()`,
        )
        await wait(`Boolean(document.querySelector(${option}))`)
        await win.webContents.executeJavaScript(`document.querySelector(${option}).click()`)
      }
      const toolbar = '.knowledgeProductTools button'
      const card = `[...document.querySelectorAll('.knowledgeProductCard')].find(node => node.textContent.includes('DOOR-001'))`
      await wait(`Boolean(${card})`)
      await clickWordingText(toolbar, '按标题批量关联')
      const dialog = '.productRelationsPage'
      const selectTarget = `[...document.querySelectorAll('${dialog} .shopBar button')].find(node => node.textContent.trim() === '五金示例店')`
      await wait(`Boolean(${selectTarget})`)
      await win.webContents.executeJavaScript(`${selectTarget}.click()`)
      await wait(
        `Boolean(document.querySelector('${dialog} .relation.linked')) && Boolean(document.querySelector('${dialog} .relation input'))`,
      )
      assert.equal(
        await win.webContents.executeJavaScript(
          `document.querySelectorAll('${dialog} .relation input').length`,
        ),
        1,
      )
      await win.webContents.executeJavaScript(
        `document.querySelector('${dialog} .relation.linked button.node').click()`,
      )
      const canvas = `${dialog} .graphViewport`
      await wait(`Boolean(document.querySelector('${canvas} canvas'))`)
      assert.equal(
        await win.webContents.executeJavaScript(`(() => {
          const area = document.querySelector('.knowledgeManager')
          const graph = document.querySelector('${dialog} .productGraph')
          const list = area.querySelector('.knowledgeContent')
          return graph.clientWidth >= area.clientWidth - 60 &&
            graph.clientHeight >= area.clientHeight - 100 &&
            !list.getClientRects().length &&
            !graph.closest('dialog')
        })()`),
        true,
        '图谱应替换右侧商品列表并占满内容区',
      )
      const details = `document.querySelector('${dialog} .graphDetails').innerText`
      const rightShop = (await win.webContents.executeJavaScript(
        `document.querySelector('${dialog} .shopDetails h5').textContent`,
      )) as string
      assert.match(await win.webContents.executeJavaScript(details), /已关联店铺（2）/)
      assert.match(await win.webContents.executeJavaScript(details), /PHONE-105/)
      assert.match(await win.webContents.executeJavaScript(details), /PHONE-107/)
      const image = path.resolve('.local/artifacts/desktop/cross-shop-product-graph.png')
      fs.mkdirSync(path.dirname(image), { recursive: true })
      await win.webContents.executeJavaScript(
        'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
      )
      fs.writeFileSync(image, (await win.webContents.capturePage()).toPNG())
      const zoom = `Number.parseInt(document.querySelector('${dialog} .zoomPercent').textContent, 10)`
      const initialZoom = (await win.webContents.executeJavaScript(zoom)) as number
      await clickWordingText(`${dialog} .viewportTools button`, '＋')
      await wait(`${zoom} > ${initialZoom}`)
      await clickWordingText(`${dialog} .viewportTools button`, '适应画布')
      const point = (await win.webContents.executeJavaScript(`(() => {
        const box = document.querySelector('${canvas}').getBoundingClientRect()
        const scale = ${zoom} / 100
        return { x: Math.round(box.left + box.width / 2 + 195 * scale), y: Math.round(box.top + box.height / 2) }
      })()`)) as { x: number; y: number }
      const moved = { x: point.x - 18, y: point.y + 88 }
      win.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...point })
      win.webContents.sendInputEvent({ type: 'mouseMove', button: 'left', ...moved })
      win.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...moved })
      win.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...moved })
      win.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...moved })
      await wait(`document.querySelectorAll('${dialog} .shopDetails').length === 1`)
      assert.equal(
        await win.webContents.executeJavaScript(
          `document.querySelector('${dialog} .shopDetails h5').textContent`,
        ),
        rightShop,
      )
      await clickWordingText(`${dialog} .relationPageHeader button`, '返回批量匹配')
      await wait(`Boolean(document.querySelector('${dialog} .relation.linked'))`)
      await win.webContents.executeJavaScript(
        `document.querySelector('${dialog} .relationPageBack').click()`,
      )
      await wait("Boolean(document.querySelector('.knowledgeContent')?.getClientRects().length)")
      await win.webContents.executeJavaScript(
        `${card}.querySelector('.knowledgeCardShortcuts > button:nth-child(2)').click()`,
      )
      await wait(`Boolean(document.querySelector('${canvas} canvas'))`)
      assert.match(await win.webContents.executeJavaScript(details), /已关联店铺（0）/)
      await clickWordingText(`${dialog} .relationPageHeader button`, '按标题匹配')
      await wait(`Boolean(${selectTarget})`)
      await win.webContents.executeJavaScript(`${selectTarget}.click()`)
      await wait(`Boolean(document.querySelector('${dialog} .relation input'))`)
      assert.equal(
        await win.webContents.executeJavaScript(
          `document.querySelectorAll('${dialog} .relation').length`,
        ),
        1,
      )
      await win.webContents.executeJavaScript(
        `document.querySelector('${dialog} .relation input').click()`,
      )
      await win.webContents.executeJavaScript(
        `document.querySelector('${dialog} button.primary').click()`,
      )
      await wait(`!document.querySelector('${dialog}')`)
      const result = (await options.knowledge({
        workspaceId,
        operation: 'query',
        query: { type: 'products', page: { storeId: sourceId, productId: 'DOOR-001', limit: 1 } },
      })) as { items: ExpertiseMerchandiseCard[] }
      assert.equal(result.items[0]?.canonical.id, second.id)
    })
    await check('business:knowledge-media-pagination', '/knowledge', async () => {
      await load('/')
      if (!(await snapshot()).stores.length) {
        await execute({
          action: 'add-store',
          values: { platform: 'sim-local', storeName: '分页隔离店' },
        })
      }
      const productSearch = '.knowledgeUnifiedToolbar input[placeholder="搜索商品名称、编号或问答"]'
      const generalSearch = '.knowledgeUnifiedToolbar input[placeholder="搜索通用问答"]'
      const buttons = '.knowledgePagination .pagerActions button'
      await load('/knowledge')
      await wait(`Boolean(document.querySelector(${JSON.stringify(productSearch)}))`)
      assert.equal(
        await win.webContents.executeJavaScript(`(() => {
          const controls = document.querySelector('.knowledgeTools');
          const toolbar = document.querySelector('.knowledgeUnifiedToolbar');
          const title = document.querySelector('.knowledgeTopTitle h1');
          const tabs = document.querySelector('.knowledgeLibraryTabs');
          const actions = toolbar.querySelector('.knowledgeProductTools');
          const centerY = node => {
            const box = node.getBoundingClientRect();
            return (box.top + box.bottom) / 2;
          };
          return Math.abs(centerY(title) - centerY(tabs)) < 2 &&
            Math.abs(centerY(actions) - centerY(controls)) < 2 &&
            ['按标题批量关联', '导入平台商品', '自己写一件', '备份'].every(label => actions.textContent.includes(label)) &&
            controls.children[0].matches('button.knowledgeSettingsButton') &&
            controls.children[1].querySelector(${JSON.stringify('input[placeholder="搜索商品名称、编号或问答"]')}) &&
            document.querySelectorAll('input[aria-label="搜索商品或问答"]').length === 1 &&
            document.querySelector('.knowledgePagination .pagerActions button').disabled;
        })()`),
        true,
        '商品区应合并为标题和工具两行，保留唯一搜索和商品操作，且第一页无法向前翻',
      )
      await win.webContents.executeJavaScript(
        `document.querySelector('[data-testid="general-tab"]').click()`,
      )
      await wait(`Boolean(document.querySelector(${JSON.stringify(generalSearch)}))`)
      assert.deepEqual(
        await win.webContents.executeJavaScript(`(() => {
          const controls = document.querySelector('.knowledgeTools');
          const [settings, search, create] = controls.children;
          const boxes = [settings, search, create].map(node => node.getBoundingClientRect());
          const list = document.querySelector('.knowledgeContent');
          const pager = document.querySelector('.knowledgePagination');
          return {
            settingsAndCreate: settings.textContent.trim() === '设置' && create.textContent.trim() === '新建通用问答',
            leftToRight: boxes[0].right <= boxes[1].left && boxes[1].right <= boxes[2].left,
            aligned: boxes.every(box => Math.abs((box.top + box.bottom) / 2 - (boxes[1].top + boxes[1].bottom) / 2) <= 1),
            pagerBelowList: list.getBoundingClientRect().bottom <= pager.getBoundingClientRect().top + 1,
            singleToolbar: document.querySelectorAll('.knowledgeUnifiedToolbar').length === 1 &&
              !document.querySelector('.knowledgeProductTools'),
          };
        })()`),
        {
          settingsAndCreate: true,
          leftToRight: true,
          aligned: true,
          pagerBelowList: true,
          singleToolbar: true,
        },
      )
      const pagerStyle = async (selector: string) =>
        win.webContents.executeJavaScript(`(() => {
        const button = document.querySelector(${JSON.stringify(selector)});
        const style = getComputedStyle(button);
        return [style.borderRadius, style.height, style.backgroundColor];
      })()`)
      const knowledgeStyle = await pagerStyle(buttons)
      const originalBounds = win.getBounds()
      const wasMaximized = win.isMaximized()
      const originalZoom = win.webContents.getZoomFactor()
      try {
        if (wasMaximized) win.unmaximize()
        win.setContentSize(1160, 840)
        win.webContents.setZoomFactor(1.4)
        await wait('innerWidth <= 880')
        assert.equal(
          await win.webContents.executeJavaScript(`(() => {
          const header = document.querySelector('.knowledgeTopCompact');
          const toolbar = document.querySelector('.knowledgeUnifiedToolbar');
          return [header, toolbar].every(node => node.scrollWidth <= node.clientWidth + 1) &&
            toolbar.querySelector('.knowledgeTools input').clientWidth > 100;
        })()`),
          true,
          '窄窗口顶部工具不应横向溢出，搜索框应保留可输入宽度',
        )
      } finally {
        win.webContents.setZoomFactor(originalZoom)
        win.setBounds(originalBounds)
        if (wasMaximized) win.maximize()
      }
      const repo = options.knowledgeRepository()
      const picture = fs.readFileSync('src/UI/images/workbenchPlatformPdd.png')
      for (let index = 1; index <= 13; index++) {
        const number = String(index).padStart(2, '0')
        repo.addAsset(Buffer.concat([picture, Buffer.from('pager-fixture-' + number)]), {
          name: 'pager-fixture-' + number + '.png',
          mimeType: 'image/png',
        })
      }
      await load('/shop/manage?panel=media')
      await wait(`!!document.querySelector('.mediaToolbar input')`)
      await setEntry('搜索文件名', 'pager-fixture-')
      await wait(`document.querySelectorAll('.mediaResults .items > button').length === 12 &&
        document.querySelector('.mediaPagination span[aria-live]').textContent.trim() === '1 / 2'`)
      assert.deepEqual(await pagerStyle('.mediaPagination .pagerActions button'), knowledgeStyle)
      await clickWordingText('.mediaPagination button', '下一页')
      await wait(`document.querySelector('.mediaPagination span[aria-live]').textContent.trim() === '2 / 2' &&
        document.querySelectorAll('.mediaResults .items > button').length === 1 &&
        document.querySelector('.mediaResults .items strong').textContent.includes('pager-fixture-13')`)
      await setEntry('搜索文件名', 'pager-fixture-01')
      await wait(`document.querySelector('.mediaPagination span[aria-live]').textContent.trim() === '1 / 1' &&
        document.querySelector('.mediaResults .items strong').textContent.includes('pager-fixture-01')`)
      await load('/shop/manage?panel=shops')
      await wait(`!!document.querySelector('.shopsPagination select[aria-label="每页数量"]')`)
      assert.deepEqual(await pagerStyle('.shopsPagination .pagerActions button'), knowledgeStyle)
    })
    await check('business:knowledge-product-editor', '/knowledge', async () => {
      await load('/')
      let current = await snapshot()
      let shop = current.stores.find((row) => row.id === shopA)?.id ?? current.stores[0]?.id
      if (!shop) {
        const added = await execute({
          action: 'add-store',
          values: { platform: 'sim-local', storeName: '商品资料隔离店' },
        })
        shop = String(added.data.id)
        shopA = shop
      }
      await execute({ action: 'select-store', storeId: shop })
      current = await snapshot()
      const productId = `profile-fixture-${Date.now()}`
      const canonical = (await options.knowledge({
        workspaceId: current.workspaceId,
        operation: 'command',
        command: {
          type: 'save-canonical',
          canonical: { title: '商品资料编辑隔离标题', code: 'PROFILE-CODE' },
        },
      })) as import('../src/shared/contracts/expertise').CanonicalMerchandise
      const binding = (await options.knowledge({
        workspaceId: current.workspaceId,
        operation: 'command',
        command: {
          type: 'bind-product',
          binding: {
            canonicalId: canonical.id,
            storeId: shop,
            productId,
            title: '商品资料编辑隔离标题',
          },
        },
      })) as import('../src/shared/contracts/expertise').MerchandiseTie
      const originalBounds = win.getBounds()
      const wasMaximized = win.isMaximized()
      const originalZoom = win.webContents.getZoomFactor()
      const callsBefore = calls.length
      try {
        await load('/knowledge')
        if (win.isMaximized()) win.unmaximize()
        win.webContents.setZoomFactor(0.8)
        win.setContentSize(1600, 940)
        await wait(`document.querySelector('.knowledgeManagerEmbedded')?.clientWidth > 1280`)
        // 知识窗口上下文是全局共享的：全量套件前面打开过别的店铺，嵌入页会跟随旧租约。
        // 用产品自己的店铺下拉切回目标店铺，避免本用例依赖其他用例留下的选择。
        await wait(`Boolean(document.querySelector('[data-testid="knowledge-store"]'))`)
        const selectedStore = (await win.webContents.executeJavaScript(
          `document.querySelector('[data-testid="knowledge-store"]').dataset.storeId`,
        )) as string
        if (selectedStore !== shop) {
          const option = JSON.stringify(`.knowledgeStoreOption[data-store-id="${shop}"]`)
          await win.webContents.executeJavaScript(
            `document.querySelector('.knowledgeStoreSelect .el-select__wrapper').click()`,
          )
          await wait(`Boolean(document.querySelector(${option}))`)
          await win.webContents.executeJavaScript(`document.querySelector(${option}).click()`)
        }
        const productCard = `Array.from(document.querySelectorAll('.knowledgeProductCard')).find(node=>node.textContent.includes(${JSON.stringify(productId)}))`
        await wait(`Boolean(${productCard})`)
        const verifyCardLayout = async () => {
          assert.equal(
            await win.webContents.executeJavaScript(`(() => {
              const card = ${productCard};
              const bounds = card.getBoundingClientRect();
              const checkbox = card.querySelector('input[type=checkbox]').getBoundingClientRect();
              const more = card.querySelector('.cardMore').getBoundingClientRect();
              const [counts, bindings] = [...card.querySelectorAll('.knowledgeCardShortcuts > button')]
                .map(button => button.getBoundingClientRect());
              return Math.abs((bounds.top + bounds.bottom) - (checkbox.top + checkbox.bottom)) <= 2 &&
                checkbox.right < counts.left &&
                more.bottom <= counts.top && counts.bottom <= bindings.top &&
                [counts, bindings].every(button => Math.abs(button.right - more.right) <= 1) &&
                bindings.right <= bounds.right;
            })()`),
            true,
            '商品勾选框应垂直居中，两个快捷按钮应在更多下方纵排并右对齐',
          )
        }
        await verifyCardLayout()
        assert.equal(
          await win.webContents.executeJavaScript(`(() => {
          const card = ${productCard};
          const select = card.querySelector('input[type=checkbox]');
          select.click();
          const checked = select.checked;
          select.click();
          return checked && !select.checked && !document.querySelector('.knowledgeProductProfile')
            && !card.querySelector('summary')
            && Boolean(card.querySelector('[data-testid="product-edit-menu"]').closest('[popover]'));
        })()`),
          true,
        )
        assert.equal(
          await win.webContents.executeJavaScript(`(() => {
          const card = ${productCard};
          const bounds = card.getBoundingClientRect();
          const hit = document.elementFromPoint(bounds.right - 9, bounds.bottom - 9);
          if (hit !== card) return false;
          hit.click();
          return true;
        })()`),
          true,
          '商品卡片空白处应能点击打开编辑',
        )
        await wait(`Boolean(document.querySelector('.knowledgeProductProfile'))`)
        const opened = (await win.webContents.executeJavaScript(`(()=>{
          const dialog=document.querySelector('.productEditorWorkspace');
          const rect=dialog.getBoundingClientRect();
          const content=document.querySelector('.knowledgeManagerEmbedded').getBoundingClientRect();
          return {
            coversContent: ['left','top','right','bottom'].every(edge => Math.abs(rect[edge] - content[edge]) <= 1),
            coversRight: dialog.contains(document.elementFromPoint(rect.right-8,rect.top+rect.height/2)),
            focus:document.activeElement?.getAttribute('aria-label')||''}
        })()`)) as {
          coversContent: boolean
          coversRight: boolean
          focus: string
        }
        assert.equal(opened.focus, 'AI上下文')
        assert.equal(opened.coversContent, true, '宽窗口中商品编辑应铺满配置中心右侧内容区')
        assert.equal(opened.coversRight, true, '编辑时不应露出右侧商品列表')
        const workspaceBody = '.productEditorWorkspace > .knowledgeWorkspaceBody'
        const captureEditorLayout = (panel: string) =>
          win.webContents.executeJavaScript(`(() => {
            const editor = document.querySelector('.productEditorWorkspace');
            const node = editor.querySelector(${JSON.stringify(panel)});
            const metrics = selector => {
              const rect = editor.querySelector(selector).getBoundingClientRect();
              return [rect.x, rect.y, rect.width, rect.height];
            };
            const css = getComputedStyle(node);
            return {
              chrome: ['header', 'nav', '.knowledgeWorkspaceThumbnail', '.knowledgeWorkspaceSave'].map(metrics),
              inset: [parseFloat(css.paddingLeft) + node.clientLeft,
                parseFloat(css.paddingRight) + node.offsetWidth - node.clientWidth - node.clientLeft],
            };
          })()`)
        const profileLayout = await captureEditorLayout('.knowledgeProductProfileBody')
        for (const [key, title, selector] of [
          ['qa', '知识问答', '.knowledgeReviewGrid'],
          ['sources', '原始资料', '.knowledgeSources'],
          ['context', '发送上下文', '.knowledgeReplyContext'],
          ['profile', '商品资料', '.knowledgeProductProfileBody'],
        ]) {
          await clickWordingText('.productEditorWorkspace nav button', title)
          await wait(`document.querySelector('${workspaceBody}')?.dataset.activePanel === '${key}'
            && Boolean(document.querySelector('${workspaceBody} ${selector}'))`)
          assert.deepEqual(
            await captureEditorLayout(selector),
            profileLayout,
            `${title}的顶部位置与正文左右留白应与商品资料一致`,
          )
          if (key === 'qa') {
            assert.equal(
              await win.webContents.executeJavaScript(`(() => {
                const grid = document.querySelector('.knowledgeReviewGrid');
                const [left, right] = Array.from(grid.children, child => child.getBoundingClientRect());
                return Math.abs(left.width - right.width) < 1 && left.right < right.left;
              })()`),
              true,
              '商品知识问答的左右两栏应当平分',
            )
          }
        }
        fs.mkdirSync(path.resolve('.local/artifacts/desktop'), { recursive: true })
        fs.writeFileSync(
          path.resolve('.local/artifacts/desktop/knowledge-product-editor-wide.png'),
          (await win.webContents.capturePage()).toPNG(),
        )
        assert.equal(
          await win.webContents.executeJavaScript(
            `document.querySelector('[aria-label="商品标题"]').readOnly`,
          ),
          true,
        )
        await setEntry('AI上下文', '隔离验收商品文案，包含尺码与材质说明。')
        assert.equal(
          await win.webContents.executeJavaScript(
            `document.querySelector('.knowledgeProductProfileGallery').textContent.includes('暂无平台商品图')
            && !document.querySelector('[data-testid="add-product-images"]')`,
          ),
          true,
        )
        await win.webContents.executeJavaScript(
          `(()=>{const button=Array.from(document.querySelectorAll('.knowledgeProductProfileFooter button')).find(node=>node.textContent.trim()==='保存');button.click()})()`,
        )
        await wait(`!document.querySelector('.knowledgeProductProfile')`)
        await wait(`document.activeElement?.getAttribute('data-testid') === 'product-edit'`)
        const saved = (await options.knowledge({
          workspaceId: current.workspaceId,
          operation: 'product-profile',
          storeId: shop,
          bindingId: binding.id,
        })) as import('../src/shared/contracts/expertiseMerchandiseRecord').ExpertiseMerchandiseRecord
        assert.equal(saved.title, '商品资料编辑隔离标题')
        assert.equal(saved.binding.title, '商品资料编辑隔离标题')
        assert.equal(saved.binding.revision, binding.revision)
        assert.equal(saved.manualPrice, '')
        assert.equal(saved.copy, '隔离验收商品文案，包含尺码与材质说明。')
        assert.equal(saved.images.length, 0)
        assert.equal(saved.copySource, 'manual')
        assert.equal(calls.length, callsBefore, '商品资料保存不能调用模型')
        win.webContents.setZoomFactor(originalZoom)
        win.setSize(1280, 900)
        await new Promise((resolve) => setTimeout(resolve, 100))
        fs.mkdirSync(path.resolve('.local/artifacts/desktop'), { recursive: true })
        fs.writeFileSync(
          path.resolve('.local/artifacts/desktop/knowledge-product-editor-list.png'),
          (await win.webContents.capturePage()).toPNG(),
        )
        await win.webContents.executeJavaScript(
          `(${productCard}).querySelector('.cardMore').click()`,
        )
        await wait(`Boolean((${productCard}).querySelector('[popover]:popover-open'))`)
        await win.webContents.executeJavaScript(
          `(${productCard}).querySelector('[data-testid="product-edit-menu"]').click()`,
        )
        await wait(`Boolean(document.querySelector('.knowledgeProductProfile'))`)
        await new Promise((resolve) => setTimeout(resolve, 100))
        fs.mkdirSync(path.resolve('.local/artifacts/desktop'), { recursive: true })
        fs.writeFileSync(
          path.resolve('.local/artifacts/desktop/knowledge-product-editor-desktop.png'),
          (await win.webContents.capturePage()).toPNG(),
        )
        assert.equal(
          await win.webContents.executeJavaScript(
            `document.documentElement.scrollWidth<=window.innerWidth+1`,
          ),
          true,
        )
        await win.webContents.executeJavaScript(
          `(()=>{const button=Array.from(document.querySelectorAll('.knowledgeProductProfileFooter button')).find(node=>node.textContent.trim()==='取消');button.click()})()`,
        )
        await wait(`!document.querySelector('.knowledgeProductProfile')`)
        await wait(`document.activeElement?.matches('.cardMore')`)
        if (win.isMaximized()) win.unmaximize()
        win.webContents.setZoomFactor(1.8)
        await new Promise((resolve) => setTimeout(resolve, 150))
        await verifyCardLayout()
        await win.webContents.executeJavaScript(
          `(()=>{const card=Array.from(document.querySelectorAll('.knowledgeCard')).find(node=>node.textContent.includes(${JSON.stringify(productId)}));card.querySelector('[data-testid="product-edit"]').click()})()`,
        )
        await wait(`Boolean(document.querySelector('.knowledgeProductProfile'))`)
        const narrow = (await win.webContents.executeJavaScript(`(()=>{
          const dialog=document.querySelector('.knowledgeProductProfile');
          const grid=document.querySelector('.knowledgeProductProfileGrid');
          const rect=dialog.getBoundingClientRect();
          const workspace=document.querySelector('.productEditorWorkspace').getBoundingClientRect();
          return {width:rect.width,innerWidth:window.innerWidth,
            screenGaps: [workspace.left, window.innerWidth - workspace.right],
            visibleHeight: workspace.height / window.innerHeight,
            columns:getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length,
            overflow:document.documentElement.scrollWidth>window.innerWidth+1}
        })()`)) as {
          width: number
          innerWidth: number
          screenGaps: number[]
          visibleHeight: number
          columns: number
          overflow: boolean
        }
        assert.equal(narrow.columns, 1, JSON.stringify(narrow))
        assert(
          narrow.screenGaps.every((gap) => gap >= 0 && gap <= 16),
          JSON.stringify(narrow),
        )
        assert(narrow.visibleHeight > 0.65, JSON.stringify(narrow))
        assert(narrow.width <= narrow.innerWidth)
        assert.equal(narrow.overflow, false)
        fs.writeFileSync(
          path.resolve('.local/artifacts/desktop/knowledge-product-editor-narrow.png'),
          (await win.webContents.capturePage()).toPNG(),
        )
        const narrowProfileLayout = await captureEditorLayout('.knowledgeProductProfileBody')
        await clickWordingText('.productEditorWorkspace nav button', '知识问答')
        await wait(`Boolean(document.querySelector('${workspaceBody} .knowledgeReviewGrid'))`)
        assert.deepEqual(
          await captureEditorLayout('.knowledgeReviewGrid'),
          narrowProfileLayout,
          '窄窗中知识问答也应保持相同的顶部和正文留白',
        )
        assert.equal(
          await win.webContents.executeJavaScript(
            `getComputedStyle(document.querySelector('.knowledgeReviewGrid')).gridTemplateColumns.split(' ').length`,
          ),
          1,
          '窄窗中问答列表和编辑区应上下排列',
        )
        await clickWordingText('.productEditorWorkspace nav button', '商品资料')
        await wait(`document.querySelector('${workspaceBody}')?.dataset.activePanel === 'profile'`)
        await win.webContents.executeJavaScript(`(() => {
          const tab = document.querySelector('.productEditorWorkspace nav button[aria-pressed=true]');
          tab.focus();
          tab.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        })()`)
        await wait(`!document.querySelector('.knowledgeProductProfile')`)
        await wait(`document.activeElement?.getAttribute('data-testid') === 'product-edit'`)
      } finally {
        win.webContents.setZoomFactor(originalZoom)
        win.setBounds(originalBounds)
        if (wasMaximized) win.maximize()
      }
    })
    await check('business:size-vision-common', '/shop/manage', async () => {
      const log = (step: string) => console.log(`[size-vision] ${step}`)
      const sightBlob = path.join(payloadDir, 'vision-model.json')
      const sightBefore = fs.existsSync(sightBlob) ? fs.readFileSync(sightBlob) : null
      let visionDirty = false
      interface SightScreen {
        snapshot: {
          mode: string
          baseUrl: string
          model: string
          apiKeyConfigured: boolean
          status: string
          reason: string
        }
        revision: number
      }
      log('start')
      await load('/')
      log('app-loaded')
      const baseline = await snapshot()
      const initialRuleSet = (await execute({ action: 'list-size-rules' })).data as {
        rules: unknown[]
      }
      const initialProfiles = (await execute({ action: 'list-model-profiles' })).data as {
        profiles: unknown[]
        bindings?: Record<string, string>
      }
      const initialRecordTie = initialProfiles.bindings?.[shopA] ?? ''
      await execute({
        action: 'save-model-settings',
        values: {
          baseUrl,
          model: 'fixture-custom-multimodal',
          apiKey: safeStorage.isEncryptionAvailable() ? 'fixture-only-not-a-provider-key' : '',
          testConnection: true,
        },
      })
      log('text-model-configured')
      assert.ok(shopA, 'size-vision checks require business:ui-add-store + model-settings fixture')
      const store = shopA
      const productId = 'fixture-sku'
      const fixtureMerchandise = (
        await execute({
          action: 'list-products',
          storeId: store,
          values: { offset: 0, limit: 20 },
        })
      ).data as { items: { productId: string; enabled: boolean }[] }
      assert.ok(
        fixtureMerchandise.items.some((item) => item.productId === productId),
        `size-vision checks require fixture-sku; got ${fixtureMerchandise.items.map((item) => item.productId).join(',')}`,
      )
      log('using-existing-store-fixture')
      let recordIdent2 = ''
      let builtRuleSetIdent = ''
      let sightService: ReturnType<typeof createServer> | undefined
      let primaryFault: unknown
      let cleanupStill: BackendStill | undefined
      let afterRuleSetTallyCount = 0
      let afterRecordTallyCount = 0
      const cleanupFailures: string[] = []
      const cleanup = async (label: string, job: () => Promise<void>) => {
        try {
          await job()
        } catch (error) {
          cleanupFailures.push(
            `${label}: ${error instanceof Error ? error.message : String(error)}`,
          )
        }
      }
      try {
        const fields = {
          name: '本店上衣尺码',
          enabled: true,
          columns: [
            { id: 'height', name: '身高', kind: 'number' as const, unit: 'cm' as const },
            { id: 'weight', name: '体重', kind: 'number' as const, unit: 'kg' as const },
          ],
          rows: [
            { label: 'M', values: { height: '160~175', weight: '50~65' } },
            { label: 'L', values: { height: '176~185', weight: '66~75' } },
          ],
          advice: '',
          measurements: [
            { name: '身高', unit: 'cm' as const },
            { name: '体重', unit: 'kg' as const },
          ],
          bindings: [{ storeId: store, productId }],
        }
        log('rule-fixture-ready')
        const saved = (await execute({
          action: 'save-size-rule',
          values: { ...fields, expectedRevision: 0 },
        })) as unknown as {
          data: { rule: { id: string; version: number }; revision: number }
        }
        builtRuleSetIdent = saved.data.rule.id
        assert.ok(builtRuleSetIdent)
        log('size-rule-created')
        await execute({ action: 'select-store', storeId: store })
        await load('/shop/manage?panel=kb')
        log('kb-loaded')
        await wait(`document.body.innerText.includes('本店上衣尺码')`)
        await win.webContents.executeJavaScript(
          `document.querySelector('[aria-label="选择尺码规则 本店上衣尺码"]').click()`,
        )
        await wait(`Boolean(document.querySelector('[aria-label="尺码规则名称"]'))`)
        await setEntry('尺码规则名称', '界面编辑尺码')
        await setEntry('尺码表格文本', '规格,胸围(cm),衣长(cm)\nM,92~96,64\nL,96~100,66')
        const csvPreview = await execute({
          action: 'preview-size-table',
          values: { table: '规格,胸围(cm),衣长(cm)\nM,92~96,64\nL,96~100,66' },
        })
        assert.equal(csvPreview.data.count, 2)
        await wait(`Boolean(document.querySelector('[aria-label="绑定商品 fixture-sku"]'))`)
        assert.equal(
          await win.webContents.executeJavaScript(
            `Boolean(document.querySelector('[aria-label="绑定商品 fixture-sku"]')?.checked)`,
          ),
          true,
        )
        await wait(`!document.querySelector('.sizeRulesForm fieldset')?.disabled`)
        assert.equal(
          await win.webContents.executeJavaScript(
            `(() => {const paste=document.querySelector('.size-rules__paste'); if(!paste) return false; paste.open=true; const button=[...paste.querySelectorAll('button')].find(item=>item.textContent.trim()==='预览表格'); if(!button||button.disabled) return false; button.click(); return true;})()`,
          ),
          true,
        )
        await wait(
          `document.querySelectorAll('.sizeRulesPreview tbody tr').length === 2 && document.querySelector('.sizeRulesPreview')?.innerText.includes('预览：2 行、2 列')`,
        )
        await win.webContents.executeJavaScript(
          `document.querySelector('.sizeRules').scrollIntoView({block:'start'})`,
        )
        await new Promise((resolve) => setTimeout(resolve, 300))
        await win.webContents.executeJavaScript(
          `document.querySelector('.sizeRulesForm').requestSubmit()`,
        )
        await wait(`document.body.innerText.includes('尺码规则已保存')`)
        log('size-ui-saved')
        fs.mkdirSync(path.resolve('.local/artifacts/desktop'), { recursive: true })
        fs.writeFileSync(
          path.resolve('.local/artifacts/desktop/size-rules-common.png'),
          (await win.webContents.capturePage()).toPNG(),
        )

        const trial = (await options.knowledge({
          workspaceId: (await snapshot()).workspaceId,
          operation: 'trial',
          input: {
            storeId: store,
            productId,
            query: '身高170cm，体重60kg，推荐什么尺码',
          },
        })) as { answer: string }
        log('trial-returned')
        assert.match(trial.answer, /M/)
        assert.doesNotMatch(trial.answer, /XL/)
        const training = await execute({
          action: 'start-training',
          storeId: store,
          values: {
            question: '身高170cm，体重60kg，推荐什么尺码',
            productId,
            history: [],
          },
        })
        log('training-returned')
        assert.match(String(training.data.reply), /M/)
        assert.doesNotMatch(String(training.data.reply), /XL/)

        const profile = await execute({
          action: 'save-model-profile',
          values: { name: '五字店铺限制', prompt: 'fixture-only-system-rule', maxReplyChars: 5 },
        })
        recordIdent2 = String(profile.data.id)
        const profiles = await execute({ action: 'list-model-profiles' })
        await execute({
          action: 'bind-model-profile',
          storeId: store,
          values: { profileId: recordIdent2, revision: profiles.data.revision },
        })
        const shortTraining = await execute({
          action: 'start-training',
          storeId: store,
          values: {
            question: '身高170cm，体重60kg，推荐什么尺码',
            productId,
            history: [],
          },
        })
        log('short-profile-returned')
        assert.ok(String(shortTraining.data.reply).length <= 5)
        assert.doesNotMatch(String(shortTraining.data.reply), /M|XL/)

        let sightModels = 0,
          sightChats = 0,
          sightCredential = '',
          sightPicture = false
        sightService = createServer(async (request, response) => {
          sightCredential = String(request.headers.authorization || '')
          if (request.url?.endsWith('/models')) {
            sightModels += 1
            response.setHeader('content-type', 'application/json')
            response.end(JSON.stringify({ data: [{ id: 'fixture-vision-model' }] }))
            return
          }
          sightChats += 1
          const body = await new Promise<string>((resolve) => {
            let data = ''
            request.on('data', (chunk) => (data += chunk))
            request.on('end', () => resolve(data))
          })
          sightPicture = body.includes('image_url')
          response.setHeader('content-type', 'application/json')
          response.end(JSON.stringify({ choices: [{ message: { content: 'red, blue' } }] }))
        })
        await new Promise<void>((resolve) => sightService!.listen(0, '127.0.0.1', resolve))
        const sightAddress = sightService.address()
        assert.ok(sightAddress && typeof sightAddress !== 'string')
        const sightBase = `http://127.0.0.1:${sightAddress.port}`
        const initial = (await execute({ action: 'get-vision-model-settings' }))
          .data as unknown as SightScreen
        const expected = (view: SightScreen) => ({
          mode: view.snapshot.mode as 'inherit' | 'custom',
          baseUrl: view.snapshot.baseUrl,
          model: view.snapshot.model,
          apiKeyConfigured: view.snapshot.apiKeyConfigured,
          revision: view.revision,
        })
        const persistedSight = (
          await execute({
            action: 'save-vision-model-settings',
            values: {
              mode: 'custom',
              baseUrl: sightBase,
              model: 'fixture-vision-model',
              apiKey: 'fixture-vision-key',
              expected: expected(initial),
            },
          })
        ).data as unknown as SightScreen
        visionDirty = true
        const probe = await execute({
          action: 'probe-vision-model',
          values: expected(persistedSight),
        })
        log('vision-probed')
        assert.equal(probe.data.ok, true)
        const verified = await execute({
          action: 'verify-vision-model',
          values: expected(persistedSight),
        })
        log('vision-verified')
        assert.equal(verified.data.status, 'verified')
        assert.equal(sightModels, 1)
        assert.ok(sightChats >= 1)
        assert.equal(sightPicture, true)
        assert.match(sightCredential, /fixture-vision-key/)
        const sightStill = (await snapshot()).capabilities.visionModel
        assert.equal(sightStill.status, 'verified')
        assert.equal(JSON.stringify(sightStill).includes('fixture-vision-key'), false)
        assert.equal(primaryCredential.at(-1), 'Bearer fixture-only-not-a-provider-key')
        const sightChatsBeforeWordingText = sightChats
        await execute({
          action: 'start-training',
          storeId: store,
          values: { question: '发货时间', history: [] },
        })
        assert.equal(sightChats, sightChatsBeforeWordingText)

        await load('/shop/manage?panel=shops')
        await wait(
          "!document.body.innerText.includes('客服工单') && !document.body.innerText.includes('工单登记')",
        )
        await load('/shop/manage?panel=workorder')
        await wait("document.body.innerText.includes('店铺与商品')")
        fs.writeFileSync(
          path.resolve('.local/artifacts/desktop/workorder-entry-removed.png'),
          (await win.webContents.capturePage()).toPNG(),
        )
        log('workorder-fallback')
        await load('/shop/manage?panel=image')
        await wait(`Boolean(document.querySelector('[aria-label="图片模型 API Key"]'))`)
        assert.equal(
          await win.webContents.executeJavaScript(
            `document.querySelector('[aria-label="图片模型 API Key"]')?.value`,
          ),
          '',
        )
        assert.equal(
          await win.webContents.executeJavaScript(
            `document.body.innerText.includes('fixture-vision-key')`,
          ),
          false,
        )
        await win.webContents.executeJavaScript(
          `document.querySelector('.visionModelSettings').scrollIntoView({block:'center'})`,
        )
        await new Promise((resolve) => setTimeout(resolve, 300))
        fs.writeFileSync(
          path.resolve('.local/artifacts/desktop/image-settings-safe-key.png'),
          (await win.webContents.capturePage()).toPNG(),
        )
        log('image-settings-mounted')
        fs.writeFileSync(sightBlob, '{broken')
        visionDirty = true
        await restart()
        const afterRestart = await snapshot()
        assert.equal(afterRestart.capabilities.visionModel.status, 'stale')
        const ordinary = await execute({
          action: 'start-training',
          storeId: shopA,
          values: { question: '你好', history: [] },
        })
        assert.ok(String(ordinary.data.reply).length > 0)
      } catch (error) {
        primaryFault = error
      } finally {
        await cleanup('close vision server', async () => {
          if (sightService)
            await new Promise<void>((resolve) => sightService!.close(() => resolve()))
        })
        await cleanup('restore vision file', async () => {
          if (!visionDirty) return
          if (sightBefore === null) fs.rmSync(sightBlob, { force: true })
          else fs.writeFileSync(sightBlob, sightBefore)
          assert.equal(fs.existsSync(sightBlob), sightBefore !== null)
          if (sightBefore !== null) assert.deepEqual(fs.readFileSync(sightBlob), sightBefore)
          await restart()
        })
        await cleanup('remove size rule', async () => {
          if (!builtRuleSetIdent) return
          const rules = (await execute({ action: 'list-size-rules' })).data as {
            revision: number
            rules: { id: string; version: number }[]
          }
          const rule = rules.rules.find((item) => item.id === builtRuleSetIdent)
          if (!rule) return
          await execute({
            action: 'remove-size-rule',
            values: {
              id: rule.id,
              version: rule.version,
              expectedRevision: rules.revision,
              confirmed: true,
            },
          })
        })
        await cleanup('restore model profile binding', async () => {
          const profiles = (await execute({ action: 'list-model-profiles' })).data as {
            revision: number
            profiles: { id: string; version: number }[]
          }
          await execute({
            action: 'bind-model-profile',
            storeId: store,
            values: { profileId: initialRecordTie, revision: profiles.revision },
          })
          if (!recordIdent2) return
          const profile = profiles.profiles.find((item) => item.id === recordIdent2)
          if (!profile) return
          await execute({
            action: 'remove-model-profile',
            values: { id: profile.id, version: profile.version, confirmed: true },
          })
        })
        await cleanup('snapshot fixture counts', async () => {
          cleanupStill = await snapshot()
        })
        await cleanup('size rule count', async () => {
          afterRuleSetTallyCount = (
            (await execute({ action: 'list-size-rules' })).data as { rules: unknown[] }
          ).rules.length
        })
        await cleanup('model profile count', async () => {
          afterRecordTallyCount = (
            (await execute({ action: 'list-model-profiles' })).data as { profiles: unknown[] }
          ).profiles.length
        })
      }
      if (cleanupFailures.length)
        throw new Error(`尺码视觉测试清理失败：${cleanupFailures.join('；')}`)
      if (primaryFault) throw primaryFault
      assert.ok(cleanupStill)
      assert.equal(cleanupStill.stores.length, baseline.stores.length)
      assert.equal(cleanupStill.products.total, baseline.products.total)
      assert.equal(afterRuleSetTallyCount, initialRuleSet.rules.length)
      assert.equal(afterRecordTallyCount, initialProfiles.profiles.length)
    })
    await check('business:work-order-persistence', '/shop/manage', async () => {
      const result = await execute({
        action: 'create-work-order',
        values: {
          storeId: shopA,
          type: '其他事项',
          orderNo: 'fixture-order',
          buyer: '合成顾客',
          priority: 'normal',
          description: '隔离测试',
        },
      })
      await execute({
        action: 'add-work-order-note',
        values: { id: result.data.id, text: '本机跟进记录' },
      })
      await execute({
        action: 'set-work-order-status',
        values: { id: result.data.id, status: 'working' },
      })
      assert.equal((await snapshot()).workOrders[0].notes[0].text, '本机跟进记录')
    })
    // 单独运行（BALONG_DESKTOP_CHECKS=business:restart-and-offline-draft）时，
    // 前面用例建立的店铺、商品、欢迎语和工单都不存在，先按同样的真实命令补齐，
    // 否则本用例只会读到空数组或卡在无关断言上，无法用来验证重启恢复。
    const ensureRestartFixture = async () => {
      // 单独运行本用例时窗口还停在启动页，先进入工作台并等桌面桥可用，
      // 否则第一条快照命令会一直等不到应答。
      await load('/')
      await wait(`Boolean(window.balongDesktop?.backendSnapshot)`)
      if (!(await snapshot()).stores.some((store) => store.id === shopA)) {
        shopA = String(
          (
            await execute({
              action: 'add-store',
              values: { platform: 'pdd-web', storeName: '隔离测试甲店' },
            })
          ).data.id,
        )
      }
      const products = await execute({ action: 'list-products', storeId: shopA })
      const known = (products.data.items as { productId: string }[]).map((row) => row.productId)
      for (const [index, productId] of ['restart-fixture-1', 'restart-fixture-2'].entries())
        if (!known.includes(productId))
          await execute({
            action: 'save-product',
            storeId: shopA,
            values: {
              productId,
              title: `重启夹具商品${index + 1}`,
              description: '',
              specifications: '',
              price: '',
              enabled: true,
            },
          })
      if (!(await snapshot()).welcomeByStore[shopA]?.enabled)
        await execute({
          action: 'save-welcome',
          storeId: shopA,
          values: { text: '重启夹具欢迎语', enabled: true, version: 0 },
        })
      if (!(await snapshot()).workOrders.some((order) => order.status === 'working')) {
        const created = await execute({
          action: 'create-work-order',
          values: {
            storeId: shopA,
            type: '其他事项',
            orderNo: 'restart-fixture-order',
            buyer: '合成顾客',
            priority: 'normal',
            description: '重启前置工单',
          },
        })
        await execute({
          action: 'set-work-order-status',
          values: { id: created.data.id, status: 'working' },
        })
      }
    }
    await check('business:restart-and-offline-draft', '/', async () => {
      await ensureRestartFixture()
      const productsBefore = (await snapshot()).products.total
      // 质检文件按严格 schema 读取；合成行必须来自真实存在的店铺，
      // 否则空 storeId 会被判成“记录损坏”，掩盖真正的重启验证。
      const fixtureShop = (await snapshot()).stores.find((store) => store.id === shopA)
      assert.ok(fixtureShop, '重启夹具缺少有效店铺')
      const shopsBlob = path.join(payloadDir, 'stores.json')
      const stores = JSON.parse(fs.readFileSync(shopsBlob, 'utf8')) as {
        stores: { aiEnabled: boolean }[]
      }
      for (const row of stores.stores) row.aiEnabled = true
      fs.writeFileSync(shopsBlob, JSON.stringify(stores))
      fs.writeFileSync(
        path.join(payloadDir, 'conversations.json'),
        JSON.stringify([
          {
            storeId: fixtureShop.id,
            uid: 'fixture-buyer',
            name: '合成顾客',
            status: 'pending',
            messages: [{ from: 'buyer', type: 'text', content: '原始测试问题', ts: 100000 }],
            updatedAt: 100000,
          },
        ]),
      )
      const memoIdent = randomUUID()
      fs.writeFileSync(
        path.join(payloadDir, 'conversation-quality.json'),
        JSON.stringify({
          version: 1,
          rows: [
            {
              id: memoIdent,
              storeId: fixtureShop.id,
              uid: 'fixture-buyer',
              name: '合成顾客',
              storeName: fixtureShop.storeName,
              platform: fixtureShop.platform,
              status: 'pending',
              note: '',
              version: 1,
              updatedAt: 100000,
              reviewedAt: 0,
              events: [],
            },
          ],
        }),
      )
      await options.restart()
      const s = await snapshot()
      assert.notEqual(s.workspaceId, oldWorkspace)
      // 同一次冒烟里别的用例也会建本机模拟店，重启后应恢复写盘时的全部店铺，
      // 因此核对的是“与写盘数量一致”，而不是写死的家数。
      assert.equal(s.stores.length, stores.stores.length)
      assert.ok(s.stores.every((row) => !row.aiEnabled))
      // 商品与欢迎语要跨重启保留，数量以写盘前为准，不写死别处用例的件数。
      assert.equal(s.products.total, productsBefore)
      assert.equal(s.welcomeByStore[shopA].enabled, true)
      assert.ok(s.workOrders.some((order) => order.status === 'working'))
      await assert.rejects(
        win.webContents.executeJavaScript(
          `window.balongDesktop.backendExecute(${JSON.stringify({ workspaceId: oldWorkspace, action: 'refresh', values: {} })})`,
        ),
      )
      await execute({
        action: 'select-conversation',
        storeId: shopA,
        conversationId: 'fixture-buyer',
      })
      await execute({
        action: 'save-auxiliary-draft',
        storeId: shopA,
        conversationId: 'fixture-buyer',
        values: { text: '发送失败后应保留的草稿' },
      })
      await assert.rejects(
        execute({
          action: 'send-reply',
          storeId: shopA,
          conversationId: 'fixture-buyer',
          values: { reply: '发送失败后应保留的草稿' },
        }),
      )
      assert.equal((await snapshot()).auxiliary.drafts[0].text, '发送失败后应保留的草稿')
      await execute({
        action: 'learn-conversation-correction',
        storeId: shopA,
        conversationId: 'fixture-buyer',
        values: {
          recordId: memoIdent,
          version: 1,
          question: '原始测试问题',
          messageTs: 100000,
          answer: '合成标准答案',
          confirmed: true,
        },
      })
      assert.ok(
        JSON.stringify((await execute({ action: 'list-intent-packs' })).data).includes(
          '合成标准答案',
        ),
      )
    })
    await check('business:buyer-message-ai-status', '/logs', async () => {
      const state = await snapshot()
      assert.ok(
        state.conversations.some(
          (row) =>
            row.storeId === shopA &&
            row.uid === 'fixture-buyer' &&
            row.messages.some((message) => message.ts === 100000),
        ),
      )
      assert.ok(
        !state.review.logs.some((log) => log.kind === '买家消息' && log.uid === 'fixture-buyer'),
        '重启前的历史消息不应进入本次实时日志',
      )
      await load('/logs')
      await win.webContents.executeJavaScript(
        `Array.from(document.querySelectorAll('[role="tab"]')).find(n=>n.textContent.includes('消息与运行日志')).click()`,
      )
      await wait(
        `Array.from(document.querySelectorAll('[role="tab"]')).some(n=>n.textContent.includes('消息与运行日志')&&n.getAttribute('aria-selected')==='true')&&Boolean(document.querySelector('[data-log-console]'))`,
      )
      await win.webContents.executeJavaScript(
        `new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`,
      )
      const shot = await win.webContents.capturePage()
      fs.writeFileSync(
        path.resolve('.local/artifacts/desktop/message-ai-diagnostics.png'),
        shot.toPNG(),
      )
    })
    await check(
      'business:qc-buyer-media-and-knowledge-card',
      '/knowledge?view=problems',
      async () => {
        await load('/')
        const storeName = '质检图片测试店'
        const storeId = String(
          (
            await execute({
              action: 'add-store',
              values: { platform: 'pdd-web', storeName },
            })
          ).data.id,
        )
        const productId = '818000001234'
        const title = '隔离知识库主图商品'
        const repo = options.knowledgeRepository()
        const owner = repo.saveCanonical({ title })
        const binding = repo.bindProduct({ storeId, productId, canonicalId: owner.id, title })
        const thumbnail = repo.addAsset(fs.readFileSync('src/UI/images/workbenchPlatformPdd.png'), {
          name: '隔离主图.png',
          mimeType: 'image/png',
        })
        repo.saveSource({
          storeId,
          bindingId: binding.id,
          kind: 'platform',
          label: '平台目录快照',
          text: '本店商品的合成测试资料',
          assetIds: [thumbnail.id],
        })
        const uid = 'fixture-media-buyer'
        const buyer = '图片夹具买家'
        const at = Date.now()
        const photo = 'https://chat-img.pddugc.com/qc-fixture-photo.jpeg'
        const secondPhoto = 'https://chat-img.pddugc.com/qc-fixture-photo-2.jpeg'
        const warning =
          '根据相关法规，禁止商家诱导消费者进行好评。拼多多支持消费者根据交易的实际情况进行评价。'
        const block = win.webContents.session.webRequest
        block.onBeforeRequest({ urls: [photo, secondPhoto] }, (_, done) => done({ cancel: true }))
        const dialogRoute2 = path.join(payloadDir, 'conversations.json')
        const qualityRoute = path.join(payloadDir, 'conversation-quality.json')
        const conversations = fs.existsSync(dialogRoute2)
          ? JSON.parse(fs.readFileSync(dialogRoute2, 'utf8'))
          : []
        const quality = fs.existsSync(qualityRoute)
          ? JSON.parse(fs.readFileSync(qualityRoute, 'utf8'))
          : { version: 1, rows: [] }
        fs.writeFileSync(
          dialogRoute2,
          JSON.stringify([
            ...conversations,
            {
              storeId,
              uid,
              name: buyer,
              status: 'pending',
              updatedAt: at,
              messages: [
                {
                  from: 'buyer',
                  type: 'text',
                  content: 'https://mobile.yangkeduo.com/goods.html?goods_id=' + productId,
                  ts: at - 1000,
                },
                {
                  from: 'seller',
                  type: 'text',
                  content: warning,
                  ts: at - 500,
                  msgId: 'qc-platform-notice',
                },
                // 本店自己发出的回复必须在右侧，不能跟着平台提示一起居中或落到买家侧。
                { from: 'seller', type: 'text', content: '对，需要切割。', ts: at - 250 },
                { from: 'buyer', type: 'text', content: photo, ts: at },
                { from: 'buyer', type: 'text', content: secondPhoto, ts: at },
              ],
            },
          ]),
        )
        fs.writeFileSync(
          qualityRoute,
          JSON.stringify({
            ...quality,
            rows: [
              ...quality.rows,
              {
                id: randomUUID(),
                storeId,
                uid,
                name: buyer,
                storeName,
                platform: 'pdd-web',
                status: 'pending',
                note: '',
                version: 1,
                updatedAt: at,
                reviewedAt: 0,
                events: [],
              },
            ],
          }),
        )
        try {
          await restart()
          await execute({ action: 'select-store', storeId })
          const common = await execute({
            action: 'read-conversation-messages',
            storeId,
            conversationId: uid,
          })
          assert.deepEqual(
            (common.data.messages as { origin: string | null }[]).map((row) => row.origin),
            ['buyer', 'platform-notice', null, 'buyer', 'buyer'],
          )
          await load('/knowledge?view=problems')
          const currentStore = 'document.querySelector(\'[data-testid="knowledge-store"]\')'
          await wait(`!!${currentStore}`)
          if (
            (await win.webContents.executeJavaScript(`${currentStore}.dataset.storeId`)) !== storeId
          ) {
            await win.webContents.executeJavaScript(
              'document.querySelector(".knowledgeStoreSelect .el-select__wrapper").click()',
            )
            const option = `document.querySelector(${JSON.stringify(`.knowledgeStoreOption[data-store-id="${storeId}"]`)})`
            await wait('!!' + option)
            await win.webContents.executeJavaScript(option + '.click()')
          }
          const customerRow = `[...document.querySelectorAll('.qcRecords tr')].find(r => r.innerText.includes(${JSON.stringify(buyer)}))`
          await wait(`(${customerRow})?.querySelectorAll('.qcPhotoStrip button').length === 2`)
          await win.webContents.executeJavaScript(
            `(${customerRow}).querySelector('.qcStatus').closest('td').click()`,
          )
          await wait(`Boolean(document.querySelector('.qcDetailDialog .qcTurns'))`)
          await win.webContents.executeJavaScript(
            `document.querySelector('.qcDetailDialog .el-dialog__headerbtn').click()`,
          )
          await wait(`!document.querySelector('.qcDetailDialog .qcTurns') &&
            (${customerRow}).querySelector('.qcStatus').textContent.trim() === '已质检' &&
            getComputedStyle((${customerRow}).querySelector('.qcStatus')).backgroundColor === 'rgb(223, 243, 231)'`)
          await win.webContents.executeJavaScript(
            `(${customerRow}).querySelectorAll('.qcPhotoStrip button')[1].click()`,
          )
          await wait(`document.querySelector('.qcDetailProduct')?.innerText.includes(${JSON.stringify(title)}) &&
          document.querySelector('.qcDetailProduct img')?.naturalWidth > 0 &&
          [...document.querySelectorAll('.qcMessageLink')].some(card => card.innerText.includes(${JSON.stringify(title)})) &&
          [...document.querySelectorAll('.qcMessageLink')].some(card => card.innerText.includes('买家图片') || card.querySelector('img[alt="买家图片"]'))`)
          await wait(`(() => {
            const turns = document.querySelectorAll('.qcTurns article')
            const selected = document.querySelectorAll('.qcTurns article[data-jump-target="true"]')
            return turns.length === 5 && selected.length === 1 && selected[0] === turns[4] &&
              document.activeElement === selected[0]
          })()`)
          await wait(`(() => {
            const seller = document.querySelector('.qcTurns article.turn-seller')
            const system = document.querySelector('.qcTurns article.turn-system')
            return !!seller && getComputedStyle(seller).alignItems === 'flex-end' &&
              !!system && getComputedStyle(system).alignItems === 'center'
          })()`)
          fs.writeFileSync(
            path.resolve('.local/artifacts/desktop/qc-detail-dialog.png'),
            (await win.webContents.capturePage()).toPNG(),
          )
          await wait(
            `document.querySelector('.qcTurns [data-origin="platform-notice"]')?.innerText.includes('平台提醒')`,
          )
          await win.webContents.executeJavaScript(`(() => {
            const select = document.querySelector('.qcTurns select[aria-label="消息来源"]');
            select.value = 'platform-notice';
            select.dispatchEvent(new Event('change',{bubbles:true}));
          })()`)
          await wait(`document.querySelectorAll('.qcTurns article').length === 1 &&
            document.querySelector('.qcTurns [data-origin="platform-notice"]') &&
            !document.querySelector('.qcTurns [data-origin="platform-notice"] button')`)
          await win.webContents.executeJavaScript(
            `document.querySelector('.qcDetailProduct').click()`,
          )
          let knowledgeWindow: BrowserWindow | undefined
          for (let attempt = 0; attempt < 80 && !knowledgeWindow; attempt++) {
            knowledgeWindow = BrowserWindow.getAllWindows().find(
              (candidate) =>
                candidate !== win && candidate.webContents.getURL().endsWith('#/knowledge'),
            )
            if (!knowledgeWindow) await new Promise((resolve) => setTimeout(resolve, 50))
          }
          assert.ok(knowledgeWindow, '桌面测试宿主应打开知识库窗口')
          await wait(
            `document.querySelector('.productEditorWorkspace')?.textContent.includes(${JSON.stringify(title)}) &&
              document.querySelector('.productEditorWorkspace nav button[aria-pressed="true"]')?.textContent.trim() === '知识问答'`,
            knowledgeWindow,
          )
          knowledgeWindow.hide()
        } finally {
          block.onBeforeRequest(null)
        }
      },
    )
    await check('business:knowledge-tab-indicator', '/knowledge?view=problems', async () => {
      await load('/')
      if (!(await snapshot()).stores.length) {
        await execute({
          action: 'add-store',
          values: { platform: 'sim-local', storeName: '页签动画测试店' },
        })
      }
      async function verifyTabs(route: string, tabIds: string[]) {
        await load(route)
        const lastTab = `[data-testid="${tabIds.at(-1)}"]`
        await wait(`Boolean(document.querySelector('${lastTab}:enabled.active'))`)
        for (const tabId of tabIds) {
          const tab = `[data-testid="${tabId}"]`
          await wait(`Boolean(document.querySelector('${tab}:enabled'))`)
          const result = await win.webContents.executeJavaScript(`(async () => {
            const tab = document.querySelector('${tab}');
            const indicator = tab.parentElement.querySelector('.knowledgeTabIndicator');
            if (!indicator) return null;
            const paint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            await paint();
            const before = indicator.getBoundingClientRect().left;
            tab.click();
            for (let frame = 0; !tab.classList.contains('active') && frame < 60; frame++) {
              await new Promise(requestAnimationFrame);
            }
            const style = getComputedStyle(indicator);
            const duration = style.transitionDuration.split(',')[0];
            const animations = indicator.getAnimations();
            const moves = animations.some(animation => animation.transitionProperty === 'transform');
            await Promise.all(animations.map(animation => animation.finished));
            const line = indicator.getBoundingClientRect();
            const selected = tab.getBoundingClientRect();
            return {
              active: tab.classList.contains('active'),
              distance: line.left - before,
              aligned: Math.abs(line.left - selected.left) < 1 && Math.abs(line.width - selected.width) < 1,
              reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
              duration,
              moves,
            };
          })()`)
          assert.ok(result?.active && result.aligned, `蓝线应对齐选中的页签 ${tabId}`)
          assert.ok(Math.abs(result.distance) > 1, `蓝线应移动到新页签 ${tabId}`)
          assert.equal(result.moves, !result.reduced)
          assert.equal(result.duration, result.reduced ? '0s' : '0.24s')
        }
      }
      await verifyTabs('/knowledge?view=problems', [
        'quality-review-tab',
        'quality-misses-tab',
        'quality-records-tab',
      ])
      await verifyTabs('/knowledge', ['general-tab', 'products-tab'])
    })
    await check('business:qc-column-filters', '/knowledge?view=problems', async () => {
      await load('/')
      const storeId = String(
        (
          await execute({
            action: 'add-store',
            values: { platform: 'sim-local', storeName: '质检筛选测试店' },
          })
        ).data.id,
      )
      const ts = new Date().setHours(0, 0, 0, 0)
      const rows = [
        {
          uid: 'qc-a',
          name: '甲买家',
          product: '甲商品',
          content: '退货投诉',
          source: 'ai',
          status: 'passed',
          ts,
        },
        {
          uid: 'qc-b',
          name: '乙买家',
          product: '乙商品',
          content: '尺码咨询',
          source: 'human',
          status: 'pending',
          ts: ts - 60_000,
        },
      ]
      const dialogRoute = path.join(payloadDir, 'conversations.json')
      const qualityRoute = path.join(payloadDir, 'conversation-quality.json')
      const conversations = fs.existsSync(dialogRoute)
        ? JSON.parse(fs.readFileSync(dialogRoute, 'utf8'))
        : []
      const quality = fs.existsSync(qualityRoute)
        ? JSON.parse(fs.readFileSync(qualityRoute, 'utf8'))
        : { version: 1, rows: [] }
      const answerOrigins = new AnswerOrigins(payloadDir)
      for (const row of rows)
        answerOrigins.observe({
          type: row.source === 'ai' ? 'reply:sent' : 'message:in',
          from: 'seller',
          manual: row.source === 'human',
          storeId,
          uid: row.uid,
          content: '已收到',
          ts: row.ts + 2,
        })
      fs.writeFileSync(
        dialogRoute,
        JSON.stringify([
          ...conversations,
          ...rows.map((row) => ({
            storeId,
            uid: row.uid,
            name: row.name,
            status: 'pending',
            messages: [
              { from: 'buyer', type: 'text', content: row.content, ts: row.ts },
              { from: 'buyer', type: 'product', content: row.product, ts: row.ts + 1 },
              { from: 'seller', content: '已收到', ts: row.ts + 2 },
            ],
            updatedAt: row.ts + 2,
          })),
        ]),
      )
      fs.writeFileSync(
        qualityRoute,
        JSON.stringify({
          ...quality,
          rows: [
            ...quality.rows,
            ...rows.map((row) => ({
              id: randomUUID(),
              storeId,
              uid: row.uid,
              name: row.name,
              storeName: '质检筛选测试店',
              platform: 'sim-local',
              status: row.status,
              note: '',
              version: 1,
              updatedAt: row.ts + 2,
              reviewedAt: row.status === 'passed' ? row.ts + 2 : 0,
              events: [],
            })),
          ],
        }),
      )
      await restart()
      await execute({ action: 'select-store', storeId })
      await load('/knowledge?view=problems')
      const currentStore = 'document.querySelector(\'[data-testid="knowledge-store"]\')'
      await wait(`!!${currentStore}`)
      if (
        (await win.webContents.executeJavaScript(`${currentStore}.dataset.storeId`)) !== storeId
      ) {
        await win.webContents.executeJavaScript(
          'document.querySelector(".knowledgeStoreSelect .el-select__wrapper").click()',
        )
        const option = `document.querySelector(${JSON.stringify(`.knowledgeStoreOption[data-store-id="${storeId}"]`)})`
        await wait('!!' + option)
        await win.webContents.executeJavaScript(option + '.click()')
      }
      const buyers = `Array.from(document.querySelectorAll('.qcRecords .qcBuyer'), node => node.textContent.slice(1).trim()).join(',')`
      const expectBuyers = (labels: string) => wait(`${buyers} === ${JSON.stringify(labels)}`)
      await expectBuyers('甲买家,乙买家')
      assert.deepEqual(
        await win.webContents.executeJavaScript(
          `Array.from(document.querySelectorAll('.qcSearchBar input:not([type=checkbox])'), el => el.getAttribute('aria-label'))`,
        ),
        ['内容关键词'],
      )
      const popup = '.qcColumnFilterForm'
      const huntBar = '.qcSearchBar'
      const unlockSift = async (label: string) => {
        const button = `document.querySelector(${JSON.stringify(`.qcColumnFilterButton[title="筛选${label}"]`)})`
        await win.webContents.executeJavaScript(button + '.click()')
        await wait(`${button}.getAttribute('aria-expanded') === 'true'`)
      }
      const apply = async () => {
        await clickWordingText(`${popup} button`, '筛选')
        await wait(`!document.querySelector('${popup}')`)
      }
      const reset = () => clickWordingText(`${huntBar} button`, '重置')
      const choose = async (label: string, option: string) => {
        await unlockSift(label)
        await win.webContents.executeJavaScript(
          `document.querySelector('${popup} .el-select__wrapper').click()`,
        )
        await wait(
          `Array.from(document.querySelectorAll('${popup} .el-select-dropdown__item')).some(el => el.textContent.includes(${JSON.stringify(option)}))`,
        )
        await win.webContents.executeJavaScript(
          `Array.from(document.querySelectorAll('${popup} .el-select-dropdown__item')).find(el => el.textContent.includes(${JSON.stringify(option)})).click()`,
        )
      }
      await setEntry('内容关键词', '尺码')
      await unlockSift('买家昵称')
      await setEntry('买家昵称', '甲')
      await apply()
      await expectBuyers('甲买家')
      await clickWordingText(`${huntBar} button`, '搜索')
      await expectBuyers('')
      await reset()
      for (const [label, option, expected] of [
        ['商品', '乙商品', '乙买家'],
        ['对话时间', '今天', '甲买家'],
        ['回复来源', '人工', '乙买家'],
        ['质检状态', '已质检', '甲买家'],
      ]) {
        await choose(label, option)
        const selected = await win.webContents.executeJavaScript(
          `document.querySelector('${popup} .el-select__wrapper')?.textContent.trim()`,
        )
        assert.ok(selected?.includes(option), `${label} 未选中 ${option}，实际为 ${selected}`)
        await apply()
        assert.equal(await win.webContents.executeJavaScript(buyers), expected, label)
        await reset()
      }
      await choose('对话时间', '自定义')
      await wait(`document.querySelectorAll('${popup} input[type="date"]').length === 2`)
      await apply()
      await expectBuyers('甲买家,乙买家')
      await win.webContents.executeJavaScript(
        `document.querySelector('${huntBar} [role="switch"]').click()`,
      )
      await clickWordingText(`${huntBar} button`, '搜索')
      await expectBuyers('甲买家')
      await reset()
      await expectBuyers('甲买家,乙买家')
      assert.ok(
        await win.webContents.executeJavaScript(`(() => {
          const top = document.querySelector('${huntBar}').getBoundingClientRect()
          const table = document.querySelector('.qcRecords').getBoundingClientRect()
          const last = document.querySelector('${huntBar} button:last-child').getBoundingClientRect()
          return top.width === table.width && top.height < 65 && last.bottom <= top.bottom
        })()`),
        '搜索栏应使用一行且与表格等宽',
      )
      await unlockSift('买家昵称')
      await wait(`(() => {
        const form = document.querySelector('${popup}')
        const input = form?.querySelector('input')
        if (!input || getComputedStyle(form.closest('.el-popover')).opacity !== '1') return false
        const rect = input.getBoundingClientRect()
        return input === document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
      })()`)
      await win.webContents.executeJavaScript(
        'new Promise(resolve => { setTimeout(resolve, 250); requestAnimationFrame(() => requestAnimationFrame(resolve)) })',
      )
      fs.mkdirSync(path.resolve('.local/artifacts/desktop'), { recursive: true })
      fs.writeFileSync(
        path.resolve('.local/artifacts/desktop/qc-column-filters.png'),
        (await win.webContents.capturePage()).toPNG(),
      )
      await execute({ action: 'remove-store', storeId, values: { confirmed: true } })
    })
    await check('business:untrusted-window-rejected', '/', async () => {
      const outsider = new BrowserWindow({
        show: false,
        webPreferences: {
          preload: path.join(__dirname, 'preload.cjs'),
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        },
      })
      try {
        await outsider.loadURL('data:text/html,<h1>untrusted</h1>')
        assert.equal(
          await outsider.webContents.executeJavaScript(
            'window.balongDesktop.backendSnapshot().then(()=>false,()=>true)',
          ),
          true,
        )
        assert.equal(
          await outsider.webContents.executeJavaScript(
            'window.balongDesktop.copyGenericPhrase("unknown").then(()=>false,()=>true)',
          ),
          true,
        )
      } finally {
        outsider.destroy()
      }
    })
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}
