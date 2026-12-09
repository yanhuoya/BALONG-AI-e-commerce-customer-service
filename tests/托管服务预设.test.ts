// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  defaultHostedPreset,
  hostedPresets,
  matchHostedPreset,
} from '../src/modules/settings/hostedPresets'

describe('托管服务预设', () => {
  it('每个预设都有唯一 id、非空名称与 https 地址', () => {
    const ids = hostedPresets.map((preset) => preset.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const preset of hostedPresets) {
      expect(preset.label.trim(), `${preset.id} 名称`).not.toBe('')
      expect(new URL(preset.apiOrigin).protocol, `${preset.id} 接口协议`).toBe('https:')
      expect(new URL(preset.portalOrigin).protocol, `${preset.id} 登录页协议`).toBe('https:')
    }
  })

  it('只内置一套巴龙托管，并作为默认推荐', () => {
    expect(hostedPresets).toHaveLength(1)
    expect(hostedPresets[0].recommended).toBe(true)
    expect(defaultHostedPreset().id).toBe(hostedPresets[0].id)
    expect(defaultHostedPreset().label).toBe('巴龙托管')
    expect(defaultHostedPreset().apiOrigin).toBe('https://api-kefu.4444520.xyz')
  })

  it('按当前来源能反查出预设，未知来源返回 null（视为其他托管）', () => {
    expect(
      matchHostedPreset('https://api-kefu.4444520.xyz', 'https://account-kefu.4444520.xyz/')?.id,
    ).toBe('balong')
    expect(matchHostedPreset('https://api.unknown.test', 'https://account.unknown.test')).toBeNull()
  })

  it('自定义托管地址仍可反查出未命中，交给「其他托管」处理', () => {
    expect(
      matchHostedPreset('https://api-kefu.balong.top', 'https://account-kefu.balong.top'),
    ).toBeNull()
  })
})
