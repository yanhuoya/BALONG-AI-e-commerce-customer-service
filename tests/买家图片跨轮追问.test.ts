// @vitest-environment node
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { expect, it, vi } from 'vitest'
import { buildDialogChain } from '../electron/dialogFrame'
import { buildCustomerPictureRelay } from '../electron/customerPictureRelay'
import { selectCustomerPictureFollowUp } from '../electron/customerPictureFollowUp'
import { SimHub } from '../electron/simHub'
import { SimOnsiteConnector } from '../electron/simConnector'
import type { SendProposal } from '../electron/assessConsole'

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
    beforeSend: (proposal: SendProposal) => Promise<boolean>
    resolveThread: ReturnType<typeof buildDialogChain>
    dispose(): void
  }
}

const imageUrl = 'https://img.pddpic.com/buyer-original.png?signature=fixture'

it('本机模拟店铺第二轮追问重新提交原图，换话题和另一位买家不带图', async () => {
  const artifacts = path.resolve('.local/artifacts')
  fs.mkdirSync(artifacts, { recursive: true })
  const dir = fs.mkdtempSync(path.join(artifacts, 'buyer-image-followup-'))
  let now = Date.now()
  const hub = new SimHub({ file: path.join(dir, 'sim.json'), now: () => now })
  const store = {
    id: 'local-image-store',
    storeName: '跨轮识图模拟店',
    platform: 'sim-local',
    aiEnabled: true,
  }
  const adapter = new SimOnsiteConnector(store, hub)
  await adapter.ensure()
  const [buyer, other] = hub.personas(store.id)
  // The simulator UI only sends text. Inject the platform image metadata for this
  // fixture while keeping the real simulator queue, thread and reply delivery.
  const image = hub.buyerMessage(store.id, buyer.uid, '[图片]')
  const pop = adapter.popPending.bind(adapter)
  adapter.popPending = async () => {
    const row = await pop()
    return (
      row && {
        ...row,
        messages: row.messages.map((message) =>
          message.msgId === image.msgId ? { ...message, type: 'image', imageUrl } : message,
        ),
      }
    )
  }
  const skimHistory = adapter.conversationHistory.bind(adapter)
  adapter.conversationHistory = async (uid, options) => {
    const result = await skimHistory(uid, options)
    return result.ok
      ? {
          ok: true,
          messages: hub
            .thread(store.id, uid, options?.limit)
            .map((message) =>
              message.msgId === image.msgId ? { ...message, type: 'image' } : message,
            ),
        }
      : result
  }
  const config = {
    ai: { baseUrl: 'http://127.0.0.1:12345/v1', model: 'fixture', timeoutMs: 1000 },
    reply: {
      enabled: true,
      maxInflight: 1,
      staleMs: 180000,
      recoverWindowMs: 600000,
      fallbackAfterMs: 0,
      perUidMinIntervalMs: 0,
      perStorePerMinuteMax: 20,
    },
    safety: { handoffKeywords: [], manualReplyKeywords: [] },
  }
  const wire: { text: string; urls: string[] }[] = []
  const png =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII='
  const fetchPlatform = vi.fn(
    async () =>
      new Response(Buffer.from(png.slice('data:image/png;base64,'.length), 'base64'), {
        headers: { 'content-type': 'image/png' },
      }),
  )
  const session = { fetch: fetchPlatform }
  const relay = buildCustomerPictureRelay(() => ({
    platform: 'pdd-web',
    session,
    isCurrent: () => true,
  }))
  const model = new AiClient({
    getConfig: () => config,
    secretReader: () => '',
    visionProvider: () => ({ enabled: true, supported: true }),
    readBuyerImages: relay,
    selectBuyerImageFollowUp: selectCustomerPictureFollowUp,
    fetchImpl: async (_url: string, seed2: RequestInit) => {
      const body = JSON.parse(String(seed2.body))
      const inputs: { type: string; text?: string; image_url?: { url: string } }[] =
        typeof body.messages[1].content === 'string'
          ? [{ type: 'text', text: body.messages[1].content }]
          : body.messages[1].content
      const urls = inputs.flatMap((input) => (input.image_url ? [input.image_url.url] : []))
      const text = inputs.map((input) => input.text ?? '').join(' ')
      wire.push({ text, urls })
      const reply = urls.some((url) => url.startsWith('data:image/png;base64,'))
        ? wire.length === 1
          ? '已收到原图。'
          : '原图右侧是黑色卡扣。'
        : '请问还需要了解什么？'
      return new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify({ reply }) } }] }),
      )
    },
  })
  model.resolveThread = buildDialogChain(() => [])
  const approve = vi.fn(async () => true)
  model.beforeSend = approve
  const worker = new ShopHand({
    store,
    adapter,
    aiClient: model,
    getConfig: () => config,
    now: () => now,
    sleep: async () => {},
    random: () => 0,
  })
  worker.running = true
  const round = async () => {
    await worker.tick()
    await worker.settle()
    now += 1000
  }
  try {
    await round()
    expect(wire[0]?.urls).toEqual([expect.stringMatching(/^data:image\/png;base64,/)])
    expect(hub.thread(store.id, buyer.uid).at(-1)).toMatchObject({
      from: 'seller',
      content: '已收到原图。',
    })
    hub.buyerMessage(store.id, buyer.uid, '刚才那张图')
    now += 50
    hub.buyerMessage(store.id, buyer.uid, '右边是什么？')
    await round()
    expect(wire[1]).toEqual({
      text: expect.stringContaining('右边是什么？'),
      urls: wire[0]?.urls,
    })
    expect(hub.thread(store.id, buyer.uid).at(-1)).toMatchObject({
      from: 'seller',
      content: '原图右侧是黑色卡扣。',
    })
    hub.buyerMessage(store.id, buyer.uid, '什么时候发货？')
    await round()
    hub.buyerMessage(store.id, other.uid, '刚才那张图是什么？')
    await round()
    expect(wire.slice(2).map((request) => request.urls)).toEqual([[], []])
    expect(approve).toHaveBeenCalledTimes(4)
    expect(fetchPlatform).toHaveBeenCalledTimes(1)
  } finally {
    worker.stop()
    model.dispose()
  }
})
