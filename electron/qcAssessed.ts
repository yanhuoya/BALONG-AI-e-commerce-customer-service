import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import type { Dialog, QualityMemo } from '../src/shared/contracts/backend'

type Anchor = Pick<Dialog['messages'][number], 'msgId' | 'ts'>
// 1.0.115/116 stored only a quality-record version. Retain the legacy interpretation
// until the conversation is next marked, since that data contains no first-message ID.
const marksSchema = z.record(z.string(), z.record(z.string(), z.union([z.string(), z.number()])))
type Marks = z.infer<typeof marksSchema>
const sessionTokenKey = (row: QualityMemo, first?: Anchor) =>
  first?.msgId ? 'id:' + first.msgId : first ? 'ts:' + first.ts : 'row:' + row.id

export class QcAssessed {
  private readonly file: string
  private marks: Marks
  constructor(dir: string) {
    this.file = path.join(dir, 'quality-reviewed.json')
    this.marks = fs.existsSync(this.file)
      ? marksSchema.parse(JSON.parse(fs.readFileSync(this.file, 'utf8')))
      : {}
  }
  seen(row: QualityMemo, first?: Anchor) {
    const mark = this.marks[row.storeId]?.[row.id]
    return typeof mark === 'number' ? mark === row.version : mark === sessionTokenKey(row, first)
  }
  private save(next: Marks) {
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(next), { mode: 0o600 })
    fs.renameSync(this.file + '.tmp', this.file)
    this.marks = next
  }
  markOne(row: QualityMemo, first?: Anchor) {
    const key = sessionTokenKey(row, first)
    if (this.marks[row.storeId]?.[row.id] === key) return
    this.save({ ...this.marks, [row.storeId]: { ...this.marks[row.storeId], [row.id]: key } })
  }
  mark(storeId: string, rows: QualityMemo[], firstOf?: (row: QualityMemo) => Anchor | undefined) {
    const next = { ...this.marks }
    if (rows.length) {
      next[storeId] = Object.fromEntries(
        rows
          .filter((r) => r.storeId === storeId)
          .map((r) => [r.id, sessionTokenKey(r, firstOf?.(r))]),
      )
    } else {
      if (!Object.hasOwn(next, storeId)) return
      delete next[storeId]
    }
    this.save(next)
  }
}
