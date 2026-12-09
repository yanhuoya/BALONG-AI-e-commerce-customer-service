// @vitest-environment node
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import {
  conversationOriginLabel,
  conversationSide,
  isPlatformNoticeText,
  withDialogBirthplace,
} from '../src/shared/contracts/dialogNotice'

const text = (content: string, extra: Record<string, unknown> = {}) => ({
  from: 'buyer' as const,
  type: 'text' as const,
  content,
  ts: 1,
  ...extra,
})

it('平台机器人无答案提示按平台文案识别，归平台提醒并居中显示', () => {
  const message = '机器人未找到对应的回复，点击添加'
  expect(isPlatformNoticeText(message)).toBe(true)
  // 平台把它挂在买家角色下，也不能算买家发言。
  const notice = withDialogBirthplace(text(message))
  expect(notice.origin).toBe('platform-notice')
  expect(conversationOriginLabel(notice)).toBe('平台提醒')
  expect(conversationSide(notice)).toBe('system')
})

it('其它平台提示同样居中，正常买家文字不受影响', () => {
  for (const message of [
    '机器人反复出现相同的答案内容，请人工及时跟进',
    '当前机器人回复可能不充分，请您核实并按需补充',
    '平台已帮您梳理售后问题，以便您更好地解决',
    '消费者近期咨询过重要售后问题，机器人担心回答不好，本次会话机器人不再回复，请及时跟进',
    '平台暂时介入，为消费者提供售后方案',
  ])
    expect(conversationSide(withDialogBirthplace(text(message)))).toBe('system')
  for (const message of ['这个螺丝是需要角磨机锯折么？', '机器人未找到对应的回复', '对'])
    expect(isPlatformNoticeText(message)).toBe(false)
  expect(conversationSide(withDialogBirthplace(text('这个螺丝是需要角磨机锯折么？')))).toBe('buyer')
})

it('本店发送的回复落在右侧：AI、人工、手机端人工一致', () => {
  const ai = withDialogBirthplace({ ...text('是的'), from: 'seller', replySource: 'ai' })
  const human = withDialogBirthplace({ ...text('对'), from: 'seller', replySource: 'human' })
  const mobile = withDialogBirthplace({
    ...text('对'),
    from: 'seller',
    replySource: 'human',
    replyChannel: 'mobile',
  })
  expect(ai.origin).toBe('balong')
  expect(human.origin).toBe('human')
  expect(mobile.origin).toBe('human')
  for (const message of [ai, human, mobile]) expect(conversationSide(message)).toBe('seller')
  expect(conversationOriginLabel(mobile)).toBe('手机端人工发送')
  // 平台把本店回复标成买家角色时，以发送回执为准仍显示在右侧。
  const mislabeled = withDialogBirthplace({ ...text('对'), from: 'buyer', replySource: 'human' })
  expect(conversationSide(mislabeled)).toBe('seller')
})

it('对话详情的左右分栏类名与样式选择器一致', () => {
  const source = readFileSync(
    new URL('../src/modules/quality/components/QcTurns.vue', import.meta.url),
    'utf8',
  )
  expect(source).toContain(`:class="'turn-' + conversationSide(m)"`)
  for (const side of ['seller', 'system']) expect(source).toContain(`.qcTurns .turn-${side} {`)
  expect(source).not.toMatch(/\.turnSeller|\.turnSystem/)
})
