// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { buildHarvesterRaw, harvesterRawLabels } from '../electron/knowledge/harvesterRaw'
import { buildExpertiseVault } from '../electron/knowledge/vault'
import { buildExpertiseOriginAssembly } from '../electron/knowledge/originAssembly'
import type { ExpertiseModelPort } from '../electron/expertiseEngine'
import type { ExpertiseAssemblyOutcome } from '../src/shared/contracts/expertiseAssembly'

it('逐张使用托管训练，额度中断后继续未提交的图片且跳过已提交图片', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'balong-detail-training-'))
  const vault = buildExpertiseVault({ directory, workspaceId: 'fixture' })
  const storeId = 'shop'
  let mode: 'local' | 'managed' = 'local'
  const limit = 2
  const calls: string[] = []
  const model: ExpertiseModelPort = {
    modelMode: () => mode,
    vision: () => ({ supported: true, maxImages: 1, reason: '' }),
    prepareLearning: async () => ({ maxTokens: 2048, maxCallsPerProduct: limit }),
    async complete(input) {
      expect(mode).toBe('managed')
      expect(input.learning?.withImages).toBe(true)
      const parts = input.messages.at(-1)?.content
      if (!Array.isArray(parts)) throw Error('没有图片消息')
      const text = parts.find((part) => part.type === 'text')
      if (text?.type !== 'text') throw Error('没有图片路径')
      const { image_path } = JSON.parse(text.text) as { image_path: string }
      expect(parts.filter((part) => part.type === 'image_url')).toHaveLength(1)
      input.learning?.beforeSubmit({
        maxTokens: 2048,
        maxCallsPerProduct: limit,
        maxConcurrency: 1,
      })
      calls.push(image_path)
      if (image_path.includes('detail')) return '格式错误'
      return JSON.stringify({ image_path, description: '隔离模型看见的资料' })
    },
  }
  const pipeline = buildExpertiseOriginAssembly({
    repository: vault,
    model,
    getStore: () => ({ id: storeId, platform: 'pdd-web' }),
    assertActive() {},
    changed() {},
    chooseFiles: async () => [],
    chats: () => [],
  })
  try {
    const image = vault.addAsset(readFileSync('src/UI/images/workbenchPlatformPdd.png'), {
      name: 'fixture.png',
      mimeType: 'image/png',
    })
    const urls = ['one', 'two', 'three'].map((path) => 'https://img.pddpic.com/' + path + '.png')
    const { binding } = buildHarvesterRaw(vault).write(
      storeId,
      {
        title: '隔离商品',
        productId: '1',
        merchantCode: '',
        description: '',
        attributes: [],
        images: urls,
        skus: [],
        imageGroups: {
          carousel: [
            { url: urls[0]!, position: 1 },
            { url: urls[2]!, position: 2 },
          ],
          detail: [{ url: urls[1]!, position: 1 }],
          sku: [],
        },
        sourceUrl: 'https://mms.pinduoduo.com/goods/goods_detail?goods_id=1',
        capturedAt: Date.now(),
        detailStatus: 'complete',
        detailNote: '',
      },
      urls.map((url) => ({ url, assetId: image.id, mimeType: 'image/png' })),
    )
    const items = vault
      .listSources({ storeId })
      .filter((row) => row.label.startsWith(harvesterRawLabels.imageDescriptionPrefix))
      .sort(
        (a, b) =>
          Number(a.label.includes('carousel:2')) - Number(b.label.includes('carousel:2')) ||
          b.label.localeCompare(a.label),
      )
      .map(({ id, revision }) => ({
        sourceId: id,
        expectedSourceRevision: revision,
        expectedAssetId: image.id,
      }))
    expect(items).toHaveLength(3)
    const input = { action: 'train-detail-images' as const, storeId, bindingId: binding.id, items }
    await expect(pipeline.request(input)).rejects.toThrow('托管模式')
    expect(calls).toEqual([])

    mode = 'managed'
    const limited = (await pipeline.request(
      input,
    )) as ExpertiseAssemblyOutcome['train-detail-images']
    expect(calls).toHaveLength(2)
    expect(limited.items.filter((item) => item.description)).toHaveLength(1)
    expect(limited.stopped).toContain('托管学习额度')

    const done = (await pipeline.request(input)) as ExpertiseAssemblyOutcome['train-detail-images']
    expect(calls).toHaveLength(3)
    expect(new Set(calls).size).toBe(3)
    expect(done.items.filter((item) => item.description)).toHaveLength(1)
    expect(done.items.filter((item) => item.alreadyTrained)).toHaveLength(1)
    expect(done.items.find((item) => item.error)?.error).toContain('曾提交但未保存')
    expect(
      vault
        .listEntries({ storeId })
        .items.filter((entry) => entry.status === 'draft' && !entry.approved),
    ).toHaveLength(2)
  } finally {
    pipeline.dispose()
    vault.dispose()
    rmSync(directory, { recursive: true, force: true })
  }
}, 12000)
