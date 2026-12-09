import { xianyuMerchandisePictureLink } from '../xianyu/pictureLink'
import type { XianyuConnector } from '../xianyu/connector'
import type { XianyuListingPort } from '../knowledge/xianyuListing'
import { unscrambleMerchandisePicture } from '../merchandisePictureReplyBack'

/** Only image URLs observed in this job's selected item detail are eligible for download. */
export function buildXianyuExpertisePort(
  connectorFor: (id: string) => XianyuConnector | undefined,
  tiedVendorFor: (id: string) => string | undefined,
): XianyuListingPort {
  const pictureScopes = new WeakMap<
    AbortSignal,
    {
      storeId: string
      sellerId: string
      adapter: XianyuConnector
      urls: Set<string>
    }
  >()
  function adapter(id: string) {
    const value = connectorFor(id)
    if (!value || value.authenticated() !== true) throw Error('请先打开并登录闲鱼店铺')
    return value
  }
  function auditVendor(id: string, current: XianyuConnector, vendorIdent: string) {
    if (adapter(id) !== current) throw Error('闲鱼登录状态已改变，请重新读取')
    const bound = tiedVendorFor(id)
    if (!/^\d+$/.test(vendorIdent) || (bound && /^\d+$/.test(bound) && bound !== vendorIdent))
      throw Error('闲鱼卖家身份已改变，请重新打开店铺')
  }
  return {
    available: (id) => connectorFor(id)?.authenticated() === true,
    async identity(id) {
      const current = adapter(id)
      const info = await current.identity()
      if (!info.authenticated || !info.mallId) throw Error('请先核对闲鱼店铺登录状态')
      auditVendor(id, current, info.mallId)
      return info.mallId
    },
    async read(id, beacon) {
      const current = adapter(id)
      const result = await current.readOnSaleCatalog(beacon)
      auditVendor(id, current, result.sellerId)
      return result
    },
    async detail(id, vendorIdent, productId, beacon) {
      const current = adapter(id)
      auditVendor(id, current, vendorIdent)
      const detail = await current.readOnSaleDetail(vendorIdent, productId, beacon)
      beacon.throwIfAborted()
      auditVendor(id, current, detail.sellerId)
      if (detail.sellerId !== vendorIdent || detail.productId !== productId)
        throw Error('闲鱼商品详情与当前选择不符')
      pictureScopes.set(beacon, {
        storeId: id,
        sellerId: vendorIdent,
        adapter: current,
        urls: new Set(detail.images),
      })
      return detail
    },
    async readImage({ identity, url, signal: beacon }) {
      const scope = pictureScopes.get(beacon)
      if (
        !scope ||
        scope.storeId !== identity.storeId ||
        scope.sellerId !== identity.platformStoreId ||
        !scope.urls.has(url)
      )
        throw Error('图片不属于当前闲鱼商品')
      auditVendor(scope.storeId, scope.adapter, scope.sellerId)
      const target = xianyuMerchandisePictureLink(url)
      if (!target) throw Error('闲鱼商品图片来源不受支持')
      const page = scope.adapter._wc()
      if (!page || page.isDestroyed()) throw Error('闲鱼店铺窗口已关闭')
      const deadline = AbortSignal.any([beacon, AbortSignal.timeout(20000)])
      const response = await page.session.fetch(target, {
        credentials: 'omit',
        redirect: 'error',
        signal: deadline,
      })
      try {
        const image = await unscrambleMerchandisePicture(response, (reader) => reader.read())
        deadline.throwIfAborted()
        auditVendor(scope.storeId, scope.adapter, scope.sellerId)
        return image
      } finally {
        if (!response.bodyUsed) await response.body?.cancel().catch(() => undefined)
      }
    },
  }
}
