import type { WebContents } from 'electron'
import { z } from 'zod'

const noticeReceiptSchema = z.object({
  uid: z.string().min(1).max(200),
  msgId: z.string().regex(/^\d{1,40}$/),
  ts: z.number().int().positive(),
})
const desktopReceiptSchema = noticeReceiptSchema.extend({
  channel: z.literal('desktop'),
  startedAt: z.number().int().positive(),
  statusConfirmed: z.boolean(),
})
const receiptSchema = z.discriminatedUnion('channel', [
  desktopReceiptSchema,
  noticeReceiptSchema.extend({ channel: z.literal('mobile') }),
])

export type PddManualAnswerReceipt = z.infer<typeof receiptSchema>

/** Runs in the existing merchant page. No IPC bridge or send capability is exposed. */
export function skimPddManualAnswerReceipts(): PddManualAnswerReceipt[] {
  type SheetOccasion = {
    seq: number
    uid: string
    from: string
    type: string
    content: string
    msgId: string
    ts: number
  }
  type Relay = {
    currentUid(): string
    reviewHistory(uid: string): { known: boolean; uid: string; page: string; reason?: string }
    drainEvents(input?: { sinceSeq: number }): { seq: number; events: SheetOccasion[] }
  }
  type Attempt = {
    uid: string
    page: string
    editor: HTMLElement
    text: string
    startedAt: number
    seq: number
    existingIds: Set<string>
    submitted: boolean
    lookedUp?: string
  }
  const page = window as Window & {
    __pddWeb?: Relay
    __balongManualReplyObserver?: {
      bridge: Relay
      read(): PddManualAnswerReceipt[]
      remove(): void
    }
  }
  const nomineeRelay = page.__pddWeb
  const current = page.__balongManualReplyObserver
  if (current && current.bridge === nomineeRelay) return current.read()
  current?.remove()
  if (!nomineeRelay?.currentUid || !nomineeRelay.reviewHistory || !nomineeRelay.drainEvents)
    return []
  const bridge = nomineeRelay

  const tries: Attempt[] = []
  const watchedAfter = Date.now() - 1000
  const ceilingAge = 8000
  const rowPrefix = 'middlePanel_list_'
  const editorPicker = 'textarea,[contenteditable="true"],[contenteditable="plaintext-only"]'
  const buttonPicker = 'button,[role="button"],[class*="send"],[class*="btn"]'
  const bodyPicker = '.msg-content-box,.msg-content .text,.msg-content .content'
  const tidied = (value: string) => value.replace(/\r\n?/g, '\n').normalize('NFC').trim()
  const editorWordingText = (node: HTMLElement) =>
    tidied(
      node instanceof HTMLTextAreaElement ? node.value : node.innerText || node.textContent || '',
    )
  const visible = (node: HTMLElement) =>
    node.getClientRects().length > 0 &&
    getComputedStyle(node).visibility === 'visible' &&
    !node.closest('[hidden],[aria-hidden="true"]')
  const isEditor = (node: Element | null): node is HTMLElement =>
    node instanceof HTMLElement &&
    visible(node) &&
    !node.closest('[class*="sidebar"],[class*="search"]') &&
    !node.matches(':disabled,[aria-disabled="true"]')
  let lastEditor: HTMLElement | undefined

  function dialogSheet(uid: string) {
    const history = bridge.reviewHistory(uid)
    if (history.uid !== uid || !history.page) return ''
    if (
      history.known ||
      history.reason === 'role_unconfirmed' ||
      history.reason === 'messages_not_loaded'
    )
      return history.page
    if (history.reason !== 'conversation_identity_unconfirmed') return ''
    // The full-history check also rejects unindexed notices. Confirm the active conversation
    // independently and later require the specific new seller row and its own send confirmation.
    const app = document.querySelector('#app') as
      | (Element & {
          __vue__?: {
            $store?: {
              state?: {
                selectingChatUid?: string | number
                currentUserInfo?: { userInfo?: { uid?: string | number } }
              }
            }
          }
        })
      | null
    const state = app?.__vue__?.$store?.state
    const cleanBuyerIdent = (value: unknown) =>
      String(value ?? '')
        .trim()
        .replace(/-\d+-reply$|-0-all$/g, '')
    const selected = document.querySelector(
      '.chat-item-box[data-random]:is(.active,.selected,[class*="active"])',
    )
    const liveBuyerIdent = selected?.getAttribute('data-random')?.split('-')[0]
    return cleanBuyerIdent(state?.selectingChatUid) === uid &&
      cleanBuyerIdent(state?.currentUserInfo?.userInfo?.uid) === uid &&
      (!liveBuyerIdent || liveBuyerIdent === uid)
      ? history.page
      : ''
  }
  function expire(now: number, uid: string) {
    for (let index = tries.length - 1; index >= 0; index--)
      if (tries[index].uid !== uid || now - tries[index].startedAt > ceilingAge)
        tries.splice(index, 1)
  }

  function onInput(event: Event) {
    if (!event.isTrusted) return
    const editor = event.target instanceof Element ? event.target.closest(editorPicker) : null
    if (!isEditor(editor)) return
    lastEditor = editor
    for (let index = tries.length - 1; index >= 0; index--) {
      const attempt = tries[index]
      if (!attempt.submitted && editor === attempt.editor) tries.splice(index, 1)
    }
  }

  function onFocus(event: FocusEvent) {
    const editor = event.target instanceof Element ? event.target.closest(editorPicker) : null
    if (isEditor(editor)) lastEditor = editor
  }

  function onPointerDown(event: PointerEvent) {
    if (!event.isTrusted) return
    const editor = document.activeElement?.closest(editorPicker) ?? null
    if (isEditor(editor)) lastEditor = editor
  }

  function onSend(event: MouseEvent | KeyboardEvent) {
    if (!event.isTrusted || event.defaultPrevented || !(event.target instanceof Element)) return
    const target = event.target
    let editor: HTMLElement
    if (event instanceof KeyboardEvent) {
      if (
        event.key !== 'Enter' ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.repeat ||
        event.shiftKey ||
        event.altKey
      )
        return
      const focused = target.closest(editorPicker)
      if (!isEditor(focused)) return
      editor = focused
    } else {
      if (event.button !== 0) return
      let send = target.closest<HTMLElement>(buttonPicker)
      while (
        send &&
        !/^(发送|send)(?:\s*[(（][^()（）]*[)）])?$/i.test(
          (send.innerText || send.textContent || '').trim(),
        )
      )
        send = send.parentElement?.closest<HTMLElement>(buttonPicker) ?? null
      if (!send || !visible(send) || send.matches(':disabled,[aria-disabled="true"]')) return
      const editors = Array.from(document.querySelectorAll(editorPicker)).filter(
        (node): node is HTMLElement => isEditor(node) && Boolean(editorWordingText(node)),
      )
      const focused = document.activeElement?.closest(editorPicker) ?? null
      if (isEditor(focused) && editors.includes(focused)) editor = focused
      else if (lastEditor && editors.includes(lastEditor)) editor = lastEditor
      else if (editors.length === 1) editor = editors[0]
      else return
    }
    const text = editorWordingText(editor)
    if (!text || text.length > 2000) return
    const uid = bridge.currentUid()
    if (!uid) return
    const conversation = dialogSheet(uid)
    if (!conversation) return
    const seq = bridge.drainEvents({ sinceSeq: Number.MAX_SAFE_INTEGER }).seq
    if (!Number.isSafeInteger(seq) || seq < 0) return
    const startedAt = Date.now()
    expire(startedAt, uid)
    if (tries.some((prior) => prior.text === text && startedAt - prior.startedAt < 150)) return
    if (tries.length >= 8) tries.shift()
    const existingIds = new Set(
      Array.from(document.querySelectorAll(`[id^="${rowPrefix}"]`), (row) =>
        row.id.slice(rowPrefix.length),
      ),
    )
    const attempt = {
      uid,
      page: conversation,
      editor,
      text,
      startedAt,
      seq,
      existingIds,
      submitted: false,
    }
    tries.push(attempt)
    // If the composer was left intact the shortcut/click may have been blocked by the platform.
    setTimeout(() => {
      attempt.submitted = editor.isConnected && !editorWordingText(editor)
    }, 0)
  }

  function mobileReceipts(uid: string, now: number): PddManualAnswerReceipt[] {
    if (!uid) return []
    const ids = new Set<string>()
    const contentPicker = `${bodyPicker},.msg-content .title,.good-name,.menu_item,.floor_item`
    for (const row of Array.from(document.querySelectorAll<HTMLElement>(`[id^="${rowPrefix}"]`))) {
      const id = row.id.slice(rowPrefix.length)
      if (
        !row.textContent?.includes('来自手机端') ||
        !/^\d{1,40}$/.test(id) ||
        !visible(row) ||
        row.querySelector('.robot-text,.buyer-item')
      )
        continue
      const seller = row.querySelector('.cs-item')
      const body = seller?.querySelector(bodyPicker) ?? seller?.querySelector('.msg-content')
      if (!body) continue
      // This badge appears before the bubble in message metadata, not inside message content.
      const mobile = Array.from(row.querySelectorAll<HTMLElement>('span,div,small,label,p')).some(
        (node) =>
          node.textContent?.trim() === '来自手机端' &&
          !node.closest(contentPicker) &&
          !node.querySelector(contentPicker) &&
          !node.contains(body) &&
          Boolean(node.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING) &&
          visible(node),
      )
      if (mobile) ids.add(id)
    }
    if (!ids.size || !dialogSheet(uid)) return []
    // The hook only emits seller events it has associated with the conversation and excludes robots.
    const messages = new Map<string, PddManualAnswerReceipt>()
    for (const event of bridge.drainEvents().events) {
      if (
        event.uid === uid &&
        event.from === 'seller' &&
        ids.has(event.msgId) &&
        event.ts >= Math.max(watchedAfter, now - 30_000) &&
        event.ts <= now + 1000
      )
        messages.set(event.msgId, { channel: 'mobile', uid, msgId: event.msgId, ts: event.ts })
    }
    return [...messages.values()].slice(-20)
  }

  function read(): PddManualAnswerReceipt[] {
    const now = Date.now()
    const uid = bridge.currentUid()
    const receipts = mobileReceipts(uid, now)
    expire(now, uid)
    if (!tries.length) return receipts
    const conversation = dialogSheet(uid)
    if (!conversation) return receipts
    if (tries.some((row) => row.page !== conversation)) {
      tries.length = 0
      return receipts
    }
    const { events } = bridge.drainEvents({ sinceSeq: tries[0].seq })
    const shownVendorRows = new Map<string, { text: string; statusConfirmed: boolean }>()
    for (const row of Array.from(document.querySelectorAll<HTMLElement>(`[id^="${rowPrefix}"]`))) {
      const id = row.id.slice(rowPrefix.length)
      const seller = row.querySelector<HTMLElement>('.cs-item')
      const body = seller?.querySelector<HTMLElement>(bodyPicker)
      if (!/^\d{1,40}$/.test(id) || !seller || !body || !visible(row)) continue
      // The platform's read receipt is outside the message body and appears on accepted sends.
      const conditionConfirmed = Array.from(row.querySelectorAll<HTMLElement>('span,div,p')).some(
        (node) =>
          !node.childElementCount &&
          !node.closest(bodyPicker) &&
          /^(已读|未读)$/.test((node.textContent || '').trim()) &&
          visible(node),
      )
      shownVendorRows.set(id, {
        text: tidied(body.innerText || body.textContent || ''),
        statusConfirmed: conditionConfirmed,
      })
    }
    const matches = tries.map((attempt) => {
      if (attempt.editor.isConnected && !editorWordingText(attempt.editor)) attempt.submitted = true
      const distinct = new Map<string, SheetOccasion>()
      for (const event of events) {
        if (
          event.seq > attempt.seq &&
          event.uid === uid &&
          event.from === 'seller' &&
          event.type === 'text' &&
          /^\d{1,40}$/.test(event.msgId) &&
          event.ts >= attempt.startedAt - 1000 &&
          event.ts <= now + 1000 &&
          !attempt.existingIds.has(event.msgId) &&
          shownVendorRows.get(event.msgId)?.text === attempt.text &&
          tidied(event.content) === attempt.text
        )
          distinct.set(event.msgId, event)
      }
      return [...distinct.values()]
    })
    for (let index = tries.length - 1; index >= 0; index--) {
      const attempt = tries[index]
      const [message] = matches[index]
      if (!message || now - attempt.startedAt < 1000) continue
      const newRowsWithWordingText = [...shownVendorRows].filter(
        ([id, row]) => !attempt.existingIds.has(id) && row.text === attempt.text,
      )
      if (
        attempt.submitted &&
        matches[index].length === 1 &&
        newRowsWithWordingText.length === 1 &&
        matches.filter((rows) => rows.some((row) => row.msgId === message.msgId)).length === 1
      ) {
        const conditionConfirmed = shownVendorRows.get(message.msgId)?.statusConfirmed === true
        if (conditionConfirmed || !attempt.lookedUp) {
          receipts.push({
            channel: 'desktop',
            uid,
            msgId: message.msgId,
            startedAt: attempt.startedAt,
            ts: message.ts,
            statusConfirmed: conditionConfirmed,
          })
          attempt.lookedUp = message.msgId
        }
        if (conditionConfirmed) tries.splice(index, 1)
      } else if (matches[index].length > 1 || newRowsWithWordingText.length > 1) {
        tries.splice(index, 1)
      }
    }
    return receipts
  }

  document.addEventListener('click', onSend, true)
  document.addEventListener('keydown', onSend, true)
  document.addEventListener('input', onInput, true)
  document.addEventListener('focusin', onFocus, true)
  document.addEventListener('pointerdown', onPointerDown, true)
  page.__balongManualReplyObserver = {
    bridge,
    read,
    remove() {
      document.removeEventListener('click', onSend, true)
      document.removeEventListener('keydown', onSend, true)
      document.removeEventListener('input', onInput, true)
      document.removeEventListener('focusin', onFocus, true)
      document.removeEventListener('pointerdown', onPointerDown, true)
    },
  }
  return []
}

