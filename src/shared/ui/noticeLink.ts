export function describeNoticeLink(text: string) {
  const value = text.trim()
  if (!/^https?:\/\/[^\s]+$/i.test(value)) return null
  try {
    const url = new URL(value)
    const platform =
      url.hostname === 'mobile.yangkeduo.com' && url.pathname === '/goods.html'
        ? 'pdd-web'
        : url.hostname === 'www.goofish.com' && url.pathname === '/item'
          ? 'xianyu'
          : undefined
    const ids = platform ? url.searchParams.getAll(platform === 'pdd-web' ? 'goods_id' : 'id') : []
    const [id] = ids
    const productId =
      !url.username &&
      !url.password &&
      !url.port &&
      ids.length === 1 &&
      id &&
      /^\d{1,100}$/.test(id)
        ? id
        : undefined
    return { hostname: url.hostname, productId, platform }
  } catch {
    return null
  }
}

export function messageLinkPreview(text: string) {
  const link = describeNoticeLink(text)
  if (!link) return text
  return link.productId ? '商品链接 · ' + link.productId : '链接 · ' + link.hostname
}

export type NoticeLink = NonNullable<ReturnType<typeof describeNoticeLink>>

type LinkMerchandise = { productId?: string; title?: string; imageUrl?: string }

export function catalogIndexNoticeLinkMerchandise(
  products: readonly (LinkMerchandise | undefined)[] = [],
) {
  const byIdent = new Map<string, LinkMerchandise>()
  for (const product of products) {
    if (product?.productId) byIdent.set(product.productId, product)
  }
  return byIdent
}

export function describeNoticeLinkCard(
  link: NoticeLink,
  platform: string | undefined,
  catalog: ReadonlyMap<string, LinkMerchandise>,
  evidence: ReadonlyMap<string, LinkMerchandise>,
) {
  const id = platform === link.platform ? link.productId : undefined
  const item = id ? catalog.get(id) : undefined
  const recorded = id ? evidence.get(id) : undefined
  return {
    product: Boolean(link.productId),
    title: item?.title || recorded?.title || (link.productId ? '商品链接' : '链接'),
    detail: link.productId ? `商品编号 ${link.productId}` : link.hostname,
    images: [item?.imageUrl, recorded?.imageUrl].filter((url): url is string => Boolean(url)),
  }
}

export type NoticeLinkCardParticular = ReturnType<typeof describeNoticeLinkCard>
import { pddChatPictureLink } from '../contracts/pddChatPicture'

export function describePddCustomerPicture(
  text: string,
  platform: string | undefined,
  from: string,
  type?: string,
) {
  if (platform !== 'pdd-web' || from !== 'buyer' || (type && type !== 'text' && type !== 'image'))
    return null
  let url = pddChatPictureLink(text)
  if (!url && type === 'image') {
    try {
      const candidate = new URL(text)
      if (
        candidate.protocol === 'https:' &&
        !candidate.username &&
        !candidate.password &&
        !candidate.port &&
        !candidate.hash &&
        ['pddpic.com', 'img.yangkeduo.com', 'img.pinduoduo.com'].some(
          (host) => candidate.hostname === host || candidate.hostname.endsWith('.' + host),
        )
      )
        url = candidate.href
    } catch {
      // Invalid attachment URLs keep the non-previewable image card below.
    }
  }
  return url || type === 'image'
    ? {
        product: false,
        photo: true,
        title: '买家图片',
        detail: '图片无法预览',
        images: url ? [url] : [],
      }
    : null
}
