// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'
import { AssessConsole, type SendProposal } from '../electron/assessConsole'
import { SendModeAuthorizations } from '../electron/sendModeAuthorizations'
import { packUpLogRows } from '../src/modules/auxiliary/dialogLogs'
import { emptyStill } from '../src/shared/contracts/backend'
import { logRecordSchema, type ShopSendMode } from '../src/shared/contracts/assess'

const cleanup: Array<() => void> = []
afterEach(() => cleanup.splice(0).forEach((discard2) => discard2()))

function fixture(initial: ShopSendMode = 'review', changed = () => {}) {
  const state = emptyStill()
  const mode = { mode: initial, revision: 1 }
  const messages = [{ from: 'buyer' as const, content: '何时发货？', ts: 100, msgId: 'm1' }]
  state.stores.push({
    id: 'shop-a',
    storeName: '模拟甲店',
    platform: 'sim-local',
    group: '',
    aiEnabled: true,
    runtime: { open: true, online: true },
  })
  state.conversations.push({
    storeId: 'shop-a',
    uid: 'buyer',
    name: '测试买家',
    status: 'pending',
    messages,
  })
  const skimMode = () => ({ ...mode })
  const review = new AssessConsole(() => state, changed, undefined, { readMode: skimMode })
  const permits = new SendModeAuthorizations(skimMode)
  cleanup.push(() => {
    review.dispose()
    permits.dispose()
  })
  const proposal: SendProposal = {
    storeId: 'shop-a',
    uid: 'buyer',
    text: '今天发货。',
    thread: [...messages],
    isCurrent: () => true,
    getHistory: async () => ({ known: true, messages: [...messages] }),
  }
  return { review, permits, proposal, mode, messages, store: state.stores[0]! }
}

it('审核模式在明确确认后仅放行一次，状态等待平台回执', async () => {
  const { review, permits, proposal } = fixture()
  const decision = permits.authorize(proposal, () => review.propose(proposal))
  const [row] = review.snapshot().replies
  expect(row.status).toBe('pending')
  expect(permits.consume(proposal.storeId, proposal.uid, proposal.text)).toBeUndefined()

  await review.decide({ id: row.id, approve: true })
  await expect(decision).resolves.toBe(true)
  expect(review.snapshot().replies[0].status).toBe('sending')
  expect(permits.consume('shop-b', proposal.uid, proposal.text)).toBeUndefined()
  expect(permits.consume(proposal.storeId, proposal.uid, '不同正文')).toBeUndefined()
  expect(permits.consume(proposal.storeId, proposal.uid, proposal.text)?.()).toBe(true)
  expect(permits.consume(proposal.storeId, proposal.uid, proposal.text)).toBeUndefined()
  await expect(review.decide({ id: row.id, approve: true })).rejects.toThrow(/重复|失效/)
})

it('买家有新消息时旧候选即使被确认也作废', async () => {
  const { review, proposal, messages } = fixture()
  const decision = review.propose(proposal)
  const [row] = review.snapshot().replies
  messages.push({ from: 'buyer', content: '请等一下', ts: 101, msgId: 'm2' })

  await expect(review.decide({ id: row.id, approve: true })).rejects.toThrow()
  await expect(decision).resolves.toBe(false)
  expect(review.snapshot().replies[0].status).toBe('expired')
  expect(proposal.retryNewMessage).toBe(true)
})

it('取消候选后无法用原确认编号再次放行', async () => {
  const { review, permits, proposal } = fixture()
  const decision = permits.authorize(proposal, () => review.propose(proposal))
  const [row] = review.snapshot().replies

  await review.decide({ id: row.id, approve: false })
  await expect(decision).resolves.toBe(false)
  expect(review.snapshot().replies[0].status).toBe('rejected')
  expect(permits.consume(proposal.storeId, proposal.uid, proposal.text)).toBeUndefined()
  await expect(review.decide({ id: row.id, approve: true })).rejects.toThrow(/重复|失效/)
})

it('自动发送通过会话复核后可放行，切回审核立即撤销排队许可', async () => {
  const { review, permits, proposal, mode } = fixture('auto')
  await expect(permits.authorize(proposal, () => review.propose(proposal))).resolves.toBe(true)
  const guard = permits.consume(proposal.storeId, proposal.uid, proposal.text)
  expect(guard?.()).toBe(true)
  mode.mode = 'review'
  mode.revision++
  expect(guard?.()).toBe(false)
  mode.mode = 'auto'
  mode.revision++
  expect(guard?.()).toBe(false)
})

it('离线时记录候选对应的店铺与实际检查结果，恢复在线不重发旧候选', async () => {
  const { review, proposal, store, messages } = fixture()
  const decision = review.propose(proposal)
  const [candidate] = review.snapshot().replies
  store.runtime.online = false
  store.runtime.authenticated = true
  messages.push({ from: 'buyer', content: '买家补充', ts: 101, msgId: 'm2' })
  await expect(review.decide({ id: candidate.id, approve: true })).rejects.toThrow(
    '开始发送复核时，「模拟甲店」的平台聊天连接未就绪',
  )
  await expect(decision).resolves.toBe(false)
  store.runtime.online = true
  const [result] = review.snapshot().replies
  expect(result.status).toBe('expired')
  expect(result.reason).toContain('恢复在线后请查看该买家的最新消息')
  expect(proposal.retryNewMessage).toBe(true)
})

