import type { ExpertiseVault } from './vault'
import type { ExpertiseErrand } from '../../src/shared/contracts/expertise'
import type {
  MerchandisePictureStudyOrigin,
  MerchandisePictureStudyScreen,
} from '../../src/shared/contracts/merchandiseExpertise'
import { projectMerchandiseStudyProgress } from '../../src/shared/knowledge/merchandiseStudyProgress'
import { harvesterRawLabels } from './harvesterRaw'
import { z } from 'zod'
import { merchandiseExpertiseFingerprint } from './merchandiseBundle'
import { confirmMerchandiseExpertiseStructure } from '../../src/shared/knowledge/merchandiseBundle'
import type { MerchandiseStudyProgress } from '../../src/shared/contracts/merchandiseExpertise'

/** 复用结果只读核实，不能根据可编辑任务payload伪造版本已通过或补写旧批次。 */
function verifiedReusedRevision(
  repo: ExpertiseVault,
  job: ExpertiseErrand,
  bindingId: string,
): MerchandiseStudyProgress['reusedVersion'] {
  const reusedIdent = job.payload.reusedVersionId
  if (
    job.status !== 'succeeded' ||
    job.checkpoint.stage !== 'done' ||
    typeof reusedIdent !== 'string' ||
    !reusedIdent ||
    job.checkpoint.draftId !== reusedIdent ||
    job.checkpoint.submittedCalls !== 0 ||
    job.payload.force === true ||
    job.payload.imagesOnly === true
  )
    return
  const usage = z
    .object({ actualCalls: z.literal(0), unknownCalls: z.literal(0) })
    .passthrough()
    .safeParse(job.checkpoint.usage)
  if (!usage.success) return
  try {
    const root = repo.getBinding(bindingId)
    if (!root?.active || root.skuId || root.storeId !== job.storeId) return
    const view = repo.productPacks.read(bindingId)
    const version = [view.draft, view.state.withdrawn ? null : view.published].find(
      (value) => value?.id === reusedIdent,
    )
    if (
      !version ||
      version.bindingId !== root.id ||
      version.storeId !== root.storeId ||
      version.productId !== root.productId ||
      version.inputFingerprint !== job.payload.inputFingerprint ||
      version.contentHash !== merchandiseExpertiseFingerprint(version.content) ||
      version.validation.status !== 'passed' ||
      version.validation.errors.length ||
      version.validation.strategy !== job.payload.mode ||
      version.validation.checkedContentHash !== version.contentHash ||
      version.validation.checkedInputFingerprint !== version.inputFingerprint ||
      confirmMerchandiseExpertiseStructure(version.content).length ||
      version.content.inputs.some((input) => !repo.productPacks.inputCurrent(input, bindingId))
    )
      return
    return {
      id: version.id,
      phase: version.phase,
      strategy: version.validation.strategy,
      independentChecks: version.validation.independentChecks,
    }
  } catch {
    // 来源/版本不可核实只使复用标记失效；不回填成功，也不触发任务或模型请求。
    return
  }
}

/** 图片标签从当前本店商品/SKU来源核实；像素结果本身不携带商品适用范围。 */
function currentOriginLocations(repo: ExpertiseVault, bindingId: string) {
  const root = repo.getBinding(bindingId)
  const byFingerprint = new Map<string, MerchandisePictureStudyOrigin[]>()
  if (!root?.active || root.skuId) return byFingerprint
  for (const binding of repo
    .listBindings()
    .filter((item) => item.storeId === root.storeId && item.productId === root.productId)) {
    for (const source of repo.listSources({ storeId: root.storeId, bindingId: binding.id })) {
      if (source.removed || !source.label.startsWith(harvesterRawLabels.imageDescriptionPrefix))
        continue
      try {
        const material = repo.imageTrainingMaterial(binding.id, source.id)
        const asset = repo.row<{ sha256: string }>('assets', material.assetId)
        if (!asset) continue
        const values = byFingerprint.get(asset.sha256) ?? []
        const label = source.label.slice(harvesterRawLabels.imageDescriptionPrefix.length)
        values.push({
          sourceId: source.id,
          imagePath: material.imagePath,
          label,
          skuIds: binding.skuId ? [binding.skuId] : [],
        })
        byFingerprint.set(asset.sha256, values)
      } catch {
        // 重采缺图、移除或范围变化时不把旧缓存冒充当前来源；历史结果仍可单独查看。
      }
    }
  }
  return byFingerprint
}
export function merchandisePictureStudyScreen(
  repo: ExpertiseVault,
  bindingId: string,
): MerchandisePictureStudyScreen[] {
  const byFingerprint = currentOriginLocations(repo, bindingId)
  return repo.productPacks.images(bindingId).map((result) => ({
    ...result,
    displaySources: byFingerprint.get(result.contentHash) ?? [],
  }))
}

