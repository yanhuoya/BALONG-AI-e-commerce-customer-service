import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { qcProofSchema, type QcProof } from '../src/shared/contracts/qcProof'
import type { ExpertiseQuotation } from '../src/shared/contracts/expertise'
import type { Dialog } from '../src/shared/contracts/backend'
import type { AnswerMerchandise } from '../src/shared/contracts/assess'
import type { SendProposal } from './assessConsole'

const hash = (...parts: unknown[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex')
const retentionMs = 32 * 86400000
interface Persisted {
  shop: string
  at: number
  evidence: QcProof
}
interface Waiting {
  shop: string
  text: string
  at: number
  evidence: QcProof
}

export class QcProofArchive {
  private readonly file: string
  private readonly pending = new Map<string, Waiting>()
  private readonly entries = new Map<string, Persisted>()
  constructor(dir: string) {
    this.file = path.join(dir, 'qc-reply-evidence-v1.json')
    try {
      if (fs.existsSync(this.file)) {
        const rows = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Record<string, Persisted>
        for (const [key, row] of Object.entries(rows)) {
          if (
            row &&
            Number.isFinite(row.at) &&
            row.at >= Date.now() - retentionMs &&
            qcProofSchema.safeParse(row.evidence).success
          )
            this.entries.set(key, row)
        }
      }
    } catch {
      console.warn('历史问答依据读取失败')
    }
  }
  private save() {
    const cutoff = Date.now() - retentionMs
    for (const [key, row] of this.entries) if (row.at < cutoff) this.entries.delete(key)
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(Object.fromEntries(this.entries)), {
      mode: 0o600,
    })
    fs.renameSync(this.file + '.tmp', this.file)
  }
  approve(
    proposal: Pick<SendProposal, 'storeId' | 'uid' | 'text' | 'traceId'>,
    citations: ExpertiseQuotation[],
    product?: AnswerMerchandise,
  ) {
    const { storeId, uid, traceId } = proposal
    const shop = hash(storeId),
      key = hash(storeId, uid)
    this.pending.delete(key)
    for (const [id, row] of this.pending) if (row.at < Date.now() - 3600000) this.pending.delete(id)
    if (!traceId) return
    const evidence: QcProof = {
      traceId,
      product,
      citations: citations
        .filter((c) => c.context.storeId === storeId)
        .map((c) => ({
          entryId: c.entryId,
          version: c.entryRevision,
          question: c.question,
          answer: c.answer,
        })),
    }
    if (evidence.product || evidence.citations.length)
      this.pending.set(key, { shop, at: Date.now(), text: hash(proposal.text), evidence })
  }
  observe(event: unknown) {
    if (!event || typeof event !== 'object') return
    const e = event as Record<string, unknown>
    if (typeof e.storeId !== 'string' || !e.uid) return
    const uid = String(e.uid),
      key = hash(e.storeId, uid),
      row = this.pending.get(key)
    if (!row) return
    if ((e.type === 'reply:review-result' && e.ok === false) || e.type === 'reply:failed')
      this.pending.delete(key)
    if (e.type !== 'reply:sent') return
    this.pending.delete(key)
    if (
      typeof e.ts !== 'number' ||
      !Number.isFinite(e.ts) ||
      row.at < Date.now() - 3600000 ||
      hash(e.text) !== row.text
    )
      return
    const id = e.msgId
      ? hash(e.storeId, uid, 'id', String(e.msgId))
      : hash(e.storeId, uid, 'event', e.ts, row.text)
    this.entries.set(id, { shop: row.shop, at: e.ts, evidence: row.evidence })
    this.save()
  }
  attach(rows: Dialog[]): Dialog[] {
    return rows.map((c) => ({
      ...c,
      messages: c.messages.map((m) => {
        if (m.from !== 'seller') return m
        const key = m.msgId
          ? hash(c.storeId, c.uid, 'id', m.msgId)
          : hash(c.storeId, c.uid, 'event', m.ts, hash(m.content))
        const recorded = this.entries.get(key)
        return recorded ? { ...m, qcEvidence: recorded.evidence } : m
      }),
    }))
  }
  removeStore(storeId: string) {
    const shop = hash(storeId)
    for (const [key, row] of this.pending) if (row.shop === shop) this.pending.delete(key)
    let changed = false
    for (const [key, row] of this.entries)
      if (row.shop === shop) {
        this.entries.delete(key)
        changed = true
      }
    if (changed) this.save()
  }
}
