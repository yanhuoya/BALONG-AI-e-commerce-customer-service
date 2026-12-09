import { BrowserWindow } from 'electron'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import type { BackendOutcome, BackendStill, CommandEntry } from '../src/shared/contracts/backend'
import {
  simPlatformId,
  type SimulatorActionOutcome,
  type SimulatorCondition,
} from '../src/shared/contracts/simulation'

type Check = (name: string, route: string, run: () => Promise<void>) => Promise<void>

interface PersonaRow {
  uid: string
  name: string
  unread: number
}

interface ChainBody {
  messages: { from: string; content: string }[]
}

/**
 * 本机模拟店铺的端到端验收：添加店铺 → 打开模拟顾客页 → 顾客发消息进会话 → 人工确认回复。
 *
 * 全程只走真实链路（IPC、业务命令、采集监控、确认后的发送），不直接调用 SimHub，
 * 这样任何一处接线断开都会在这里失败，而不是被“模拟成功”掩盖。
 */
export async function simAudits(options: {
  win: BrowserWindow
  check: Check
  load: (route: string) => Promise<void>
}) {
  const { win, check, load } = options
  const evaluate = <T>(script: string) => win.webContents.executeJavaScript(script) as Promise<T>
  const simulatorStatus = () =>
    evaluate<SimulatorCondition>('window.balongDesktop.simulatorStatus()')
  const openSimulatorPage = () =>
    evaluate<SimulatorActionOutcome>('window.balongDesktop.openSimulatorPage()')
  const snapshot = () => evaluate<BackendStill>('window.balongDesktop.backendSnapshot()')
  const execute = async (command: CommandEntry): Promise<BackendOutcome> => {
    const current = await snapshot()
    return evaluate<BackendOutcome>(
      `window.balongDesktop.backendExecute(${JSON.stringify({ ...command, values: command.values ?? {}, workspaceId: current.workspaceId })})`,
    )
  }
  const lag = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  const lingerFor = async (expression: string, note: string) => {
    for (let attempt = 0; attempt < 120; attempt++) {
      if (await evaluate<boolean>(expression)) return
      await lag(100)
    }
    throw new Error(`等待界面超时：${note}`)
  }
  const until = async <T>(
    probe: () => Promise<T>,
    accept: (value: T) => boolean,
    note: string,
  ): Promise<T> => {
    for (let attempt = 0; attempt < 120; attempt++) {
      const value = await probe()
      if (accept(value)) return value
      await lag(100)
    }
    throw new Error(`等待状态超时：${note}`)
  }
  /**
   * 每个用例都能独立运行：店铺、打开状态与顾客页口令都可能被别的用例换掉，
   * 这里重新对齐店铺、打开采集并取回当前口令，返回本次可用的口令。
   */
  const ensureSimShop = async (): Promise<string> => {
    // 单独运行某个模拟用例时窗口还停在启动页，先进入工作台并等桌面桥可用。
    await load('/')
    await until(
      async () => evaluate<boolean>(`Boolean(window.balongDesktop?.simulatorStatus)`),
      Boolean,
      '桌面桥未就绪，无法查询模拟顾客页',
    )
    if (!storeId) {
      const existing = (await snapshot()).stores.find(
        (store) => store.platform === simPlatformId && store.storeName === '本机演练店',
      )
      storeId =
        existing?.id ??
        String(
          (
            await execute({
              action: 'add-store',
              values: { platform: simPlatformId, storeName: '本机演练店' },
            })
          ).data.id,
        )
    }
    if (!(await snapshot()).stores.some((store) => store.id === storeId && store.runtime.open))
      await execute({ action: 'open-store', storeId })
    let running = await simulatorStatus()
    if (!running.running || !running.url || !running.port) {
      const launched = await openSimulatorPage()
      assert.equal(launched.ok, true, launched.message)
      running = await simulatorStatus()
    }
    assert.equal(running.running, true, '模拟顾客页没有运行')
    assert.ok(running.port > 0, '端口没有真正监听')
    baseUrl = `http://127.0.0.1:${running.port}`
    sheetLink = running.url
    return new URL(sheetLink).searchParams.get('token') ?? ''
  }

  /** 保证当前店铺至少有一条买家会话；没有就自己发一条，返回可供后续断言的口令与顾客标识。 */
  const ensureSimConversation = async (text = '你好，这件卫衣有 L 码吗？') => {
    const token = await ensureSimShop()
    const state = await api<{ personas: PersonaRow[] }>(
      `/api/state?token=${token}&storeId=${storeId}`,
    )
    assert.equal(state.status, 200)
    const uid = customerBuyerIdent || state.body.personas[0]?.uid || ''
    assert.ok(uid, '模拟店铺没有默认顾客')
    customerBuyerIdent = uid
    const known = (await snapshot()).conversations.some(
      (conversation) => conversation.storeId === storeId && conversation.uid === uid,
    )
    if (!known) {
      const sent = await api(`/api/send?token=${token}`, {
        method: 'POST',
        body: { storeId, uid, text, as: 'buyer' },
      })
      assert.equal(sent.status, 200)
      await until(
        snapshot,
        (value) =>
          value.conversations.some(
            (conversation) => conversation.storeId === storeId && conversation.uid === uid,
          ),
        '模拟顾客消息没有进入会话列表',
      )
    }
    return { token, uid }
  }

  const api = async <T>(path: string, seed2: { method?: string; body?: unknown } = {}) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method: seed2.method ?? 'GET',
      headers: seed2.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: seed2.body === undefined ? undefined : JSON.stringify(seed2.body),
    })
    const text = await response.text()
    return { status: response.status, text, body: text ? (JSON.parse(text) as T) : ({} as T) }
  }
  let baseUrl = ''
  let sheetLink = ''
  let storeId = ''
  let customerBuyerIdent = ''

  await check('sim:closed-by-default', '/', async () => {
    const before = await simulatorStatus()
    assert.equal(before.running, false, '未打开前不得报告模拟顾客页已运行')
    assert.equal(before.port, 0)
    assert.equal(before.url, '')
  })

  // 默认只展示真实平台，模拟店铺入口仅在用户展开更多选项后出现。
  // 其余用例使用同一运行时命令建立具名合成店铺。
  await check('sim:add-store-runtime-fixture', '/', async () => {
    await load('/')
    await evaluate(`document.querySelector('[data-action="add-shop"]').click()`)
    await lingerFor(`Boolean(document.querySelector('.addShopDialog'))`, '平台选择弹窗未出现')
    assert.equal(
      await evaluate<boolean>(
        `Boolean(document.querySelector('.addShopDialog [data-platform="sim-local"]')) || Boolean(document.querySelector('[aria-label="本机模拟店铺入口"]'))`,
      ),
      false,
      '默认平台列表不显示模拟店铺入口',
    )
    await evaluate(`document.querySelector('.addShopOptionsToggle').click()`)
    await lingerFor(
      `Boolean(document.querySelector('[aria-label="本机模拟店铺入口"]'))`,
      '缺少模拟店铺入口',
    )
    await evaluate(`document.querySelector('[aria-label="取消添加店铺"]').click()`)
    const reused = (await snapshot()).stores.find(
      (store) => store.platform === simPlatformId && store.storeName === '本机演练店',
    )
    if (!reused) {
      const added = await execute({
        action: 'add-store',
        values: { platform: simPlatformId, storeName: '本机演练店' },
      })
      storeId = String(added.data.id)
      // 添加不等于已打开：新建的模拟店铺也必须显式打开后才有采集。
      const created = (await snapshot()).stores.find((store) => store.id === storeId)
      assert.ok(created, '本机模拟店铺未出现在快照里')
      assert.equal(created.runtime.open, false)
    } else storeId = reused.id
    const simShop = (await snapshot()).stores.find((store) => store.id === storeId)
    assert.ok(simShop, '本机模拟店铺未出现在快照里')
    assert.equal(simShop.platform, simPlatformId)
    assert.equal(simShop.storeName, '本机演练店')
  })

  await check('sim:open-page-and-token-gates', '/', async () => {
    const token = await ensureSimShop()
    assert.ok(token.length >= 20, '缺少一次性口令')
    assert.ok(sheetLink.startsWith(`http://127.0.0.1:${new URL(sheetLink).port}/`), sheetLink)

    const page = await fetch(sheetLink)
    assert.equal(page.status, 200)
    assert.match(String(page.headers.get('content-security-policy')), /default-src 'none'/)
    const html = await page.text()
    // 页面必须自己说清这是本机模拟，不能让用户以为连的是真实平台。
    assert.ok(html.includes('本机模拟'), '页面缺少本机模拟标注')
    assert.ok(html.includes('不代表真实平台'), '页面缺少不冒充真实平台的声明')
    assert.equal((await fetch(`${baseUrl}/`)).status, 403)
    assert.equal((await fetch(`${baseUrl}/api/stores`)).status, 401)
    assert.equal((await fetch(`${baseUrl}/api/stores?token=${'x'.repeat(24)}`)).status, 401)

    const stores = await api<{ stores: { storeId: string; storeName: string }[] }>(
      `/api/stores?token=${token}`,
    )
    // 同一进程里别的用例也会建本机模拟店（跨店知识图谱用三家示例店），
    // 所以这里只核对本用例的店铺在列表内，不假设它是唯一一家。
    const listed = stores.body.stores.find((store) => store.storeId === storeId)
    assert.equal(listed?.storeName, '本机演练店', '模拟器返回的店铺里应包含本机演练店')
  })

  await check('sim:customer-message-reaches-conversation', '/', async () => {
    // 添加店铺不等于打开店铺：采集只对已打开的店铺轮询，ensureSimConversation 会先打开再发消息。
    const { token, uid } = await ensureSimConversation('你好，这件卫衣有 L 码吗？')
    const state = await api<{ personas: PersonaRow[] }>(
      `/api/state?token=${token}&storeId=${storeId}`,
    )
    assert.equal(state.status, 200)
    assert.equal(state.body.personas.length, 3, '新店铺应有三个默认模拟顾客')
    const reached = await snapshot()
    const target = reached.conversations.find(
      (conversation) => conversation.storeId === storeId && conversation.uid === uid,
    )
    assert.ok(target)
    assert.equal(target.messages.at(-1)?.content, '你好，这件卫衣有 L 码吗？')
    assert.equal(target.messages.at(-1)?.from, 'buyer')
    const unified = await execute({
      action: 'read-conversation-messages',
      storeId,
      conversationId: uid,
    })
    assert.deepEqual(
      (unified.data.messages as { origin: string }[]).map((message) => message.origin),
      ['buyer'],
      '模拟平台通过同一来源接口返回买家消息',
    )
    const isCustomerLog = (log: BackendStill['review']['logs'][number]) =>
      log.kind === '买家消息' && log.storeId === storeId && log.uid === uid
    const logged = await until(
      snapshot,
      (value) => value.review.logs.some((log) => isCustomerLog(log) && Boolean(log.ai)),
      '当前模拟消息没有进入会话日志',
    )
    const log = logged.review.logs.find(isCustomerLog)
    assert.equal(log?.ai?.code, 'store_ai_off')
    assert.equal(log?.ai?.submitted, false)
  })

  await check('sim:manual-reply-after-approval', '/', async () => {
    const { token, uid } = await ensureSimConversation()
    await execute({ action: 'select-conversation', storeId, conversationId: uid })
    const reply = await execute({
      action: 'send-reply',
      storeId,
      conversationId: uid,
      values: { reply: '有 L 码的，今天下单今天发出。' },
    })
    assert.equal(reply.status, 'ok')
    assert.equal(reply.data.confirmed, true)
    const thread = await api<ChainBody>(`/api/thread?token=${token}&storeId=${storeId}&uid=${uid}`)
    assert.equal(thread.body.messages.at(-1)?.from, 'seller')
    assert.equal(thread.body.messages.at(-1)?.content, '有 L 码的，今天下单今天发出。')
    // 顾客页只代表“本机收到”，回复必须写明这一点，不能宣称真实平台已送达。
    assert.ok(reply.message.includes('回复已发送'))
  })

  await check('sim:closed-store-refuses-reply', '/', async () => {
    // 关店前先确认店铺与顾客页都在，单独运行这个用例时也能走完整链路。
    const { uid } = await ensureSimConversation()
    await execute({ action: 'close-store', storeId })
    await until(
      snapshot,
      (value) => value.stores.some((store) => store.id === storeId && !store.runtime.open),
      '模拟店铺没有关闭',
    )
    await assert.rejects(
      () =>
        execute({
          action: 'send-reply',
          storeId,
          conversationId: uid,
          values: { reply: '关店后不该发出去' },
        }),
      /店铺未连接/,
    )
    await execute({ action: 'open-store', storeId })
    const reopened = await until(
      async () => (await ensureSimShop(), simulatorStatus()),
      (status) => status.running,
      '重新打开后模拟顾客页没有运行',
    )
    assert.equal(reopened.running, true)
  })

  await check('sim:console-page-shows-store', '/sim', async () => {
    // 客服台证据要求“买家消息 + 本店回复”都在同一会话里；单独运行这个用例时自己补齐这两条。
    const { uid } = await ensureSimConversation()
    const existing = (await snapshot()).conversations.find(
      (conversation) => conversation.storeId === storeId && conversation.uid === uid,
    )
    if (!existing?.messages.some((message) => message.from === 'seller')) {
      await execute({ action: 'select-conversation', storeId, conversationId: uid })
      const reply = await execute({
        action: 'send-reply',
        storeId,
        conversationId: uid,
        values: { reply: '有 L 码的，今天下单今天发出。' },
      })
      assert.equal(reply.status, 'ok')
      assert.equal(reply.data.confirmed, true)
    }
    await load('/sim')
    await lingerFor(
      `document.body.innerText.includes('本机演练店')`,
      '模拟客服台没有显示本机模拟店铺',
    )
    // 选中刚有消息的模拟会话：截图要能证明“顾客消息进到了真实会话列表”，空状态截图不算证据。
    await evaluate(
      `(() => {const list = document.querySelector('[aria-label="会话列表"]'); const item = list && list.querySelector('button.runtimeEntry'); if (!item) throw Error('模拟会话列表里没有会话'); item.click()})()`,
    )
    // 会话摘要列表里也含同样的文字，所以必须在聊天记录区域里核对，避免拿左侧摘要冒充已打开会话。
    // 失败时把客服台正文一起报出来，别只给一句“超时”。
    let shown = false
    for (let attempt = 0; attempt < 120 && !shown; attempt++) {
      shown = await evaluate<boolean>(
        `(() => {const log = document.querySelector('[aria-label="模拟会话消息"]'); return Boolean(log && log.innerText.includes('你好，这件卫衣有 L 码吗？') && log.innerText.includes('有 L 码的，今天下单今天发出。'))})()`,
      )
      if (!shown) await lag(100)
    }
    assert.ok(
      shown,
      '模拟客服台没有显示顾客消息与已确认的回复：' +
        (await evaluate<string>('document.body.innerText')).slice(0, 400),
    )
    const filter = await evaluate(`(() => {
      const select = document.querySelector('select[aria-label="消息来源"]');
      return [...select.options].map(option => option.value);
    })()`)
    assert.deepEqual(filter, ['', 'buyer', 'platform-notice', 'platform-robot', 'balong', 'human'])
    const output = path.resolve('.local/artifacts', 'desktop')
    fs.mkdirSync(output, { recursive: true })
    fs.writeFileSync(path.join(output, 'sim-console-ready.png'), (await win.capturePage()).toPNG())
  })

  await check('sim:legacy-config-route-opens-training', '/shop/manage?panel=sim', async () => {
    await load('/')
    if (!(await snapshot()).stores.length)
      await execute({
        action: 'add-store',
        values: { platform: simPlatformId, storeName: '训练场验收店' },
      })
    await load('/shop/manage?panel=sim')
    const knowledge = await until(
      async () =>
        BrowserWindow.getAllWindows().find((window) =>
          window.webContents.getURL().endsWith('#/knowledge?view=training'),
        ),
      (window) => Boolean(window),
      '旧配置入口未打开知识库窗口',
    )
    assert.ok(knowledge)
    await until(
      async () =>
        knowledge.webContents.executeJavaScript(
          `document.querySelector('.siderNav button.is-on')?.textContent.trim() === 'AI训练场' && Boolean(document.querySelector('[aria-label="模拟买家问题"]'))`,
        ) as Promise<boolean>,
      Boolean,
      '侧栏未选中 AI训练场或未显示问答表单',
    )
    const current = await snapshot()
    const selectedStore = await until(
      () =>
        knowledge.webContents.executeJavaScript(
          `document.querySelector('[data-testid="knowledge-store"]')?.dataset.storeId || ''`,
        ) as Promise<string>,
      (id) => current.stores.some((store) => store.id === id),
      '旧训练入口未选中店铺',
    )
    const command = (input: unknown) =>
      knowledge.webContents.executeJavaScript(
        `window.balongDesktop.knowledge.request(${JSON.stringify({ workspaceId: current.workspaceId, operation: 'command', command: input })})`,
      )
    const canonical = (await command({
      type: 'save-canonical',
      canonical: { title: '训练预选验收商品', code: 'training-nav-fixture' },
    })) as { id: string }
    const productId = '982156786329'
    await command({
      type: 'bind-product',
      binding: { storeId: selectedStore, canonicalId: canonical.id, productId },
    })
    await knowledge.webContents.executeJavaScript(`
      Array.from(document.querySelectorAll('.siderNav button')).find(button => button.textContent.trim() === '知识库').click()
    `)
    const merchandiseCard = '.knowledgeCard:has(input[aria-label="选择训练预选验收商品"])'
    const trainingButton = `${merchandiseCard} [data-testid="product-training"]`
    await until(
      () =>
        knowledge.webContents.executeJavaScript(
          `Boolean(document.querySelector('${trainingButton}'))`,
        ) as Promise<boolean>,
      Boolean,
      '知识库未显示训练预选的验收商品',
    )
    const copied = await knowledge.webContents.executeJavaScript(`
      (() => {
        const button = document.querySelector('${merchandiseCard} button.cardId')
        const originalCopy = document.execCommand
        let clipboardText
        // Exercise the real copy listener without overwriting the system clipboard.
        document.execCommand = (command) => {
          if (command !== 'copy') return false
          const data = new DataTransfer()
          document.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, cancelable: true }))
          clipboardText = data.getData('text/plain')
          return true
        }
        try {
          button.click()
          return { label: button.textContent.trim(), clipboardText }
        } finally {
          document.execCommand = originalCopy
        }
      })()
    `)
    assert.deepEqual(copied, { label: `ID:${productId}`, clipboardText: productId })
    await knowledge.webContents.executeJavaScript(
      `document.querySelector('${trainingButton}').click()`,
    )
    await until(
      () =>
        knowledge.webContents.executeJavaScript(`
        document.querySelector('.siderNav button.is-on')?.textContent.trim() === 'AI训练场' &&
        document.querySelector('[data-testid="training-product-current"]')?.dataset.productId === '${productId}'
      `) as Promise<boolean>,
      Boolean,
      '商品训练入口未切到侧栏训练场或未保留商品预选',
    )
    const output = path.resolve('.local/artifacts', 'desktop')
    fs.mkdirSync(output, { recursive: true })
    fs.writeFileSync(
      path.join(output, 'knowledge-training-legacy.png'),
      (await knowledge.webContents.capturePage()).toPNG(),
    )
    knowledge.hide()
    assert.equal(
      await evaluate(`Boolean(document.querySelector('[aria-label="模拟店铺操作"]'))`),
      false,
    )
  })

  await check('sim:customer-page-screenshot', '/sim', async () => {
    const output = path.resolve('.local/artifacts', 'desktop')
    fs.mkdirSync(output, { recursive: true })
    // 口令会随店铺重新打开而轮换：截图前重取当前链接，避免拿旧地址截到“口令失效”的门页。
    // 会话与买家消息也在这里补一条，单独运行本用例时无需依赖前面的用例。
    const { token, uid } = await ensureSimConversation()
    const probe = '这条消息用于本机模拟顾客页截图'
    await api(`/api/send?token=${token}`, {
      method: 'POST',
      body: { storeId, uid, text: probe, as: 'buyer' },
    })
    const view = new BrowserWindow({
      show: false,
      width: 1120,
      height: 780,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    })
    try {
      await view.loadURL(sheetLink)
      // 页面是客户端渲染：必须等默认顾客与顾客消息真的画出来再截图，
      // 否则截到的是“加载中/空列表”，不能当成交付证据。
      const lingerInSheet = async (expression: string, note: string) => {
        for (let attempt = 0; attempt < 120; attempt++) {
          const ok = await view.webContents.executeJavaScript(`Boolean(${expression})`)
          if (ok) return
          await lag(100)
        }
        throw new Error(`等待模拟顾客页超时：${note}`)
      }
      // 同一会话服务里可能有多家模拟店铺，页面默认选第一家；先切到本用例的店铺，
      // 否则截到的是别家店铺的会话。
      await lingerInSheet(
        `(() => {
          const select = document.querySelector('#store-select');
          return Boolean(
            select &&
              [...select.options].some((option) => option.textContent.includes('本机演练店')),
          )
        })()`,
        '页面没有加载出本机演练店',
      )
      await view.webContents.executeJavaScript(`(() => {
        const select = document.querySelector('#store-select')
        const option = [...select.options].find((row) => row.textContent.includes('本机演练店'))
        if (!option) throw Error('页面没有本机演练店可选')
        if (select.value !== option.value) {
          select.value = option.value
          select.dispatchEvent(new Event('change', { bubbles: true }))
        }
      })()`)
      await lingerInSheet(`document.body.innerText.includes('小雨')`, '页面没有显示默认模拟顾客')
      // 同一进程里可能已有别的本机模拟店排在前面，页面默认选第一家；
      // 先切到本用例发过消息的那家，再等顾客消息出现。
      await view.webContents.executeJavaScript(`(() => {
        const select = document.querySelector('#store-select');
        if (!select) return false;
        const option = [...select.options].find(row => row.textContent.includes('本机演练店'));
        if (!option) return false;
        select.value = option.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`)
      await lingerInSheet(
        `document.body.innerText.includes(${JSON.stringify(probe)})`,
        '页面没有显示顾客发来的消息',
      )
      await lag(200)
      fs.writeFileSync(
        path.join(output, 'sim-customer-page.png'),
        (await view.capturePage()).toPNG(),
      )
    } finally {
      view.destroy()
    }
  })
}
