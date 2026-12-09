import { describe, expect, it } from 'vitest'
import {
  buildRoster,
  filterRoster,
  normalizeDataset,
  resolveLicenseText,
  rosterGroupLabels,
  summarizeRoster,
  type LicenseDataset,
} from '../src/modules/legal/licenseRoster'

const licenseText = 'MIT License\n\nCopyright (c) 2026 Fixture'

function fixture(): LicenseDataset {
  return {
    schemaVersion: 1,
    product: { name: '巴龙AI电商客服', version: '1.0.468', license: 'Apache-2.0' },
    summary: {
      packageCount: 2,
      licenseCount: 2,
      missingTextCount: 1,
      byLicense: [
        { license: 'MIT', count: 1 },
        { license: 'Apache-2.0', count: 1 },
      ],
    },
    project: [{ label: 'LICENSE', id: 'project-license' }],
    runtime: {
      label: 'Electron / Chromium 运行时',
      license: 'MIT（Electron）',
      textIds: ['runtime-text'],
    },
    vendored: [{ label: 'vendor/demo（内嵌）', license: 'Apache-2.0', textIds: ['vendor-text'] }],
    packages: [
      {
        name: 'zod',
        version: '4.6.7',
        license: 'MIT',
        optional: false,
        textIds: ['mit-text'],
        source: 'package',
      },
      {
        name: 'silent-pkg',
        version: '1.0.0',
        license: 'ISC',
        optional: true,
        textIds: [],
        source: 'none',
      },
    ],
    texts: {
      'project-license': 'Apache License 2.0',
      'runtime-text': 'Electron license',
      'vendor-text': 'Vendor license',
      'mit-text': licenseText,
    },
  }
}

describe('许可清单条目', () => {
  it('按本项目、运行时、内嵌组件、依赖的固定顺序分组', () => {
    const entries = buildRoster(fixture())
    expect(entries.map((entry) => entry.group)).toEqual([
      'project',
      'runtime',
      'vendored',
      'package',
      'package',
    ])
    expect(entries[0].title).toBe('LICENSE')
    expect(entries.at(-1)?.title).toBe('silent-pkg')
  })

  it('依赖副标题标出可选依赖与缺失原文的来源', () => {
    const entries = buildRoster(fixture())
    const optional = entries.find((entry) => entry.title === 'silent-pkg')
    expect(optional?.subtitle).toContain('可选依赖')
    expect(optional?.subtitle).toContain('未随包提供许可原文')
    expect(entries.find((entry) => entry.title === 'zod')?.subtitle).toBe('4.6.7')
  })

  it('分组标签覆盖全部组，避免界面出现空标题', () => {
    for (const group of ['project', 'runtime', 'vendored', 'package'] as const) {
      expect(rosterGroupLabels[group]).toBeTruthy()
    }
  })
})

describe('许可清单检索', () => {
  it('空查询返回全部条目', () => {
    const entries = buildRoster(fixture())
    expect(filterRoster(entries, '   ')).toHaveLength(entries.length)
  })

  it('多个关键词需全部命中，可按名称、版本与许可证检索', () => {
    const entries = buildRoster(fixture())
    expect(filterRoster(entries, 'zod 4.6.7').map((entry) => entry.title)).toEqual(['zod'])
    expect(filterRoster(entries, 'mit').map((entry) => entry.title)).toContain('zod')
    expect(filterRoster(entries, 'zod isc')).toEqual([])
  })
})

describe('许可原文展示', () => {
  it('多份原文按固定分隔拼装', () => {
    const dataset = fixture()
    const entry = buildRoster(dataset).find((item) => item.title === 'LICENSE')
    expect(resolveLicenseText(dataset, entry)).toBe('Apache License 2.0')
  })

  it('缺原文时给出可读兜底而不是空白', () => {
    const dataset = fixture()
    const entry = buildRoster(dataset).find((item) => item.title === 'silent-pkg')
    const text = resolveLicenseText(dataset, entry)
    expect(text).toContain('ISC')
    expect(text).toContain('licenses:gen')
  })

  it('未选中条目时不返回内容', () => {
    expect(resolveLicenseText(fixture(), null)).toBe('')
  })
})

describe('许可清单概览', () => {
  it('同时报出依赖数、许可种类与缺原文数量', () => {
    expect(summarizeRoster(fixture())).toBe('2 个 npm 依赖 · 2 类许可 · 1 个缺原文')
  })

  it('不缺原文时不出现多余提示', () => {
    const dataset = fixture()
    dataset.summary.missingTextCount = 0
    expect(summarizeRoster(dataset)).toBe('2 个 npm 依赖 · 2 类许可')
  })
})

describe('许可数据集载入', () => {
  it('兼容 default 包装与直接导出', () => {
    const dataset = fixture()
    expect(normalizeDataset(dataset).product.version).toBe('1.0.468')
    expect(normalizeDataset({ default: dataset }).product.version).toBe('1.0.468')
  })

  it('结构不符时报错而不是渲染空页面', () => {
    expect(() => normalizeDataset({ schemaVersion: 1 })).toThrow('许可数据集格式不受支持')
  })
})
