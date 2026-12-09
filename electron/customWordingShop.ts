import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import {
  wordingReachSchema,
  wordingLibrarySchema,
  wordingPersistSchema,
  wordingDetachSchema,
  wordingBringSchema,
  decodeWordingBring,
  type WordingReach,
  type WordingLibrary,
  type WordingPersist,
  type WordingDetach,
  type WordingBring,
} from '../src/shared/customerService/customWording'

/** Synchronous atomic writes serialize all windows in the owning main process. */
export class CustomWordingShop {
  constructor(private readonly root: string) {}
  private file(scope: WordingReach) {
    const value = wordingReachSchema.parse(scope)
    // workspaceId is an ephemeral IPC lease; account isolation is supplied by the owning data directory.
    const key = createHash('sha256').update(value.storeId).digest('hex')
    return path.join(this.root, `${key}.json`)
  }
  removeStore(storeId: string): void {
    const file = path.join(
      this.root,
      `${createHash('sha256').update(wordingReachSchema.shape.storeId.parse(storeId)).digest('hex')}.json`,
    )
    if (fs.existsSync(file)) fs.unlinkSync(file)
  }
  list(scope: WordingReach): WordingLibrary {
    const file = this.file(scope)
    try {
      if (fs.statSync(file).size > 4_000_000) throw new Error('oversized')
      return wordingLibrarySchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')))
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
        return { revision: 0, rows: [] }
      throw new Error('自定义话术文件无法读取或已损坏；请保留原文件并恢复备份')
    }
  }
  private current(scope: WordingReach, revision: number) {
    const current = this.list(scope)
    if (current.revision !== revision)
      throw new Error('话术已变化，请刷新后重试，避免覆盖其他窗口的修改')
    return current
  }
  private write(scope: WordingReach, value: WordingLibrary) {
    const next = wordingLibrarySchema.parse(value)
    fs.mkdirSync(this.root, { recursive: true })
    const file = this.file(scope),
      temporary = `${file}.${randomUUID()}.tmp`
    try {
      fs.writeFileSync(temporary, JSON.stringify(next), { mode: 0o600, flag: 'wx' })
      fs.renameSync(temporary, file)
    } finally {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary)
    }
    return next
  }
  save(scope: WordingReach, input: WordingPersist): WordingLibrary {
    const value = wordingPersistSchema.parse(input)
    const current = this.current(scope, value.revision)
    const index = value.id ? current.rows.findIndex((row) => row.id === value.id) : -1
    if (value.id && index < 0) throw new Error('话术不存在，请刷新后重试')
    const row = { ...value.draft, id: value.id ?? randomUUID() }
    if (index < 0) current.rows.push(row)
    else current.rows[index] = row
    return this.write(scope, { ...current, revision: current.revision + 1 })
  }
  remove(scope: WordingReach, input: WordingDetach): WordingLibrary {
    const value = wordingDetachSchema.parse(input),
      current = this.current(scope, value.revision)
    if (!current.rows.some((row) => row.id === value.id))
      throw new Error('话术不存在，请刷新后重试')
    return this.write(scope, {
      revision: current.revision + 1,
      rows: current.rows.filter((row) => row.id !== value.id),
    })
  }
  import(scope: WordingReach, input: WordingBring): WordingLibrary {
    const value = wordingBringSchema.parse(input)
    const drafts = decodeWordingBring(value.text),
      current = this.current(scope, value.revision)
    const key = (row: { title: string; scene: string; reply: string }) =>
      JSON.stringify([row.title, row.scene, row.reply])
    const seen = new Set(current.rows.map(key))
    for (const draft of drafts) {
      if (!seen.has(key(draft))) {
        current.rows.push({ ...draft, id: randomUUID() })
        seen.add(key(draft))
      }
    }
    return this.write(scope, { ...current, revision: current.revision + 1 })
  }
}
