// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { isLocalEndpoint, modelPresets } from '../src/modules/settings/modelPresets'

describe('模型接口预设', () => {
  it('每个预设都能拼出合法的 http(s) 地址', () => {
    for (const [id, preset] of Object.entries(modelPresets)) {
      const url = new URL(preset.baseUrl)
      expect(['http:', 'https:'], `${id} 协议`).toContain(url.protocol)
      expect(preset.model.trim(), `${id} 模型名`).not.toBe('')
      expect(preset.label.trim(), `${id} 名称`).not.toBe('')
    }
  })

  it('本机运行时的预设被识别为本地端点，官方云端点不是', () => {
    const local = Object.entries(modelPresets).filter(([, preset]) => preset.local)
    expect(local.length).toBeGreaterThanOrEqual(3)
    for (const [id, preset] of local) {
      expect(isLocalEndpoint(preset.baseUrl), `${id} 应判为本地`).toBe(true)
      expect(new URL(preset.baseUrl).hostname, `${id} 主机`).toMatch(
        /^(127\.0\.0\.1|localhost|\[::1\])$/,
      )
    }
    expect(isLocalEndpoint(modelPresets.deepseek.baseUrl)).toBe(false)
    expect(isLocalEndpoint(modelPresets.qwen.baseUrl)).toBe(false)
  })

  it('只把回环地址当作免密钥端点', () => {
    expect(isLocalEndpoint('http://127.0.0.1:11434/v1')).toBe(true)
    expect(isLocalEndpoint('http://localhost:8000/v1')).toBe(true)
    expect(isLocalEndpoint('http://[::1]:1234/v1')).toBe(true)
    expect(isLocalEndpoint('https://127.0.0.1:11434/v1')).toBe(false)
    expect(isLocalEndpoint('http://192.168.1.10:11434/v1')).toBe(false)
    expect(isLocalEndpoint('https://api.deepseek.com')).toBe(false)
    expect(isLocalEndpoint('')).toBe(false)
    expect(isLocalEndpoint('不是地址')).toBe(false)
  })

  it('OpenAI 与通义千问都有可直接填表的官方预设', () => {
    expect(modelPresets.openai.baseUrl).toBe('https://api.openai.com/v1')
    expect(modelPresets.openai.model).toBe('gpt-4o-mini')
    expect(modelPresets.qwen.baseUrl).toBe('https://dashscope.aliyuncs.com/compatible-mode/v1')
    expect(modelPresets.qwen.model).toBe('qwen-plus')
    // chat 接口靠 baseUrl + /chat/completions 拼出来，不能自带尾斜杠导致重复拼接。
    for (const preset of [modelPresets.openai, modelPresets.qwen]) {
      expect(preset.baseUrl.endsWith('/')).toBe(false)
      expect(`${preset.baseUrl}/chat/completions`).toMatch(/^https:\/\/[^/]+\/.*chat\/completions$/)
    }
  })
})
