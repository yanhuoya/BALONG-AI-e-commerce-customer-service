// @vitest-environment node
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { buildFrameCompressor } from '../electron/frameShrink'
import { harvesterRawLabels } from '../electron/knowledge/harvesterRaw'
import {
  merchandiseReferencePicturePreviews,
  merchandiseAnswerReferencePicture,
} from '../electron/knowledge/merchandiseAnswerReferencePicture'
import { buildExpertiseMerchandiseRecordService } from '../electron/knowledge/merchandiseRecord'
import { assembleMerchandiseTrainingEntry } from '../src/shared/knowledge/merchandiseTrainingEntry'
import { buildExpertiseVault } from '../electron/knowledge/vault'
import { AssessConsole } from '../electron/assessConsole'
import { emptyStill } from '../src/shared/contracts/backend'

it('只有正式提交的本机买家回复可按店铺和商品查看', () => {
  const review = new AssessConsole(emptyStill, () => {})
  const reviewContext = { storeId: 'shop-a', uid: 'buyer', productId: '123', purpose: 'reply' }
  const messages = [
    { role: 'system', content: '只使用审核过的知识。' },
    { role: 'user', content: '买家问：适合什么型号？' },
  ]
  const model = 'fixture-model'
  const traceId = review.trace({ type: 'started', reviewContext, model }, 'local')
  review.trace({ type: 'prepared', traceId, reviewContext, model, messages }, 'local')
  expect(review.productReplyRequests('shop-a', '123')).toEqual([])

  review.trace({ type: 'submitted', traceId, reviewContext }, 'local')
  const [request] = review.productReplyRequests('shop-a', '123')
  expect(request).toMatchObject({ source: 'local', model, truncated: false })
  expect(JSON.parse(request.body)).toEqual(messages)
  expect(review.productReplyRequests('shop-b', '123')).toEqual([])
  expect(review.productReplyRequests('shop-a', '456')).toEqual([])

  const training = { ...reviewContext, purpose: 'training' }
  const trainingIdent = review.trace({ type: 'started', reviewContext: training, model }, 'local')
  review.trace(
    { type: 'prepared', traceId: trainingIdent, reviewContext: training, model, messages },
    'local',
  )
  review.trace({ type: 'submitted', traceId: trainingIdent }, 'local')
  expect(review.productReplyRequests('shop-a', '123')).toHaveLength(1)
  review.trace({ type: 'result', traceId, reviewContext, reply: '请提供型号。' }, 'local')
  review.clearLogs()
  expect(review.productReplyRequests('shop-a', '123')).toEqual([])
})

it('保留本机工具续轮和脱敏后的托管请求', () => {
  const review = new AssessConsole(emptyStill, () => {})
  const reviewContext = { storeId: 'shop-a', uid: 'buyer', productId: '123', purpose: 'reply' }
  const traceId = review.trace({ type: 'started', reviewContext, model: 'local' }, 'local')
  const wire = { messages: [{ role: 'tool', content: '本店商品资料' }] }
  review.trace({ type: 'product-round', status: 'prepared', round: 1, traceId, wire }, 'local')
  review.trace({ type: 'submitted', traceId }, 'local')
  const unsent = { messages: [{ role: 'tool', content: '未提交' }] }
  review.trace(
    { type: 'product-round', status: 'prepared', round: 2, traceId, wire: unsent },
    'local',
  )

  const hostedIdent = review.trace({ type: 'started', reviewContext, model: 'managed' })!
  review.trace({ type: 'submitted', traceId: hostedIdent })
  review.captureProductReplyRequest(
    hostedIdent,
    '/fixture',
    JSON.stringify({
      messages: wire.messages,
      apiKey: 'fixture-secret',
      image: 'data:image/png;base64,ABC',
    }),
  )
  const late = { messages: [{ role: 'tool', content: '第九轮实发资料' }] }
  review.trace(
    { type: 'product-round', status: 'prepared', round: 9, traceId, wire: late },
    'local',
  )
  review.trace({ type: 'submitted', traceId }, 'local')
  review.trace({ type: 'submitted', traceId }, 'local')
  const [last, managed, local] = review.productReplyRequests('shop-a', '123')
  expect(JSON.parse(last.body)).toEqual(late)
  expect(managed).toMatchObject({ source: 'managed', endpoint: '/fixture' })
  expect(managed.body).not.toMatch(/fixture-secret|base64/)
  expect(JSON.parse(local.body)).toEqual(wire)
  review.dispose()
})

