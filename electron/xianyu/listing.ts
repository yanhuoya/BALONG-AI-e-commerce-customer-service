import { auditOutletSession, withOutletSheet, xianyuRecordLink } from './outletSheet'
import { z } from 'zod'
import type { WebContents } from 'electron'
import type { XianyuRelay } from './connector'

const leafCounts = z.object({
  found: z.boolean(),
  onSaleCount: z.number().int().nonnegative().nullable(),
})
const sweepOutcome = z.object({
  items: z.array(z.object({ itemId: z.string().regex(/^\d+$/), title: z.string().trim().min(1) })),
  tab: leafCounts.extend({ clicked: z.boolean() }),
})
const labels = { onSaleText: '在售', soldText: '已售出', verifiedProfile: true }
const picker3 = {
  card: {
    exact: 'a[href*="/item?"][href*="id="]',
    fallback: 'a[href^="item?"][href*="id="]',
  },
  cardTitle: {
    exact: '[class*="title" i]',
    fallback: '[title],h2,h3,[class*="desc" i],[class*="name" i]',
  },
}
const confirmLocation = (href: string, vendorIdent: string) => {
  const url = new URL(href)
  if (
    url.origin !== 'https://www.goofish.com' ||
    url.pathname !== '/personal' ||
    url.searchParams.get('userId') !== vendorIdent
  )
    throw Error('页面已离开当前闲鱼店铺，请重新读取')
}

export async function skimRecordListing(
  bridge: XianyuRelay,
  vendorIdent: string,
  beacon: AbortSignal,
) {
  const check = async () => {
    await auditOutletSession(bridge, vendorIdent, beacon)
    confirmLocation(bridge.getURL?.() ?? '', vendorIdent)
  }
  await check()
  const swept = sweepOutcome.parse(
    await bridge.invoke(
      'scanProductCards',
      {
        selectors: picker3,
        ...labels,
        sellerId: vendorIdent,
        soldNeedles: ['已售出', '已下架'],
        maxCards: 10000,
        maxRounds: 1600,
        settleMs: 500,
        idleRounds: 7,
      },
      15 * 60_000,
    ),
  )
  await check()
  const counts = leafCounts.parse(await bridge.invoke('readTabCounts', labels))
  if (
    !swept.tab.clicked ||
    !swept.tab.found ||
    !counts.found ||
    swept.tab.onSaleCount !== counts.onSaleCount
  )
    throw Error('闲鱼在售范围已变化，请重新读取')
  const items = swept.items.map(({ itemId: productId, title }) => ({ productId, title }))
  if (
    new Set(items.map((i) => i.productId)).size !== items.length ||
    (counts.onSaleCount !== null && items.length > counts.onSaleCount)
  )
    throw Error('闲鱼商品列表与在售数量不符，请重新读取')
  beacon.throwIfAborted()
  return {
    sellerId: vendorIdent,
    items,
    total: counts.onSaleCount,
    complete: items.length === counts.onSaleCount,
  }
}

export async function skimOutletListing(
  source: WebContents,
  buildRelay: (wc: WebContents) => XianyuRelay,
  vendorIdent: string,
  beacon: AbortSignal,
) {
  const url = xianyuRecordLink(vendorIdent)
  return withOutletSheet(
    source,
    buildRelay,
    url,
    (_page, bridge) => skimRecordListing(bridge, vendorIdent, beacon),
    beacon,
  )
}
