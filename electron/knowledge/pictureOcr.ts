import type { ExpertiseVault } from './vault'
import type { KnowledgeOcrPreview } from '../../src/shared/contracts/expertiseAssembly'
import { pictureParts } from './origins'
import {
  panesOcrEngine,
  recognizePanesPicture,
  decodePanesOcrOutcome,
  type PictureOcrOutcome,
} from './panesOcr'
import { harvesterRawLabels } from './harvesterRaw'

export function buildExpertisePictureOcr(options: {
  repository: ExpertiseVault
  assertActive(): void
  assertStore?(storeId: string): void
  recognize?: (bytes: Uint8Array, beacon: AbortSignal) => Promise<PictureOcrOutcome>
}) {
  const repo = options.repository,
    controllers = new Map<AbortController, string>()
  let closed = false
  const key = (id: string) => `image-ocr:${panesOcrEngine}:${id}`
  function read(id: string) {
    const cached = repo.getMetadata(key(id))
    return cached ? decodePanesOcrOutcome(cached) : undefined
  }
  return {
    read,
    async recognize(
      storeId: string,
      bindingIds: string[],
      sourceIds: string[],
      plannedPicture?: ReadonlyMap<string, readonly string[]>,
    ): Promise<KnowledgeOcrPreview> {
      if (closed) throw Error('图片识别服务已关闭')
      options.assertActive()
      options.assertStore?.(storeId)
      const bindings = [...new Set(bindingIds)].map((id) => {
        const b = repo.getBinding(id)
        if (!b?.active || b.storeId !== storeId) throw Error('识别商品不属于本店')
        return b
      })
      const sources = [...new Set(sourceIds)]
        .map((id) => {
          const s = repo.getSource(id)
          const b = s?.bindingId ? repo.getBinding(s.bindingId) : null
          if (
            !s ||
            s.removed ||
            s.storeId !== storeId ||
            !b?.active ||
            !bindings.some((x) => x.id === b.id || (!x.skuId && x.productId === b.productId))
          )
            throw Error('识别图片来源不在所选商品范围')
          return s
        })
        .filter(
          (s) =>
            (!plannedPicture || plannedPicture.has(s.id)) &&
            repo.getMetadata(`cleared-source:${s.id}`) !== '1',
        )
      const canceller = new AbortController()
      controllers.set(canceller, storeId)
      const check = () => {
        canceller.signal.throwIfAborted()
        if (closed) throw Error('图片识别服务已关闭')
        options.assertActive()
        options.assertStore?.(storeId)
        if (
          bindings.some((b) => {
            const v = repo.getBinding(b.id)
            return !v?.active || v.revision !== b.revision
          }) ||
          sources.some((s) => {
            const v = repo.getSource(s.id)
            return !v || v.removed || v.revision !== s.revision
          })
        )
          throw Error('商品或图片来源已变化，识别结果未写入')
      }
      const items: KnowledgeOcrPreview['items'] = [],
        images = new Set<string>()
      try {
        for (const source of sources) {
          // The catalog's verified thumbnail bytes are usable; its raw snapshot text is not.
          if (
            source.kind === 'platform' &&
            source.label !== harvesterRawLabels.images &&
            source.label !== harvesterRawLabels.catalog
          )
            continue
          const assetIds = source.locator.imageAssetId
            ? [source.locator.imageAssetId]
            : source.assetIds
          for (const id of [...new Set(assetIds)]) {
            if (plannedPicture && !plannedPicture.get(source.id)?.includes(id)) continue
            if (
              !repo
                .row<import('../../src/shared/contracts/expertise').ExpertiseArtifact>('assets', id)
                ?.mimeType.startsWith('image/')
            )
              continue
            images.add(id)
            if (images.size > 200) throw Error('单次识别最多200张图片，请按商品分批')
            const tiles = await pictureParts(repo.readAsset(id), source.locator, { learning: true })
            check()
            for (const tile of tiles) {
              if (items.length >= 1000) throw Error('单次识别分块过多，请按商品分批')
              const asset = repo.addAsset(
                tile.image!.bytes,
                {
                  name: 'OCR图片分块',
                  mimeType: 'image/png',
                },
                storeId,
              )
              let result = read(asset.id)
              if (!result) {
                result = await (options.recognize ?? recognizePanesPicture)(
                  tile.image!.bytes,
                  canceller.signal,
                )
                check()
                const verified = decodePanesOcrOutcome(JSON.stringify(result))
                repo.setMetadata(key(asset.id), JSON.stringify(verified))
                result = verified
              }
              check()
              items.push({
                sourceId: source.id,
                imageAssetId: id,
                tileAssetId: asset.id,
                image: source.locator.image ?? assetIds.indexOf(id) + 1,
                tile: tile.locator.tile ?? 1,
                text: result.text,
              })
            }
          }
        }
        check()
        return {
          engine: panesOcrEngine,
          images: images.size,
          characters: items.reduce((n, i) => n + i.text.length, 0),
          items,
        }
      } finally {
        controllers.delete(canceller)
      }
    },
    removeStore(storeId: string) {
      for (const [c, s] of controllers) if (s === storeId) c.abort()
    },
    dispose() {
      closed = true
      for (const c of controllers.keys()) c.abort()
      controllers.clear()
    },
  }
}