it('本机请求预览与实际交给模型传输层的 messages 一致', async () => {
  const review = new AssessConsole(emptyStill, () => {})
  const require = createRequire(import.meta.url)
  const { AiClient } = require('../vendor/balong-runtime/desk-v1/src/main/ai-client.js') as {
    AiClient: new (options: {
      getConfig: () => { ai: { baseUrl: string; model: string } }
      secretReader: () => string
      onTrace: (event: unknown) => string | undefined
      fetchImpl: typeof fetch
    }) => { reply(input: Record<string, unknown>): Promise<unknown> }
  }
  let sent: unknown
  const client = new AiClient({
    getConfig: () => ({ ai: { baseUrl: 'http://127.0.0.1:1/v1', model: 'fixture' } }),
    secretReader: () => '',
    onTrace: (event) => review.trace(event, 'local'),
    fetchImpl: async (_url, seed2) => {
      sent = JSON.parse(String(seed2?.body)).messages
      return Response.json({ choices: [{ message: { content: '{"reply":"请提供型号。"}' } }] })
    },
  })
  await client.reply({
    systemPrompt: '按本店资料回复。',
    thread: [{ from: 'buyer', type: 'text', content: '这个适配什么型号？' }],
    goodsTitle: '隔离商品',
    reviewContext: { storeId: 'shop-a', uid: 'buyer', productId: '123', purpose: 'reply' },
  })
  const [request] = review.productReplyRequests('shop-a', '123')
  expect(JSON.parse(request.body)).toEqual(sent)
  expect(request.body).toContain('这个适配什么型号？')
  review.dispose()
})

