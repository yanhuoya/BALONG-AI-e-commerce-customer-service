import { xianyuMerchandisePictureLink as imageUrl } from './pictureLink'
import type { WebContents } from 'electron'
import { z } from 'zod'
import type { XianyuRelay } from './connector'
import { auditOutletSession, withOutletSheet, xianyuItemLink } from './outletSheet'

export interface XianyuMerchandiseParticular {
  sellerId: string
  productId: string
  title: string
  description: string
  attributes: { name: string; value: string }[]
  images: string[]
  price: string | null
  sourceUrl: string
  partialNote?: string
  capturedAt: number
}

const particularFields = z.object({
  href: z.string(),
  attrs: z.array(z.object({ label: z.string(), value: z.string() })).max(60),
  images: z.array(z.string()).max(12),
  attrsPartial: z.boolean(),
  imagesPartial: z.boolean(),
})
const picker3 = {
  detailAttrRow: { exact: '[class*="item-main-info--"] [class*="labels--"] > [class*="item--"]' },
  detailAttrLabel: { exact: '[class*="label--"]' },
  detailAttrValue: { exact: '[class*="value--"]' },
  detailImage: {
    exact: '[class*="item-main-window-list-item--"] img',
    fallback: '[class*="item-main-window-carousel--"] img[class*="carouselImg--"]',
  },
}

/** Reads only the detail header and seller's item panel; feed cards and the logged-in user's nav are separate. */
export function skimParticularHeader() {
  const main = document.querySelector('[class*="item-main-info--"]')
  const vendorHeader = document.querySelector(
    '[data-spm="itemHeader"],[class*="item-user-container--"]',
  )
  const owners = new Set<string>()
  for (const el of Array.from(vendorHeader?.querySelectorAll<HTMLAnchorElement>('a[href]') ?? [])) {
    const url = new URL(el.href, location.href)
    if (url.origin === location.origin && url.pathname === '/personal') {
      const id = url.searchParams.get('userId')
      if (id) owners.add(id)
    }
  }
  const text = (node: Element | null | undefined) =>
    ((node as HTMLElement | null)?.innerText ?? node?.textContent ?? '').trim()
  const description = text(main?.querySelector('[class*="desc--"]'))
  const title =
    document.title.match(/^(.+?)[_｜|]\s*闲鱼\s*$/)?.[1]?.trim() ||
    description.split(/[\r\n]/)[0]?.slice(0, 500) ||
    ''
  const price =
    text(
      main?.querySelector(
        '[class~="price"],[class^="price--"],[class*=" price--"],[class^="priceText--"]',
      ),
    ) || null
  return {
    sellerId: owners.size === 1 ? [...owners][0] : null,
    href: location.href,
    title,
    description,
    price,
    ready: Boolean(main && title && owners.size === 1),
    unavailable: !!document.querySelector('[class*="item-main-window--"] [class*="item-status--"]'),
  }
}

export async function skimItemSheet(
  bridge: XianyuRelay,
  header: () => Promise<ReturnType<typeof skimParticularHeader>>,
  vendorIdent: string,
  productId: string,
  beacon: AbortSignal,
): Promise<XianyuMerchandiseParticular> {
  const expected = new URL('https://www.goofish.com/item')
  expected.searchParams.set('id', productId)
  const auditLink = (value: string) => {
    const url = new URL(value)
    if (
      url.origin !== expected.origin ||
      url.pathname !== expected.pathname ||
      url.searchParams.get('id') !== productId
    )
      throw Error('闲鱼商品页面已切换，请重新读取')
  }
  const validatedHeader = async () => {
    beacon.throwIfAborted()
    let data: Awaited<ReturnType<typeof header>>
    try {
      auditLink(bridge.getURL?.() ?? '')
      data = await header()
      auditLink(data.href)
    } catch (error) {
      await auditOutletSession(bridge, vendorIdent, beacon)
      throw error
    }
    if (data.sellerId && data.sellerId !== vendorIdent)
      throw Error('商品详情所属闲鱼店铺与当前店铺不一致')
    if (data.unavailable) throw Error('闲鱼商品状态已变化，请重新核对在售目录')
    return data
  }
  await auditOutletSession(bridge, vendorIdent, beacon)
  let data = await validatedHeader()
  for (let i = 0; !data.ready && i < 25; i++) {
    await new Promise((resolve) => setTimeout(resolve, 400))
    if (i % 5 === 0) await auditOutletSession(bridge, vendorIdent, beacon)
    data = await validatedHeader()
  }
  if (!data.ready) throw Error('闲鱼商品详情尚未加载完整，无法核对卖家或商品标题')
  const fields = particularFields.parse(
    await bridge.invoke('readProductDetail', { selectors: picker3, reportCoverage: true }),
  )
  auditLink(fields.href)
  await auditOutletSession(bridge, vendorIdent, beacon)
  const after = await validatedHeader()
  if (!after.ready || after.sellerId !== vendorIdent) throw Error('闲鱼商品页面已变化，请重新读取')
  if (data.title.length > 500 || data.description.length > 20000)
    throw Error('闲鱼商品文字超过可保存范围')
  const attributes = fields.attrs.map(({ label, value }) => ({
    name: label.replace(/\s+/g, ' ').trim(),
    value: value.trim(),
  }))
  const usable = fields.images.map(imageUrl)
  const images = [...new Set(usable.filter((s): s is string => !!s))]
  const missing = []
  if (fields.attrsPartial) missing.push('部分商品属性未读取')
  if (fields.imagesPartial || usable.includes(null)) missing.push('部分商品图片未读取')
  beacon.throwIfAborted()
  return {
    sellerId: vendorIdent,
    productId,
    title: data.title,
    description: data.description,
    price: data.price,
    attributes,
    images,
    sourceUrl: expected.href,
    ...(missing.length ? { partialNote: missing.join('；') } : {}),
    capturedAt: Date.now(),
  }
}

export async function skimOutletParticular(
  source: WebContents,
  buildRelay: (wc: WebContents) => XianyuRelay,
  vendorIdent: string,
  productId: string,
  beacon: AbortSignal,
) {
  if (!/^\d+$/.test(productId) || !/^\d+$/.test(vendorIdent)) throw Error('闲鱼卖家或商品编号无效')
  const url = xianyuItemLink(productId)
  return withOutletSheet(
    source,
    buildRelay,
    url,
    (page, bridge) =>
      skimItemSheet(
        bridge,
        () => page.executeJavaScript(`(${skimParticularHeader.toString()})()`),
        vendorIdent,
        productId,
        beacon,
      ),
    beacon,
  )
}
