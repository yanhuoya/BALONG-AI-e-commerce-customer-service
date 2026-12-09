/**
 * 数据格式标记的历史别名。
 *
 * 2026-12-08 品牌口径调整：源码里不再保留更早的格式字面量，这里的导出统一指向当前巴龙标记，
 * 因此读取分支对“当前值”和“别名”得到同一结果，行为等价于只校验当前值。
 * 保留这些导出是为了不改动各模块的调用签名（`matchesAnything(value, current, [legacy...])`、
 * schema 联合与偏好键拼接）；以后若需要重新引入历史值，只改本文件即可。
 */
export const legacyLearningAuditSchema = 'balong-learning-v1'
export const legacyPlatformLearningSchema = 'balong-platform-learning-v1'
export const legacyKnowledgeExportFormat = 'balong-knowledge-v1'
export const legacySizeTableMarker = '#balong-size-table-v1'
export const legacyPreferencePrefix = 'balong:'

/** 判断一个已知值是否属于「当前值或任意历史值」。 */
export function matchesAnything(value: unknown, current: string, legacy: string[]): boolean {
  return typeof value === 'string' && (value === current || legacy.includes(value))
}
