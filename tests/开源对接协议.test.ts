import { afterEach, describe, expect, it } from 'vitest'
import {
  BCP_PROTOCOL,
  failFromReason,
  isAdapterFailureReason,
  ltcpRequestSchema,
} from '../electron/open-connector/protocol'
import { LtcpServer } from '../electron/open-connector/transport'
import { buildPageHook, type PageProfile } from '../electron/open-connector/hook-source'
import { OpenPageConnector } from '../electron/open-connector/page-connector'
import type { PageSession } from '../electron/open-connector/page-session'

const testProfile: PageProfile = {
  id: 'test-platform',
  name: '测试平台',
  selectors: {
    conversationItem: '[data-lt-conversation]',
    conversationTitle: '[data-lt-title]',
    conversationUnread: '.unread',
    messageList: '[data-lt-message-list]',
    messageItem: '[data-lt-message]',
    messageText: '[data-lt-text]',
    messageSelf: '[data-from="seller"]',
    messageOther: '[data-from="buyer"]',
    messageTime: '[data-lt-time]',
    messageId: '[data-msg-id]',
    input: '[data-lt-input]',
    sendButton: '[data-lt-send]',
    imageInput: '[data-lt-image]',
    headerTitle: '[data-lt-header]',
  },
}

const buyerThread = `
  <div data-lt-message data-msg-id="m1" data-from="buyer"><span data-lt-text>在吗</span></div>
`

const secondThread = `
  <div data-lt-message data-msg-id="b1" data-from="buyer"><span data-lt-text>多少钱</span></div>
`

function mountChat(): void {
  document.body.innerHTML = `
    <div data-lt-conversation data-uid="u1" data-lt-title="买家A"><span class="unread">0</span></div>
    <div data-lt-conversation data-uid="u2" data-lt-title="买家B"><span class="unread">2</span></div>
    <div data-lt-message-list>${buyerThread}</div>
    <textarea data-lt-input></textarea>
    <button data-lt-send>发送</button>
    <input data-lt-image type="file" />
  `
  const list = document.querySelector('[data-lt-message-list]')
  const field = document.querySelector('[data-lt-input]') as HTMLTextAreaElement
  const send = document.querySelector('[data-lt-send]')
  const first = document.querySelector('[data-uid="u1"]')
  const second = document.querySelector('[data-uid="u2"]')
  first?.addEventListener('click', () => {
    if (list) list.innerHTML = buyerThread
  })
  second?.addEventListener('click', () => {
    if (list) list.innerHTML = secondThread
  })
  send?.addEventListener('click', () => {
    if (!list) return
    const node = document.createElement('div')
    node.setAttribute('data-lt-message', '')
    node.setAttribute('data-msg-id', `s-${list.children.length}`)
    node.setAttribute('data-from', 'seller')
    const text = document.createElement('span')
    text.setAttribute('data-lt-text', '')
    text.textContent = field.value
    node.appendChild(text)
    list.appendChild(node)
    field.value = ''
  })
}

class JsdomSession implements PageSession {
  readonly label = 'jsdom'
  async evaluate(expression: string): Promise<unknown> {
    return window.eval(expression) as unknown
  }
  async send(): Promise<unknown> {
    return {}
  }
  close(): void {}
}

interface HookApi {
  version: number
  ready(): boolean
  snapshot(): {
    ready: boolean
    currentUid: string
    conversations: { uid: string; unread: number }[]
  }
  sweep(options: {
    max: number
  }): Promise<{ ok: boolean; rows: { uid: string; messages: { content: string }[] }[] }>
  history(args: { uid: string; limit?: number }): { ok: boolean; messages: { content: string }[] }
  sendText(args: {
    uid: string
    text: string
    timeoutMs?: number
  }): Promise<{ ok: boolean; msgId?: string }>
  drain(): { name: string; data: unknown }[]
  sent(): { uid: string; message: { content: string } }[]
  selfTest(): { ok: boolean; checks: Record<string, number> }
}

function installHook(): HookApi {
  const source = buildPageHook(testProfile)
  window.eval(source)
  const hook = (window as unknown as { __ltHook?: HookApi }).__ltHook
  if (!hook) throw new Error('hook_missing')
  return hook
}

afterEach(() => {
  const existing = (window as unknown as { __ltHook?: { destroy?: () => void } }).__ltHook
  existing?.destroy?.()
  delete (window as unknown as { __ltHook?: unknown }).__ltHook
  document.body.innerHTML = ''
})

describe('BCP/1 协议定义', () => {
  it('请求必须带 id 与 method，params 缺省为空对象', () => {
    const parsed = ltcpRequestSchema.parse({ id: 'r1', method: 'ensure' })
    expect(parsed.params).toEqual({})
    expect(ltcpRequestSchema.safeParse({ method: 'ensure' }).success).toBe(false)
    expect(ltcpRequestSchema.safeParse({ id: '', method: 'ensure' }).success).toBe(false)
  })

  it('只有四个业务失败枚举可以透传，其他原因按 internal 上报', () => {
    expect(isAdapterFailureReason('send_unconfirmed')).toBe(true)
    expect(isAdapterFailureReason('timeout')).toBe(false)
    const reply = failFromReason('send_unconfirmed', '无回显')
    expect(reply.ok).toBe(false)
    if (!reply.ok) {
      expect(reply.error.code).toBe('send_unconfirmed')
      expect(reply.error.reason).toBe('send_unconfirmed')
    }
    const internal = failFromReason('timeout')
    if (!internal.ok) {
      expect(internal.error.code).toBe('internal')
      expect(internal.error.reason).toBeUndefined()
    }
  })
})

