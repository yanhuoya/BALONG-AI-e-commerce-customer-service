import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  fallbackDefaultAnswerCadence,
  answerCadenceModeSchema,
  answerCadenceSchema,
  type AnswerCadence,
} from '../src/shared/contracts/backend'
import { answerCadenceRange } from '../src/shared/answerCadence'

/**
 * 同一买家回复节奏独立保存在本机业务目录，而不是塞进厂商 config.json：
 * 厂商配置结构固定且会整体校验，旧字段 perUidMinIntervalMs 需要原样保留用于审计/回退。
 * 首次没有该文件时按 2～4 秒随机迁移，之后不再覆盖用户保存的新模式。
 * 读取失败必须明确报错并保留原文件，不能静默回默认把用户自定义范围“缩短”。
 */
const cadenceFields = {
  mode: answerCadenceModeSchema,
  customMinSeconds: z.number().int().min(1).max(3600),
  customMaxSeconds: z.number().int().min(1).max(3600),
}

/** 下限大于上限在保存、加载和快照中都视为非法，不做隐式排序或裁剪。 */
const orderedRange = (
  value: { customMinSeconds: number; customMaxSeconds: number },
  context: { addIssue: (issue: { code: 'custom'; message: string }) => void },
) => {
  if (value.customMinSeconds > value.customMaxSeconds)
    context.addIssue({ code: 'custom', message: '随机间隔下限不能大于上限' })
}

const blobSchema = z
  .object({
    version: z.literal(1),
    ...cadenceFields,
    stores: z.record(z.string(), answerCadenceSchema).optional(),
    migratedAt: z.number().int().nonnegative().optional(),
    migratedFromLegacyMs: z.number().int().min(0).max(3600000).optional(),
  })
  .strict()
  .superRefine(orderedRange)

/** 所有写入口都必须带上界面载入时的预期值，CAS 不能被省略绕过。 */
export const answerCadencePersistSchema = z
  .object({ ...cadenceFields, expected: answerCadenceSchema })
  .strict()
  .superRefine(orderedRange)
export type AnswerCadencePersistEntry = z.infer<typeof answerCadencePersistSchema>

const toStill = (value: AnswerCadence): AnswerCadence => ({
  mode: value.mode,
  customMinSeconds: value.customMinSeconds,
  customMaxSeconds: value.customMaxSeconds,
})

export class AnswerCadenceShop {
  private file: string
  private current: AnswerCadence
  private storesInitialized = false
  private stores = new Map<string, AnswerCadence>()
  private migration: { migratedAt?: number; migratedFromLegacyMs?: number } = {}

  constructor(payloadDir: string, legacyGapMs: number) {
    this.file = path.join(payloadDir, 'reply-pacing.json')
    this.current = this.#load(legacyGapMs)
  }

