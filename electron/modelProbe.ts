/**
 * 自有 Key 的「测试连接」探针。
 *
 * 与保存路径的区别：只发一次最小 chat 请求，不写 config.json / secrets.json，不改当前模型来源，
 * 因此用户可以在保存前确认地址、模型名和 Key 是否真的能用。请求形状与 vendor AiClient 的
 * 连接测试保持一致（/chat/completions、max_tokens 32、非流式、DeepSeek Flash 关闭 thinking），
 * 避免「测试通过、真实回复失败」的假阳性。
 *
 * 安全边界：Key 只在本次请求头里用一次，不进日志、不进错误文案、不回传渲染层。
 */

export interface ModelProbeValues {
  baseUrl: string
  model: string
  apiKey?: string
}

export interface ModelProbeOutcome {
  baseUrl: string
  model: string
  latencyMs: number
  /** 模型实际回包的首段文本，仅用于证明通道打通，截断到 60 字。 */
  replyPreview: string
  /** 本机端点会用占位密钥，界面提示需要区分。 */
  keySource: 'provided' | 'local-placeholder'
}

const loopbackHosts = new Set(['127.0.0.1', 'localhost', '[::1]'])

const probeTimeoutMs = 20_000

function chatEndpoint(baseUrl: string): URL {
  const trimmed = baseUrl.trim().replace(/\/+$/, '')
  if (!trimmed) throw new Error('请填写 API 地址')
  const endpoint = /\/chat\/completions$/.test(trimmed) ? trimmed : `${trimmed}/chat/completions`
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    throw new Error('API 地址格式无效，请填写完整的 http(s) 地址')
  }
  // 与后端保存校验一致：公网必须 HTTPS，回环地址允许 http；地址不得内嵌凭据或查询参数。
  if (url.username || url.password || url.search || url.hash)
    throw new Error('接口地址不能包含凭据、查询参数或锚点')
  const local = url.protocol === 'http:' && loopbackHosts.has(url.hostname)
  if (url.protocol !== 'https:' && !local) throw new Error('模型接口必须使用 HTTPS 或本机回环地址')
  return url
}

/** 把供应商状态码翻成可操作的中文，绝不回显响应正文或密钥。 */
function faultMessage(status: number): string {
  if (status === 401 || status === 403) return '密钥无效或没有模型权限，请检查 API Key。'
  if (status === 402) return '账户余额不足，请到官方平台检查。'
  if (status === 404) return '接口地址或模型名不存在，请检查地址前缀（如 /v1）和模型名。'
  if (status === 429) return '请求受限或额度不足，请稍后重试。'
  if (status >= 500) return `模型服务暂时不可用（HTTP ${status}），请稍后重试。`
  return `连接失败（HTTP ${status}），请检查网络、模型权限及接口地址。`
}

export async function probeModelSettings(
  values: ModelProbeValues,
  request: typeof fetch = fetch,
): Promise<ModelProbeOutcome> {
  const baseUrl = values.baseUrl?.trim() ?? ''
  const model = values.model?.trim() ?? ''
  const providedKey = values.apiKey?.trim() ?? ''
  if (!model) throw new Error('请填写模型名称')
  if (model.length > 120) throw new Error('模型名称不能超过 120 个字符')
  const url = chatEndpoint(baseUrl)
  const local = url.protocol === 'http:' && loopbackHosts.has(url.hostname)
  const apiKey = providedKey || (local ? 'local-no-key' : '')
  if (!apiKey) throw new Error('请先粘贴 API Key；本机端点可留空')

  const body: Record<string, unknown> = {
    model,
    messages: [{ role: 'user', content: '请回复 OK，用于测试连接。' }],
    temperature: 0.4,
    max_tokens: 32,
    stream: false,
  }
  // 与 AiClient 一致：DeepSeek Flash 默认关闭思考，避免测试请求被思考预算拖长。
  if (url.hostname === 'api.deepseek.com' && model === 'deepseek-flash')
    body.thinking = { type: 'disabled' }

  const started = Date.now()
  let response: Response
  try {
    response = await request(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(probeTimeoutMs),
    })
  } catch (cause) {
    const name = cause instanceof Error ? cause.name : ''
    if (name === 'TimeoutError' || name === 'AbortError')
      throw new Error('连接超时，请检查网络后重试。')
    throw new Error('连接失败，请检查网络、模型权限及接口地址。')
  }
  const latencyMs = Date.now() - started
  const text = await response.text()
  if (!response.ok) throw new Error(faultMessage(response.status))

  let payload: unknown
  try {
    payload = JSON.parse(text)
  } catch {
    throw new Error('服务返回的不是 JSON，请确认该地址是 OpenAI 兼容接口。')
  }
  const choice = (payload as { choices?: unknown })?.choices
  const first = Array.isArray(choice)
    ? (choice[0] as Record<string, unknown> | undefined)
    : undefined
  const message = first?.message as { content?: unknown } | undefined
  const content =
    typeof message?.content === 'string'
      ? message.content
      : typeof first?.text === 'string'
        ? first.text
        : ''
  if (!content.trim()) throw new Error('服务返回内容为空，请确认该模型名对当前地址有效。')

  return {
    baseUrl,
    model,
    latencyMs,
    replyPreview: content.trim().replace(/\s+/g, ' ').slice(0, 60),
    keySource: providedKey ? 'provided' : 'local-placeholder',
  }
}
