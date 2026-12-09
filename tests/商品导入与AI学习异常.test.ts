// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { buildExpertiseHarvester } from '../electron/knowledge/harvester'
import { buildExpertiseImporter } from '../electron/knowledge/bring'
import { buildExpertiseLearner } from '../electron/knowledge/study'
import { buildExpertiseAssemblyCoordinator } from '../electron/knowledge/assembly'
import { buildExpertiseVault } from '../electron/knowledge/vault'

const storeId = 'shop-a'
let directory: string
let repo: ReturnType<typeof buildExpertiseVault>
let importer: ReturnType<typeof buildExpertiseImporter>
let learner: ReturnType<typeof buildExpertiseLearner> | undefined

function open() {
  repo = buildExpertiseVault({ directory, workspaceId: 'import-learning-fixture' })
  importer = buildExpertiseImporter({ repository: repo, assertActive() {}, changed() {} })
}

beforeEach(() => {
  mkdirSync('.local/test', { recursive: true })
  directory = mkdtempSync(join('.local', 'test', 'import-learning-'))
  open()
})
afterEach(() => {
  learner?.dispose()
  learner = undefined
  importer.dispose()
  repo.dispose()
  rmSync(directory, { recursive: true, force: true })
})

async function expectCondition(id: string, status: string) {
  await vi.waitFor(() => expect(repo.getJob(id)?.status).toBe(status), { timeout: 4000 })
  return repo.getJob(id)!
}

it('商品导入重复行只落一次，第二行失败后重开继续，首行来源与版本保留', async () => {
  const ids = importer.registerFiles(storeId, [
    {
      name: 'products.csv',
      bytes: Buffer.from('productId,title,description\n1,衬衫,纯棉\n2,裤子,蓝色\n1,衬衫,纯棉'),
    },
  ])
  const preview = await importer.preview(storeId, ids, [])
  expect(preview.duplicates).toBe(1)
  expect(repo.listBindings()).toEqual([])
  const persistTie = repo.bindProduct.bind(repo)
  vi.spyOn(repo, 'bindProduct').mockImplementation((input) => {
    if (input.productId === '2') throw Error('模拟第二行写入失败')
    return persistTie(input)
  })

  const { jobId } = importer.apply(preview.previewId, storeId)
  const failed = await expectCondition(jobId, 'failed')
  expect(failed.progress).toEqual({ completed: 1, total: 3 })
  expect(failed.error).toContain('第二行写入失败')
  const [firstTie] = repo.listBindings()
  const [firstOrigin] = repo.listSources({ bindingId: firstTie!.id })
  expect(firstTie?.productId).toBe('1')
  expect(firstOrigin?.text).toContain('纯棉')

  importer.dispose()
  repo.dispose()
  open()
  importer.resume(storeId, jobId)
  const succeeded = await expectCondition(jobId, 'succeeded')
  expect(succeeded.checkpoint).toMatchObject({ completed: 2, skipped: 1 })
  expect(
    repo
      .listBindings()
      .map((binding) => [binding.storeId, binding.productId])
      .sort(),
  ).toEqual([
    [storeId, '1'],
    [storeId, '2'],
  ])
  expect(repo.listSources({ bindingId: firstTie!.id })).toEqual([firstOrigin])
  expect((await importer.preview(storeId, ids, [])).duplicates).toBe(3)
})

