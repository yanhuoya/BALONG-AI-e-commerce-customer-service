import { describe, expect, it } from 'vitest'
import {
  conversationMessageOrigins,
  dialogNoticeSchema2,
  type DialogNotice,
} from '../src/shared/contracts/backend'
import {
  conversationOriginLabel,
  blendDialogNotice,
  withDialogBirthplace,
} from '../src/shared/contracts/dialogNotice'

const archived = (from: string, msgId: string, ts: number, replySource?: 'ai' | 'human') =>
  withDialogBirthplace({ from, msgId, ts, content: '同一段消息文字', replySource })
const platform = (
  origin: 'platform-robot' | 'platform-notice',
  msgId: string,
  ts: number,
): DialogNotice => ({
  ...archived(origin === 'platform-robot' ? 'seller' : 'system', msgId, ts),
  origin,
})

describe('统一会话消息', () => {
  it('五类消息使用同一契约，无法确认来源的卖家消息保留 null', () => {
    const list = blendDialogNotice(
      [
        archived('buyer', 'buyer', 1),
        archived('seller', 'ai', 4, 'ai'),
        archived('seller', 'human', 5, 'human'),
        archived('seller', 'unconfirmed', 6),
      ],
      [platform('platform-notice', 'notice', 2), platform('platform-robot', 'robot', 3)],
    )
    const parsed = dialogNoticeSchema2.parse({
      storeId: 'shop',
      conversationId: 'buyer',
      messages: list,
    })
    expect(parsed.messages.map(({ origin }) => origin)).toEqual([
      ...conversationMessageOrigins,
      null,
    ])
    expect(conversationOriginLabel(parsed.messages.at(-1)!)).toBe('我方 · 来源未确认')
    expect(
      dialogNoticeSchema2.safeParse({
        ...parsed,
        messages: [{ ...parsed.messages[0], origin: 'invented' }],
      }).success,
    ).toBe(false)
  })

  it('相同正文的不同消息都保留，平台证据不能覆盖已确认的人工或巴龙回复', () => {
    const list = blendDialogNotice(
      [
        archived('seller', 'ai', 1, 'ai'),
        archived('seller', 'human', 2, 'human'),
        archived('seller', 'uncertain', 3),
      ],
      [
        platform('platform-robot', 'ai', 1),
        platform('platform-notice', 'human', 2),
        platform('platform-robot', 'uncertain', 3),
        platform('platform-notice', 'uncertain', 3),
      ],
    )
    expect(list.map(({ msgId, origin }) => [msgId, origin])).toEqual([
      ['ai', 'balong'],
      ['human', 'human'],
      ['uncertain', 'platform-notice'],
    ])
  })
})
