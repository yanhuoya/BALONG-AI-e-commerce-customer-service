import { z } from 'zod'
import { inlineAnswerPicture } from '../customerPictureRelay'
import type { ExpertiseArtifact, MerchandiseTie } from '../../src/shared/contracts/expertise'
import type {
  MerchandiseReferencePictureLocation,
  MerchandiseReferencePicturePreview,
} from '../../src/shared/contracts/expertiseAssembly'
import { productImageName } from '../../src/shared/knowledge/merchandiseReferencePicture'
import { harvesterRawLabels } from './harvesterRaw'
import type { ExpertiseVault } from './vault'

const pictureSchema = z.object({
  group: z.enum(['carousel', 'detail', 'sku', 'unknown']),
  position: z.number().int().nonnegative(),
  skuId: z.string().optional(),
  assetId: z.string().min(1),
  image_path: z.string().min(1),
  download_status: z.literal('saved'),
})
const inventorySchema = z.object({ productId: z.string(), images: z.array(z.unknown()) })
const originSchema = z.object({ productId: z.string(), image: pictureSchema })
type CapturedPicture = z.infer<typeof pictureSchema>
const groupOrder = { carousel: 0, detail: 1, sku: 2, unknown: 3 }

type PictureGroup = MerchandiseReferencePicturePreview & {
  sources: { id: string; revision: number; bindingId: string; imagePath: string }[]
}
type MerchandiseAnswerReference = MerchandiseReferencePicturePreview & {
  url?: string
  isCurrent?: () => boolean
}

