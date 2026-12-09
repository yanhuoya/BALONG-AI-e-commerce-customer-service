import type {
  ExpertiseRecord,
  ExpertiseOrigin,
  ExpertiseRevision,
} from '../../shared/contracts/expertise'

export interface PlatformPictureNote {
  sourceId: string
  sourceRevision: number
  assetId: string | null
  imagePath: string
  url: string
  group: string
  position: number
  skuId: string
  status: string
  description: string
  modelDescription?: string
  error: string
}

export type PlatformPictureNotePersist = Pick<PlatformPictureNote, 'sourceId' | 'description'> & {
  expectedSourceRevision: number
  expectedAssetId: string
}

const groupPurchase = ['carousel', 'detail', 'sku', 'unknown']

export function platformPictureNote(source: ExpertiseOrigin, entries: ExpertiseRecord[]) {
  if (source.kind !== 'platform' || !source.label.startsWith('平台商品图片学习资料：')) return
  try {
    const { image } = JSON.parse(source.text) as {
      image?: {
        group?: string
        position?: number
        skuId?: string
        image_path?: string | null
        url?: string
        assetId?: string
        download_status?: string
        error?: string
      }
    }
    if (!image) return
    const matches = (version: ExpertiseRevision | null | undefined) =>
      version?.modelEvidence?.kind === 'pdd-image-description' &&
      version.modelEvidence.imagePath === image.image_path &&
      version.modelEvidence.imageAssetId === image.assetId &&
      version.sourceRefs.some(
        (ref) => ref.sourceId === source.id && ref.revision === source.revision,
      )
    const approved = entries.find((entry) => matches(entry.approved))?.approved
    const pending = entries.find(
      (entry) =>
        entry.status === 'draft' &&
        entry.draft.modelEvidence?.kind === 'pdd-image-description' &&
        entry.draft.origin === 'model' &&
        matches(entry.draft),
    )?.draft
    return {
      sourceId: source.id,
      sourceRevision: source.revision,
      assetId:
        image.download_status === 'saved' && typeof image.assetId === 'string'
          ? image.assetId
          : null,
      imagePath: typeof image.image_path === 'string' ? image.image_path : '',
      url: typeof image.url === 'string' ? image.url : '',
      group: typeof image.group === 'string' ? image.group : 'unknown',
      position:
        typeof image.position === 'number' && Number.isSafeInteger(image.position)
          ? image.position
          : 0,
      skuId: typeof image.skuId === 'string' ? image.skuId : '',
      status: approved
        ? '已审核'
        : pending
          ? '待审核'
          : image.download_status === 'failed'
            ? '下载失败'
            : image.group === 'unknown'
              ? '分组未知'
              : '暂未进行AI训练',
      description: approved?.answer ?? '',
      modelDescription: pending?.answer,
      error: typeof image.error === 'string' ? image.error : '',
    } satisfies PlatformPictureNote
  } catch {
    return undefined
  }
}

export function orderByPlatformPictureNotes(images: PlatformPictureNote[]) {
  const rank = (group: string) =>
    groupPurchase.indexOf(group) === -1 ? groupPurchase.length : groupPurchase.indexOf(group)
  return images.sort(
    (a, b) =>
      rank(a.group) - rank(b.group) ||
      a.position - b.position ||
      a.skuId.localeCompare(b.skuId) ||
      a.sourceId.localeCompare(b.sourceId),
  )
}
