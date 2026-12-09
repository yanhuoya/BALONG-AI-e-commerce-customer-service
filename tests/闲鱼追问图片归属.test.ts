// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { inspectXianyuChains } from '../electron/xianyu/chainRows'

it('闲鱼切换聊天时，无法核对原生会话的图片会阻止旧图引用', () => {
  document.body.innerHTML =
    '<div class="row active" data-session-id="70123"><span class="nick">同名买家</span></div>' +
    '<header>同名买家</header><main class="chat-main--fixture">' +
    '<div class="message-content--fixture">先前文字</div>' +
    '<div class="message-content--fixture"><div class="image-container--fixture"><img></div></div></main>'
  try {
    const [text] = document.querySelectorAll('[class*="message-content--"]')
    const image = document.querySelector('img')!
    const assignSession = (element: Element, sessionId: string) =>
      Object.assign(element, {
        __reactFiber$fixture: { memoizedProps: { message: { sessionId } } },
      })
    assignSession(text!, '70123')
    const watch = () => inspectXianyuChains('.row', '.nick', '.active', 'header')
    expect(watch().verifiedImageThread).toBe('')
    assignSession(image, '80123')
    expect(watch().verifiedImageThread).toBe('')
    assignSession(image, '70123')
    expect(watch().verifiedImageThread).toBe('同名买家#c:70123')
  } finally {
    document.body.replaceChildren()
  }
})
