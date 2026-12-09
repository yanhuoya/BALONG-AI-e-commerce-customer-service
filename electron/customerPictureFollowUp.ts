import type { CustomerPictureAttachment } from './customerPictureRelay'

export const customerPictureFollowUpCeilingAgeMs = 15 * 60 * 1000

type ChainNotice = CustomerPictureAttachment & {
  from: string
  type?: string
  content: string
  imageUrl?: string
}

const pictureReference =
  /(?:这|那|上一|前一|刚才发的)(?:一)?张(?:图|照片|截图)|(?:图|照片|截图)(?:里|内|中|上)|(?:之前|刚才)(?:发)?的(?:图|照片|截图)/
const shortReference =
  /(?:^|[\s，。？！；])(?:这|那|上一|前一)张(?=$|[呢吗，。？！?\s]|图|照片|截图|里|能|可以|的?[左右])/
const objectReference = /(?:左边|右边|上面|下面|中间|红色|蓝色|白色|黑色|绿色|黄色)的?(?:那个|这个)/
const ordinalReference =
  /(?:第([一二三四五六七八九1-9])张|最后一张)(?=$|[呢吗，。？！?\s]|图|照片|截图|里|能|可以|的?[左右])/g

function lastCatalogIndex(
  messages: ChainNotice[],
  matches: (message: ChainNotice, index: number) => boolean,
) {
  for (let index = messages.length - 1; index >= 0; index--)
    if (matches(messages[index]!, index)) return index
  return -1
}

export function selectCustomerPictureFollowUp(thread: ChainNotice[]) {
  const lastVendor = lastCatalogIndex(thread, (message) => message.from === 'seller')
  if (lastVendor < 1) return
  const current = thread.slice(lastVendor + 1).filter((message) => message.from === 'buyer')
  if (current.some((message) => message.type === 'image')) return
  const questions = current.filter((message) => message.type === 'text')
  const latest = questions.at(-1)
  const question = questions.map((message) => message.content).join(' ')
  const numbered = [...question.matchAll(ordinalReference)]
  const explicit =
    pictureReference.test(question) || shortReference.test(question) || numbered.length > 0
  if (!latest?.ts || (!explicit && !objectReference.test(question))) return

  const lastPicture = lastCatalogIndex(
    thread,
    (message, index) => index < lastVendor && message.from === 'buyer' && message.type === 'image',
  )
  if (lastPicture < 0) return explicit ? { status: 'missing' as const } : undefined
  const age = latest.ts - (thread[lastPicture]?.ts ?? 0)
  if (age < 0 || age > customerPictureFollowUpCeilingAgeMs)
    return explicit ? { status: 'missing' as const } : undefined
  // An unspoken reference such as “右边那个” is only usable when the preceding
  // buyer turn actually contained pictures. Explicit references may span replies.
  const firstAnswer = thread.findIndex(
    (message, index) => index > lastPicture && message.from === 'seller',
  )
  if (
    !explicit &&
    thread.slice(firstAnswer + 1, lastVendor).some((message) => message.from === 'buyer')
  )
    return
  const previousVendor = lastCatalogIndex(
    thread,
    (message, index) => index < lastPicture && message.from === 'seller',
  )
  const cutoff = latest.ts - customerPictureFollowUpCeilingAgeMs
  const olderBatch = thread
    .slice(0, Math.max(0, previousVendor))
    .some(
      (message) =>
        message.from === 'buyer' && message.type === 'image' && message.ts && message.ts >= cutoff,
    )
  if (explicit && olderBatch && !/刚才|方才|上一轮|上轮|最新/.test(question))
    return { status: 'ambiguous' as const }
  const images = thread
    .slice(previousVendor + 1, lastPicture + 1)
    .filter((message) => message.from === 'buyer' && message.type === 'image')
  const ordinals = new Set(
    numbered.map((match) => {
      if (match[0] === '最后一张') return images.length - 1
      const value = match[1]!
      return /^[1-9]$/.test(value) ? Number(value) - 1 : '一二三四五六七八九'.indexOf(value)
    }),
  )
  const index =
    ordinals.size === 1 ? [...ordinals][0]! : ordinals.size === 0 && images.length === 1 ? 0 : -1
  const image = images[index]
  if (!image) return { status: 'ambiguous' as const }
  if (!image.ts || latest.ts - image.ts > customerPictureFollowUpCeilingAgeMs)
    return { status: 'missing' as const }
  const url = image.imageUrl || image.content
  return {
    status: 'selected' as const,
    index: index + 1,
    attachment: {
      msgId: image.msgId,
      ts: image.ts,
      ...(url.startsWith('https://') ? { url } : {}),
    },
  }
}