it('问题先发、图片后发仍合并提交，并登记同店已审核参考图和读图失败', async () => {
  mkdirSync('.local/test', { recursive: true })
  const directory = mkdtempSync(join('.local', 'test', 'reply-photos-'))
  const repo = buildExpertiseVault({ directory, workspaceId: 'reply-photo-fixture' })
  const review = new AssessConsole(emptyStill, () => {})
  const png =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII='
  const reviewContext = {
    storeId: 'shop-a',
    uid: 'buyer-a',
    purpose: 'reply',
    productId: '123',
    skuId: 'sku-a',
    buyerMessage: '[图片]',
  }
  const question = '图里的卡扣能配 M4 吗？'
  const thread = [
    { from: 'seller', type: 'text', content: '您可以发照片。' },
    { from: 'buyer', type: 'text', content: question },
    {
      from: 'buyer',
      type: 'image',
      content: '[图片]',
      imageUrl: 'https://img.pddpic.com/photo?signature=hidden',
      ts: Date.now(),
    },
  ]
  const { AiClient } = createRequire(import.meta.url)(
    '../vendor/balong-runtime/desk-v1/src/main/ai-client.js',
  ) as {
    AiClient: new (options: Record<string, unknown>) => {
      reply(input: Record<string, unknown>): Promise<unknown>
      readProductReferenceImages?: (
        context: typeof reviewContext,
        limit: number,
      ) => Promise<unknown>
      resolveProductContext?: () => unknown
    }
  }
  try {
    const canonical = repo.saveCanonical({ title: 'M4 卡扣' })
    const root = repo.bindProduct({
      canonicalId: canonical.id,
      storeId: 'shop-a',
      productId: '123',
    })
    repo.bindProduct({ canonicalId: canonical.id, storeId: 'shop-b', productId: '123' })
    const skuA = repo.bindProduct({
      canonicalId: canonical.id,
      storeId: 'shop-a',
      productId: '123',
      skuId: 'sku-a',
    })
    const skuB = repo.bindProduct({
      canonicalId: canonical.id,
      storeId: 'shop-a',
      productId: '123',
      skuId: 'sku-b',
    })
    const asset = repo.addAsset(
      Buffer.from(png.split(',')[1]!, 'base64'),
      { name: 'fixture.png', mimeType: 'image/png' },
      'shop-a',
    )
    const locations = [
      { group: 'detail', position: 1, image_path: 'images/fixture.png' },
      { group: 'sku', position: 1, skuId: 'sku-a', image_path: 'images/sku_a.png' },
      { group: 'sku', position: 2, skuId: 'sku-b', image_path: 'images/sku_b.png' },
      { group: 'carousel', position: 1, image_path: 'images/carousel_01.png' },
    ].map((image) => ({ ...image, assetId: asset.id, download_status: 'saved' }))
    const sources = locations.map((image, index) =>
      repo.saveSource({
        storeId: 'shop-a',
        bindingId: [root.id, skuA.id, skuB.id, root.id][index]!,
        kind: 'platform',
        label: `${harvesterRawLabels.imageDescriptionPrefix}${image.group}:${image.position}`,
        text: JSON.stringify({ productId: '123', image }),
        assetIds: [asset.id],
      }),
    )
    const aggregateWordingText = (images: typeof locations) =>
      JSON.stringify({ productId: '123', images })
    const aggregate = repo.saveSource({
      storeId: 'shop-a',
      bindingId: root.id,
      kind: 'platform',
      label: harvesterRawLabels.images,
      text: aggregateWordingText(locations),
      assetIds: [asset.id],
    })
    const staticSource = repo.saveSource({
      storeId: 'shop-a',
      bindingId: root.id,
      kind: 'platform',
      label: harvesterRawLabels.static,
      assetIds: [],
      text: JSON.stringify({
        productId: '123',
        title: 'M4 卡扣',
        categoryPath: ['配件', '卡扣'],
        attributes: [{ name: '材质', value: '金属' }],
      }),
    })
    const profile = buildExpertiseMerchandiseRecordService({
      repository: repo,
      assertActive() {},
      assertStore() {},
    }).read('shop-a', root.id)
    expect(profile.collectedFacts).toEqual([
      { label: '商品分类', value: '配件 > 卡扣' },
      { label: '材质', value: '金属' },
    ])
    expect(profile.images).toMatchObject([{ assetId: asset.id, name: '主图第一张' }])
    const context = assembleMerchandiseTrainingEntry(
      [staticSource, ...sources].map((source) => ({
        json: source.text,
        updatedAt: source.updatedAt,
        removed: false,
      })),
    )
    expect(JSON.parse(context!)).toMatchObject({
      title: 'M4 卡扣',
      carousel: [{ image: 'images/carousel_01.png', imageName: '主图第一张', assetId: asset.id }],
      detail: [{ image: 'images/fixture.png', imageName: '详情页第一张', assetId: asset.id }],
      sku: [
        { skuId: 'sku-a', imageName: 'SKU第一张', assetId: asset.id },
        { skuId: 'sku-b', imageName: 'SKU第二张', assetId: asset.id },
      ],
    })
    expect(merchandiseReferencePicturePreviews(repo, root)).toMatchObject([
      {
        assetId: asset.id,
        label: '主图第一张',
        locations: [
          { kind: 'carousel', position: 1 },
          { kind: 'detail', position: 1 },
          { kind: 'sku', skuId: 'sku-a' },
          { kind: 'sku', skuId: 'sku-b' },
        ],
      },
    ])
    repo.saveImageTrainingDescription({
      bindingId: root.id,
      sourceId: sources[0]!.id,
      description: 'M4 卡扣参考图',
      origin: 'manual',
    })
    expect(
      await merchandiseAnswerReferencePicture(repo, { ...reviewContext, storeId: 'shop-b' }, 3),
    ).toEqual([])
    const trace = (event: unknown) => review.trace(event, 'local')
    let wire: { content: string | { type: string; image_url?: { url: string } }[] }[] = []
    let shouldSkim = true
    const client = new AiClient({
      getConfig: () => ({ ai: { baseUrl: 'http://127.0.0.1:1/v1', model: 'fixture' } }),
      secretReader: () => '',
      onTrace: trace,
      prepareContext: buildFrameCompressor(trace),
      visionProvider: () => ({ enabled: true, supported: true, maxImages: 4 }),
      readBuyerImages: async () => {
        if (!shouldSkim) throw Error('fixture')
        return [png]
      },
      fetchImpl: async (_: string, seed2: RequestInit) => {
        wire = JSON.parse(String(seed2.body)).messages
        return Response.json({
          choices: [{ message: { content: '{"reply":"已结合图片核对。"}' } }],
        })
      },
    })
    client.readProductReferenceImages = (context, limit) =>
      merchandiseAnswerReferencePicture(repo, context, limit)
    client.resolveProductContext = () => ({
      response: { reply: '既有文字预设' },
      resolvedProductIds: ['123'],
    })
    const request = { systemPrompt: '按本店资料回复。', reviewContext, thread }
    await expect(client.reply(request)).resolves.toMatchObject({ reply: '已结合图片核对。' })
    const wireWordingText = JSON.stringify(wire)
    expect(wireWordingText).toContain(question)
    expect(wire.some(({ content }) => content === JSON.stringify({ 本轮买家消息: question }))).toBe(
      true,
    )
    expect(wireWordingText).not.toContain('signature=hidden')
    const referenceExtraInfo = wire
      .filter(({ content }) => typeof content === 'string' && content.startsWith('{"商品参考图":'))
      .map(({ content }) => JSON.parse(content as string))
    expect(referenceExtraInfo).toMatchObject([
      {
        商品参考图: [
          {
            图片序号: 2,
            来源: [{ 资料: '详情页', 位置: 1 }, { SKU: 'sku-a' }, { SKU: 'sku-b' }],
          },
        ],
      },
    ])
    expect(
      wire
        .flatMap((message) => (Array.isArray(message.content) ? message.content : []))
        .filter((part) => part.type === 'image_url'),
    ).toHaveLength(2)
    const [sent] = review.productReplyRequests('shop-a', '123')
    expect(sent.photos).toMatchObject([
      { kind: 'buyer', label: '第 1 张', status: 'sent' },
      {
        kind: 'product',
        label: '详情页第一张',
        status: 'sent',
        locations: [
          { kind: 'detail' },
          { kind: 'sku', skuId: 'sku-a' },
          { kind: 'sku', skuId: 'sku-b' },
        ],
      },
    ])
    expect(sent.body).not.toMatch(/base64|signature=hidden/)
    const prepared = await merchandiseAnswerReferencePicture(repo, reviewContext, 3)
    expect(prepared).toHaveLength(1)
    expect(prepared[0]?.isCurrent?.()).toBe(true)
    const nextInventory = repo.saveSource({
      id: aggregate.id,
      expectedRevision: aggregate.revision,
      kind: 'platform',
      storeId: 'shop-a',
      bindingId: root.id,
      label: harvesterRawLabels.images,
      assetIds: [asset.id],
      text: aggregateWordingText([locations[0]!, locations[1]!]),
    })
    expect(prepared[0]?.isCurrent?.()).toBe(false)
    expect(merchandiseReferencePicturePreviews(repo, root)[0]?.locations).toHaveLength(2)
    const different = repo.addAsset(
      readFileSync('src/UI/images/workbenchPlatformPdd.png'),
      { name: 'different.png', mimeType: 'image/png' },
      'shop-a',
    )
    const differentLocation = {
      group: 'detail',
      position: 3,
      assetId: different.id,
      image_path: 'images/detail_03.png',
      download_status: 'saved',
    }
    const differentOrigin = repo.saveSource({
      kind: 'platform',
      storeId: 'shop-a',
      bindingId: root.id,
      label: harvesterRawLabels.imageDescriptionPrefix + 'detail:3',
      text: JSON.stringify({ productId: '123', image: differentLocation }),
      assetIds: [different.id],
    })
    repo.saveImageTrainingDescription({
      bindingId: root.id,
      sourceId: differentOrigin.id,
      description: '另一张详情图',
      origin: 'manual',
    })
    repo.saveSource({
      id: aggregate.id,
      expectedRevision: nextInventory.revision,
      kind: 'platform',
      storeId: 'shop-a',
      bindingId: root.id,
      label: harvesterRawLabels.images,
      assetIds: [asset.id, different.id],
      text: aggregateWordingText([locations[0]!, locations[1]!, differentLocation]),
    })
    expect(
      (await merchandiseAnswerReferencePicture(repo, reviewContext, 2)).map(
        ({ assetId }) => assetId,
      ),
    ).toEqual([asset.id, different.id])
    expect(
      await merchandiseAnswerReferencePicture(repo, { ...reviewContext, skuId: '' }, 2),
    ).toHaveLength(1)
    expect(await merchandiseAnswerReferencePicture(repo, reviewContext, 1)).toHaveLength(1)
    shouldSkim = false
    await expect(client.reply(request)).rejects.toMatchObject({ code: 'vision_image_read_failed' })
    expect(review.productReplyRequests('shop-a', '123')[0]).toMatchObject({
      notSubmitted: true,
      photos: [{ kind: 'buyer', status: 'not-sent' }],
    })
    expect(review.productReplyRequests('shop-b', '123')).toEqual([])
  } finally {
    review.dispose()
    repo.dispose()
    rmSync(directory, { recursive: true, force: true })
  }
})

