import { describe, expect, it } from 'vitest'
import {
  REPLY_CONTEXT_MAX_AGE_MS,
  freshReplyContextValue,
  mergeReplyContext,
  parseReplyContext,
  replyContextField,
  staleReplyContextKeys,
  summarizeReplyContext,
  type ReplyContext,
} from '../src/shared/contracts/replyContext'
import { replyContextFromReply, withReplyContext } from '../electron/replyContextFrame'

const at = 1_765_000_000_000

const reviewContext = {
  purpose: 'reply',
  storeId: 'store-1',
  uid: 'uid-9',
  productId: '880011',
  goodsTitle: '纯棉短袖 T 恤',
  skuId: 'sku-3',
  buyerName: '买家甲',
  buyerMessage: '这个有 XL 吗',
}

describe('回复上下文协议表：组装', () => {
  it('只处理 reply 用途，训练与试问不产出业务上下文', () => {
    expect(replyContextFromReply({ reviewContext: { purpose: 'training' }, now: at })).toBeUndefined()
    expect(replyContextFromReply({ reviewContext: { purpose: 'trial' }, now: at })).toBeUndefined()
    expect(replyContextFromReply({ reviewContext: null, now: at })).toBeUndefined()
  })

  it('页面来源的字段一律标 low，并带上采集时刻', () => {
    const context = replyContextFromReply({ reviewContext, orderId: '22001', now: at })
    expect(context?.buyerMessage).toEqual({
      value: '这个有 XL 吗',
      source: 'pending-row',
      capturedAt: at,
      confidence: 'low',
    })
    expect(context?.currentGoodsId?.value).toBe('880011')
    expect(context?.orderId?.value).toBe('22001')
    expect(context?.skuId?.value).toBe('sku-3')
  })

  it('图片触发消息用占位文本并记下触发类型', () => {
    const context = replyContextFromReply({
      reviewContext: { ...reviewContext, buyerMessage: '[图片]' },
      now: at,
    })
    expect(context?.buyerMessage?.value).toBe('[图片]')
    expect(context?.observed?.triggerIsImage).toBe(true)
  })

  it('空值与缺失字段不产出键，避免把"没有"写成"空字符串是事实"', () => {
    const context = replyContextFromReply({
      reviewContext: { purpose: 'reply', storeId: 'store-1', buyerMessage: '   ', buyerName: '' },
      now: at,
    })
    expect(context).toBeUndefined()
  })

  it('工作线程单独给出的商品标题可作为兜底，但不覆盖页面值', () => {
    const fallback = replyContextFromReply({
      reviewContext: { purpose: 'reply', storeId: 'store-1', buyerMessage: '在吗' },
      goodsTitle: '工作线程标题',
      now: at,
    })
    expect(fallback?.currentGoods?.value).toBe('工作线程标题')
    const page = replyContextFromReply({
      reviewContext: reviewContext,
      goodsTitle: '工作线程标题',
      now: at,
    })
    expect(page?.currentGoods?.value).toBe('纯棉短袖 T 恤')
  })

  it('记录归档条数与历史可用性，供质检区分"没有历史"和"读不到历史"', () => {
    const context = replyContextFromReply({
      reviewContext,
      now: at,
      archiveMessages: 12,
      platformHistoryKnown: false,
    })
    expect(context?.observed).toEqual({ archiveMessages: 12, platformHistoryKnown: false })
  })
})

describe('回复上下文协议表：时效与可信度', () => {
  const context: ReplyContext = {
    currentGoods: replyContextField('纯棉短袖 T 恤', 'pending-row', at, 'low'),
    orderId: replyContextField('22001', 'local-archive', at, 'high'),
  }

  it('窗口内可取值，超过 60 秒即失效', () => {
    expect(freshReplyContextValue(context, 'orderId', at + 1000)).toBe('22001')
    expect(freshReplyContextValue(context, 'currentGoods', at + REPLY_CONTEXT_MAX_AGE_MS)).toBe(
      '纯棉短袖 T 恤',
    )
    expect(freshReplyContextValue(context, 'currentGoods', at + REPLY_CONTEXT_MAX_AGE_MS + 1)).toBe(
      undefined,
    )
  })

  it('报价场景要求 high 时，页面来源的值不可用', () => {
    expect(freshReplyContextValue(context, 'currentGoods', at + 1000, { requireHigh: true })).toBe(
      undefined,
    )
    expect(freshReplyContextValue(context, 'orderId', at + 1000, { requireHigh: true })).toBe('22001')
  })

  it('采集时刻晚于当前时刻的值判为不可信，不静默采用', () => {
    expect(freshReplyContextValue(context, 'orderId', at - 1)).toBeUndefined()
    expect(freshReplyContextValue(context, 'orderId', Number.NaN)).toBeUndefined()
  })

  it('过期键清单只列确实过期或时刻异常的行', () => {
    expect(staleReplyContextKeys(context, at + 1000)).toEqual([])
    expect(staleReplyContextKeys(context, at + REPLY_CONTEXT_MAX_AGE_MS + 1).sort()).toEqual([
      'currentGoods',
      'orderId',
    ])
  })

  it('合并时新值必须自带来源与时刻，不继承旧时间', () => {
    const patch: ReplyContext = {
      orderId: { value: '22002', source: 'platform-history', capturedAt: at + 5000, confidence: 'low' },
    }
    const merged = mergeReplyContext(context, patch)
    expect(merged.orderId).toEqual(patch.orderId)
    expect(merged.currentGoods).toEqual(context.currentGoods)
  })

  it('摘要只含元数据，不带买家内容', () => {
    const summary = summarizeReplyContext(context, at + 2000)
    expect(summary.orderId).toEqual({ source: 'local-archive', ageMs: 2000, confidence: 'high' })
    expect(JSON.stringify(summary)).not.toContain('22001')
    expect(JSON.stringify(summary)).not.toContain('纯棉短袖')
  })

  it('补高可信字段时不覆盖已有页面值以外的键', () => {
    const extra: ReplyContext = {
      memberTag: { value: '老客', source: 'knowledge', capturedAt: at, confidence: 'high' },
    }
    const merged = withReplyContext(context, extra)
    expect(merged?.memberTag?.value).toBe('老客')
    expect(merged?.currentGoods?.value).toBe('纯棉短袖 T 恤')
    expect(withReplyContext(undefined, undefined)).toBeUndefined()
  })
})

describe('回复上下文协议表：封闭键集', () => {
  it('未知键判为不合法，说明对端协议版本不一致', () => {
    expect(
      parseReplyContext({
        orderId: { value: '1', source: 'pending-row', capturedAt: at, confidence: 'low' },
        unknownKey: { value: 'x', source: 'pending-row', capturedAt: at, confidence: 'low' },
      }),
    ).toBeUndefined()
  })

  it('合法上下文可回读', () => {
    const context = {
      buyerMessage: { value: '在吗', source: 'pending-row' as const, capturedAt: at, confidence: 'low' as const },
    }
    expect(parseReplyContext(context)?.buyerMessage?.value).toBe('在吗')
  })

  it('缺少来源、时刻或可信度任一必填项都不合法', () => {
    expect(parseReplyContext({ orderId: { value: '1', capturedAt: at, confidence: 'low' } })).toBeUndefined()
    expect(parseReplyContext({ orderId: { value: '1', source: 'pending-row', confidence: 'low' } })).toBeUndefined()
    expect(parseReplyContext({ orderId: { value: '1', source: 'pending-row', capturedAt: at } })).toBeUndefined()
  })
})