it.each(['正常关闭', '意外退出'])(
  '在售商品采集%s后以原任务继续，只读取未保存的商品',
  async (exit) => {
    const identity = { storeId, platform: 'pdd-web', accountId: 'account', platformStoreId: 'shop' }
    const products = ['101', '102'].map((id) => ({
      id,
      title: `商品 ${id}`,
      description: '商品资料',
      specifications: '',
      platformDetail: {
        productId: id,
        title: `商品 ${id}`,
        merchantCode: '',
        description: '商品资料',
        attributes: [],
        images: [],
        skus: [],
        capturedAt: 1,
        sourceUrl: 'https://example.test/product',
        detailStatus: 'complete' as const,
        detailNote: '',
      },
    }))
    const reads: string[] = []
    let suspendClockSecondMerchandise = true
    const buildHarvester = () =>
      buildExpertiseHarvester({
        repository: repo,
        assertActive() {},
        getStore: (id) => ({ id, platform: identity.platform }),
        provider: {
          identity: async () => identity,
          async collectProducts({ productIds, signal: beacon }) {
            const id = productIds?.[0]
            if (id) reads.push(id)
            if (id === '102' && suspendClockSecondMerchandise) {
              await new Promise<never>((_, reject) => {
                beacon.addEventListener('abort', () => reject(beacon.reason), { once: true })
              })
            }
            const items = id ? products.filter((product) => product.id === id) : products
            return {
              identity,
              items,
              nextCursor: null,
              exhausted: true,
              rangeComplete: true,
              scope: '测试在售目录',
              capturedAt: 1,
            }
          },
        },
      })
    const unlockAssembly = () => {
      const pipeline = buildExpertiseAssemblyCoordinator()
      pipeline.register(buildHarvester())
      return pipeline
    }
    let harvester = unlockAssembly()
    try {
      const catalog = await harvester.request({ action: 'catalog', storeId })
      const { jobId } = await harvester.request({
        action: 'start',
        kind: 'collect',
        storeId,
        catalog: {
          scopeToken: catalog.scopeToken,
          identityVersion: catalog.identityVersion,
          productIds: products.map(({ id }) => id),
          allMatching: false,
          total: products.length,
        },
      })
      await vi.waitFor(() => expect(reads).toEqual(['101', '102']))
      expect(repo.getJob(jobId)?.progress).toEqual({ completed: 1, total: 2 })
      const firstTie = repo.listBindings()[0]
      if (exit === '意外退出') {
        // Simulate a stopped worker that could not persist its final status before shutdown.
        if (!harvester.quiesceStore) throw Error('采集测试未接入停止接口')
        await harvester.quiesceStore(storeId)
        expect(repo.getJob(jobId)?.status).toBe('running')
      }
      harvester.dispose()
      importer.dispose()
      repo.dispose()

      open()
      suspendClockSecondMerchandise = false
      harvester = unlockAssembly()
      expect(repo.getJob(jobId)).toMatchObject({
        status: 'paused',
        progress: { completed: 1, total: 2 },
        checkpoint: { completedIds: ['101'] },
      })
      if (exit === '意外退出') expect(repo.getJob(jobId)?.error).toBe('上次导入中断，进度已保存。')
      expect(await harvester.request({ action: 'resume', storeId, jobId })).toEqual({ jobId })
      expect((await expectCondition(jobId, 'succeeded')).progress).toEqual({
        completed: 2,
        total: 2,
      })
      expect(reads).toEqual(['101', '102', '102'])
      expect(repo.getBinding(firstTie!.id)).toEqual(firstTie)
    } finally {
      harvester.dispose()
    }
  },
)

it('模型请求无回执时禁止普通继续，显式重试一次且产物审核前不可引用', async () => {
  const canonical = repo.saveCanonical({ title: '衬衫' })
  const binding = repo.bindProduct({ canonicalId: canonical.id, storeId, productId: '1' })
  const source = repo.saveSource({
    storeId,
    bindingId: binding.id,
    kind: 'document',
    label: '资料',
    text: '纯棉',
  })
  const complete = vi
    .fn(async () =>
      JSON.stringify({
        candidates: [
          {
            question: '面料是什么？',
            answer: '纯棉',
            evidence: '纯棉',
            sourceId: source.id,
            field: 'fact',
          },
        ],
      }),
    )
    .mockRejectedValueOnce(Error('模拟请求提交后断网'))
  learner = buildExpertiseLearner({
    repository: repo,
    assertActive() {},
    changed() {},
    model: {
      complete,
      vision: () => ({ supported: false, maxImages: 0, reason: '' }),
      minimumIntervalMs: () => 0,
    },
  })
  const estimate = await learner.estimate(storeId, [binding.id], [source.id])
  const { jobId } = await learner.start(storeId, [binding.id], [source.id], estimate.estimateId)
  expect((await expectCondition(jobId, 'needs-confirmation')).checkpoint.state).toBe('submitted')
  await expect(learner.resume(storeId, jobId)).rejects.toThrow('不确定')
  expect(complete).toHaveBeenCalledTimes(1)
  await learner.resolveUncertain(storeId, jobId, 'retry')
  await expectCondition(jobId, 'succeeded')
  expect(complete).toHaveBeenCalledTimes(2)
  expect(repo.listEntries({ storeId }).items).toMatchObject([
    { draft: { answer: '纯棉' }, approved: null },
  ])
  expect(
    repo.resolveKnowledge({ storeId, productId: '1', query: '面料是什么？' }).citations,
  ).toEqual([])
})
