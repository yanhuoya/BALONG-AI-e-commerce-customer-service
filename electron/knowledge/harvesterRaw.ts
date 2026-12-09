import type { ExpertiseVault } from './index'
import { z } from 'zod'
import {
  platformMerchandiseParticularSchema,
  type PlatformMerchandiseParticular,
} from '../../src/shared/contracts/platformMerchandise'
import type { ExpertiseOrigin, MerchandiseTie } from '../../src/shared/contracts/expertise'
import { buildExpertisePlatformMerchandise } from '../expertisePlatformMerchandise'
const stablePictureLink = (value: string) => {
  const url = new URL(value)
  for (const key of [...url.searchParams.keys()])
    if (
      /^(?:signature|sig|token|expires|x-signature|x-expires|x-oss-signature|x-oss-expires|x-oss-security-token|requestId)$/i.test(
        key,
      )
    )
      url.searchParams.delete(key)
  return url.href
}
export const harvesterRawLabels = {
  static: '平台静态资料',
  services: '平台服务与配送资料',
  images: '平台图片资料',
  imageDescriptionPrefix: '平台商品图片学习资料：',
  dynamic: '平台动态快照',
  capture: '平台采集范围',
  catalog: '平台目录快照',
} as const
export interface HarvestedPicture {
  url: string
  assetId?: string
  mimeType?: string
  error?: string
}
const placeholderDescription = '暂未进行AI训练'
const pictureSuffix = (mimeType: string | undefined) =>
  mimeType === 'image/jpeg'
    ? '.jpg'
    : mimeType === 'image/png'
      ? '.png'
      : mimeType === 'image/webp'
        ? '.webp'
        : mimeType === 'image/gif'
          ? '.gif'
          : ''
export const platformPictureOriginTag = (image: {
  group: string
  position: number
  skuId?: string
}) =>
  `${harvesterRawLabels.imageDescriptionPrefix}${image.group}:${image.position}:${image.skuId ?? ''}`