/** 新字段只在受信查询结果附加，既有持久job和学习状态机保持原样。 */
export function merchandiseStudyErrandScreen(
  repo: ExpertiseVault,
  job: ExpertiseErrand,
  cache = new Map<string, MerchandisePictureStudyScreen[]>(),
): ExpertiseErrand {
  // 历史异常检查点不能导致页面崩溃；这里只规范只读DTO，绝不修写任务或重放模型。
  const payload = z.record(z.string(), z.unknown()).safeParse(job.payload)
  const checkpoint = z.record(z.string(), z.unknown()).safeParse(job.checkpoint)
  job = {
    ...job,
    payload: payload.success ? payload.data : {},
    checkpoint: checkpoint.success ? checkpoint.data : {},
  }
  // 常驻任务列表只携带数量；集中问题/回答和批次候选必须通过按需受信读取取得。
  const publicCheckpoint = { ...job.checkpoint }
  const publicCargo = { ...job.payload }
  delete publicCheckpoint.humanReview
  delete publicCheckpoint.batchResults
  delete publicCheckpoint.autoFillSuggestions
  delete publicCheckpoint.autoFillIssues
  if (
    publicCargo.automaticFill &&
    typeof publicCargo.automaticFill === 'object' &&
    'parentJobId' in publicCargo.automaticFill
  )
    publicCargo.automaticFill = { parentJobId: publicCargo.automaticFill.parentJobId }
  // 整理子任务公开视图只留父任务关联；提示词、正文以外的内部字段不外泄。
  if (
    publicCargo.organize &&
    typeof publicCargo.organize === 'object' &&
    'parentJobId' in publicCargo.organize
  )
    publicCargo.organize = { parentJobId: publicCargo.organize.parentJobId }
  // AI整理正文与人工修改只经 organize-read 按需读取，常驻任务列表不携带。
  delete publicCheckpoint.organizeText
  delete publicCheckpoint.organizeEditedText
  const harvestRoute =
    !!job.payload.automaticFill ||
    job.payload.collectQuestions === true ||
    job.checkpoint.collectQuestions === true ||
    job.checkpoint.humanReview !== undefined ||
    typeof job.payload.parentJobId === 'string'
  if (job.payload.productLearning === true && harvestRoute) {
    // 仅收紧新版集中流程；旧公开任务字段保持兼容。所有控制计数先由下方原始job投影。
    for (const key of ['inputs', 'completionContexts', 'resolvedUnknowns']) delete publicCargo[key]
    for (const key of [
      'content',
      'batches',
      'response',
      'manualRegeneration',
      'issues',
      'globalIssues',
    ])
      delete publicCheckpoint[key]
    const image = z.record(z.string(), z.unknown()).safeParse(publicCheckpoint.image)
    if (image.success) {
      const publicPicture = { ...image.data }
      delete publicPicture.responses
      publicCheckpoint.image = publicPicture
    }
  }
  const publicErrand =
    job.payload.productLearning === true
      ? { ...job, payload: publicCargo, checkpoint: publicCheckpoint }
      : 'ahead' in job.checkpoint
        ? {
            ...job,
            checkpoint: Object.fromEntries(
              Object.entries(job.checkpoint).filter(([key]) => key !== 'ahead'),
            ),
          }
        : job
  const id = job.payload.bindingId
  if (typeof id !== 'string' || job.payload.productLearning !== true) return publicErrand
  const root = repo.getBinding(id)
  if (!root?.active || root.skuId || root.storeId !== job.storeId) return publicErrand
  let results = cache.get(id)
  if (!results) {
    results = merchandisePictureStudyScreen(repo, id)
    cache.set(id, results)
  }
  const sources = [...currentOriginLocations(repo, id)].flatMap(([contentHash, locations]) =>
    locations.map((location) => ({ ...location, contentHash })),
  )
  const progress = projectMerchandiseStudyProgress(
    job,
    results,
    sources,
    verifiedReusedRevision(repo, job, id),
  )
  return progress ? { ...publicErrand, productLearningProgress: progress } : publicErrand
}
