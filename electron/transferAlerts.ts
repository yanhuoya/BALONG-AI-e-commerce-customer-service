import fs from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { z } from 'zod'
import type { Dialog } from '../src/shared/contracts/backend'

const recordSchema = z.object({
  storeId: z.string(),
  uid: z.string(),
  resumed: z.boolean().optional(),
  pending: z.boolean(),
  inHandoff: z.boolean(),
  since: z.number(),
  anchor: z.string(),
})
type Record2 = z.infer<typeof recordSchema>
type Notice = Dialog['messages'][number]

function noticeTokenKey(m: Notice) {
  return (
    m.msgId ||
    createHash('sha256')
      .update(JSON.stringify([m.from, m.ts, m.content]))
      .digest('hex')
  )
}

/** 闲鱼同一个时间标签下的消息仅有组内顺序，页面时钟可能早于实际接手时间。 */
function laterInGroup(message: Notice, anchor: string) {
  if (!anchor.startsWith('xy:')) return false
  const previous = /^(.*)#(\d+)$/.exec(anchor)
  const current = /^(.*)#(\d+)$/.exec(message.msgId ?? '')
  return Boolean(
    previous && current && previous[1] === current[1] && Number(current[2]) > Number(previous[2]),
  )
}

export class TransferAlerts {
  private readonly file: string
  private entries = new Map<string, Record2>()
  private preserveOriginal = false
  constructor(
    dir: string,
    private readonly now = Date.now,
  ) {
    this.file = path.join(dir, 'handoff-alerts-v1.json')
    if (!fs.existsSync(this.file)) return
    try {
      const rows = z.array(recordSchema).parse(JSON.parse(fs.readFileSync(this.file, 'utf8')))
      this.entries = new Map(rows.map((row) => [JSON.stringify([row.storeId, row.uid]), row]))
    } catch {
      this.preserveOriginal = true
      console.warn('转人工预警记录无法读取，将根据已知会话重建')
    }
  }

  private save(entries: Map<string, Record2>) {
    if (this.preserveOriginal) {
      fs.copyFileSync(this.file, this.file + '.backup-' + Date.now())
      this.preserveOriginal = false
    }
    fs.writeFileSync(this.file + '.tmp', JSON.stringify([...entries.values()]), { mode: 0o600 })
    fs.renameSync(this.file + '.tmp', this.file)
    this.entries = entries
  }

  resume(storeId: string, uid: string) {
    const next = new Map(this.entries)
    const key = JSON.stringify([storeId, uid])
    next.set(key, {
      storeId,
      uid,
      pending: false,
      resumed: true,
      inHandoff: false,
      since: this.now(),
      anchor: '',
    })
    this.save(next)
  }

  removeStore(storeId: string) {
    const next = new Map([...this.entries].filter(([, row]) => row.storeId !== storeId))
    if (next.size !== this.entries.size) this.save(next)
  }

  sync(
    conversations: Dialog[],
    event?: {
      type?: unknown
      storeId?: unknown
      uid?: unknown
      ts?: unknown
      manual?: unknown
      from?: unknown
    },
    previousRecord?: (c: Dialog) => number | undefined,
  ) {
    const next = new Map(this.entries)
    let changed = false
    for (const c of conversations) {
      const key = JSON.stringify([c.storeId, c.uid]),
        old = next.get(key)
      const handoff = c.status === 'handoff'
      const e = event?.storeId === c.storeId && event.uid === c.uid ? event : undefined
      const transfer = e?.type === 'reply:transfer' || e?.type === 'reply:needs-manual'
      let updated = old
      const last = c.messages.at(-1)
      const proofAt = previousRecord?.(c)
      const previous = proofAt !== undefined && (!old || proofAt > old.since) ? proofAt : undefined
      if (transfer || (handoff && !old?.inHandoff) || previous !== undefined) {
        if (!old?.pending || previous !== undefined || transfer)
          updated = {
            storeId: c.storeId,
            uid: c.uid,
            pending: true,
            inHandoff: handoff,
            since: previous ?? this.now(),
            anchor: last && previous === undefined ? noticeTokenKey(last) : '',
          }
      }
      if (updated && !updated.resumed) {
        const anchorCatalogIndex = updated.anchor
          ? c.messages.findIndex((m) => noticeTokenKey(m) === updated!.anchor)
          : -1
        for (const m of c.messages.slice(anchorCatalogIndex + 1)) {
          if (
            m.ts <= updated.since &&
            !(anchorCatalogIndex >= 0 && laterInGroup(m, updated.anchor))
          )
            continue
          const pending = m.from === 'buyer' && handoff
          if ((m.from === 'seller' || pending) && pending !== updated.pending) {
            updated = {
              ...updated,
              pending,
              since: Math.max(updated.since, m.ts),
              anchor: noticeTokenKey(m),
            }
          }
        }
        const confirmed =
          e?.type === 'reply:sent' ||
          (e?.type === 'message:in' && e.manual === true && e.from === 'seller')
        if (updated.pending && confirmed && typeof e?.ts === 'number' && e.ts >= updated.since)
          updated = {
            ...updated,
            pending: false,
            since: e.ts,
            anchor: last ? noticeTokenKey(last) : '',
          }
      }
      if (updated && updated.inHandoff !== handoff) updated = { ...updated, inHandoff: handoff }
      if (updated && updated !== old) {
        next.set(key, updated)
        changed = true
      }
    }
    if (changed) this.save(next)
  }

  status(c: Dialog) {
    const row = this.entries.get(JSON.stringify([c.storeId, c.uid]))
    return row && !row.resumed ? (row.pending ? 'pending' : 'replied') : undefined
  }
}
