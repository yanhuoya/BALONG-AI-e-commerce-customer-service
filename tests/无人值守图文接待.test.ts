// @vitest-environment node
import { createRequire } from 'node:module'
import { createCanvas } from '@napi-rs/canvas'
import { expect, it, vi } from 'vitest'
import {
  customerPictureFollowUpCeilingAgeMs,
  selectCustomerPictureFollowUp,
} from '../electron/customerPictureFollowUp'
import { buildCustomerPictureRelay } from '../electron/customerPictureRelay'
import { buildDialogChain, isPddPlatformNotice } from '../electron/dialogFrame'
import { configureDomWordingTextConnector } from '../electron/domWordingTextConnector'
import { buildBuyerIdentGapResolver } from '../electron/answerCadence'
import { XianyuConnector } from '../electron/xianyu/connector'
import { AssessConsole, type SendProposal } from '../electron/assessConsole'
import { SendModeAuthorizations } from '../electron/sendModeAuthorizations'
import { fallbackDefaultAnswerCadence, emptyStill } from '../src/shared/contracts/backend'

const load = createRequire(import.meta.url)
const { StoreWorker: ShopHand } = load(
  '../vendor/balong-runtime/desk-v1/src/main/reply-engine.js',
) as {
  StoreWorker: new (options: Record<string, unknown>) => {
    running: boolean
    tick(): Promise<void>
    settle(): Promise<void>
    stop(): void
  }
}
const { AiClient } = load('../vendor/balong-runtime/desk-v1/src/main/ai-client.js') as {
  AiClient: new (options: Record<string, unknown>) => {
    resolveThread?: ReturnType<typeof buildDialogChain>
    reply(input: {
      systemPrompt: string
      thread: Parameters<typeof selectCustomerPictureFollowUp>[0]
      reviewContext: { purpose: 'reply'; storeId: string; uid: string }
    }): Promise<{ reply: string }>
    beforeSend?: (proposal: SendProposal) => Promise<boolean>
    onDeliveryFailure?: () => void
    dispose(): void
  }
}

it('拼多多等待最新买家消息，并接受缺少原生 ID 的对应网页气泡', async () => {
  const balongWaiting = { msgId: '9002', content: '有现货吗？' }
  const balongCustomer = {
    from: 'buyer',
    msgId: '9001',
    content: balongWaiting.content,
    media: [],
  }
  const balongSkim = vi.fn(
    async (): Promise<{
      known: boolean
      uid: string
      page: string
      messages: { from: string; msgId?: string; content: string; media: string[] }[]
    }> => ({
      known: true,
      uid: 'buyer',
      page: 'fixture',
      messages: [{ from: balongCustomer.from, content: balongCustomer.content, media: [] }],
    }),
  )
  balongSkim.mockResolvedValueOnce({
    known: true,
    uid: 'buyer',
    page: 'fixture',
    messages: [{ ...balongCustomer }],
  })
  const balongConnector = {
    focusConversation: async () => ({ ok: true }),
    _callHook: balongSkim,
    _sendFailOrThrow: vi.fn(),
    _wc: vi.fn(),
    sendText: vi.fn(),
    reviewHistory: vi.fn(),
  }
  configureDomWordingTextConnector('pdd-web', balongConnector)
  await expect(balongConnector.reviewHistory('buyer', true, balongWaiting)).resolves.toMatchObject({
    messages: [{ content: balongWaiting.content }],
  })
  expect(balongSkim).toHaveBeenCalledTimes(2)
})