/** Raw lineage, stable learning material and time-bound SKU snapshots are separate source identities. */
export function buildHarvesterRaw(vault: ExpertiseVault) {
  const raw = buildExpertisePlatformMerchandise({
    repository: vault,
    assertActive() {},
    assertStore() {},
  })
  function save(
    binding: MerchandiseTie,
    label: string,
    text: string,
    locator: ExpertiseOrigin['locator'],
    assetIds: string[] = [],
  ) {
    const old = vault
      .listSources({ storeId: binding.storeId, bindingId: binding.id })
      .find(
        (source) =>
          source.kind === 'platform' &&
          source.label === label &&
          vault.getMetadata(`cleared-source:${source.id}`) !== '1',
      )
    return vault.saveSource({
      id: old?.id,
      expectedRevision: old?.revision,
      storeId: binding.storeId,
      bindingId: binding.id,
      kind: 'platform',
      label,
      text,
      locator,
      assetIds,
    })
  }
  function root(storeId: string, productId: string, title: string) {
    return (
      vault
        .listBindings()
        .find(
          (binding) =>
            binding.storeId === storeId && binding.productId === productId && !binding.skuId,
        ) ??
      vault.bindProduct(
        {
          storeId,
          productId,
          title,
          canonicalId: vault.saveCanonical({ title }).id,
        },
        { recollect: true },
      )
    )
  }
  return {
    write(
      storeId: string,
      input: PlatformMerchandiseParticular,
      images: HarvestedPicture[] = [],
      coverage?: { scope: string; pageCursor: string | null },
    ) {
      const detail = platformMerchandiseParticularSchema.parse(input)
      return vault.transaction(() => {
        const binding = root(storeId, detail.productId, detail.title)
        raw.upsert(storeId, detail)
        // Request query/capture metadata and price/stock must never revise static facts.
        const url = new URL(detail.sourceUrl)
        const merchandiseIdentTokenKey =
          url.origin === 'https://www.goofish.com' ? 'id' : 'goods_id'
        const locator = {
          url: `${url.origin}${url.pathname}?${merchandiseIdentTokenKey}=${encodeURIComponent(detail.productId)}`,
        }
        if (detail.listingPrice !== undefined)
          save(
            binding,
            harvesterRawLabels.dynamic,
            JSON.stringify({
              productId: detail.productId,
              price: detail.listingPrice,
              capturedAt: detail.capturedAt,
            }),
            locator,
          )
        const staticOrigin = save(
          binding,
          harvesterRawLabels.static,
          JSON.stringify({
            productId: detail.productId,
            title: detail.title,
            merchantCode: detail.merchantCode,
            description:
              detail.collectionCoverage?.description.status === 'unavailable'
                ? ''
                : detail.description,
            attributes:
              detail.collectionCoverage?.attributes.status === 'unavailable'
                ? []
                : detail.attributes,
            ...(detail.categoryPath
              ? {
                  categoryPath:
                    detail.collectionCoverage?.basic.status === 'unavailable'
                      ? []
                      : detail.categoryPath,
                }
              : {}),
            images: detail.images.map(stablePictureLink),
            skus:
              detail.skuInventoryKnown === false
                ? undefined
                : detail.skus
                    .map(({ skuId, specs, merchantCode, barcode }) => ({
                      skuId,
                      specs,
                      merchantCode,
                      barcode,
                    }))
                    .sort((a, b) => a.skuId.localeCompare(b.skuId)),
          }),
          locator,
        )
        if (detail.collectionCoverage) {
          // 发货和配送归本店商品，不进入同款共享静态来源；未核对的页面值只留原始快照供人工查看。
          const servicePayload = {
            productId: detail.productId,
            serviceCommitments:
              detail.collectionCoverage.services.status === 'unavailable'
                ? []
                : (detail.serviceCommitments ?? []),
            shipping:
              detail.collectionCoverage.shipping.status === 'unavailable'
                ? null
                : (detail.shipping ?? null),
            collectionCoverage: {
              services: detail.collectionCoverage.services,
              shipping: detail.collectionCoverage.shipping,
            },
          }
          const prior = vault
            .listSources({ storeId, bindingId: binding.id })
            .find(
              (source) =>
                source.label === harvesterRawLabels.services &&
                !source.removed &&
                vault.getMetadata(`cleared-source:${source.id}`) !== '1',
            )
          let unchanged = false
          if (prior)
            try {
              const content = JSON.parse(prior.text) as Record<string, unknown>
              delete content.capturedAt
              unchanged = JSON.stringify(content) === JSON.stringify(servicePayload)
            } catch {
              /* 旧格式重新建立可核对版本。 */
            }
          // 同值重采只更新原始快照和采集报告，不因时间戳改变使审核依据失效。
          if (!unchanged)
            save(
              binding,
              harvesterRawLabels.services,
              JSON.stringify({ ...servicePayload, capturedAt: detail.capturedAt }),
              locator,
            )
        }
        for (const sku of detail.skus) {
          if (!sku.skuId) continue
          const skuTie = vault
            .listBindings()
            .find(
              (row) =>
                row.storeId === storeId &&
                row.productId === detail.productId &&
                row.skuId === sku.skuId,
            )!
          save(
            skuTie,
            harvesterRawLabels.dynamic,
            JSON.stringify({
              productId: detail.productId,
              skuId: sku.skuId,
              price: sku.price,
              stock: sku.stock,
              capturedAt: detail.capturedAt,
            }),
            locator,
          )
        }
        if (detail.detailStatus === 'complete' && detail.skuInventoryKnown !== false) {
          for (const previousSku of vault
            .listBindings()
            .filter(
              (row) =>
                row.storeId === storeId &&
                row.productId === detail.productId &&
                row.skuId &&
                !detail.skus.some((sku) => sku.skuId === row.skuId),
            ))
            save(
              previousSku,
              harvesterRawLabels.dynamic,
              JSON.stringify({
                productId: detail.productId,
                skuId: previousSku.skuId,
                availability: 'not-listed',
                capturedAt: detail.capturedAt,
              }),
              locator,
            )
        }
        // A failed refresh is recorded separately and cannot erase previously captured bytes.
        const pictureGroups = detail.imageGroups ?? {
          carousel: [],
          detail: [],
          sku: [],
        }
        const groupRows: Array<{
          url: string
          position: number
          group: 'carousel' | 'detail' | 'sku' | 'unknown'
          skuId?: string
        }> = [
          ...pictureGroups.carousel.map((image) => ({ ...image, group: 'carousel' as const })),
          ...pictureGroups.detail.map((image) => ({ ...image, group: 'detail' as const })),
          ...pictureGroups.sku.map((image) => ({ ...image, group: 'sku' as const })),
        ]
        // Legacy detail responses retain their images, but do not guess which platform region
        // they came from. New PDD observations preserve the native group and position.
        if (!detail.imageGroups)
          groupRows.push(
            ...detail.images.map((url, index) => ({
              url,
              position: index + 1,
              group: 'unknown' as const,
            })),
          )
        const resolved = groupRows.map((row) => {
          const current = images.find(
            (image) => stablePictureLink(image.url) === stablePictureLink(row.url),
          )
          const targetTie =
            row.group === 'sku' && row.skuId
              ? (vault
                  .listBindings()
                  .find(
                    (candidate) =>
                      candidate.storeId === storeId &&
                      candidate.productId === detail.productId &&
                      candidate.skuId === row.skuId,
                  ) ?? binding)
              : binding
          const label = platformPictureOriginTag(row)
          const priorOrigin = vault
            .listSources({ storeId, bindingId: targetTie.id })
            .find((candidate) => candidate.label === label && !candidate.removed)
          const asset = current?.assetId
            ? vault.row<{ id: string; sha256: string; mimeType: string }>('assets', current.assetId)
            : null
          const suffix = pictureSuffix(asset?.mimeType)
          const imagePath =
            asset && suffix
              ? `images/${row.group === 'sku' ? `sku_${row.skuId}` : `${row.group}_${String(row.position).padStart(2, '0')}`}${suffix}`
              : null
          const failed = !asset || !imagePath || Boolean(current?.error)
          const record = {
            group: row.group,
            position: row.position,
            ...(row.skuId ? { skuId: row.skuId } : {}),
            url: stablePictureLink(row.url),
            image_path: failed ? null : imagePath,
            description: placeholderDescription,
            description_status: 'untrained',
            download_status: failed ? 'failed' : 'saved',
            ...(asset ? { assetId: asset.id, sha256: asset.sha256 } : {}),
            ...(failed ? { error: current?.error ?? '尚未取得可验证的图片字节' } : {}),
          }
          // A failed refresh remains visible in the capture report, while the last verified
          // per-image source stays intact so a transient CDN failure does not revoke evidence.
          if (!failed && asset && imagePath) {
            save(
              targetTie,
              label,
              JSON.stringify({ productId: detail.productId, image: record }),
              { url: locator.url, imageAssetId: asset.id, image: row.position },
              [asset.id],
            )
          } else if (!priorOrigin) {
            save(targetTie, label, JSON.stringify({ productId: detail.productId, image: record }), {
              url: locator.url,
              image: row.position,
            })
          }
          if (
            failed &&
            priorOrigin &&
            vault.getMetadata(`cleared-source:${priorOrigin.id}`) !== '1'
          ) {
            // 同一图片刷新失败只写采集报告；汇总来源也保留已验证字节，避免无故撤销旧图片依据。
            try {
              const previous = z
                .object({
                  productId: z.literal(detail.productId),
                  image: z.object({
                    group: z.literal(row.group),
                    position: z.literal(row.position),
                    skuId: z.string().optional(),
                    url: z.literal(stablePictureLink(row.url)),
                    image_path: z.string().min(1),
                    description: z.string(),
                    description_status: z.string(),
                    download_status: z.literal('saved'),
                    assetId: z.string(),
                    sha256: z.string(),
                  }),
                })
                .parse(JSON.parse(priorOrigin.text))
              const persistedArtifact = vault.row<{ sha256: string }>(
                'assets',
                previous.image.assetId,
              )
              if (
                previous.image.skuId === row.skuId &&
                priorOrigin.assetIds.includes(previous.image.assetId) &&
                persistedArtifact?.sha256 === previous.image.sha256
              )
                return previous.image
            } catch {
              /* 无法核验或来源地址变化时保持本次失败，不追认旧图片。 */
            }
          }
          return record
        })
        const pictureOrigin = save(
          binding,
          harvesterRawLabels.images,
          JSON.stringify({ productId: detail.productId, images: resolved }),
          locator,
          [...new Set(resolved.flatMap((image) => (image.assetId ? [image.assetId] : [])))],
        )
        save(
          binding,
          harvesterRawLabels.capture,
          JSON.stringify({
            capturedAt: detail.capturedAt,
            detailStatus: detail.detailStatus,
            detailNote: detail.detailNote,
            ...coverage,
            images: detail.images.map(
              (url) =>
                images.find((image) => image.url === url) ?? { url, error: '尚未取得图片字节' },
            ),
          }),
          locator,
        )
        return { binding, staticSource: staticOrigin, imageSource: pictureOrigin }
      })
    },
    writeList(
      storeId: string,
      item: {
        id: string
        title: string
        description: string
        specifications: string
        merchantCode?: string
        thumbnailUrl?: string
        sourceUrl: string
      },
      capturedAt: number,
      coverage?: { scope: string; pageCursor: string | null },
      images: HarvestedPicture[] = [],
    ) {
      return vault.transaction(() => {
        const binding = root(storeId, item.id, item.title)
        const thumbnailLink = item.thumbnailUrl ? stablePictureLink(item.thumbnailUrl) : undefined
        const previous = vault
          .listSources({ bindingId: binding.id })
          .find(
            (source) =>
              source.label === harvesterRawLabels.catalog &&
              !source.removed &&
              vault.getMetadata(`cleared-source:${source.id}`) !== '1',
          )
        let assetIds = images.flatMap((image) => (image.assetId ? [image.assetId] : []))
        if (!assetIds.length && thumbnailLink && previous) {
          // A failed refresh must not erase verified bytes for the same picture.
          try {
            const last = JSON.parse(previous.text) as { thumbnailUrl?: string }
            if (last.thumbnailUrl === thumbnailLink) assetIds = previous.assetIds
          } catch {
            // Legacy free-form catalog notes cannot authorize retaining an image.
          }
        }
        save(
          binding,
          harvesterRawLabels.catalog,
          JSON.stringify({
            ...item,
            ...(thumbnailLink ? { thumbnailUrl: thumbnailLink } : {}),
            capturedAt,
            detailStatus: 'partial',
            detailNote: '详情未读取；列表动态字段不作为共享静态知识',
            ...coverage,
          }),
          { url: item.sourceUrl },
          assetIds,
        )
        return binding
      })
    },
  }
}
