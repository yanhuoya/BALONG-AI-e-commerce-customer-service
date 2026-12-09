/** Runs inside the shop document. Only use fields rendered for the conversation row. */
export function inspectXianyuChains(
  rowPicker: string,
  nickPicker: string,
  livePicker: string,
  paneNickPicker: string,
) {
  const rows = Array.from(document.querySelectorAll(rowPicker))
  const header = document.querySelector(paneNickPicker)
  const headerNick = (header?.getAttribute('title') || header?.textContent || '').trim()
  function asset(image: Element | null) {
    const src = image?.getAttribute('src')
    if (!src) return ''
    try {
      const url = new URL(src, document.baseURI)
      if (!/^https?:$/.test(url.protocol)) return ''
      return url.pathname.replace(/(\.(?:jpg|jpeg|png|webp))_.+$/i, '$1')
    } catch {
      return ''
    }
  }
  // The rendered IM row carries sessionInfo and each rendered message carries its own
  // sessionId. Reading the two independently also works for identical text and stickers.
  type Fiber = {
    memoizedProps?: { sessionInfo?: Record<string, unknown>; message?: { sessionId?: unknown } }
    key?: unknown
    return?: Fiber
  }
  function sessionId(value: unknown): string {
    if (typeof value !== 'string' && typeof value !== 'number') return ''
    return String(value)
      .trim()
      .replace(/@goofish$/, '')
  }
  function renderedSession(el: Element, message: boolean) {
    const property = Object.keys(el).find((key) => key.startsWith('__reactFiber$'))
    let node: Fiber | undefined = property ? Reflect.get(el, property) : undefined
    let rowHolder = false
    for (let depth = 0; node && depth < 26; depth++, node = node.return) {
      const props = node.memoizedProps
      if (message) {
        const id = sessionId(props?.message?.sessionId)
        if (id) return id
      } else {
        const info = props?.sessionInfo
        if (info) {
          rowHolder = true
          const id = sessionId(info.sessionId) || sessionId(info.cid)
          if (id) return id
        }
        if (rowHolder && /^\d{6,}(?:@goofish)?$/.test(String(node.key))) return sessionId(node.key)
      }
    }
    return ''
  }
  const entries = rows.map((row) => {
    const label = row.querySelector(nickPicker)
    const nick = (label?.getAttribute('title') || label?.textContent || '').trim()
    const preview = (label?.nextElementSibling?.textContent || '').trim()
    const imgs = row.querySelectorAll('img')
    const product =
      row.querySelector(
        '[class*="item-img"] img, [class*="item-pic"] img, [class*="goods-img"] img',
      ) || (imgs.length === 2 ? imgs[1]! : null)
    const photo = asset(product)
    const thread =
      row.getAttribute('data-conversation-id') ||
      row.getAttribute('data-session-id') ||
      row.getAttribute('data-cid') ||
      renderedSession(row, false)
    const link = row.querySelector('a[href*="/item?"]')
    const item = link
      ? new URL(link.getAttribute('href')!, document.baseURI).searchParams.get('id')
      : ''
    const identity = thread
      ? 'c:' + encodeURIComponent(thread)
      : item && /^\d+$/.test(item)
        ? 'i:' + item
        : photo && photo !== asset(imgs[0] || null)
          ? 'p:' + encodeURIComponent(photo)
          : ''
    return { row, nick, identity, photo, item, preview }
  })
  const pane = document.querySelector('main[class*="chat-main--"]')
  const paneLink = pane?.querySelector<HTMLAnchorElement>(
    ':scope > div > [class*="container--"] > [class^="left--"] > a[href*="/item?"]',
  )
  const panePhoto = asset(paneLink?.querySelector('img') || null)
  const paneItem = paneLink ? new URL(paneLink.href, document.baseURI).searchParams.get('id') : ''
  const messages = pane?.querySelectorAll('[class*="message-text--"]')
  const tail = messages?.length ? messages[messages.length - 1]?.textContent?.trim() : ''
  const previews: { uid: string; preview: string }[] = []
  const blocked: string[] = []
  // List virtualization can temporarily hide a namesake. Remember ambiguity for this document.
  const page = window as Window & { __balongDuplicateNicks?: Set<string> }
  const known = (page.__balongDuplicateNicks ??= new Set<string>())
  const groups = new Map<string, typeof entries>()
  for (const entry of entries) {
    const group = groups.get(entry.nick)
    if (group) {
      group.push(entry)
      known.add(entry.nick)
    } else groups.set(entry.nick, [entry])
  }
  let unsafeLive = known.has(headerNick)
  let verifiedPictureChain = ''
  const noticeSessions = new Set<string>()
  let unverifiedShownPhoto = false
  if (
    pane &&
    entries.some((entry) => entry.nick === headerNick && entry.identity.startsWith('c:'))
  ) {
    for (const bubble of Array.from(pane.querySelectorAll('[class*="message-content--"]'))) {
      const session = renderedSession(bubble, true)
      if (session) noticeSessions.add('c:' + encodeURIComponent(session))
    }
    // During a pane switch, verified text can appear before an older image
    // unmounts. Require proof for every visible photo, not just one bubble.
    for (const image of Array.from(pane.querySelectorAll('[class*="image-container--"] img'))) {
      const session = renderedSession(image, true)
      if (session) noticeSessions.add('c:' + encodeURIComponent(session))
      else unverifiedShownPhoto = true
    }
  }
  let duplicateRows = 0
  let resolvedRows = 0
  for (const entry of entries) {
    const { row, nick, identity, item, photo, preview } = entry
    if (!nick) continue
    const group = groups.get(nick)!
    const duplicate = known.has(nick)
    const qualified = !!identity && group.filter((e) => e.identity === identity).length === 1
    if (qualified) row.setAttribute('data-balong-thread', identity)
    else row.removeAttribute('data-balong-thread')
    if (duplicate || qualified) blocked.push(nick)
    if (duplicate) {
      duplicateRows++
      if (qualified) resolvedRows++
    }
    if (duplicate && !qualified) continue
    previews.push({ uid: qualified ? nick + '#' + identity : nick, preview })
    if (
      row.matches(livePicker) &&
      nick === headerNick &&
      identity.startsWith('c:') &&
      noticeSessions.size
    ) {
      unsafeLive = noticeSessions.size !== 1 || !noticeSessions.has(identity)
      if (!unsafeLive && qualified && !unverifiedShownPhoto)
        verifiedPictureChain = nick + '#' + identity
      continue
    }
    if (duplicate && row.matches(livePicker) && nick === headerNick) {
      // The selected row can change before messages from its namesake disappear.
      const conflict =
        (item && paneItem && item !== paneItem) || (photo && panePhoto && photo !== panePhoto)
      const itemConfirmed = (item && paneItem === item) || (photo && panePhoto === photo)
      const distinctPreview =
        group.length > 1 && group.filter((e) => e.preview === preview).length === 1
      unsafeLive = !!conflict || !tail || preview !== tail || !(itemConfirmed || distinctPreview)
    }
  }
  return {
    previews,
    blocked,
    unsafeActive: unsafeLive,
    duplicateRows,
    resolvedRows,
    verifiedImageThread: verifiedPictureChain,
  }
}