it('闲鱼登录后等接待区就绪，再用首个未读会话生成候选并验证回显', async () => {
  const balongBuyerIdent = 'fixture-buyer'
  const balongAnswer = '这款有现货。'
  const balongNotice2 = [{ side: 'left', ts: '刚刚', body: '还可以下单吗？' }]
  const balongUnlocked = vi.fn()
  let balongStage = 'logged-out'
  let balongSketch = ''
  let balongSelected = false
  let balongBreathing = true
  const balongCommit = vi.fn(() => {
    balongNotice2.push({ side: 'right', ts: '刚刚#1', body: balongSketch })
    balongSketch = ''
  })
  const balongConnector = new XianyuConnector({
    store: { id: 'balong-xianyu-fixture', platform: 'xianyu' },
    onAuthenticated: balongUnlocked,
    authPollMs: 5,
    sleep: async () => {},
    bridge: {
      isAlive: () => balongBreathing,
      async invoke(balongOp, balongArgs) {
        switch (balongOp) {
          case 'readiness':
            return {
              loggedOutVisible: balongStage === 'logged-out',
              conversationCount: balongStage === 'ready' ? 1 : 0,
            }
          case 'pendingChats':
            return { pending: balongSelected ? [] : [balongBuyerIdent], itemCount: 1 }
          case 'activateChat':
            balongSelected = true
            return { switched: true }
          case 'activeBuyer':
            return { count: 1, nick: balongBuyerIdent }
          case 'readChat':
            return {
              activeCount: balongSelected ? 1 : 0,
              buyerNick: balongSelected ? balongBuyerIdent : '',
              messages: balongNotice2,
            }
          case 'inputValue':
            return { value: balongSketch }
          case 'write':
            balongSketch = String(balongArgs?.text)
            return { readback: balongSketch }
          case 'commit':
            balongCommit()
            return {}
          default:
            throw Error(balongOp)
        }
      },
    },
  })
  const balongModel = vi.fn(async () => ({ reply: balongAnswer }))
  const balongApprove = vi.fn(async () => {
    expect(balongCommit).not.toHaveBeenCalled()
    return true
  })
  const balongHand = new ShopHand({
    store: { id: 'balong-xianyu-fixture', storeName: '隔离店', aiEnabled: true },
    adapter: balongConnector,
    aiClient: { reply: balongModel, beforeSend: balongApprove, suppressFallback: true },
    getConfig: () => ({ reply: { enabled: true }, ai: {}, safety: {} }),
    sleep: async () => {},
  })
  try {
    await expect(balongConnector.ensure()).resolves.toMatchObject({ ok: false })
    balongStage = 'loading-pane'
    await vi.waitFor(() => expect(balongConnector.authenticated()).toBe(true))
    expect(balongUnlocked).not.toHaveBeenCalled()
    balongStage = 'ready'
    await vi.waitFor(() => expect(balongUnlocked).toHaveBeenCalledTimes(1))
    await expect(balongConnector.ensure()).resolves.toMatchObject({ ok: true })
    balongHand.running = true
    await balongHand.tick()
    await balongHand.settle()
    await balongHand.tick()
    await balongHand.settle()
    expect(balongModel).toHaveBeenCalledTimes(1)
    expect(balongApprove).toHaveBeenCalledTimes(1)
    expect(balongCommit).toHaveBeenCalledTimes(1)
    expect(balongNotice2.at(-1)?.body).toBe(balongAnswer)
  } finally {
    balongHand.stop()
    balongBreathing = false
  }
})

it('拼多多仅过滤完整的评价提醒，保留有发送证据的回复和买家原话', () => {
  const content =
    '根据相关法规，禁止商家诱导消费者进行好评。拼多多支持消费者根据交易的实际情况进行评价。'
  expect(isPddPlatformNotice({ from: 'seller', content })).toBe(true)
  expect(isPddPlatformNotice({ from: 'seller', content, replySource: 'human' })).toBe(false)
  expect(isPddPlatformNotice({ from: 'seller', content, replySource: 'ai' })).toBe(false)
  expect(isPddPlatformNotice({ from: 'buyer', content })).toBe(false)
  expect(isPddPlatformNotice({ from: 'seller', content: '平台说禁止诱导好评，我知道了。' })).toBe(
    false,
  )
  const resolve = buildDialogChain(
    () => [],
    (storeId) => storeId === 'pdd',
  )
  const rowNotice = [
    { from: 'seller', content, msgId: 'notice', ts: 1000 },
    { from: 'seller', content: '1', msgId: 'ordinary', ts: 2000 },
    { from: 'buyer', content, msgId: 'quote', ts: 3000 },
  ]
  expect(
    resolve({ storeId: 'pdd', uid: 'u', rowMessages: rowNotice, history: [] }).map(
      (row) => row.msgId,
    ),
  ).toEqual(['ordinary', 'quote'])
  expect(resolve({ storeId: 'other', uid: 'u', rowMessages: rowNotice, history: [] })).toHaveLength(
    3,
  )
})

