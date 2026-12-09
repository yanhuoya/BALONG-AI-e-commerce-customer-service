/**
 * 自有 Key 模式的接口预设。
 *
 * 全部走同一套 OpenAI 兼容 /chat/completions：官方云服务、本机 Ollama、本机 vLLM/SGLang、
 * LM Studio、各类中转面板只是接口地址与模型名不同，接入代码不区分厂商。
 * 预置只负责填表单，不自动连接、不代替用户保存；本机端点通常不校验密钥，可留空。
 * 地址与模型名以各服务当前公开的兼容端点为准，用户仍可手改。
 */
export interface ModelPreset {
  label: string
  baseUrl: string
  model: string
  /** 本机运行时默认不校验密钥，表单允许留空。 */
  local?: boolean
  hint?: string
}

const presetTable = {
  deepseek: {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-flash',
  },
  openai: {
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    hint: '需要 OpenAI 官方 Key；国内网络需能直连 api.openai.com，模型名可点刷新拉取',
  },
  kimi: {
    label: 'Kimi（月之暗面）',
    baseUrl: 'https://api.moonshot.cn/v1',
    model: 'moonshot-v1-8k',
  },
  zhipu: {
    label: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-flash',
  },
  siliconflow: {
    label: '硅基流动 SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'deepseek-ai/DeepSeek-V3',
  },
  openrouter: {
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'openai/gpt-4o-mini',
  },
  volcano: {
    label: '火山方舟（豆包）',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    model: 'doubao-pro-32k',
    hint: '模型名通常填方舟控制台里的接入点 ID（ep- 开头）',
  },
  yinzi: {
    label: '银子 API（yinziapi.top）',
    baseUrl: 'https://yinziapi.top/v1',
    model: 'gpt-4o-mini',
    hint: '注册：yinziapi.top/sign-up?aff=wsvr → 在「令牌」页生成 Key 后粘贴；模型名可点刷新拉取',
  },
  deepseekLocalOllama: {
    label: 'DeepSeek · 本机 Ollama',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'deepseek-r1:8b',
    local: true,
    hint: '先在本机运行 ollama serve，并 ollama pull deepseek-r1:8b',
  },
  deepseekLocalVllm: {
    label: 'DeepSeek · 本机 vLLM / SGLang',
    baseUrl: 'http://127.0.0.1:8000/v1',
    model: 'deepseek-ai/DeepSeek-V3',
    local: true,
    hint: '按你启动服务时的 --served-model-name 填写模型名',
  },
  lmStudio: {
    label: '本机 LM Studio',
    baseUrl: 'http://127.0.0.1:1234/v1',
    model: 'local-model',
    local: true,
    hint: '在 LM Studio 的开发者页开启本地服务',
  },
  qwen: {
    label: '通义千问 · 百炼（北京）',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
  },
  qwenVision: {
    label: '通义千问 · Qwen3-VL 识图',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen3-vl-plus',
    hint: '识图模型：图片理解走这一组，文字回复仍用上面的文本模型',
  },
} as const satisfies Record<string, ModelPreset>

export type ModelPresetId = keyof typeof presetTable

/** 对外暴露统一值类型，模板里才敢读可选字段（如本机提示）。 */
export const modelPresets: Record<ModelPresetId, ModelPreset> = presetTable

/** 本机地址不校验密钥：与 AiClient 的 local 判定和后端保存校验保持一致。 */
export function isLocalEndpoint(baseUrl: string): boolean {
  try {
    const url = new URL(baseUrl.trim())
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  } catch {
    return false
  }
}
