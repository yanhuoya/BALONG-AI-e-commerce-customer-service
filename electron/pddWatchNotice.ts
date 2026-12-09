/** Serialized into the store page. Only verified notice and robot rows are projected. */
export function skimPddWatchNotice(
  uid: string,
  isPlatformNotice: (message: { from: string; content: string }) => boolean,
) {
  if (location.origin !== 'https://mms.pinduoduo.com') return []
  type Row = Record<string, unknown>
  const obj = (value: unknown): Row => (value && typeof value === 'object' ? (value as Row) : {})
  const root = document.querySelector('#app') as
    | (Element & { __vue__?: { $store?: { state: Row } } })
    | null
  const state = root?.__vue__?.$store?.state
  if (!state) return []
  const result = new Map<
    string,
    {
      msgId: string
      content: string
      ts: number
      from: 'seller' | 'system'
      origin: 'platform-robot' | 'platform-notice'
    }
  >()
  const noticeIds = new Set<string>()
  for (const list of [
    state.todayChatList,
    state.chatList,
    state.searchChatList,
    [state.currentUserInfo],
  ]) {
    if (!Array.isArray(list)) continue
    for (const entry of list) {
      const conv = obj(entry)
      if (String(obj(conv.userInfo).uid ?? '').replace(/-\d+-reply$|-0-all$/, '') !== uid) continue
      const messages = Array.isArray(conv.messageList) ? conv.messageList.slice(-100) : []
      for (const raw of [...messages, conv.lastMessage]) {
        const m = obj(raw)
        const msgId = String(m.msg_id ?? m.msgId ?? m.message_id ?? '')
        if (!msgId || msgId.length > 200 || noticeIds.has(msgId)) continue
        const role = String(obj(m.from ?? m.sender).role ?? '')
          .trim()
          .toLowerCase()
        const template = String(m.template_name ?? '')
          .trim()
          .toLowerCase()
        const content =
          typeof m.content === 'string'
            ? m.content.slice(0, 10000)
            : String(obj(m.info).title ?? '').slice(0, 10000)
        const time = Number(m.ts ?? m.time ?? m.timestamp)
        const ts = time > 0 && Number.isFinite(time) ? (time < 1e12 ? time * 1000 : time) : 0
        // Class 2 takes precedence over class 3, even on a seller-role record or its robot-flagged summary.
        if (
          template === 'mall_robot_man_intervention_and_restart' ||
          (template === 'user_source' && Number(m.type ?? m.msg_type) === 41) ||
          /system|notice|系统/i.test(role) ||
          (!/^(user|buyer|consumer|customer|买家|顾客)$/.test(role) &&
            isPlatformNotice({ from: role, content }))
        ) {
          noticeIds.add(msgId)
          result.delete(msgId)
          if (content && ts)
            result.set(msgId, { msgId, content, ts, from: 'system', origin: 'platform-notice' })
          continue
        }
        if (!/^(mall_cs|mall|merchant|seller|cs|kefu)$/.test(role)) continue
        if (
          !(
            m.is_aut === true ||
            m.is_aut === 1 ||
            m.is_aut === '1' ||
            m.show_auto === true ||
            template.startsWith('mall_robot_') ||
            obj(m.biz_context).robot_msg_id
          )
        )
          continue
        if (content && ts)
          result.set(msgId, { msgId, content, ts, from: 'seller', origin: 'platform-robot' })
      }
    }
  }
  return [...result.values()].sort((a, b) => a.ts - b.ts).slice(-100)
}