it.each([true, false])('隔离图文接待自动确认一次并处理发送回执（收到回执 %s）', async (receipt) => {
  const storeId = 'simulated-shop'
  const uid = 'fixture-buyer'
  const imageUrl = 'https://chat-img.pddugc.com/photo.jpeg?sign=fixture'
  const startedAt = Date.now()
  let now = startedAt
  const question = '请确认图片里的商品能否发货？'
  const answer = '这是测试回复，可以发货。'
  const clockSecondPictureLink = 'https://img.pddpic.com/photo-detail.png'
  const firstPicture = {
    from: 'buyer' as const,
    type: 'text' as const,
    content: imageUrl,
    ts: startedAt,
    msgId: 'image-1',
  }
  const followUp = {
    from: 'buyer' as const,
    type: 'text' as const,
    content: question,
    ts: startedAt + 3000,
    msgId: 'text-1',
  }
  const clockSecondPicture = {
    from: 'buyer' as const,
    type: 'image' as const,
    content: clockSecondPictureLink,
    ts: startedAt + 5000,
    msgId: 'image-2',
  }
  const thread = [firstPicture]
  const store = {
    id: storeId,
    storeName: '无人值守模拟店',
    platform: 'sim-local',
    group: '',
    aiEnabled: true,
    runtime: { open: true, online: true },
  }
  const snapshot = emptyStill()
  snapshot.stores.push(store)
  snapshot.conversations.push({
    storeId,
    uid,
    name: '合成买家',
    status: 'pending',
    messages: thread,
  })
  const mode = () => ({ mode: 'review' as const, revision: 1 })
  const review = new AssessConsole(
    () => snapshot,
    () => {},
    undefined,
    { readMode: mode },
  )
  const authorizations = new SendModeAuthorizations(mode)
  const config = {
    ai: {
      baseUrl: 'http://127.0.0.1:12345/v1',
      model: 'fixture-model',
      systemPrompt: 'TEST',
      timeoutMs: 1000,
    },
    reply: {
      enabled: true,
      maxInflight: 1,
      staleMs: 180000,
      recoverWindowMs: 600000,
      fallbackAfterMs: 0,
      maxReplyChars: 200,
      perUidMinIntervalMs: 60000,
      perStorePerMinuteMax: 20,
    },
    safety: { handoffKeywords: [], manualReplyKeywords: [] },
  }
  const pngBytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=',
    'base64',
  )
  const platformFetch = vi.fn(
    async () =>
      new Response(pngBytes, {
        headers: { 'content-type': 'image/png' },
      }),
  )
  const relay = buildCustomerPictureRelay(() => ({
    platform: 'pdd-web',
    session: { fetch: platformFetch },
    isCurrent: () => true,
  }))
  const modelAsk = vi.fn(async (url: string, seed2: RequestInit) => {
    expect(url).toBe('http://127.0.0.1:12345/v1/chat/completions')
    const request = JSON.parse(String(seed2.body))
    expect(request.messages).toContainEqual({
      role: 'user',
      content: expect.arrayContaining([
        { type: 'text', text: expect.stringContaining(question) },
        {
          type: 'image_url',
          image_url: { url: expect.stringMatching(/^data:image\/png;base64,/) },
        },
      ]),
    })
    expect(
      request.messages[1].content.filter((part: { type: string }) => part.type === 'image_url'),
    ).toHaveLength(2)
    expect(JSON.stringify(request)).not.toContain('pddpic.com')
    expect(JSON.stringify(request)).not.toContain('pddugc.com')
    return new Response(
      JSON.stringify({ choices: [{ message: { content: JSON.stringify({ reply: answer }) } }] }),
    )
  })
  const quiet = () => {}
  const logger = { info: quiet, debug: quiet, warn: quiet, error: quiet }
  const model = new AiClient({
    getConfig: () => config,
    logger,
    fetchImpl: modelAsk,
    secretReader: () => '',
    readBuyerImages: relay,
    visionProvider: async () => ({ enabled: true, supported: true }),
  })
  model.onDeliveryFailure = vi.fn()
  model.resolveThread = buildDialogChain(
    () => snapshot.conversations,
    () => true,
  )
  model.beforeSend = (proposal) =>
    authorizations.authorize(proposal, () => review.propose(proposal))
  const ok = async () => ({ ok: true })
  const rows: {
    uid: string
    messages: (typeof snapshot.conversations)[number]['messages']
    username: string
  }[] = []
  const lineup = (messages: (typeof rows)[number]['messages']) =>
    rows.push({ uid, messages, username: '合成买家' })
  const sendText = vi.fn(
    async (target: string, text: string, options: { isCurrent: () => boolean }) => {
      expect(authorizations.consume(storeId, target, text)?.()).toBe(true)
      expect(options.isCurrent()).toBe(true)
      return receipt
        ? { ok: true, msgId: 'seller-receipt-1' }
        : { ok: false, reason: 'send_unconfirmed' }
    },
  )
  const events = vi.fn((event: unknown) => review.event(event))
  const worker = new ShopHand({
    store,
    aiClient: model,
    getConfig: () => config,
    resolveUidIntervalMs: buildBuyerIdentGapResolver(() => fallbackDefaultAnswerCadence),
    logger,
    onEvent: events,
    now: () => now,
    sleep: async () => {},
    random: () => 0,
    adapter: {
      id: 'sim-local',
      accessMode: 'webview',
      supports: ok,
      ensure: ok,
      preparePending: ok,
      popPending: async () => rows.shift() ?? null,
      pendingSnapshot: async () => ({
        ok: true,
        count: rows.length,
        uids: rows.map((row) => row.uid),
      }),
      conversationHistory: async () => ({ ok: true, messages: thread }),
      popMerchantSent: async () => [],
      discard: ok,
      release: ok,
      focusConversation: ok,
      sendText,
      sendImage: ok,
      sendVideo: ok,
      syncAiEnabled: ok,
    },
  })
  worker.running = true
  try {
    const pollWithoutModel = async (
      elapsed: number,
      messages: (typeof rows)[number]['messages'],
    ) => {
      now = startedAt + elapsed
      lineup(messages)
      await worker.tick()
      await worker.settle()
      expect(modelAsk).not.toHaveBeenCalled()
      expect(platformFetch).not.toHaveBeenCalled()
    }
    await pollWithoutModel(0, [firstPicture])
    await pollWithoutModel(2000, [firstPicture])
    snapshot.conversations[0].messages = [firstPicture, followUp]
    await pollWithoutModel(3000, [followUp])
    snapshot.conversations[0].messages.push(clockSecondPicture)
    await pollWithoutModel(5000, [followUp])
    await pollWithoutModel(9999, [followUp])
    now = startedAt + 10000
    lineup([followUp])
    await worker.tick()
    const candidate = await vi.waitFor(() => {
      const row = review.snapshot().replies[0]
      expect(row).toMatchObject({ storeId, uid, text: answer, status: 'pending' })
      return row
    })
    expect(sendText).not.toHaveBeenCalled()
    await review.decide({ id: candidate.id, approve: true })
    await worker.settle()
    expect(modelAsk).toHaveBeenCalledTimes(1)
    expect(platformFetch.mock.calls).toHaveLength(2)
    expect(platformFetch).toHaveBeenNthCalledWith(
      1,
      imageUrl,
      expect.objectContaining({ redirect: 'error', cache: 'default' }),
    )
    expect(platformFetch).toHaveBeenNthCalledWith(2, clockSecondPictureLink, expect.any(Object))
    expect(sendText).toHaveBeenCalledTimes(1)
    expect(sendText).toHaveBeenCalledWith(uid, answer, expect.any(Object))
    expect(events).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'reply:review-result', storeId, uid, ok: receipt }),
    )
    if (receipt) {
      expect(events).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'reply:sent', storeId, uid, msgId: 'seller-receipt-1' }),
      )
    } else {
      expect(events).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'reply:sent' }))
      expect(model.onDeliveryFailure).toHaveBeenCalledTimes(1)
    }
  } finally {
    worker.stop()
    review.dispose()
    authorizations.dispose()
    model.dispose()
  }
})