it('托管只在正式完成请求记录实发附件，摘要及已剔除照片不标为已发送', () => {
  const review = new AssessConsole(emptyStill, () => {})
  const reviewContext = { storeId: 'shop-a', uid: 'buyer', productId: '123', purpose: 'reply' }
  const traceId = review.trace({ type: 'started', reviewContext })!
  const buyer = { kind: 'buyer', label: '第 1 张' }
  const product = { kind: 'product', label: 'fixture.png' }
  review.trace({ type: 'reply-photos', traceId, photos: [buyer, product] })
  const imageUrl = 'data:image/png;base64,hidden'
  review.trace({
    type: 'prepared',
    traceId,
    sentPhotos: [{ ...buyer, digest: createHash('sha256').update(imageUrl).digest('hex') }],
  })
  review.captureProductReplyRequest(traceId, '/api/client/chat/summaries', '{"messages":[]}')
  expect(review.productReplyRequests('shop-a', '123')).toEqual([])
  review.captureProductReplyRequest(
    traceId,
    '/api/client/chat/completions',
    JSON.stringify({
      messages: [
        {
          role: 'user',
          content: [{ type: 'image_url', image_url: { url: imageUrl } }],
        },
      ],
    }),
  )
  const [result] = review.productReplyRequests('shop-a', '123')
  expect(result.photos).toEqual([
    { ...buyer, status: 'sent' },
    { ...product, status: 'not-sent' },
  ])
  expect(result.body).not.toContain('base64')
  review.dispose()
})
