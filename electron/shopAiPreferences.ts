import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
const identityMarkSchema = z
  .object({
    platform: z.string().min(1).max(40),
    mallId: z.string().min(1).max(100),
    customerServiceId: z.string().min(1).max(100),
  })
  .strict()
export type ShopAiIdentityMark = z.infer<typeof identityMarkSchema>
const blobSchema = z.object({
  version: z.literal(1),
  stores: z.record(z.string(), identityMarkSchema),
})
/** 仅保存显式成功开启所绑定的身份；运行时停机和批准状态不写入此文件。 */
export class ShopAiPreferences {
  private stores = new Map<string, ShopAiIdentityMark>()
  private file: string
  constructor(payloadDir: string) {
    this.file = path.join(payloadDir, 'store-ai-preferences.json')
    try {
      this.stores = new Map(
        Object.entries(blobSchema.parse(JSON.parse(fs.readFileSync(this.file, 'utf8'))).stores),
      )
    } catch {
      /* 缺失或损坏时没有恢复授权。 */
    }
  }
  read(id: string) {
    const value = this.stores.get(id)
    return value ? { ...value } : undefined
  }
  enable(id: string, identity: ShopAiIdentityMark) {
    this.write(id, identityMarkSchema.parse(identity))
  }
  disable(id: string) {
    this.write(id)
  }
  private write(id: string, identity?: ShopAiIdentityMark) {
    z.string().min(1).max(64).parse(id)
    if (!identity && !this.stores.has(id)) return
    const next = new Map(this.stores)
    if (identity) next.set(id, identity)
    else next.delete(id)
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const temporary = `${this.file}.${randomUUID()}.tmp`
    try {
      fs.writeFileSync(
        temporary,
        JSON.stringify({ version: 1, stores: Object.fromEntries(next) }),
        { mode: 0o600, flag: 'wx' },
      )
      fs.renameSync(temporary, this.file)
    } finally {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary)
    }
    this.stores = next
  }
}