it('历史中迟到的图片从首次发现起等待，客服回复后结束本轮', () => {
  const gate = buildBuyerIdentGapResolver(() => fallbackDefaultAnswerCadence).receivedGate
  const scope = { owner: {}, storeId: 'shop', uid: 'buyer' }
  const text = { from: 'buyer', type: 'text', msgId: 'text', content: '能装吗？' }
  const photo = {
    from: 'buyer',
    type: 'image',
    msgId: 'photo',
    content: 'https://example.test/photo.png',
  }
  gate({ ...scope, now: 0, latest: text, messages: [text] })

  expect(gate.imageBatch({ ...scope, now: 7000 }, [photo, text])?.retryAfterMs).toBe(5000)
  expect(gate.imageBatch({ ...scope, now: 11999 }, [photo, text])?.retryAfterMs).toBe(1)
  expect(gate.imageBatch({ ...scope, now: 12000 }, [photo, text])?.retryAfterMs).toBe(0)
  expect(gate.imageBatch({ ...scope, now: 12001 }, [photo, { from: 'seller' }, text])).toBeNull()
})

it('图片读取拒绝跨平台地址与失效会话，且不会访问网络', async () => {
  const fetch = vi.fn()
  let current = true
  const read = buildCustomerPictureRelay(() => ({
    platform: 'pdd-web',
    session: { fetch },
    isCurrent: () => current,
  }))
  await expect(
    read({ storeId: 'shop', images: [{ url: 'https://img.alicdn.com/a.png' }] }),
  ).rejects.toThrow('来源')
  current = false
  await expect(
    read({ storeId: 'shop', images: [{ url: 'https://img.pddpic.com/a.png' }] }),
  ).rejects.toThrow('会话')
  expect(fetch).not.toHaveBeenCalled()
})