function isPddChatSheet(url: string) {
  const parsed = URL.parse(url)
  return (
    parsed?.origin === 'https://mms.pinduoduo.com' &&
    parsed.pathname === '/chat-merchant/index.html'
  )
}

export function watchPddManualAnswer(
  adapter: object,
  getSheet: () => WebContents | null | undefined,
  eligible: (receipt: PddManualAnswerReceipt) => boolean,
  confirmed: (receipt: PddManualAnswerReceipt) => void,
) {
  const drain: unknown = Reflect.get(adapter, 'drainEvents')
  const history: unknown = Reflect.get(adapter, 'conversationHistory')
  if (typeof drain !== 'function' || typeof history !== 'function') return
  const script = `(${skimPddManualAnswerReceipts.toString()})()`
  const historySchema = z.object({
    ok: z.literal(true),
    messages: z.array(z.object({ msgId: z.string(), from: z.string() })),
  })
  let verifying = false
  const verify = async (
    page: WebContents,
    receipts: z.infer<typeof desktopReceiptSchema>[],
    uid: string,
  ) => {
    verifying = true
    try {
      // Local bubbles can appear before delivery. Only platform history can confirm their IDs.
      const result = historySchema.safeParse(
        await Reflect.apply(history, adapter, [uid, { limit: 20 }]),
      )
      if (
        !result.success ||
        page !== getSheet() ||
        page.isDestroyed() ||
        !isPddChatSheet(page.getURL())
      )
        return
      const vendorIds = new Set(
        result.data.messages
          .filter((message) => message.from === 'seller')
          .map(({ msgId }) => msgId),
      )
      for (const receipt of receipts)
        if (vendorIds.has(receipt.msgId) && eligible(receipt)) confirmed(receipt)
    } catch {
      // Unavailable platform history leaves the source unconfirmed.
    } finally {
      verifying = false
    }
  }
  Reflect.set(adapter, 'drainEvents', async (...args: unknown[]) => {
    const result: unknown = await Reflect.apply(drain, adapter, args)
    try {
      const page = getSheet()
      if (!page || page.isDestroyed() || !isPddChatSheet(page.getURL())) return result
      const receipts = z
        .array(receiptSchema)
        .max(28)
        .parse(await page.executeJavaScript(script))
        .filter(eligible)
      if (page !== getSheet() || page.isDestroyed() || !isPddChatSheet(page.getURL())) return result
      const pending: z.infer<typeof desktopReceiptSchema>[] = []
      for (const receipt of receipts) {
        if (receipt.channel === 'mobile' || receipt.statusConfirmed) confirmed(receipt)
        else pending.push(receipt)
      }
      const uid = pending[0]?.uid
      if (uid && !verifying && pending.every((receipt) => receipt.uid === uid))
        void verify(page, pending, uid)
    } catch {
      // Navigation or missing source evidence must not interrupt the message monitor.
    }
    return result
  })
}
