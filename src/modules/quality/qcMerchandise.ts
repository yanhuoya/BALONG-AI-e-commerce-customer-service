import type { Dialog } from '@/shared/contracts/backend'
import type { AnswerMerchandise, ModelTrace, AnswerAssess } from '../../shared/contracts/assess'
import { describeNoticeLink } from '../../shared/ui/noticeLink'

type Notice = Dialog['messages'][number]
type MerchandiseCatalogIndex = Map<string, { at: number; product: AnswerMerchandise }[]>
const customerTokenKey = (shop: string, uid: string) => JSON.stringify([shop, uid])

export function assembleQcMerchandiseCatalogIndex(review: {
  traces: ModelTrace[]
  replies: AnswerAssess[]
}): MerchandiseCatalogIndex {
  const index: MerchandiseCatalogIndex = new Map()
  for (const row of [...review.traces.filter((t) => t.purpose === 'reply'), ...review.replies]) {
    if (!row.product?.productId && !row.product?.title) continue
    const key = customerTokenKey(row.storeId, row.uid)
    const entries = index.get(key) ?? []
    entries.push({ at: row.at, product: row.product })
    index.set(key, entries)
  }
  return index
}

export function qcDialogMerchandise(
  index: MerchandiseCatalogIndex,
  shop: string,
  uid: string,
  messages: Notice[],
  platform: string,
): AnswerMerchandise | null {
  let first = Infinity,
    last = -Infinity,
    bestAt = -Infinity,
    product: AnswerMerchandise | null = null
  let customerMerchandise: { at: number; productId: string } | undefined
  for (const message of messages) {
    first = Math.min(first, message.ts)
    last = Math.max(last, message.ts)
    if (message.qcEvidence?.product && message.ts >= bestAt) {
      bestAt = message.ts
      product = message.qcEvidence.product
    }
    if (
      message.from === 'buyer' &&
      (!customerMerchandise || message.ts >= customerMerchandise.at)
    ) {
      const link = describeNoticeLink(message.content)
      if (link?.productId && link.platform === platform)
        customerMerchandise = { at: message.ts, productId: link.productId }
    }
  }
  for (const item of index.get(customerTokenKey(shop, uid)) ?? []) {
    if (item.at >= first && item.at <= last && item.at > bestAt) {
      bestAt = item.at
      product = item.product
    }
  }
  if (
    customerMerchandise &&
    customerMerchandise.productId !== product?.productId &&
    (!product?.productId || customerMerchandise.at > bestAt)
  )
    return { productId: customerMerchandise.productId, title: '' }
  return product
}