it('本机在解码前拒绝尺寸超限的附件', async () => {
  const bytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=',
    'base64',
  )
  bytes.writeUInt32BE(32768, 16)
  bytes.writeUInt32BE(32768, 20)
  const read = buildCustomerPictureRelay(() => ({
    platform: 'pdd-web',
    session: {
      fetch: async () => new Response(bytes, { headers: { 'content-type': 'image/png' } }),
    },
    isCurrent: () => true,
  }))
  await expect(
    read({ storeId: 'shop', images: [{ url: 'https://img.pddpic.com/a.png' }] }),
  ).rejects.toThrow('图片尺寸超出接待范围')
})

it.each(['image/jpeg', 'image/webp', 'image/gif'] as const)(
  '本机将 %s 位图转成托管可接收的 PNG',
  async (mime) => {
    const canvas = createCanvas(32, 24)
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#318063'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const bytes =
      mime === 'image/gif'
        ? Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
        : canvas.toBuffer(mime)
    const read = buildCustomerPictureRelay(() => ({
      platform: 'pdd-web',
      session: { fetch: async () => new Response(bytes, { headers: { 'content-type': mime } }) },
      isCurrent: () => true,
    }))
    const [png] = await read({
      storeId: 'shop',
      images: [{ url: 'https://img.pddpic.com/attachment' }],
    })
    expect(png).toMatch(/^data:image\/png;base64,/)
    const payload = Buffer.from(png!.slice('data:image/png;base64,'.length), 'base64')
    expect([payload.readUInt32BE(16), payload.readUInt32BE(20)]).toEqual(
      mime === 'image/gif' ? [1, 1] : [32, 24],
    )
  },
)

const recentPhoto = {
  from: 'buyer',
  type: 'image',
  content: 'https://img.pddpic.com/older-photo?signature=local',
  ts: 1000,
  msgId: 'previous-image',
}
const vendorAnswer = { from: 'seller', type: 'text', content: '这个商品有两种尺寸。', ts: 2000 }
const followUp = { from: 'buyer', type: 'text', content: '刚才那张图里右边的能装吗？', ts: 3000 }
const onePixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=',
  'base64',
)

