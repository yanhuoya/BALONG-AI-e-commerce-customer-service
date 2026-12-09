import type { MerchandiseReferencePictureLocation } from '../contracts/expertiseAssembly'

const groupNames = {
  carousel: '主图',
  detail: '详情页',
  sku: 'SKU',
  unknown: '未分类图',
}

function pictureOrdinal(position: number) {
  if (!Number.isInteger(position) || position < 1 || position > 9999) return String(position)
  const digits = '零一二三四五六七八九'
  const units = ['', '十', '百', '千']
  let result = ''
  let pendingZero = false
  const numerals = String(position).split('')
  for (const [index, character] of numerals.entries()) {
    const value = Number(character)
    const unit = numerals.length - index - 1
    if (!value) {
      pendingZero = Boolean(result)
      continue
    }
    if (pendingZero) result += digits[0]
    if (value !== 1 || unit !== 1 || index !== 0) result += digits[value]
    result += units[unit]
    pendingZero = false
  }
  return result
}

export function productImageName(group: string | undefined, position: number | undefined) {
  const key = group === 'carousel' || group === 'detail' || group === 'sku' ? group : 'unknown'
  return position && position > 0
    ? `${groupNames[key]}第${pictureOrdinal(position)}张`
    : groupNames[key]
}

export function productImageOriginLabel(sourceLabel: string) {
  const match = /^(?:平台商品图片学习资料：)?(carousel|detail|sku|unknown):(\d+):?(.*)$/.exec(
    sourceLabel,
  )
  if (!match) return undefined
  return [productImageName(match[1], Number(match[2])), match[3] ? 'SKU ' + match[3] : '']
    .filter(Boolean)
    .join(' · ')
}

export function productImageLocationLabel(location: MerchandiseReferencePictureLocation) {
  const label = productImageName(location.kind, location.position)
  return location.kind === 'sku'
    ? [label, location.specification, `SKU ${location.skuId}`].filter(Boolean).join(' · ')
    : label
}
