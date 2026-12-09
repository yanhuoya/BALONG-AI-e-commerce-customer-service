import {
  fallbackDefaultSightModelStill,
  toSightExpected,
  confirmSightModelWordingText,
  type SightModelService,
  type SightModelStill,
  type SightMode,
} from '../../shared/contracts/sight'

export { toSightExpected }
export type { SightModelService }

/**
 * 预置只填表单，不会自动连接、验证或保存。该 DeepSeek 条目属于图片模型域，
 * 不复用也不改写现有文字模型预设。
 */
export const visionModelPresets = [
  {
    value: 'deepseek',
    label: 'DeepSeek 视觉',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-flash',
  },
] as const

export type SightModelPresetIdent = (typeof visionModelPresets)[number]['value']

export interface SightModelSketch {
  mode: SightMode
  baseUrl: string
  model: string
  apiKey: string
}

export function fallbackDefaultSightModelSketch(): SightModelSketch {
  const snapshot = fallbackDefaultSightModelStill()
  return {
    mode: snapshot.mode,
    baseUrl: snapshot.baseUrl,
    model: snapshot.model,
    apiKey: '',
  }
}

export function sketchFromStill(snapshot: SightModelStill): SightModelSketch {
  return {
    mode: snapshot.mode,
    baseUrl: snapshot.baseUrl,
    model: snapshot.model,
    apiKey: '',
  }
}

export function confirmSightModelSketch(
  draft: SightModelSketch,
  apiKeyConfigured: boolean,
  persistedBaseLink = '',
): string {
  return confirmSightModelWordingText({
    mode: draft.mode,
    baseUrl: draft.baseUrl,
    savedBaseUrl: persistedBaseLink,
    model: draft.model,
    apiKey: draft.apiKey,
    apiKeyConfigured,
  })
}