it('客服回复后，明确追问可按本机消息 ID 重发 PNG，无须再下载原链接', async () => {
  const platformFetch = vi.fn(
    async () =>
      new Response(onePixel, {
        headers: { 'content-type': 'image/png' },
      }),
  )
  const pictureSession = { fetch: platformFetch }
  const relay = buildCustomerPictureRelay(() => ({
    platform: 'pdd-web',
    session: pictureSession,
    isCurrent: () => true,
  }))
  const wire = vi.fn(
    async (_url: string, _input: RequestInit) =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ reply: '夹具回复' }) } }],
        }),
      ),
  )
  const ai = new AiClient({
    getConfig: () => ({ ai: { baseUrl: 'http://localhost:12345/v1', model: 'fixture-model' } }),
    fetchImpl: wire,
    visionProvider: () => ({ enabled: true, supported: true }),
    readBuyerImages: relay,
    selectBuyerImageFollowUp: selectCustomerPictureFollowUp,
  })
  const reviewContext = { purpose: 'reply' as const, storeId: 'same-shop', uid: 'same-buyer' }
  try {
    await ai.reply({ systemPrompt: '店铺客服', thread: [recentPhoto], reviewContext })
    await ai.reply({
      systemPrompt: '店铺客服',
      thread: [{ ...recentPhoto, content: '[图片]' }, vendorAnswer, followUp],
      reviewContext,
    })
    const first = JSON.parse(String(wire.mock.calls[0]?.[1].body))
    const second = JSON.parse(String(wire.mock.calls[1]?.[1].body))
    expect(second.messages[0].content).toContain('前文发来的第 1 张图片')
    expect(second.messages[1].content[0].text).toContain(followUp.content)
    expect(second.messages[1].content[1]).toEqual(first.messages[1].content[1])
    expect(JSON.stringify(second)).not.toContain('signature=local')
    expect(platformFetch).toHaveBeenCalledTimes(1)
  } finally {
    ai.dispose()
  }
})

it('只将旧图用于相关追问，多图不明确时请买家说明是哪张', () => {
  const second = { ...recentPhoto, msgId: 'second-image', ts: 1500 }
  expect(
    selectCustomerPictureFollowUp([
      recentPhoto,
      vendorAnswer,
      { ...followUp, content: '什么时候发货？' },
    ]),
  ).toBeUndefined()
  expect(selectCustomerPictureFollowUp([recentPhoto, second, vendorAnswer, followUp])).toEqual({
    status: 'ambiguous',
  })
  expect(
    selectCustomerPictureFollowUp([
      recentPhoto,
      second,
      vendorAnswer,
      { ...followUp, content: '第二张图里的能装吗？' },
    ]),
  ).toMatchObject({ status: 'selected', index: 2, attachment: { msgId: 'second-image' } })
  expect(
    selectCustomerPictureFollowUp([
      recentPhoto,
      vendorAnswer,
      { ...followUp, ts: 1001 + customerPictureFollowUpCeilingAgeMs },
    ]),
  ).toEqual({ status: 'missing' })
})

it('图片内容不能跨店、跨买家或跨店铺会话复用，短期缓存过期后也会退回本机读取', async () => {
  const platformFetch = vi.fn(
    async () => new Response(onePixel, { headers: { 'content-type': 'image/png' } }),
  )
  const pictureSession = { fetch: platformFetch }
  let owner = {}
  let now = 1000
  const relay = buildCustomerPictureRelay(
    () => ({
      platform: 'pdd-web',
      session: pictureSession,
      cacheOwner: owner,
      isCurrent: () => true,
    }),
    () => now,
  )
  const request = { storeId: 'shop', buyerId: 'buyer', images: [{ msgId: 'a' }] }
  const initial = { ...request, images: [{ msgId: 'a', url: 'https://img.pddpic.com/a' }] }
  await relay(initial)
  await expect(relay({ ...request, buyerId: 'other' })).rejects.toThrow('本机没有这张图片')
  await expect(relay({ ...request, storeId: 'other' })).rejects.toThrow('本机没有这张图片')
  owner = {}
  await expect(relay(request)).rejects.toThrow('本机没有这张图片')
  await relay(initial)
  now += customerPictureFollowUpCeilingAgeMs
  await expect(relay(request)).rejects.toThrow('本机没有这张图片')
  await relay(initial)
  expect(platformFetch).toHaveBeenCalledTimes(3)
})

