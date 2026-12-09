// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AutopilotSpareShop } from '../electron/autopilotSpare'
import { fallbackDefaultAutopilotSpare } from '../src/shared/contracts/autopilotSpare'

describe('回复超时兜底配置', () => {
  let directory: string
  const maker = { fallbackAfterMs: 15000, fallbackText: fallbackDefaultAutopilotSpare.text }
  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'balong-fallback-'))
  })
  afterEach(() => rmSync(directory, { recursive: true, force: true }))

  it('升级旧默认值并保留已自定义的等待时间', () => {
    expect(new AutopilotSpareShop(directory, maker).snapshot().seconds).toBe(100)
    expect(
      new AutopilotSpareShop(directory, { ...maker, fallbackAfterMs: 42000 }).snapshot().seconds,
    ).toBe(42)
  })

  it('逐项保存并在重启后保留关闭状态、等待时间和话术', () => {
    const store = new AutopilotSpareShop(directory, maker)
    store.save({ enabled: false })
    store.save({ seconds: 95 })
    store.save({ text: '请稍等' })
    expect(() => store.save({ seconds: 121 })).toThrow()
    expect(new AutopilotSpareShop(directory, maker).snapshot()).toEqual({
      enabled: false,
      seconds: 95,
      text: '请稍等',
    })
  })
})
