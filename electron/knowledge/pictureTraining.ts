import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { ModelNotice } from '../frameShrink'
import type { ExpertiseModelPort } from '../expertiseEngine'
import type { ExpertiseVault } from './vault'
import { harvesterRawLabels } from './harvesterRaw'
import { pictureParts } from './origins'
import { studyBodyBytes, ceilingStudyPicture } from './studyPictureAllowance'
import { studySubmissionClock, withExpertiseStudySlot } from './pictureUnderstanding'

/**
 * 固定训练指令。商品卡「编辑」里的训练说明与「图片训练 JSONL」导出共用同一份文本，
 * 保证模型输出、人工填写和导出示例属于同一契约。
 */
export const pictureTrainingInstruction =
  "你是一个专业的电商AI知识库。你的任务是根据用户提供的图片本地路径（JSON格式），用文字详细描述该图片的内容。请严格遵守以下规则：1. 输出的结果必须是合法的JSON格式，且必须包含 'image_path' 和 'description' 两个字段。2. 输出的 'image_path' 必须与输入的 'image_path' 完全一致（包括大小写、斜杠和扩展名）。3. 如果输入的路径无效、格式错误或无法找到对应的图片描述，请直接返回 {\"error\": \"未找到该图片的描述信息\"}，严禁编造不存在的图片内容。"
const trainingResultSchema = z.union([
  z.object({ image_path: z.string(), description: z.string().trim().min(1).max(30000) }).strict(),
  z.object({ error: z.literal('未找到该图片的描述信息') }).strict(),
])
const exampleCap = 5
type BatchQuota = { submitted: number; exhausted: boolean }

function batchPictureTokenKey(bindingId: string, sourceId: string) {
  return `detail-image-batch:${bindingId}:${sourceId}`
}
function batchPictureStamp(assetId: string, revision: number) {
  return JSON.stringify([assetId, revision])
}

/**
 * 图片训练说明的写入与单图训练。训练一次只发一张图，由界面逐张确认和推进，
 * 避免把整件商品的图片一次性提交成不可取消的批量付费请求。
 */
