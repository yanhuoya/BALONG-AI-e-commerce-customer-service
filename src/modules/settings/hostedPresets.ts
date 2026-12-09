/**
 * 内置托管服务预设。
 *
 * 每个托管服务是一套独立账号体系：apiOrigin 提供模型调用，portalOrigin 提供登录/计费页面。
 * 切换服务商只改本机保存的来源，不迁移账号；用户需要在目标服务上重新授权一次，
 * 软件会重建工作区，AI 保持关闭，不会带着旧账号继续跑。
 *
 * 顺序即界面顺序：第一个是推荐项，也是未显式选择时 defaultHostedPreset() 的返回值。
 * 目前只内置一套巴龙托管；其它服务商走「其他托管」自定义地址，客户端只校验同源与设备码路径形状，
 * 服务端在设备码响应里给出登录页地址，因此自定义服务商同样能登录。
 */
export interface HostedPreset {
  id: string
  label: string
  apiOrigin: string
  portalOrigin: string
  hint?: string
  /** 默认选中项，也是「推荐托管」。 */
  recommended?: boolean
}

export const hostedPresets: HostedPreset[] = [
  {
    id: 'balong',
    label: '巴龙托管',
    apiOrigin: 'https://api-kefu.4444520.xyz',
    portalOrigin: 'https://account-kefu.4444520.xyz',
    hint: '巴龙官方托管服务，已部署可用；登录后模型调用与额度由该服务提供',
    recommended: true,
  },
]

/** 按当前保存的来源反查预设；不命中就是「其他托管」。 */
export function matchHostedPreset(apiOrigin: string, portalOrigin: string): HostedPreset | null {
  const api = apiOrigin.trim().replace(/\/+$/, '')
  const portal = portalOrigin.trim().replace(/\/+$/, '')
  const hit = hostedPresets.find(
    (preset) =>
      preset.apiOrigin.replace(/\/+$/, '') === api &&
      preset.portalOrigin.replace(/\/+$/, '') === portal,
  )
  return hit ?? null
}

/** 默认服务商：标记为推荐的优先，否则取第一个。 */
export function defaultHostedPreset(): HostedPreset {
  return hostedPresets.find((preset) => preset.recommended) ?? hostedPresets[0]
}