  #load(legacyGapMs: number): AnswerCadence {
    if (!fs.existsSync(this.file)) {
      // 首次迁移：旧账号的 60 秒或旧固定值一律改成 2～4 秒随机；
      // 旧值本身仍留在 config.json（perUidMinIntervalMs），这里只记录迁移来源。
      this.migration = {
        migratedAt: Date.now(),
        migratedFromLegacyMs: Number.isFinite(legacyGapMs)
          ? Math.min(3600000, Math.max(0, Math.round(legacyGapMs)))
          : undefined,
      }
      const value = { ...fallbackDefaultAnswerCadence }
      try {
        this.#write(value)
      } catch {
        // 初始化写失败会让用户以为已迁移，必须显式失败而不是继续按默认值运行。
        throw new Error('回复间隔配置无法初始化，请检查数据目录权限后重试')
      }
      return value
    }
    let raw: unknown
    try {
      raw = JSON.parse(fs.readFileSync(this.file, 'utf8'))
    } catch {
      throw new Error('回复间隔配置损坏，原文件未改动，请恢复备份后重试')
    }
    const parsed = blobSchema.safeParse(raw)
    if (!parsed.success) throw new Error('回复间隔配置无效，原文件未改动，请恢复备份后重试')
    this.storesInitialized = parsed.data.stores !== undefined
    this.stores = new Map(Object.entries(parsed.data.stores ?? {}))
    this.migration = {
      migratedAt: parsed.data.migratedAt,
      migratedFromLegacyMs: parsed.data.migratedFromLegacyMs,
    }
    return toStill(parsed.data)
  }

  #write(value: AnswerCadence, stores = this.stores, seeded = this.storesInitialized): void {
    const payload = {
      version: 1 as const,
      ...toStill(value),
      ...(seeded ? { stores: Object.fromEntries(stores) } : {}),
      ...(this.migration.migratedAt === undefined ? {} : { migratedAt: this.migration.migratedAt }),
      ...(this.migration.migratedFromLegacyMs === undefined
        ? {}
        : { migratedFromLegacyMs: this.migration.migratedFromLegacyMs }),
    }
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const temporary = `${this.file}.${randomUUID()}.tmp`
    try {
      fs.writeFileSync(temporary, JSON.stringify(payload), { mode: 0o600, flag: 'wx' })
      fs.renameSync(temporary, this.file)
    } finally {
      // 写入或改名失败时原文件保持不动，只清理本次临时文件。
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary)
    }
  }

  // 首次升级时冻结现有店铺的旧有效值，此后新增店铺使用产品默认值。
  initializeStores(ids: string[]): void {
    const missing = ids.filter((id) => !this.stores.has(id))
    if (this.storesInitialized && !missing.length) return
    const next = new Map(this.stores)
    for (const id of missing)
      next.set(id, toStill(this.storesInitialized ? fallbackDefaultAnswerCadence : this.current))
    this.#write(this.current, next, true)
    this.storesInitialized = true
    this.stores = next
  }

  byStore(): Record<string, AnswerCadence> {
    return Object.fromEntries(Array.from(this.stores, ([id, value]) => [id, toStill(value)]))
  }

  removeStore(id: string): void {
    if (!this.stores.has(id)) return
    const next = new Map(this.stores)
    next.delete(id)
    this.#write(this.current, next)
    this.stores = next
  }

  snapshot(storeId?: string): AnswerCadence {
    return toStill(
      storeId ? (this.stores.get(storeId) ?? fallbackDefaultAnswerCadence) : this.current,
    )
  }

  save(input: unknown, storeId?: string): AnswerCadence {
    let value: AnswerCadencePersistEntry
    try {
      value = answerCadencePersistSchema.parse(input)
    } catch {
      throw new Error('回复间隔参数无效：请选择模式，自定义范围为 1～3600 整数秒且下限不大于上限')
    }
    const current = this.snapshot(storeId)
    if (
      value.expected.mode !== current.mode ||
      value.expected.customMinSeconds !== current.customMinSeconds ||
      value.expected.customMaxSeconds !== current.customMaxSeconds
    )
      throw new Error('回复间隔配置已更新，请载入已保存设置后再修改')
    const next: AnswerCadence = {
      mode: value.mode,
      customMinSeconds: value.customMinSeconds,
      customMaxSeconds: value.customMaxSeconds,
    }
    if (
      next.mode === current.mode &&
      next.customMinSeconds === current.customMinSeconds &&
      next.customMaxSeconds === current.customMaxSeconds
    )
      return toStill(current)
    try {
      if (storeId) {
        const stores = new Map(this.stores).set(storeId, next)
        this.#write(this.current, stores)
        this.stores = stores
      } else {
        this.#write(next)
        this.current = next
      }
    } catch {
      // 写盘失败时 current 保持旧值，只有真正落盘成功才对外生效。
      throw new Error('回复间隔保存失败，请检查数据目录权限；原文件未改动')
    }
    return toStill(next)
  }
}

/**
 * 按买家抽取一次等待间隔，并把本次结果缓存到自有 TypeScript：
 * - 缓存键包含模式与范围指纹，保存新设置后当前等待立即按新节奏重算；
 * - 缓存键包含上次发送时间，发送成功后下一次等待重新抽取；
 * - 缓存键包含店铺与买家，互不影响；同一买家旧键会被清理，避免无限增长。
 * 厂商引擎只调用本函数并读取结果，不保存业务规则。
 * 至少 1 秒；非法持久值直接拒绝解析，而不是偷偷排序成“合法”范围。
 */
export function buildBuyerIdentGapResolver(read: (storeId: string) => AnswerCadence) {
  const cache = new Map<string, number>()
  const resolve = (context: unknown, random?: () => number): number => {
    const value = context && typeof context === 'object' ? context : {}
    const storeId = String(Reflect.get(value, 'storeId') ?? '')
    const uid = String(Reflect.get(value, 'uid') ?? '')
    const lastSentAt = Number(Reflect.get(value, 'lastSentAt')) || 0
    const pacing = read(storeId)
    const range = answerCadenceRange(pacing)
    if (
      !Number.isInteger(range.minSeconds) ||
      !Number.isInteger(range.maxSeconds) ||
      range.minSeconds < 1 ||
      range.maxSeconds > 3600 ||
      range.minSeconds > range.maxSeconds
    )
      throw new Error('回复间隔范围无效')
    const fingerprint = `${pacing.mode}:${range.minSeconds}:${range.maxSeconds}`
    const key = `${storeId}\n${uid}\n${lastSentAt}\n${fingerprint}`
    const cached = cache.get(key)
    if (cached !== undefined) return cached
    const floorMs = range.minSeconds * 1000
    const ceilingMs = range.maxSeconds * 1000
    let gapMs = floorMs
    if (ceilingMs > floorMs) {
      const ratio = Number(typeof random === 'function' ? random() : Math.random())
      const safeRatio = Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) : 0
      gapMs = Math.round(floorMs + safeRatio * (ceilingMs - floorMs))
    }
    for (const existing of cache.keys())
      if (existing.startsWith(`${storeId}\n${uid}\n`)) cache.delete(existing)
    cache.set(key, gapMs)
    return gapMs
  }
  return Object.assign(resolve, { receivedGate: buildReceivedAnswerGate(read) })
}