describe('BCP/1 传输层', () => {
  it('回环 HTTP：info 免 token，rpc 需 token，SSE 能收到事件', async () => {
    const server = new LtcpServer({
      token: 'test-token',
      handler: {
        info: () => ({
          protocol: BCP_PROTOCOL,
          hookVersion: 1,
          connector: { id: 'c1', name: 'test', version: '1.0.0' },
          platform: { id: 'test-platform', name: '测试平台', accessMode: 'client-inject' },
          capabilities: ['dom-hook'],
          startedAt: 0,
        }),
        call: async (request) => ({ ok: true, result: { method: request.method } }),
      },
    })
    const started = await server.start()
    expect(started.url.startsWith('http://127.0.0.1:')).toBe(true)

    const info = await fetch(`${started.url}/ltcp/info`)
    expect(info.status).toBe(200)
    const infoBody = (await info.json()) as { protocol: string; platform: { id: string } }
    expect(infoBody.protocol).toBe(BCP_PROTOCOL)
    expect(infoBody.platform.id).toBe('test-platform')

    const denied = await fetch(`${started.url}/ltcp/rpc`, {
      method: 'POST',
      body: JSON.stringify({ id: 'r1', method: 'ensure' }),
    })
    expect(denied.status).toBe(401)

    const accepted = await fetch(`${started.url}/ltcp/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-ltcp-token': 'test-token' },
      body: JSON.stringify({ id: 'r2', method: 'status' }),
    })
    expect(accepted.status).toBe(200)
    const acceptedBody = (await accepted.json()) as { ok: boolean; result: { method: string } }
    expect(acceptedBody.ok).toBe(true)
    expect(acceptedBody.result.method).toBe('status')

    const events = await fetch(`${started.url}/ltcp/events?token=test-token`)
    const reader = events.body?.getReader()
    expect(reader).toBeTruthy()
    const first = await reader!.read()
    expect(new TextDecoder().decode(first.value)).toContain('event: ready')

    server.publish({ id: 'e1', name: 'message', data: { uid: 'u1' }, ts: 1 })
    const second = await reader!.read()
    const chunk = new TextDecoder().decode(second.value)
    expect(chunk).toContain('event: ltcp')
    expect(chunk).toContain('"uid":"u1"')

    await reader!.cancel()
    await server.close()
  })
})

describe('开放页面 hook', () => {
  it('注入后能读会话、读买家消息并推送事件', () => {
    mountChat()
    const hook = installHook()
    expect(hook.version).toBe(1)
    expect(hook.ready()).toBe(true)

    const snapshot = hook.snapshot()
    expect(snapshot.conversations).toHaveLength(2)
    expect(snapshot.currentUid).toBe('u1')

    const history = hook.history({ uid: 'u1', limit: 10 })
    expect(history.messages.map((message) => message.content)).toContain('在吗')

    const events = hook.drain()
    expect(events.some((event) => event.name === 'message')).toBe(true)

    const selftest = hook.selfTest()
    expect(selftest.checks.conversationItem).toBe(2)
    expect(selftest.checks.input).toBe(1)
  }, 15000)

  it('发送文本以页面回显为准，不回显就是 send_unconfirmed', async () => {
    mountChat()
    const hook = installHook()

    const sent = await hook.sendText({ uid: 'u1', text: '这是开源协议回复', timeoutMs: 3000 })
    expect(sent.ok).toBe(true)

    const list = document.querySelector('[data-lt-message-list]')
    expect(list?.textContent).toContain('这是开源协议回复')

    const failure = await hook.sendText({ uid: 'u2', text: '这条不会回显', timeoutMs: 600 })
    expect(failure.ok).toBe(false)
  }, 20000)

  it('sweep 会切到未读会话取买家消息，再切回原会话', async () => {
    mountChat()
    const hook = installHook()
    const swept = await hook.sweep({ max: 4 })
    expect(swept.ok).toBe(true)
    expect(swept.rows).toHaveLength(1)
    expect(swept.rows[0].uid).toBe('u2')
    expect(swept.rows[0].messages[0].content).toBe('多少钱')
  }, 20000)
})

describe('开放页面适配器', () => {
  it('实现 Adapter Contract v2 的认领语义：认领后不再返回，release 后可再取', async () => {
    mountChat()
    installHook()
    const connector = new OpenPageConnector({
      id: 'open-test',
      platformId: 'test-platform',
      accessMode: 'client-inject',
      session: new JsdomSession(),
    })

    const ensured = await connector.ensure()
    expect(ensured.ok).toBe(true)

    const prepared = await connector.preparePending()
    expect(prepared.ok).toBe(true)

    const first = await connector.popPending()
    expect(first?.uid).toBe('u2')
    const second = await connector.popPending()
    expect(second).toBeNull()

    await connector.release('u2')
    const again = await connector.popPending()
    expect(again?.uid).toBe('u2')

    const snapshot = await connector.pendingSnapshot()
    expect(snapshot.ok).toBe(true)
    if (snapshot.ok) expect(snapshot.count).toBe(0)

    const history = await connector.conversationHistory('u1', { limit: 5 })
    expect(history.ok).toBe(true)
    if (history.ok) expect(history.messages.map((message) => message.content)).toContain('在吗')

    const sent = await connector.sendText('u1', '适配器发送', { timeoutMs: 3000 })
    expect(sent.ok).toBe(true)

    connector.dispose()
  }, 20000)

  it('没有 hook 时报 hook_not_ready，而不是假装成功', async () => {
    document.body.innerHTML = '<div>空页面</div>'
    const connector = new OpenPageConnector({
      id: 'open-test',
      platformId: 'test-platform',
      accessMode: 'client-inject',
      session: new JsdomSession(),
    })
    const ensured = await connector.ensure()
    expect(ensured.ok).toBe(false)
    if (!ensured.ok) expect(ensured.reason).toBe('hook_not_ready')
    connector.dispose()
  })
})
