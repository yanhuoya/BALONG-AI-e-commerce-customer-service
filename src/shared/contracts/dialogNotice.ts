import type { Dialog, DialogNotice, DialogNoticeBirthplace } from './backend'

export const conversationOriginLabels = {
  buyer: '买家',
  'platform-notice': '平台提醒',
  'platform-robot': '平台机器人',
  balong: '巴龙 AI',
  human: '人工发送',
} satisfies Record<DialogNoticeBirthplace, string>
type ArchivedNotice = Dialog['messages'][number]

/**
 * 平台自己生成的提示（机器人无答案、售后介入、安全提醒等）在平台消息里会挂在买家或商家角色下，
 * 内容与本店客服无关：不能当买家发言，也不能当本店发送。
 */
const platformNoticePatterns = [
  /^机器人未找到对应的回复[，,]?点击添加$/,
  /^机器人反复出现相同的答案内容[，,]?请人工及时跟进$/,
  /^当前机器人回复可能不充分[，,]?请(?:您)?核实并按需补充$/,
  /^平台已帮您梳理售后问题[，,]?以便(?:您)?更好地解决$/,
  /^消费者近期咨询过重要售后问题[，,]?机器人担心回答不好[，,]?本次会话机器人不再回复[，,]?请及时跟进$/,
  /^平台暂时介入[，,]?为消费者提供售后方案$/,
]

/** 只按平台固定文案识别；命中后显示为中线系统提示，不参与买卖双方的问答配对。 */
export function isPlatformNoticeText(content: string) {
  const text = String(content ?? '').replace(/\s+/g, '')
  return text.length > 0 && platformNoticePatterns.some((pattern) => pattern.test(text))
}

export function withDialogBirthplace(message: ArchivedNotice): DialogNotice {
  // 已确认由本店发出的回复（AI 或人工、含手机端）以回执为准，即使平台把它标成买家角色也算我方。
  const origin = isPlatformNoticeText(message.content)
    ? 'platform-notice'
    : message.replySource === 'human'
      ? 'human'
      : message.replySource === 'ai'
        ? 'balong'
        : message.from === 'buyer'
          ? 'buyer'
          : message.from === 'system'
            ? 'platform-notice'
            : null
  return { ...message, origin }
}

/**
 * 消息落在哪一侧：平台提示居中，本店（AI 或人工、含手机端）在右，买家在左。
 * 归属按来源判定，避免平台把本店回复标成买家角色时错位。
 */
export function conversationSide(message: DialogNotice): 'buyer' | 'seller' | 'system' {
  if (isPlatformConversationMessage(message)) return 'system'
  if (message.origin === 'human' || message.origin === 'balong') return 'seller'
  if (message.origin === 'buyer') return 'buyer'
  return message.from === 'system' ? 'system' : message.from === 'buyer' ? 'buyer' : 'seller'
}

export function conversationOriginLabel(message: DialogNotice) {
  if (message.origin === 'human' && message.replyChannel === 'mobile') return '手机端人工发送'
  if (message.origin) return conversationOriginLabels[message.origin]
  return message.from === 'seller' ? '我方 · 来源未确认' : '未识别来源'
}

export function isPlatformConversationMessage(message: DialogNotice) {
  return message.origin === 'platform-notice' || message.origin === 'platform-robot'
}

const hasParticipantProof = (message: DialogNotice) =>
  message.origin === 'buyer' || message.origin === 'human' || message.origin === 'balong'

/** Inputs already belong to the same workspace, store and buyer. Reconcile exact message IDs only. */
export function blendDialogNotice(
  archived: readonly DialogNotice[],
  observed: readonly DialogNotice[],
) {
  const messages = [...archived]
  const positions = new Map<string, number>()
  messages.forEach((message, index) => {
    if (message.msgId) positions.set(message.msgId, index)
  })
  for (const message of observed) {
    const index = message.msgId ? positions.get(message.msgId) : undefined
    if (index === undefined) {
      if (message.msgId) positions.set(message.msgId, messages.length)
      messages.push(message)
      continue
    }
    const previous = messages[index]!
    if (hasParticipantProof(previous)) continue
    if (hasParticipantProof(message) || !previous.origin || message.origin === 'platform-notice') {
      messages[index] = {
        ...previous,
        from: message.from,
        origin: message.origin,
        replySource: message.replySource,
        replyChannel: message.replyChannel,
      }
    }
  }
  return messages.sort((left, right) => left.ts - right.ts)
}
