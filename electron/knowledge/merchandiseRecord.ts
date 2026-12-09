import { platformMerchandiseParticularSchema } from '../../src/shared/contracts/platformMerchandise'
import { z } from 'zod'
import {
  expertiseMerchandiseRecordGalleryCap,
  expertiseMerchandiseRecordOriginTag,
  isExpertiseMerchandiseRecordOrigin,
  expertiseMerchandiseRecordPersistSchema,
  expertiseMerchandiseRecordStoredSchema,
  type ExpertiseMerchandiseRecord,
  type ExpertiseMerchandiseRecordPicture,
} from '../../src/shared/contracts/expertiseMerchandiseRecord'
import type {
  ExpertiseArtifact,
  ExpertiseOrigin,
  MerchandiseTie,
} from '../../src/shared/contracts/expertise'
import type { ExpertiseVault } from './vault'
import { merchandiseReferencePicturePreviews } from './merchandiseAnswerReferencePicture'
import { harvesterRawLabels } from './harvesterRaw'
function decodeStored(source: ExpertiseOrigin) {
  try {
    return expertiseMerchandiseRecordStoredSchema.parse(JSON.parse(source.text))
  } catch {
    throw Error('商品手工资料格式损坏，请从备份恢复后再编辑')
  }
}
function describePicture(
  vault: ExpertiseVault,
  id: string,
  name: string,
  locations: ExpertiseMerchandiseRecordPicture['locations'],
): ExpertiseMerchandiseRecordPicture {
  const asset = vault.row<ExpertiseArtifact>('assets', id)
  if (!asset || !asset.mimeType.startsWith('image/')) throw Error('商品图片附件不存在或不是图片')
  return { assetId: asset.id, name, locations, mimeType: asset.mimeType, size: asset.size }
}

const staticWordingText = z.object({
  title: z.string().max(500).catch(''),
  description: z.string().max(20000).catch(''),
  categoryPath: z.array(z.string()).catch([]),
  attributes: z.array(z.object({ name: z.string(), value: z.string() })).catch([]),
})
function platformFrame(sources: ExpertiseOrigin[], productId: string) {
  const parse = (label: string) => {
    const source = sources.find((row) => row.kind === 'platform' && row.label === label)
    if (!source) return
    try {
      return staticWordingText.parse(JSON.parse(source.text))
    } catch {
      return
    }
  }
  const detail = parse(harvesterRawLabels.static)
  const catalog = parse(harvesterRawLabels.catalog)
  // Older collectors save the complete snapshot under the product title.
  let raw
  for (const source of [...sources].reverse()) {
    if (source.kind !== 'platform') continue
    try {
      const parsed = platformMerchandiseParticularSchema.safeParse(JSON.parse(source.text))
      if (parsed.success && parsed.data.productId === productId) {
        raw = parsed.data
        break
      }
    } catch {
      /* Non-JSON sources may coexist with the snapshot. */
    }
  }
  const fields = raw ?? detail ?? catalog
  const category =
    raw?.collectionCoverage?.basic.status === 'unavailable'
      ? ''
      : fields?.categoryPath
          ?.map((part) => part.trim())
          .filter(Boolean)
          .join(' > ')
  const attributes =
    raw?.collectionCoverage?.attributes.status === 'unavailable'
      ? []
      : (fields?.attributes.filter(({ name, value }) => name.trim() && value.trim()) ?? [])
  return {
    platformTitle: raw?.title || detail?.title || catalog?.title || '',
    platformDescription: raw
      ? raw.collectionCoverage?.description.status === 'unavailable'
        ? ''
        : raw.description
      : detail?.description || catalog?.description || '',
    collectedFacts: [
      ...(category ? [{ label: '商品分类', value: category }] : []),
      ...new Map(
        attributes.map(({ name, value }) => {
          const fact = { label: name.trim(), value: value.trim() }
          return [JSON.stringify(fact), fact] as const
        }),
      ).values(),
    ],
  }
}

/**
 * Product profile reads only one root binding. Saves use the existing source/asset/version
 * tables (therefore backups and source history need no migration) but keep a dedicated
 * structured label so learning and reception never consume it as platform evidence.
 */