function json(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

const positionTokenKey = (image: CapturedPicture) =>
  JSON.stringify([image.group, image.position, image.skuId, image.image_path, image.assetId])

/** Group current positions by stored image identity. Reply attachments keep their detail/SKU scope. */
function pictureGroups(repo: ExpertiseVault, root: MerchandiseTie, includeGallery = false) {
  const { storeId, productId } = root
  const sources = repo.productImageSources(storeId, productId)
  const available = (source: (typeof sources)[number]) =>
    source.kind === 'platform' &&
    !source.removed &&
    repo.getMetadata(`cleared-source:${source.id}`) !== '1'
  const aggregate = sources.findLast(
    (source) =>
      source.kind === 'platform' &&
      source.bindingId === root.id &&
      source.label === harvesterRawLabels.images,
  )
  const currentPositions = new Set<string>()
  if (aggregate) {
    const inventory = inventorySchema.safeParse(json(aggregate.text))
    if (!available(aggregate) || !inventory.success || inventory.data.productId !== productId)
      return []
    const assets = new Set(aggregate.assetIds)
    for (const raw of inventory.data.images) {
      const image = pictureSchema.safeParse(raw)
      if (image.success && assets.has(image.data.assetId))
        currentPositions.add(positionTokenKey(image.data))
    }
  }
  const bindings = repo
    .listBindings()
    .filter(
      (binding) => binding.active && binding.storeId === storeId && binding.productId === productId,
    )
  const owners = new Map(bindings.map((binding) => [binding.id, binding]))
  const skuIds = new Set(bindings.map((binding) => binding.skuId).filter(Boolean))
  const specs = new Map(
    repo.replySkus(storeId, productId).map((sku) => [sku.skuId, sku.specification]),
  )
  const grouped = new Map<string, PictureGroup>()
  for (const source of sources) {
    const owner = owners.get(source.bindingId ?? '')
    if (
      !owner ||
      !source.label.startsWith(harvesterRawLabels.imageDescriptionPrefix) ||
      !available(source)
    )
      continue
    const parsed = originSchema.safeParse(json(source.text))
    if (!parsed.success || parsed.data.productId !== productId) continue
    const image = parsed.data.image
    if (
      !source.assetIds.includes(image.assetId) ||
      (aggregate && !currentPositions.has(positionTokenKey(image)))
    )
      continue
    if (!includeGallery && image.group !== 'detail' && image.group !== 'sku') continue
    if (image.group !== 'sku' && (owner.skuId || image.skuId)) continue
    if (
      image.group === 'sku' &&
      (!image.skuId || !skuIds.has(image.skuId) || (owner.skuId && owner.skuId !== image.skuId))
    )
      continue
    try {
      const material = repo.imageTrainingMaterial(root.id, source.id)
      if (material.assetId !== image.assetId || material.imagePath !== image.image_path) continue
      const location: MerchandiseReferencePictureLocation =
        image.group !== 'sku'
          ? { kind: image.group, position: image.position }
          : {
              kind: 'sku',
              position: image.position,
              skuId: image.skuId!,
              specification: specs.get(image.skuId!) || '',
            }
      const group = grouped.get(material.assetId) ?? {
        assetId: material.assetId,
        label: '',
        locations: [],
        sources: [],
      }
      if (
        !group.locations.some((existing) => JSON.stringify(existing) === JSON.stringify(location))
      )
        group.locations.push(location)
      group.sources.push({
        id: source.id,
        revision: material.revision,
        bindingId: owner.id,
        imagePath: material.imagePath,
      })
      grouped.set(material.assetId, group)
    } catch {
      // Removed or unreadable assets do not supply image locations.
    }
  }
  return [...grouped.values()].map((group) => {
    group.locations.sort(
      (a, b) => groupOrder[a.kind] - groupOrder[b.kind] || a.position - b.position,
    )
    const first = group.locations[0]!
    return { ...group, label: productImageName(first.kind, first.position) }
  })
}

function preview({ assetId, label, locations }: PictureGroup): MerchandiseReferencePicturePreview {
  return { assetId, label, locations }
}

export function merchandiseReferencePicturePreviews(repo: ExpertiseVault, binding: MerchandiseTie) {
  const root = repo.replyBinding(binding.storeId, binding.productId, '')
  if (!root) return []
  const groups = pictureGroups(repo, root, true)
    .map(preview)
    .sort((a, b) => {
      const first = a.locations[0]!
      const second = b.locations[0]!
      return groupOrder[first.kind] - groupOrder[second.kind] || first.position - second.position
    })
  const assets = new Set(groups.map((image) => image.assetId))
  const sources = repo
    .listSources({ storeId: root.storeId, bindingId: root.id })
    .filter(
      (source) =>
        source.kind === 'platform' &&
        !source.label.startsWith(harvesterRawLabels.imageDescriptionPrefix) &&
        !source.removed &&
        repo.getMetadata(`cleared-source:${source.id}`) !== '1',
    )
  // Old captures and catalog thumbnails may have saved bytes with no proven image position.
  let unknownPosition = Math.max(
    0,
    ...groups.flatMap(({ locations }) =>
      locations.flatMap((location) => (location.kind === 'unknown' ? [location.position] : [])),
    ),
  )
  for (const source of sources) {
    for (const assetId of [
      ...source.assetIds,
      source.locator.assetId,
      source.locator.imageAssetId,
    ]) {
      if (
        !assetId ||
        assets.has(assetId) ||
        !repo.row<ExpertiseArtifact>('assets', assetId)?.mimeType.startsWith('image/')
      )
        continue
      assets.add(assetId)
      groups.push({ assetId, label: productImageName('unknown', ++unknownPosition), locations: [] })
    }
  }
  return groups
}

/** Choose one approved exact-SKU image and one different approved detail image if space remains. */
export async function merchandiseAnswerReferencePicture(
  repo: ExpertiseVault,
  { storeId, productId, skuId }: { storeId: string; productId: string; skuId?: string },
  limit: number,
): Promise<MerchandiseAnswerReference[]> {
  const root = repo.replyBinding(storeId, productId, '')
  if (!root || limit <= 0) return []
  const groups = pictureGroups(repo, root)
  const byArtifact = new Map(groups.map((group) => [group.assetId, group]))
  const approvedGroups = new Map<string, { entryId: string; revision: number; sourceId: string }>()
  for (const point of repo.productKnowledgePoints(root)) {
    const entry = repo.getEntry(point.id)
    const version = entry?.approved
    const evidence = version?.modelEvidence
    if (
      !version ||
      entry.status === 'stale' ||
      entry.status === 'withdrawn' ||
      version.scope.kind !== 'binding' ||
      (version.expiresAt !== null && version.expiresAt <= Date.now()) ||
      evidence?.kind !== 'pdd-image-description' ||
      evidence.description !== version.answer ||
      version.sourceRefs.length !== 1
    )
      continue
    const scope = version.scope.bindingId
    const ref = version.sourceRefs[0]!
    const group = byArtifact.get(evidence.imageAssetId)
    if (!group || approvedGroups.has(group.assetId)) continue
    const source = group.sources.find(
      (item) =>
        item.id === ref.sourceId &&
        item.revision === ref.revision &&
        (scope === root.id || item.bindingId === scope) &&
        item.imagePath === evidence.imagePath,
    )
    if (source)
      approvedGroups.set(group.assetId, {
        entryId: entry.id,
        revision: version.revision,
        sourceId: source.id,
      })
  }
  const eligible = groups.filter((group) => approvedGroups.has(group.assetId))
  const sku = skuId
    ? eligible.find(({ locations }) =>
        locations.some((location) => location.kind === 'sku' && location.skuId === skuId),
      )
    : undefined
  const detail = eligible.find(
    ({ assetId, locations }) =>
      assetId !== sku?.assetId && locations.some((location) => location.kind === 'detail'),
  )
  const selected = [sku, detail].filter((group): group is PictureGroup => !!group).slice(0, limit)
  let watchedRevisionNo = repo.revision
  let liveGroups = groups
  return Promise.all(
    selected.map(async (group) => {
      const item = preview(group)
      const approved = approvedGroups.get(group.assetId)!
      const isCurrent = () => {
        try {
          if (repo.revision !== watchedRevisionNo) {
            const liveRoot = repo.replyBinding(storeId, productId, '')
            liveGroups = liveRoot?.id === root.id ? pictureGroups(repo, liveRoot) : []
            watchedRevisionNo = repo.revision
          }
          const entry = repo.getEntry(approved.entryId)
          return (
            entry?.approved?.revision === approved.revision &&
            entry.status !== 'stale' &&
            entry.status !== 'withdrawn' &&
            (entry.approved.expiresAt === null || entry.approved.expiresAt > Date.now()) &&
            liveGroups.some((liveGroup) => JSON.stringify(liveGroup) === JSON.stringify(group))
          )
        } catch {
          return false
        }
      }
      try {
        const material = repo.imageTrainingMaterial(root.id, approved.sourceId)
        const url = await inlineAnswerPicture(repo.readAsset(material.assetId), material.mimeType)
        if (isCurrent()) return { ...item, url, isCurrent }
      } catch {
        // The reply can still use the buyer's photos when this optional image cannot be read.
      }
      return item
    }),
  )
}