export function buildExpertisePictureTraining(options: {
  repository: ExpertiseVault
  model: ExpertiseModelPort
  assertActive(): void
  changed(): void
  /** 实际应用委派统一持久任务；旧兼容调用仍受提交前版本及字节CAS保护。 */
  understandImage?(
    bindingId: string,
    sourceId: string,
  ): Promise<{ sourceId: string; imagePath: string; description: string }>
}) {
  function save(
    bindingId: string,
    items: ReadonlyArray<{
      sourceId: string
      description: string
      expectedSourceRevision?: number
      expectedAssetId?: string
    }>,
  ) {
    options.assertActive()
    const saved: { sourceId: string; imagePath: string }[] = []
    for (const item of items) {
      options.assertActive()
      const written = options.repository.saveImageTrainingDescription({
        bindingId,
        ...item,
        origin: 'manual',
      })
      saved.push({ sourceId: item.sourceId, imagePath: written.imagePath })
    }
    if (saved.length) options.changed()
    return { saved: saved.length, items: saved }
  }
  async function train(bindingId: string, sourceId: string, quota?: BatchQuota) {
    options.assertActive()
    if (options.understandImage) return options.understandImage(bindingId, sourceId)
    const material = options.repository.imageTrainingMaterial(bindingId, sourceId)
    const vision = options.model.vision()
    if (!vision.supported) throw Error(vision.reason || '当前模型不支持图片描述')
    const examples = options.repository
      .listImageTrainingDescriptions(bindingId)
      .filter((row) => row.imagePath !== material.imagePath)
      .slice(-exampleCap)
    const vault = options.repository
    const managed = options.model.prepareLearning
    if (quota && (!managed || options.model.modelMode?.() !== 'managed'))
      throw Error('详情页资料快速训练需要使用托管模式。')
    const stamp = batchPictureStamp(material.assetId, material.revision)
    const key = batchPictureTokenKey(bindingId, sourceId)
    const submitted = 'submitted:' + stamp
    const selected = vault.getSource(sourceId)
    const binding = vault.getBinding(bindingId)!
    const owner = selected?.bindingId ? vault.getBinding(selected.bindingId) : undefined
    if (
      !owner?.active ||
      owner.storeId !== binding.storeId ||
      owner.productId !== binding.productId
    )
      throw Error('所选图片不属于当前商品')

    // Authorize against the same collected detail source as onboarding. The selected
    // row supplies the exact asset and the path used to save its description.
    const aggregate = managed
      ? vault.listSources({ storeId: binding.storeId }).find((source) => {
          if (
            source.kind !== 'platform' ||
            source.label !== harvesterRawLabels.images ||
            source.locator.url !== selected?.locator.url ||
            !source.assetIds.includes(material.assetId)
          )
            return false
          const parent = source.bindingId ? vault.getBinding(source.bindingId) : undefined
          return (
            parent?.active &&
            parent.storeId === binding.storeId &&
            parent.productId === binding.productId
          )
        })
      : undefined
    if (
      managed &&
      (!aggregate || selected?.kind !== 'platform' || !selected.assetIds.includes(material.assetId))
    )
      throw Error('所选图片缺少商品详情采集记录，请重新采集该商品图片')

    const prefix: ModelNotice = [
      { role: 'system', content: pictureTrainingInstruction },
      ...examples.flatMap(
        (example): ModelNotice => [
          { role: 'user', content: JSON.stringify({ image_path: example.imagePath }) },
          {
            role: 'assistant',
            content: JSON.stringify({
              image_path: example.imagePath,
              description: example.description,
            }),
          },
        ],
      ),
    ]
    const bytes = vault.readAsset(material.assetId)
    const images = managed
      ? (await pictureParts(bytes, selected!.locator, { learning: true })).map(
          (tile) => tile.image!,
        )
      : [{ bytes, mimeType: material.mimeType }]
    const urls = images.map(
      (image) => `data:${image.mimeType};base64,${Buffer.from(image.bytes).toString('base64')}`,
    )
    const makeNotice = (batch: string[]): ModelNotice => [
      ...prefix,
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              image_path: material.imagePath,
              ...(managed
                ? {
                    note: [
                      urls.length > 1 ? '这些图片是同一原图的连续区域，仅描述本次提供的区域。' : '',
                      '描述直接可见的商品部件、规格和位置关系。逐字记录清晰可见的文字，不推测看不清的内容。',
                    ].join(''),
                  }
                : {}),
            }),
          },
          ...batch.map((url) => ({ type: 'image_url' as const, image_url: { url } })),
        ],
      },
    ]
    const batches: string[][] = []
    const maxImages = Math.min(ceilingStudyPicture, vision.maxImages)
    let batch: string[] = []
    for (const url of urls) {
      const fits = (items: string[]) =>
        !managed || Buffer.byteLength(JSON.stringify(makeNotice(items))) <= studyBodyBytes
      if (!fits([url])) throw Error('图片分块超过模型请求体积限制，请缩小图片后重试')
      if (batch.length && (batch.length >= maxImages || !fits([...batch, url]))) {
        batches.push(batch)
        batch = []
      }
      batch.push(url)
    }
    if (batch.length) batches.push(batch)

    function assertCurrent() {
      options.assertActive()
      if (quota && options.model.modelMode?.() !== 'managed')
        throw Error('托管模式已关闭，剩余图片未提交。')
      const current = vault.imageTrainingMaterial(bindingId, sourceId)
      if (current.revision !== material.revision || current.assetId !== material.assetId)
        throw Error('图片来源版本或内容已变化，旧识图结果未写入')
      if (
        aggregate &&
        !vault.sourceRevisionsMatch([{ sourceId: aggregate.id, revision: aggregate.revision }])
      )
        throw Error('商品详情已变化，请重新打开图片训练')
    }
    const approval = aggregate
      ? await options.model.prepareLearning?.({ sourceId: aggregate.id, withImages: true })
      : undefined
    function assertQuota(limit: number, remaining: number) {
      if ((quota?.submitted ?? 0) + remaining <= limit) return
      if (quota) quota.exhausted = true
      throw Error('图片分块请求数超过当前商品学习额度')
    }
    if (approval) assertQuota(approval.maxCallsPerProduct, batches.length)
    const policy = managed ? null : await options.model.learningPolicy?.()
    const submission = studySubmissionClock(vault)
    const ownerId = randomUUID()
    const descriptions: string[] = []
    for (const [index, batch] of batches.entries()) {
      const messages = makeNotice(batch)
      let response: string
      try {
        const complete = () =>
          options.model.complete({
            messages,
            maxTokens: 2048,
            ...(quota ? { isCurrent: () => options.model.modelMode?.() === 'managed' } : {}),
            ...(aggregate
              ? {
                  learning: {
                    sourceId: aggregate.id,
                    withImages: true,
                    beforeSubmit(limit: { maxCallsPerProduct: number }) {
                      assertCurrent()
                      assertQuota(
                        limit.maxCallsPerProduct,
                        quota ? batches.length - index : batches.length,
                      )
                      if (quota) {
                        // Persist before admission. An interrupted request may have consumed credits.
                        vault.setMetadata(key, submitted)
                        quota.submitted++
                      }
                      submission.nextAt =
                        Date.now() + Math.max(1000, options.model.minimumIntervalMs?.() ?? 0)
                      if (submission.pending === ownerId) submission.pending = undefined
                    },
                  },
                }
              : policy
                ? {
                    purpose: 'learning' as const,
                    policyVersion: policy.version,
                    learningSource: 'pdd_detail_image' as const,
                  }
                : {}),
          })
        response = aggregate
          ? await withExpertiseStudySlot({
              current: () => {
                assertCurrent()
                return true
              },
              concurrency: approval?.maxConcurrency ?? 1,
              receptionBusy: options.model.receptionBusy,
              canStart: () => submission.pending === undefined && Date.now() >= submission.nextAt,
              work: async () => {
                submission.pending = ownerId
                try {
                  return await complete()
                } finally {
                  if (submission.pending === ownerId) submission.pending = undefined
                }
              },
            })
          : await complete()
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error)
        throw Error(
          /fetch failed|ECONNREFUSED|ENOTFOUND|ECONNRESET|network|timed? ?out/i.test(detail)
            ? managed
              ? '连接托管模型服务失败，请检查网络。'
              : '连接本机模型服务失败，请检查模型地址。'
            : `模型请求失败：${detail}`,
        )
      }
      assertCurrent()
      let parsed: unknown
      try {
        parsed = JSON.parse(response)
      } catch {
        throw Error('模型没有返回合法JSON，未写入知识库')
      }
      const output = trainingResultSchema.safeParse(parsed)
      if (!output.success) throw Error('模型返回内容不符合训练格式，未写入知识库')
      if ('error' in output.data) throw Error(output.data.error)
      if (output.data.image_path !== material.imagePath)
        throw Error('模型返回的 image_path 与图片来源不一致，未写入知识库')
      descriptions.push(output.data.description)
    }
    const description = descriptions.join('\n')
    if (description.length > 30000) throw Error('图片说明超过长度限制，未写入知识库')
    const written = vault.transaction(() => {
      const saved = vault.saveImageTrainingDescription({
        bindingId,
        sourceId,
        description,
        origin: 'model',
        expectedSourceRevision: material.revision,
        expectedAssetId: material.assetId,
      })
      if (quota || vault.getMetadata(key) === submitted) vault.setMetadata(key, 'complete:' + stamp)
      return saved
    })
    options.changed()
    return { sourceId, imagePath: written.imagePath, description }
  }
  async function trainBatch(
    bindingId: string,
    items: readonly { sourceId: string; expectedSourceRevision: number; expectedAssetId: string }[],
  ) {
    const quota: BatchQuota = { submitted: 0, exhausted: false }
    const outcomes: {
      sourceId: string
      description?: string
      alreadyTrained?: boolean
      error?: string
    }[] = []
    const seen = new Set<string>()
    for (const item of items) {
      if (seen.has(item.sourceId)) continue
      seen.add(item.sourceId)
      options.assertActive()
      if (options.model.modelMode?.() !== 'managed' || !options.model.prepareLearning)
        return { items: outcomes, stopped: '托管服务不可用，剩余图片未提交。' }
      try {
        const current = options.repository.imageTrainingMaterial(bindingId, item.sourceId)
        if (
          current.revision !== item.expectedSourceRevision ||
          current.assetId !== item.expectedAssetId
        )
          throw Error('图片已更新，请重新打开商品后训练。')
        const stamp = batchPictureStamp(current.assetId, current.revision)
        const prior = options.repository.getMetadata(batchPictureTokenKey(bindingId, item.sourceId))
        if (prior === 'complete:' + stamp) {
          outcomes.push({ sourceId: item.sourceId, alreadyTrained: true })
          continue
        }
        if (prior === 'submitted:' + stamp)
          throw Error('此图曾提交但未保存结果。请核对算力记录后，再按需单独训练。')
        outcomes.push(await train(bindingId, item.sourceId, quota))
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause)
        outcomes.push({ sourceId: item.sourceId, error: message })
        if (quota.exhausted)
          return { items: outcomes, stopped: '已达到本次商品的托管学习额度，剩余图片未提交。' }
      }
    }
    return { items: outcomes }
  }
  return { save, train, trainBatch }
}