it('等待确认时记录导致候选失效的状态，恢复在线后仍能导出当时的诊断', async () => {
  vi.useFakeTimers()
  try {
    const { review, proposal, store } = fixture()
    const decision = review.propose(proposal)
    store.runtime.authenticated = true
    store.runtime.online = false
    await vi.advanceTimersByTimeAsync(500)
    await expect(decision).resolves.toBe(false)
    store.runtime.online = true

    const row = logRecordSchema.parse(review.snapshot().logs.find((log) => log.kind === '候选失效'))
    expect(row.reviewFailure).toMatchObject({
      code: 'platform_chat_not_ready',
      stage: '等待确认时',
      observed: { online: false, open: true, authenticated: true, aiEnabled: true },
    })
    expect(row.reviewFailure?.rule).toContain('平台聊天在线状态为 false')
    expect(JSON.parse(packUpLogRows([row])).reviewFailure).toEqual(row.reviewFailure)
  } finally {
    vi.useRealTimers()
  }
})

it.each([true, false])('复检期间保留候选，复检结果 online=%s 后决定是否作废', async (online) => {
  vi.useFakeTimers()
  try {
    const { review, proposal, store } = fixture()
    const getHistory = vi.spyOn(proposal, 'getHistory')
    const decision = review.propose(proposal)
    const [candidate] = review.snapshot().replies
    store.runtime.authenticated = true
    store.runtime.online = false
    store.runtime.connectionRechecking = true

    review.sync()
    await vi.advanceTimersByTimeAsync(1000)
    await expect(review.decide({ id: candidate.id, approve: true })).rejects.toThrow('正在复检')
    expect(getHistory).not.toHaveBeenCalled()
    expect(review.snapshot().replies[0].status).toBe('pending')
    expect(review.snapshot().logs.at(-1)?.reviewFailure?.code).toBe(
      'platform_connection_rechecking',
    )

    store.runtime.online = online
    delete store.runtime.connectionRechecking
    await vi.advanceTimersByTimeAsync(500)
    if (online) {
      expect(review.snapshot().replies[0].status).toBe('pending')
      await review.decide({ id: candidate.id, approve: true })
      expect(getHistory).toHaveBeenCalledOnce()
      await expect(decision).resolves.toBe(true)
    } else {
      await expect(decision).resolves.toBe(false)
      expect(review.snapshot().replies[0].status).toBe('expired')
      expect(review.snapshot().logs.at(-1)?.reviewFailure?.code).toBe('platform_chat_not_ready')
    }
  } finally {
    vi.useRealTimers()
  }
})

it('确认通知触发复检时，最后一次检查仍保留候选并阻止放行', async () => {
  let onChanged = () => {}
  const { review, proposal, store } = fixture('review', () => onChanged())
  const decision = review.propose(proposal)
  const [candidate] = review.snapshot().replies
  onChanged = () => {
    if (review.snapshot().logs.at(-1)?.kind !== '确认发送') return
    onChanged = () => {}
    store.runtime.authenticated = true
    store.runtime.online = false
    store.runtime.connectionRechecking = true
  }
  await expect(review.decide({ id: candidate.id, approve: true })).rejects.toThrow('正在复检')
  expect(review.snapshot().replies[0].status).toBe('pending')
  expect(review.snapshot().logs.at(-1)?.reviewFailure?.stage).toBe('放行发送前')
  store.runtime.online = true
  delete store.runtime.connectionRechecking
  await review.decide({ id: candidate.id, approve: true })
  await expect(decision).resolves.toBe(true)
})

it('平台复检开始后仍作废已被买家新消息替代的候选', async () => {
  const { review, proposal, store, messages } = fixture()
  const decision = review.propose(proposal)
  store.runtime.authenticated = true
  store.runtime.online = false
  store.runtime.connectionRechecking = true
  messages.push({ from: 'buyer', content: '补充一条消息', ts: 101, msgId: 'm2' })
  review.sync()
  await expect(decision).resolves.toBe(false)
  expect(review.snapshot().logs.at(-1)?.reviewFailure?.code).toBe('conversation_changed')
})

it('超时失效显示实际的 10 分钟确认期限', async () => {
  vi.useFakeTimers()
  try {
    const { review, proposal } = fixture()
    const decision = review.propose(proposal)
    const [candidate] = review.snapshot().replies
    vi.setSystemTime(candidate.at + 10 * 60 * 1000 + 1)
    await expect(review.decide({ id: candidate.id, approve: true })).rejects.toThrow('超过 10 分钟')
    await expect(decision).resolves.toBe(false)
  } finally {
    vi.useRealTimers()
  }
})
