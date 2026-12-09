// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { probeModelSettings } from '../electron/modelProbe'

/** 用一个最小 Response 假件替换 fetch，断言请求形状与错误翻译。 */
function stubFetch(
  handler: (input: string, init: RequestInit) => Promise<Response> | Response,
): typeof fetch {
  return ((input: unknown, init?: RequestInit) =>
    Promise.resolve(handler(String(input), init ?? {}))) as unknown as typeof fetch
}

const okBody = JSON.stringify({
  choices: [{ message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }],
})

describe('自有 Key 测试连接探针', () => {
  it('成功时回传延迟与模型，并对 DeepSeek Flash 关闭思考', async () => {
    const calls: { url: string; init: RequestInit }[] = []
    const outcome = await probeModelSettings(
      { baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', apiKey: ' sk-test ' },
      stubFetch((url, init) => {
        calls.push({ url, init })
        return new Response(okBody, { status: 200 })
      }),
    )
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('https://api.deepseek.com/chat/completions')
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe('Bearer sk-test')
    const body = JSON.parse(String(calls[0].init.body)) as Record<string, unknown>
    expect(body.model).toBe('deepseek-flash')
    expect(body.max_tokens).toBe(32)
    expect(body.stream).toBe(false)
    expect(body.thinking).toEqual({ type: 'disabled' })
    expect(outcome.model).toBe('deepseek-flash')
    expect(outcome.replyPreview).toBe('OK')
    expect(outcome.keySource).toBe('provided')
    expect(outcome.latencyMs).toBeGreaterThanOrEqual(0)
  })

  it('本机端点免 Key，用占位密钥并允许 http 回环地址', async () => {
    let authorization = ''
    const outcome = await probeModelSettings(
      { baseUrl: 'http://127.0.0.1:11434/v1/', model: 'qwen2.5:7b-instruct' },
      stubFetch((url, init) => {
        authorization = (init.headers as Record<string, string>).authorization
        expect(url).toBe('http://127.0.0.1:11434/v1/chat/completions')
        return new Response(okBody, { status: 200 })
      }),
    )
    expect(authorization).toBe('Bearer local-no-key')
    expect(outcome.keySource).toBe('local-placeholder')
  })

  it('把供应商状态码翻成可操作的中文，不回显响应正文', async () => {
    const cases: [number, string][] = [
      [401, '密钥无效'],
      [403, '密钥无效'],
      [402, '余额不足'],
      [404, '模型名不存在'],
      [429, '请求受限'],
      [503, '暂时不可用'],
    ]
    for (const [status, hint] of cases) {
      const error = await probeModelSettings(
        { baseUrl: 'https://api.example.com/v1', model: 'm', apiKey: 'sk-leak' },
        stubFetch(() => new Response('sk-leak upstream body', { status })),
      ).catch((cause: unknown) => cause as Error)
      expect(error, `HTTP ${status}`).toBeInstanceOf(Error)
      expect((error as Error).message).toContain(hint)
      expect((error as Error).message).not.toContain('sk-leak')
    }
  })

  it('拒绝公网明文 http、内嵌凭据与缺少 Key 的配置', async () => {
    const request = stubFetch(() => new Response(okBody, { status: 200 }))
    await expect(
      probeModelSettings(
        { baseUrl: 'http://api.example.com/v1', model: 'm', apiKey: 'k' },
        request,
      ),
    ).rejects.toThrow('HTTPS')
    await expect(
      probeModelSettings(
        { baseUrl: 'https://user:pw@api.example.com/v1', model: 'm', apiKey: 'k' },
        request,
      ),
    ).rejects.toThrow('凭据')
    await expect(
      probeModelSettings(
        { baseUrl: 'https://api.example.com/v1?x=1', model: 'm', apiKey: 'k' },
        request,
      ),
    ).rejects.toThrow('查询参数')
    await expect(
      probeModelSettings({ baseUrl: 'https://api.example.com/v1', model: 'm' }, request),
    ).rejects.toThrow('API Key')
    await expect(
      probeModelSettings(
        { baseUrl: 'https://api.example.com/v1', model: '  ', apiKey: 'k' },
        request,
      ),
    ).rejects.toThrow('模型名称')
  })

  it('超时、非 JSON 与空内容都有明确提示', async () => {
    const timeout = Object.assign(new Error('timed out'), { name: 'TimeoutError' })
    await expect(
      probeModelSettings(
        { baseUrl: 'https://api.example.com/v1', model: 'm', apiKey: 'k' },
        stubFetch(() => Promise.reject(timeout)),
      ),
    ).rejects.toThrow('连接超时')
    await expect(
      probeModelSettings(
        { baseUrl: 'https://api.example.com/v1', model: 'm', apiKey: 'k' },
        stubFetch(() => new Response('<html>gateway</html>', { status: 200 })),
      ),
    ).rejects.toThrow('不是 JSON')
    await expect(
      probeModelSettings(
        { baseUrl: 'https://api.example.com/v1', model: 'm', apiKey: 'k' },
        stubFetch(() => new Response(JSON.stringify({ choices: [] }), { status: 200 })),
      ),
    ).rejects.toThrow('内容为空')
  })

  it('已经把 /chat/completions 写全时不再重复拼接', async () => {
    const urls: string[] = []
    const request = vi.fn(async (input: string | URL | Request) => {
      urls.push(String(input))
      return new Response(okBody, { status: 200 })
    })
    await probeModelSettings(
      {
        baseUrl: 'https://api.example.com/v1/chat/completions',
        model: 'm',
        apiKey: 'k',
      },
      request as unknown as typeof fetch,
    )
    expect(urls[0]).toBe('https://api.example.com/v1/chat/completions')
  })
})
