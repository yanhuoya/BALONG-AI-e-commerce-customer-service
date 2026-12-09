import type { ModelNotice } from '../frameShrink'
import type { StudyRing } from './study'

export type StudyItem = {
  state: 'ready' | 'submitted' | 'received'
  response?: string
  rateLimitRetryAt?: number
  manualRateLimit?: boolean
}

export function studyConcurrency(value?: number): number {
  return Number.isInteger(value) && value! >= 1 && value! <= 4 ? value! : 1
}

/** The cursor and all saved responses advance in plan order. Independent originals may be read concurrently. */
export function nextStudyItem(index: number, ahead?: Record<number, StudyItem>) {
  const remaining = { ...ahead }
  const item = remaining[index] ?? { state: 'ready' as const }
  delete remaining[index]
  return {
    ...item,
    ...(Object.keys(remaining).length ? { ahead: remaining } : { ahead: undefined }),
  }
}

function originalTokenKey(call: StudyRing) {
  const image =
    call.imageDescription?.imageAssetId ??
    call.imageLocator?.imageAssetId ??
    call.imageLocator?.image
  return JSON.stringify([call.sourceId, call.assetIds.length ? (image ?? 'image') : 'text'])
}

export function buildStudyPane(options: {
  calls: StudyRing[]
  limit: number
  current(): boolean
  cursor(): number
  item(index: number): StudyItem
  prepare(index: number): ModelNotice
  request(index: number, messages: ModelNotice): Promise<void>
}) {
  let limit = studyConcurrency(options.limit)
  const onWire = new Map<number, Promise<void>>()
  const errors = new Map<number, unknown>()
  const prepared = new Map<number, ModelNotice>()
  let closing = false
  let timetabled: ReturnType<typeof setImmediate> | undefined

  function prepare(index: number) {
    if (!prepared.has(index)) prepared.set(index, options.prepare(index))
    return prepared.get(index)!
  }
  function ignite(index: number) {
    // Install the operation before its callbacks can inspect in-flight state.
    const operation = Promise.resolve()
      .then(async () => {
        if (!options.current() || closing) return
        const request = prepare(index)
        prepared.delete(index)
        await options.request(index, request)
      })
      .catch((err: unknown) => {
        errors.set(index, err)
      })
      .finally(() => {
        onWire.delete(index)
        prepared.delete(index)
        if (index !== options.cursor() && !errors.has(index)) afterSubmit()
      })
    onWire.set(index, operation)
  }
  function pump() {
    if (!options.current() || closing) return
    const head = options.cursor()
    const firstFault = Math.min(...errors.keys())
    // Bound out-of-order responses and preparation even when a front item is very slow.
    const end = Math.min(options.calls.length, head + 2 * limit, firstFault)
    const blocked = new Set<string>()
    for (let index = head; index < end; index++) {
      const item = options.item(index)
      if (item.state === 'received') continue
      if ((item.state === 'submitted' && !onWire.has(index)) || item.manualRateLimit) break
      const key = originalTokenKey(options.calls[index]!)
      if (blocked.has(key)) continue
      blocked.add(key)
      if (
        onWire.has(index) ||
        item.state === 'submitted' ||
        item.manualRateLimit ||
        (item.rateLimitRetryAt ?? 0) > Date.now() ||
        onWire.size >= limit
      )
        continue
      ignite(index)
    }
  }
  function afterSubmit() {
    if (timetabled || closing) return
    timetabled = setImmediate(() => {
      timetabled = undefined
      if (closing || !options.current()) return
      pump()
      // With a single admitted slot this still overlaps the next request's image reads/encoding with the round trip.
      const head = options.cursor()
      const end = Math.min(options.calls.length, head + limit + 1)
      for (let i = head + 1; i < end; i++) {
        if (options.item(i).state !== 'ready' || onWire.has(i) || errors.has(i)) continue
        try {
          prepare(i)
        } catch (err) {
          errors.set(i, err)
        }
        break
      }
    })
  }
  return {
    limit: () => limit,
    accepting: () => !closing,
    narrow(value: number | undefined) {
      limit = Math.min(limit, studyConcurrency(value))
    },
    otherSubmitted(index: number) {
      return [...onWire.keys()].filter(
        (other) => other !== index && options.item(other).state === 'submitted',
      ).length
    },
    afterSubmit,
    async advance(index: number) {
      if (errors.has(index)) throw errors.get(index)
      if (options.item(index).state === 'received') return
      while (!onWire.has(index) && onWire.size >= limit) {
        await Promise.race(onWire.values())
        if (closing || !options.current()) return
      }
      if (errors.has(index)) throw errors.get(index)
      if (options.item(index).state === 'received') return
      if (!onWire.has(index)) {
        if (options.item(index).state === 'submitted')
          throw Error('模型调用结果不确定，必须明确选择重试或跳过')
        ignite(index)
      }
      await onWire.get(index)
      if (errors.has(index)) throw errors.get(index)
    },
    async close() {
      closing = true
      if (timetabled) clearImmediate(timetabled)
      await Promise.allSettled(onWire.values())
      prepared.clear()
    },
  }
}
