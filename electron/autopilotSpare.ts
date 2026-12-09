import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {
  autopilotSpareSchema,
  fallbackDefaultAutopilotSpare,
  type AutopilotSpare,
} from '../src/shared/contracts/autopilotSpare'

/** This preference is independent of the engine's automatic delivery policy. */
export class AutopilotSpareShop {
  private readonly file: string
  private current: AutopilotSpare
  private invalid = false

  constructor(directory: string, legacy: { fallbackAfterMs: number; fallbackText: string }) {
    this.file = path.join(directory, 'automation-fallback.json')
    const legacyFallbackDefault =
      legacy.fallbackAfterMs === 15_000 &&
      legacy.fallbackText === fallbackDefaultAutopilotSpare.text
    this.current = {
      enabled: legacy.fallbackAfterMs > 0,
      seconds:
        legacy.fallbackAfterMs > 0 && !legacyFallbackDefault
          ? Math.max(1, Math.round(legacy.fallbackAfterMs / 1000))
          : fallbackDefaultAutopilotSpare.seconds,
      text: legacy.fallbackText,
    }
    try {
      this.current = autopilotSpareSchema.parse(JSON.parse(fs.readFileSync(this.file, 'utf8')))
    } catch (cause) {
      this.invalid = !(cause instanceof Error && 'code' in cause && cause.code === 'ENOENT')
    }
  }

  snapshot() {
    return { ...this.current }
  }

  save(input: unknown) {
    if (this.invalid) throw Error('兜底配置无法读取，请恢复本机配置后重试。')
    const patch = autopilotSpareSchema.partial().parse(input)
    const next = autopilotSpareSchema.parse({ ...this.current, ...patch })
    if (next.enabled && !next.text) throw Error('请先填写兜底话术。')
    const temporary = `${this.file}.${randomUUID()}.tmp`
    try {
      fs.writeFileSync(temporary, JSON.stringify(next), { mode: 0o600, flag: 'wx' })
      fs.renameSync(temporary, this.file)
    } finally {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary)
    }
    this.current = next
    return this.snapshot()
  }
}
