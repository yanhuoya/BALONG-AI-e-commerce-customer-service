import { ref, type Ref } from 'vue'
import type { MerchandiseTie, ExpertiseOrigin } from '../../shared/contracts/expertise'
import { isExpertiseMerchandiseRecordOrigin } from '../../shared/contracts/expertiseMerchandiseRecord'
import type { ExpertiseGuess, KnowledgeOcrPreview } from '../../shared/contracts/expertiseAssembly'
import type { buildExpertiseTenant } from './keeperService'
import type { PlatformPictureNotePersist } from './platformPictureNotes'

/**
 * 商品学习/识图只负责选择范围、估算与启动任务；打开商品详情仍由 manager
 * 的单一编辑器生命周期处理，这里仅通过 selectBinding 交回明确的领域结果。
 */
export function useExpertiseMerchandiseStudy(options: {
  client: () => Pick<ReturnType<typeof buildExpertiseTenant>, 'query' | 'pipeline'>
  storeId: Ref<string>
  notice: Ref<string>
  refresh: () => Promise<void>
  selectBinding: (binding: MerchandiseTie, sources: ExpertiseOrigin[]) => void
}) {
  const estimate = ref<ExpertiseGuess>()
  const studySelection = ref<{ bindingIds: string[]; sourceIds: string[] }>()
  const ocrPreview = ref<KnowledgeOcrPreview>()

  const preparingLearning = ref<{ label: string; completed?: number; total?: number }>()
  let generation = 0
  async function learnMerchandise(bindings: MerchandiseTie[], assertReach: () => void = () => {}) {
    const owner = ++generation
    const shop = options.storeId.value
    estimate.value = undefined
    studySelection.value = undefined
    if (!bindings.length) throw Error('请先选择商品')
    if (bindings.some((binding) => binding.storeId !== shop))
      throw Error('商品范围已变化，请重新选择')
    const service = options.client()
    const sourceIds = new Set<string>()
    let firstOrigins: ExpertiseOrigin[] = []
    const assertCurrent = () => {
      assertReach()
      if (owner !== generation || shop !== options.storeId.value)
        throw Error('学习范围已变化，请重新选择')
    }
    try {
      for (const [index, binding] of bindings.entries()) {
        preparingLearning.value = {
          label: `正在准备第 ${index + 1}/${bindings.length} 件商品 · ${binding.title || binding.productId}`,
          completed: index,
          total: bindings.length,
        }
        const detail = await service.query({
          type: 'detail',
          canonicalId: binding.canonicalId,
          storeId: shop,
        })
        assertCurrent()
        if (binding === bindings[0]) firstOrigins = detail.sources
        const related = new Set(
          detail.bindings
            .filter((row) => row.storeId === shop && row.productId === binding.productId)
            .map((row) => row.id),
        )
        related.add(binding.id)
        for (const source of detail.sources) {
          if (
            !source.removed &&
            !isExpertiseMerchandiseRecordOrigin(source) &&
            source.bindingId &&
            related.has(source.bindingId)
          )
            sourceIds.add(source.id)
        }
      }
      const selected = {
        bindingIds: [...new Set(bindings.map((binding) => binding.id))],
        sourceIds: [...sourceIds],
      }
      preparingLearning.value = { label: `正在估算 ${bindings.length} 件商品的学习用量…` }
      const result = await service.pipeline({ action: 'estimate', storeId: shop, ...selected })
      assertCurrent()
      studySelection.value = selected
      estimate.value = result
      if (bindings.length === 1) options.selectBinding(bindings[0]!, firstOrigins)
    } finally {
      if (owner === generation) preparingLearning.value = undefined
    }
  }

  async function learnProduct(binding: MerchandiseTie) {
    await learnMerchandise([binding])
  }
  async function recognizeProduct(binding: MerchandiseTie) {
    const detail = await options.client().query({
      type: 'detail',
      canonicalId: binding.canonicalId,
      storeId: binding.storeId,
    })
    const sourceIds = detail.sources
      .filter(
        (source) =>
          !source.removed &&
          !isExpertiseMerchandiseRecordOrigin(source) &&
          (source.bindingId === binding.id ||
            detail.bindings.some(
              (row) => row.id === source.bindingId && row.productId === binding.productId,
            )),
      )
      .map((source) => source.id)
    ocrPreview.value = await options.client().pipeline({
      action: 'recognize-images',
      storeId: binding.storeId,
      bindingIds: [binding.id],
      sourceIds,
    })
  }

  async function startLearn() {
    if (!estimate.value || !studySelection.value) return
    await options.client().pipeline({
      action: 'start',
      storeId: options.storeId.value,
      kind: 'learn',
      ...studySelection.value,
      estimateId: estimate.value.estimateId,
    })
    estimate.value = undefined
    options.notice.value = studySelection.value.bindingIds.length
      ? '学习任务已创建，完成后可到「对话记录 → 待审核」查看草稿。'
      : '已开始学习本店通用资料'
    await options.refresh()
  }

  async function learnStore() {
    const owner = ++generation
    const storeId = options.storeId.value
    const service = options.client()
    estimate.value = undefined
    studySelection.value = undefined
    preparingLearning.value = { label: '正在准备通用资料…' }
    try {
      const result = await service.pipeline({ action: 'store-materials', storeId })
      if (owner !== generation || storeId !== options.storeId.value) return
      if (!result.sourceIds.length) {
        options.notice.value = '本店暂无可学习的通用资料，请先通过“导入”添加资料文件。'
        return
      }
      const selected = { bindingIds: [], sourceIds: result.sourceIds }
      preparingLearning.value = { label: '正在估算通用资料的学习用量…' }
      const outcomeGuess = await service.pipeline({ action: 'estimate', storeId, ...selected })
      if (owner !== generation || storeId !== options.storeId.value) return
      studySelection.value = selected
      estimate.value = outcomeGuess
    } finally {
      if (owner === generation) preparingLearning.value = undefined
    }
  }

  /** 把图片训练说明直接写入知识库（已审核），返回写入张数。 */
  async function persistPictureDescriptions(
    binding: MerchandiseTie,
    items: PlatformPictureNotePersist[],
  ) {
    const result = await options.client().pipeline({
      action: 'save-image-descriptions',
      storeId: binding.storeId,
      bindingId: binding.id,
      items,
    })
    options.notice.value = `已写入知识库 ${result.saved} 张图片训练说明。`
    await options.refresh()
    return result
  }

  /** 店铺切换或工作区切换时清掉估算、选择与识图预览。 */
  function reset() {
    generation++
    preparingLearning.value = undefined
    estimate.value = undefined
    studySelection.value = undefined
    ocrPreview.value = undefined
  }

  return {
    preparingLearning,
    estimate,
    learningSelection: studySelection,
    ocrPreview,
    learnProduct,
    learnProducts: learnMerchandise,
    recognizeProduct,
    startLearn,
    learnStore,
    saveImageDescriptions: persistPictureDescriptions,
    reset,
  }
}
