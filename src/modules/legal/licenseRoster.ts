/**
 * 开源许可清单的纯逻辑：把构建期生成的许可数据集整理成可浏览、可检索的条目。
 * 组件只负责渲染，分组、筛选与文本拼装都在这里，便于单测覆盖。
 */

export interface LicenseCount {
  license: string
  count: number
}

export interface LicenseDataset {
  schemaVersion: number
  product: { name: string; version: string; license: string }
  summary: {
    packageCount: number
    licenseCount: number
    missingTextCount?: number
    byLicense: LicenseCount[]
  }
  project: { label: string; id: string }[]
  runtime: { label: string; license: string; textIds: string[] }
  vendored: { label: string; license: string; textIds: string[] }[]
  packages: {
    name: string
    version: string
    license: string
    optional: boolean
    textIds: string[]
    source: string
  }[]
  texts: Record<string, string>
}

export type RosterGroup = 'project' | 'runtime' | 'vendored' | 'package'

export interface RosterEntry {
  id: string
  group: RosterGroup
  title: string
  subtitle: string
  license: string
  textIds: string[]
  keywords: string
}

export const rosterGroupLabels: Record<RosterGroup, string> = {
  project: '本项目',
  runtime: '随包运行时',
  vendored: '内嵌组件',
  package: 'npm 依赖',
}

/** 条目顺序固定为「本项目 → 运行时 → 内嵌组件 → 依赖」，避免每次打开顺序漂移。 */
export function buildRoster(dataset: LicenseDataset): RosterEntry[] {
  const entries: RosterEntry[] = []
  for (const item of dataset.project ?? []) {
    entries.push({
      id: `project:${item.id}`,
      group: 'project',
      title: item.label,
      subtitle: `${dataset.product.name} ${dataset.product.version}`,
      license: dataset.product.license,
      textIds: [item.id],
      keywords: `${item.label} ${dataset.product.name} ${dataset.product.license}`.toLowerCase(),
    })
  }
  if (dataset.runtime) {
    entries.push({
      id: 'runtime:electron',
      group: 'runtime',
      title: dataset.runtime.label,
      subtitle: '随安装包分发，许可文件由运行时自带',
      license: dataset.runtime.license,
      textIds: dataset.runtime.textIds ?? [],
      keywords: `${dataset.runtime.label} electron chromium`.toLowerCase(),
    })
  }
  for (const item of dataset.vendored ?? []) {
    entries.push({
      id: `vendored:${item.label}`,
      group: 'vendored',
      title: item.label,
      subtitle: '内嵌源码，按目录内许可提供',
      license: item.license,
      textIds: item.textIds ?? [],
      keywords: `${item.label} ${item.license}`.toLowerCase(),
    })
  }
  for (const item of dataset.packages ?? []) {
    const source =
      item.source === 'package'
        ? ''
        : item.source === 'archive'
          ? ' · 原文取自上游归档'
          : item.source?.startsWith('inherited:')
            ? ` · 原文继承自 ${item.source.slice('inherited:'.length)}`
            : ' · 未随包提供许可原文'
    entries.push({
      id: `package:${item.name}@${item.version}`,
      group: 'package',
      title: item.name,
      subtitle: `${item.version}${item.optional ? ' · 可选依赖' : ''}${source}`,
      license: item.license,
      textIds: item.textIds ?? [],
      keywords: `${item.name} ${item.version} ${item.license}`.toLowerCase(),
    })
  }
  return entries
}

/** 空查询返回全部；查询词按空格切分后要求全部命中（名称、版本、许可证均可搜）。 */
export function filterRoster(entries: RosterEntry[], query: string): RosterEntry[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!tokens.length) return entries
  return entries.filter((entry) => tokens.every((token) => entry.keywords.includes(token)))
}

/** 多份原文按固定分隔拼装；没有任何原文时给出可读的兜底说明，不留空白面板。 */
export function resolveLicenseText(
  dataset: LicenseDataset,
  entry: RosterEntry | null | undefined,
): string {
  if (!entry) return ''
  const bodies = entry.textIds
    .map((id) => dataset.texts?.[id] ?? '')
    .filter((body) => body.trim().length > 0)
  if (!bodies.length) {
    return `该组件未随包提供许可原文，按 ${entry.license} 许可使用。\n\n上游包内没有 LICENSE 文件时，可执行 npm run licenses:gen 后确认 docs/legal/third-party/ 是否已有归档；仍缺失时需从上游仓库取得原文并归档。`
  }
  return bodies.join('\n\n————————\n\n')
}

/** 概览文案：依赖数量、许可种类与缺原文数量一次说清，避免只报总数。 */
export function summarizeRoster(dataset: LicenseDataset): string {
  const parts = [
    `${dataset.summary.packageCount} 个 npm 依赖`,
    `${dataset.summary.licenseCount} 类许可`,
  ]
  if (dataset.summary.missingTextCount) parts.push(`${dataset.summary.missingTextCount} 个缺原文`)
  return parts.join(' · ')
}

/** 数据集里的动态 import 在不同打包形态下可能包一层 default，这里统一取真身。 */
export function normalizeDataset(input: unknown): LicenseDataset {
  const candidate = (input as { default?: unknown })?.default ?? input
  const dataset = candidate as LicenseDataset
  if (!dataset || typeof dataset !== 'object' || !Array.isArray(dataset.packages)) {
    throw new Error('许可数据集格式不受支持')
  }
  return dataset
}
