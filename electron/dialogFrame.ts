import { noticeSchema, type Dialog } from '../src/shared/contracts/backend'
import { pddChatPictureLink } from '../src/shared/contracts/pddChatPicture'

interface ChainEntry {
  storeId: string
  uid: string
  rowMessages: unknown[]
  history: unknown[]
}

/** 归档是平台历史接口不可用时的上下文来源；必须同时匹配店铺和买家，不能只按用户 ID 查找。 */
type DialogChainNotice = Dialog['messages'][number] & { imageUrl?: string }

export function tidyPddCustomerPicture(message: Dialog['messages'][number]) {
  const photo =
    message.from === 'buyer' && (!message.type || message.type === 'text')
      ? pddChatPictureLink(message.content)
      : undefined
  return photo ? { ...message, type: 'image' as const, content: photo } : message
}

interface DialogIdentityMarkNotice {
  from: string
  type?: string
  content: string
  msgId?: string | number
  ts?: number
}

/** 旧归档缺少原生模板字段，只匹配已核对的完整模板。 */
export function isPddPlatformNotice(
  message: Pick<DialogIdentityMarkNotice, 'from' | 'content'> &
    Pick<Dialog['messages'][number], 'replySource'>,
) {
  if (message.from === 'system') return true
  if (message.from === 'buyer' || message.replySource === 'human' || message.replySource === 'ai')
    return false
  const text = message.content.replace(/\s+/g, '')
  return (
    /^(?:\[商品\])?\[?当前用户来自商品详情页\]?$/.test(text) ||
    /^您接待过此消费者[，,]为避免插嘴[、，,]抢答[，,]机器人已暂停接待[，,](?:(?:&gt;|>){2})?点此【立即恢复接待】(?:(?:&lt;|<){2})?$/.test(
      text,
    ) ||
    /^根据相关法规[，,]禁止商家诱导消费者进行好评[。.]拼多多支持消费者根据交易的实际情况进行评价[。.]?$/.test(
      text,
    )
  )
}

/** A buyer message already read from platform history may reach the local archive after generation starts. */
export function unobservedDialogNotice(
  archive: DialogIdentityMarkNotice[],
  captured: DialogIdentityMarkNotice[],
) {
  const content = (row: DialogIdentityMarkNotice) =>
    row.type === 'image' ? '[图片]' : row.content.replace(/\r\n?/g, '\n').normalize('NFC')
  const used = new Set<number>()
  const realIdent = (id?: string | number) => !!id && !/^(dom:|st:|ts:)/.test(String(id))
  return archive
    .filter((row) => {
      const index = captured.findIndex((known, i) => {
        if (
          used.has(i) ||
          known.from !== row.from ||
          (known.type || 'text') !== (row.type || 'text') ||
          content(known) !== content(row)
        )
          return false
        if (realIdent(known.msgId) && realIdent(row.msgId))
          return String(known.msgId) === String(row.msgId)
        return Math.abs((known.ts ?? 0) - (row.ts ?? 0)) < 8000
      })
      if (index < 0) return true
      used.add(index)
      return false
    })
    .map((row) => [row.from, row.type || 'text', content(row)])
}

export function buildDialogChain(
  read: () => Dialog[],
  isPddShop: (storeId: string) => boolean = () => false,
) {
  const resolve = ({
    storeId,
    uid,
    rowMessages: rowNotice,
    history,
  }: ChainEntry): DialogChainNotice[] => {
    const archived = read().find((c) => c.storeId === storeId && c.uid === String(uid))
    const isPdd = isPddShop(storeId)
    const output: DialogChainNotice[] = []
    for (const raw of [...(archived?.messages ?? []), ...history, ...rowNotice]) {
      const parsed = noticeSchema.safeParse(raw)
      if (!parsed.success || !['buyer', 'seller'].includes(parsed.data.from)) continue
      if (isPdd && isPddPlatformNotice(parsed.data)) continue
      const rawPictureLink =
        raw && typeof raw === 'object' && !Array.isArray(raw)
          ? Reflect.get(raw, 'imageUrl')
          : undefined
      const data = isPdd ? tidyPddCustomerPicture(parsed.data) : parsed.data
      const message: DialogChainNotice = {
        ...data,
        type: data.type || 'text',
        ...(data.type === 'image' && data.from === 'buyer' && typeof rawPictureLink === 'string'
          ? { imageUrl: rawPictureLink }
          : {}),
      }
      const realIdent = (id?: string) => !!id && !/^(dom:|st:|ts:)/.test(id)
      const previous = output.find((m) => {
        if (m.from !== message.from) return false
        if (realIdent(m.msgId) && realIdent(message.msgId)) return m.msgId === message.msgId
        // DOM 与接口的临时 ID 不同；只能在短时间内合并同角色、同正文、同媒体类型的重复采集。
        return (
          m.content === message.content &&
          (m.type || 'text') === (message.type || 'text') &&
          Math.abs(m.ts - message.ts) < 8000
        )
      })
      if (previous) {
        if (!realIdent(previous.msgId) && realIdent(message.msgId)) previous.msgId = message.msgId
        if (previous.type === 'image' && !previous.imageUrl) {
          // The live message may carry its attachment only in content while the
          // archived copy with the same ID retained just an image placeholder.
          const attachment =
            message.imageUrl ||
            (message.type === 'image' && message.content.startsWith('https://')
              ? message.content
              : '')
          if (attachment) previous.imageUrl = attachment
        }
      } else output.push({ ...message })
    }
    // 不在这里截成最近 20 条；全部已保留原文交给统一的 16K/8K 压缩器计量。
    return output.sort((a, b) => a.ts - b.ts)
  }
  return Object.assign(resolve, {
    hasNewMessages: (storeId: string, uid: string, captured: DialogChainNotice[]) => {
      const current = resolve({ storeId, uid, rowMessages: [], history: [] })
      return unobservedDialogNotice(current, captured).length > 0
    },
  })
}