it.each(['missing', 'ambiguous'] as const)(
  '历史图片%s时回复请求只带文字和对应提示',
  async (mode) => {
    const pictureSkimmer = vi.fn(async () => {
      throw Error('local attachment expired')
    })
    const wire = vi.fn(
      async (_url: string, _input: RequestInit) =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ reply: '夹具回复' }) } }],
          }),
        ),
    )
    const ai = new AiClient({
      getConfig: () => ({ ai: { baseUrl: 'http://localhost:12345/v1', model: 'fixture-model' } }),
      fetchImpl: wire,
      visionProvider: () => ({ enabled: true, supported: true }),
      readBuyerImages: pictureSkimmer,
      selectBuyerImageFollowUp: selectCustomerPictureFollowUp,
    })
    try {
      const thread = [{ ...recentPhoto, content: '[图片]' }]
      if (mode === 'ambiguous')
        thread.push({ ...recentPhoto, content: '[图片]', ts: 1500, msgId: 'second' })
      await ai.reply({
        systemPrompt: '店铺客服',
        thread: [...thread, vendorAnswer, followUp],
        reviewContext: { purpose: 'reply', storeId: 'shop', uid: 'buyer' },
      })
      const request = JSON.parse(String(wire.mock.calls[0]?.[1].body))
      expect(request.messages[0].content).toContain(
        mode === 'missing' ? '没有可读取的原图' : '请买家说明是哪一张',
      )
      expect(typeof request.messages[1].content).toBe('string')
      expect(request.messages[1].content).toContain(followUp.content)
      expect(pictureSkimmer).toHaveBeenCalledTimes(mode === 'missing' ? 1 : 0)
    } finally {
      ai.dispose()
    }
  },
)

it('两批历史图片都可能匹配序号时不猜，明确说刚才的图时匹配最新一批', () => {
  const newer = { ...recentPhoto, msgId: 'newer-image', ts: 3000 }
  const reply = { ...vendorAnswer, ts: 4000 }
  const thread = [recentPhoto, vendorAnswer, newer, reply]
  expect(
    selectCustomerPictureFollowUp([
      ...thread,
      { ...followUp, ts: 5000, content: '第一张图能装吗？' },
    ]),
  ).toEqual({ status: 'ambiguous' })
  expect(selectCustomerPictureFollowUp([...thread, { ...followUp, ts: 5000 }])).toMatchObject({
    status: 'selected',
    attachment: { msgId: 'newer-image' },
  })
})

it('没有平台消息 ID 的同时间戳图片按来源区分，不能用时间戳取回图片', async () => {
  const fetch = vi.fn(
    async () => new Response(onePixel, { headers: { 'content-type': 'image/png' } }),
  )
  const session = { fetch }
  const relay = buildCustomerPictureRelay(() => ({
    platform: 'pdd-web',
    session,
    isCurrent: () => true,
  }))
  const scope = { storeId: 'shop', buyerId: 'buyer' }
  const images = [
    { ts: 1234, url: 'https://img.pddpic.com/first' },
    { ts: 1234, url: 'https://img.pddpic.com/second' },
  ]
  await relay({ ...scope, images })
  expect(fetch).toHaveBeenCalledTimes(2)
  await expect(relay({ ...scope, images: [{ ts: 1234 }] })).rejects.toThrow('本机没有这张图片')
  await relay({ ...scope, images: [images[1]!] })
  expect(fetch).toHaveBeenCalledTimes(2)
})

it.each(['那张发票什么时候开？', '这张优惠券能用吗？', '第2张券能叠加吗？'])(
  '不会将非图片追问误当旧图：%s',
  (question) => {
    expect(
      selectCustomerPictureFollowUp([
        recentPhoto,
        vendorAnswer,
        { ...followUp, content: question },
      ]),
    ).toBeUndefined()
  },
)

it('闲鱼只有原生会话与可见聊天一致时才给历史图片读取授权', async () => {
  const target = '同名买家#c:70123'
  let native = ''
  const adapter = new XianyuConnector({
    store: { id: 'xianyu-shop', platform: 'xianyu' },
    bridge: {
      invoke: async (op) => {
        if (op === 'readiness') return { chatAreaPresent: true, conversationCount: 1 }
        if (op === 'activateChat') return { switched: true }
        if (op === 'activeBuyer') return { count: 1, nick: target }
        if (op === 'readChat')
          return { buyerNick: target, activeCount: 1, verifiedImageThread: native, messages: [] }
        throw Error(op)
      },
    },
  })
  await expect(adapter.ensure()).resolves.toMatchObject({ ok: true })
  await adapter.conversationHistory(target)
  expect(adapter.canReferenceImageHistory(target)).toBe(false)
  native = target
  await adapter.conversationHistory(target)
  expect(adapter.canReferenceImageHistory(target)).toBe(true)
  expect(adapter.canReferenceImageHistory('同名买家#c:80123')).toBe(false)
  native = '同名买家#c:80123'
  await adapter.conversationHistory(target)
  expect(adapter.canReferenceImageHistory(target)).toBe(false)
})