/** Use local first observation, never a platform timestamp or the previous send.
 * Worker ownership prevents stopped/recreated sessions inheriting old deadlines.
 * A later buyer message resets the deadline; polling the same message does not.
 */
export function buildReceivedAnswerGate(read: (storeId: string) => AnswerCadence) {
  const workers = new WeakMap<
    object,
    Map<
      string,
      {
        key: string
        receivedAt: number
        fingerprint: string
        intervalMs: number
        observedKeys: Set<string>
      }
    >
  >()
  const pictureQuietMs = 5000
  type ReceiptNotice = {
    msgId?: unknown
    type?: unknown
    content?: unknown
    ts?: unknown
  }
  const noticeTokenKey = (message: ReceiptNotice) =>
    JSON.stringify([
      message.msgId,
      message.type,
      message.type === 'image' ? '[图片]' : message.content,
      message.msgId ? null : message.ts,
    ])
  const pictureBatches = new WeakMap<object, Map<string, { keys: string[]; receivedAt: number }>>()
  const gate = (context: {
    owner: object
    storeId: string
    uid: string
    now: number
    latest?: unknown
    messages?: ReceiptNotice[]
    random?: () => number
  }): { ok: boolean; reason: 'uid_interval'; retryAfterMs: number; intervalMs: number } => {
    let buyers = workers.get(context.owner)
    if (!buyers) {
      buyers = new Map()
      workers.set(context.owner, buyers)
    }
    const id = JSON.stringify([context.storeId, context.uid])
    const previous = buyers.get(id)
    const latest = context.latest && typeof context.latest === 'object' ? context.latest : undefined
    const key = latest === undefined ? previous?.key : noticeTokenKey(latest)
    // A send without a known buyer message must never bypass the receive gate.
    if (key === undefined)
      return { ok: false, reason: 'uid_interval', retryAfterMs: 1000, intervalMs: 1000 }
    const pacing = read(context.storeId)
    const fingerprint = JSON.stringify(pacing)
    let current = previous
    if (!current || current.key !== key || current.fingerprint !== fingerprint) {
      const gapMs = buildBuyerIdentGapResolver(read)(context, context.random)
      current = {
        key,
        receivedAt: previous?.key === key ? previous.receivedAt : context.now,
        fingerprint,
        intervalMs: gapMs,
        observedKeys: previous?.key === key ? previous.observedKeys : new Set(),
      }
      buyers.set(id, current)
      // Eviction can only make an old buyer wait again, never shorten a deadline.
      if (buyers.size > 10_000) buyers.delete(buyers.keys().next().value!)
    }
    // Only evidence seen at this receipt can use its timestamp later.
    if (latest && current.receivedAt === context.now) {
      current.observedKeys.add(key)
      for (const message of context.messages ?? [])
        current.observedKeys.add(noticeTokenKey(message))
    }
    const retryAfterMs = Math.max(0, current.receivedAt + current.intervalMs - context.now)
    return {
      ok: retryAfterMs === 0,
      reason: 'uid_interval',
      retryAfterMs,
      intervalMs: current.intervalMs,
    }
  }
  return Object.assign(gate, {
    imageBatch: (
      context: Parameters<typeof gate>[0],
      thread: {
        from: string
        type?: string
        content?: string
        msgId?: string
        ts?: number
      }[],
    ) => {
      let lastVendor = -1
      thread.forEach((message, index) => {
        if (message.from === 'seller') lastVendor = index
      })
      const buyers = thread.slice(lastVendor + 1).filter((message) => message.from === 'buyer')
      const id = JSON.stringify([context.storeId, context.uid])
      let batches = pictureBatches.get(context.owner)
      if (!buyers.some((message) => message.type === 'image')) {
        batches?.delete(id)
        return null
      }
      if (!batches) {
        batches = new Map()
        pictureBatches.set(context.owner, batches)
      }
      const keys = buyers.map(noticeTokenKey)
      const previous = batches.get(id)
      const receipt = workers.get(context.owner)?.get(id)
      const previousTokenKey2 = new Set(previous?.keys)
      const newTokenKey2 = keys.filter((key) => !previousTokenKey2.has(key))
      // The pending queue may already have observed the last message. If the history
      // instead reveals another attachment or message, start the window at discovery.
      const receivedAt =
        previous &&
        keys.length === previous.keys.length &&
        keys.every((key, i) => key === previous.keys[i])
          ? previous.receivedAt
          : receipt &&
              receipt.key === keys.at(-1) &&
              newTokenKey2.length > 0 &&
              newTokenKey2.every((key) => receipt.observedKeys.has(key))
            ? receipt.receivedAt
            : context.now
      batches.set(id, { keys, receivedAt })
      if (batches.size > 10_000) batches.delete(batches.keys().next().value!)
      return {
        buyers,
        retryAfterMs: Math.max(0, receivedAt + pictureQuietMs - context.now),
      }
    },
    peek: (context: Parameters<typeof gate>[0]) =>
      workers.get(context.owner)?.has(JSON.stringify([context.storeId, context.uid]))
        ? gate(context)
        : null,
  })
}