export function buildExpertiseMerchandiseRecordService(options: {
  repository: ExpertiseVault
  assertActive(): void
  assertStore(storeId: string): void
}) {
  const repo = options.repository

  function assertTie(storeId: string, bindingId: string) {
    options.assertActive()
    options.assertStore(storeId)
    const binding = repo.getBinding(bindingId)
    if (!binding?.active || binding.storeId !== storeId || binding.skuId)
      throw Error('当前店铺根商品不存在或已解除关联，请刷新后重试')
    if (!repo.getCanonical(binding.canonicalId)) throw Error('共享商品不存在')
    return binding
  }
  function originShown(source: ExpertiseOrigin) {
    return !source.removed && repo.getMetadata(`cleared-source:${source.id}`) !== '1'
  }
  function manual(binding: MerchandiseTie) {
    const source = repo
      .listSources({ storeId: binding.storeId, bindingId: binding.id })
      .find((row) => originShown(row) && isExpertiseMerchandiseRecordOrigin(row))
    return source ? { source, stored: decodeStored(source) } : null
  }
  function assertManualExpectation(
    current: ReturnType<typeof manual>,
    id: string | null,
    revision: number | null,
  ) {
    if (!current) {
      if (id !== null || revision !== null)
        throw Error('商品手工资料尚未建立或已变化，请刷新后重试')
      return
    }
    if (current.source.id !== id || current.source.revision !== revision)
      throw Error('商品手工资料已变化，请刷新后重试')
  }
  function assertTieRevisionNo(binding: MerchandiseTie, expected: number) {
    if (binding.revision !== expected) throw Error('商品资料已变更，请刷新后重试')
  }
  function answerFrame(storeId: string, productId: string) {
    const binding = repo.replyBinding(storeId, productId, '')
    if (!binding) return []
    const sources = repo.productContextSources(binding.id)
    const { platformDescription, collectedFacts } = platformFrame(sources, binding.productId)
    const manualOrigin = sources.find(isExpertiseMerchandiseRecordOrigin)
    const copy = manualOrigin ? decodeStored(manualOrigin).copy : platformDescription
    return [
      ...collectedFacts.map(({ label, value }) => label + '：' + value),
      ...(copy.trim() ? [copy.trim()] : []),
    ]
  }
  function read(storeId: string, bindingId: string): ExpertiseMerchandiseRecord {
    options.assertActive()
    const binding = assertTie(storeId, bindingId)
    const sources = repo.listSources({ storeId, bindingId }).filter((source) => originShown(source))
    const current = manual(binding)
    const {
      platformTitle: platformHeading,
      platformDescription,
      collectedFacts,
    } = platformFrame(sources, binding.productId)
    const images = merchandiseReferencePicturePreviews(repo, binding)
      .slice(0, expertiseMerchandiseRecordGalleryCap)
      .map(({ assetId, label, locations }) => describePicture(repo, assetId, label, locations))
    const canonical = repo.getCanonical(binding.canonicalId)!
    return {
      canonical,
      binding,
      title: binding.title || platformHeading || canonical.title,
      productId: binding.productId,
      storeId: binding.storeId,
      copy: current ? current.stored.copy : platformDescription,
      collectedFacts,
      copySource: current ? 'manual' : platformDescription ? 'platform' : 'empty',
      specifications: current?.stored.specifications ?? '',
      manualPrice: current?.stored.price ?? '',
      notes: current?.stored.notes ?? '',
      manualSourceId: current?.source.id ?? null,
      manualSourceRevision: current?.source.revision ?? null,
      images,
      knowledgePoints: repo.productKnowledgePoints(binding),
      knowledge: repo.productKnowledgeCounts(binding),
      platformPrice: repo.productPlatformPrice(binding, true),
      sources: {
        count: sources.length,
        kinds: [...new Set(sources.map((source) => source.kind))],
      },
    }
  }

  async function save(raw: unknown): Promise<ExpertiseMerchandiseRecord> {
    const value = expertiseMerchandiseRecordPersistSchema.parse(raw)
    return repo.transaction(() => {
      const binding = assertTie(value.storeId, value.bindingId)
      assertTieRevisionNo(binding, value.expectedBindingRevision)
      const current = manual(binding)
      assertManualExpectation(
        current,
        value.expectedManualSourceId,
        value.expectedManualSourceRevision,
      )
      const assetIds = current?.stored.imageAssetIds ?? []
      const stored = expertiseMerchandiseRecordStoredSchema.parse({
        version: 1,
        title: current?.stored.title,
        specifications: value.specifications ?? current?.stored.specifications,
        price: value.manualPrice.trim(),
        notes: value.notes,
        copy: value.copy,
        imageAssetIds: assetIds,
      })
      repo.saveSource({
        ...(current ? { id: current.source.id, expectedRevision: current.source.revision } : {}),
        kind: 'manual',
        storeId: value.storeId,
        bindingId: value.bindingId,
        label: expertiseMerchandiseRecordOriginTag,
        text: JSON.stringify(stored),
        locator: {},
        assetIds,
      })
      // Preserve historical manual data without allowing it to override the store title.
      return read(value.storeId, value.bindingId)
    })
  }
  return { read, save, replyContext: answerFrame }
}
