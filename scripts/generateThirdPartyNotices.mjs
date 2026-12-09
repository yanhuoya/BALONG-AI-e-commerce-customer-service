// 生成随包分发的第三方组件清单：只读 package-lock.json，不联网、不读 node_modules。
// 输出 docs/legal/THIRD_PARTY_NOTICES.md，内容确定（无时间戳），可与源字节逐份比对。
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve('.')
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'))
const outFile = path.join(root, 'docs/legal/THIRD_PARTY_NOTICES.md')

// 界面素材盘点：按文件名归类，并按文件头判断真实格式（截图被改扩展名的情况要暴露出来）。
const imagesDir = path.join(root, 'src/UI/images')
const formatOf = (file) => {
  const head = fs.readFileSync(file).subarray(0, 12)
  if (head[0] === 0x89 && head.subarray(1, 4).toString('latin1') === 'PNG') return 'PNG'
  if (head[0] === 0xff && head[1] === 0xd8) return 'JPEG'
  if (head.subarray(0, 4).toString('latin1') === 'RIFF') return 'WebP'
  if (head.subarray(0, 3).toString('latin1') === 'GIF') return 'GIF'
  if (head.subarray(0, 5).toString('latin1').startsWith('<?xml')) return 'SVG'
  return '未知'
}
const imageRows = () =>
  fs
    .readdirSync(imagesDir)
    .filter((name) => /\.(png|svg|webp|jpg)$/i.test(name))
    .sort()
    .map((name) => {
      const file = path.join(imagesDir, name)
      const kind = /^workbenchPlatform/.test(name)
        ? '平台官方标识'
        : /Tutorial/.test(name)
          ? '平台界面截图'
          : '项目自制'
      return {
        name,
        kind,
        format: formatOf(file),
        ext: path.extname(name).slice(1).toUpperCase(),
        kb: Math.round(fs.statSync(file).size / 1024),
      }
    })

const normalize = (license) => {
  if (!license) return 'UNKNOWN'
  if (typeof license === 'string') return license
  if (Array.isArray(license)) return license.map((item) => item?.type ?? String(item)).join(' OR ')
  return license.type ?? 'UNKNOWN'
}

const packages = new Map()
for (const [key, value] of Object.entries(lock.packages ?? {})) {
  if (!key || !key.includes('node_modules/')) continue
  if (value.dev) continue
  const name = value.name ?? key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length)
  if (name.startsWith('.')) continue
  const version = value.version ?? '0.0.0'
  const id = `${name}@${version}`
  if (packages.has(id)) continue
  packages.set(id, { name, version, license: normalize(value.license), optional: !!value.optional })
}

const rows = [...packages.values()].sort((a, b) => a.name.localeCompare(b.name))
const summary = new Map()
for (const row of rows) summary.set(row.license, (summary.get(row.license) ?? 0) + 1)
const summaryRows = [...summary.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))

const cell = (text) => String(text).replaceAll('|', '\\|')

const lines = []
lines.push('# 第三方组件与许可声明')
lines.push('')
lines.push(
  '> 本文件由 `scripts/generateThirdPartyNotices.mjs` 根据 `package-lock.json` 生成，请勿手工编辑。',
)
lines.push('> 许可变更后执行 `npm run licenses:gen` 重新生成，并随安装包分发本文件。')
lines.push('')
lines.push('## 1. 适用范围')
lines.push('')
lines.push('本文件覆盖随桌面端安装包（ASAR）与 ZIP 便携版一并分发的第三方软件组成部分，包括：')
lines.push('')
lines.push('- npm 生产依赖（`package.json` 的 `dependencies` 及其传递依赖，见第 2 节）；')
lines.push('- 随包分发的 Electron / Chromium 运行时（见第 3 节）；')
lines.push('- `vendor/` 下内嵌的上游源码（见第 4 节）；')
lines.push('- 图标、截图与其他界面素材（见第 5、6 节）。')
lines.push('')
lines.push(
  '本文件不涵盖未随包分发的开发依赖（`devDependencies`，例如构建工具、测试框架、`electron-builder`）；这些组件仅在本机开发与打包阶段使用，不进入交付物，其许可义务不因本仓库的 Apache-2.0 声明而改变。',
)
lines.push('')
lines.push('## 2. npm 生产依赖')
lines.push('')
lines.push(
  `随包分发的生产依赖共 **${rows.length}** 个（去重后的 \`name@version\` 计数），许可分布如下。`,
)
lines.push('')
lines.push('| 许可证 | 组件数 |')
lines.push('| --- | ---: |')
for (const [license, count] of summaryRows) lines.push(`| ${cell(license)} | ${count} |`)
lines.push('')
lines.push('### 2.1 明细')
lines.push('')
lines.push('| 组件 | 版本 | 许可证 | 可选 |')
lines.push('| --- | --- | --- | --- |')
for (const row of rows) {
  lines.push(
    `| ${cell(row.name)} | ${cell(row.version)} | ${cell(row.license)} | ${row.optional ? '是' : ''} |`,
  )
}
lines.push('')
lines.push(
  '各组件完整许可原文位于 `node_modules/<组件>/LICENSE*` 或随包附带的同类文件；分发时须保留这些版权声明与许可文本。',
)
lines.push('')
lines.push('双许可组件按下述方式择一履行，本仓库选择宽松分支：')
lines.push('')
lines.push('- `jszip`（MIT OR GPL-3.0-or-later）→ 按 **MIT** 履行；')
lines.push('- `type-fest`（MIT OR CC0-1.0）→ 按 **MIT** 履行；')
lines.push('- `utf8-byte-length`、`sanitize-filename`（WTFPL 分支）→ 按 **WTFPL/ISC** 履行；')
lines.push('- `pako`（MIT AND Zlib）→ 两份许可均保留。')
lines.push('')
lines.push('## 3. Electron 与 Chromium')
lines.push('')
lines.push(
  '安装包内含 Electron 运行时，其中捆绑 Chromium 及其第三方组件。相关许可文本由 Electron 自身随包提供（`LICENSES.chromium.html`、`LICENSE`、`version` 等文件），分发时须原样保留，不得删除或改写。',
)
lines.push('')
lines.push('## 4. vendor/ 内嵌组件')
lines.push('')
lines.push('| 目录 | 内容 | 许可 | 来源与完整性 |')
lines.push('| --- | --- | --- | --- |')
lines.push(
  '| `vendor/balong-runtime/` | 桌面运行时（适配器、注入脚本、主进程模块） | Apache-2.0 | `vendor/balong-runtime/PROVENANCE.md`、`source-files.json`（逐文件 SHA-256） |',
)
lines.push(
  '| `vendor/xianyu-bridge/` | 闲鱼页面桥接脚本 `bridge.js` | Apache-2.0（见该目录 `LICENSE`） | `vendor/xianyu-bridge/PROVENANCE.md` |',
)
lines.push('')
lines.push('## 5. 平台名称、图标与商标')
lines.push('')
lines.push(
  '淘宝、天猫、千牛、闲鱼、拼多多、抖店、京东、京麦、快手、得物、微信等平台名称、图标、界面截图与商标归各权利人所有。仓库的软件许可不构成对这些标识的任何授权；界面中出现的平台标识仅用于说明适配对象。',
)
lines.push('')
const platformAssets = imageRows().filter((row) => row.kind === '平台官方标识')
if (platformAssets.length) {
  lines.push('### 5.1 仓库内的平台官方标识')
  lines.push('')
  lines.push('以下文件是各平台的官方 App 标识，属第三方商标与美术作品，**不是本项目自制素材**：')
  lines.push('')
  lines.push('| 文件 | 引用平台 | 格式 | 大小 |')
  lines.push('| --- | --- | --- | ---: |')
  const platformOf = (name) => {
    const map = {
      Taobao: '淘宝',
      Qianniu: '千牛',
      Xianyu: '闲鱼',
      Pdd: '拼多多',
      Doudian: '抖店',
      Jd: '京东',
      Jingmai: '京麦',
      Kuaishou: '快手',
      Dewu: '得物',
      Wechat: '微信',
      Qianfan: '千帆',
    }
    for (const [key, label] of Object.entries(map)) if (name.includes(key)) return label
    return '未知'
  }
  for (const row of platformAssets) {
    lines.push(
      `| \`src/UI/images/${row.name}\` | ${platformOf(row.name)} | ${row.format} | ${row.kb} KB |`,
    )
  }
  lines.push('')
  lines.push(
    '使用边界：仅用于在界面中指明适配对象，不得用于应用图标、商标注册、宣传背书或暗示平台合作。对外发布前建议替换为自绘的中性图形或纯文字标签；保留时须在应用内一并提供"平台标识归各权利人所有"的说明。',
  )
  lines.push('')
} else {
  lines.push('仓库当前不含平台官方标识文件。')
  lines.push('')
}
lines.push('## 6. 素材与字体')
lines.push('')
const screenshots = imageRows().filter((row) => row.kind === '平台界面截图')
const ownAssets = imageRows().filter((row) => row.kind === '项目自制')
lines.push(
  `项目自制素材（${ownAssets.length} 个）：${ownAssets.map((row) => `\`${row.name}\``).join('、')}。这些素材随代码许可提供，但不构成对第三方复用的授权。`,
)
lines.push('')
if (screenshots.length) {
  lines.push(`平台界面截图（${screenshots.length} 个）：`)
  lines.push('')
  lines.push('| 文件 | 实际格式 | 扩展名 | 大小 |')
  lines.push('| --- | --- | --- | ---: |')
  for (const row of screenshots) {
    const mismatch = row.format !== row.ext ? '（扩展名与实际格式不符）' : ''
    lines.push(
      `| \`src/UI/images/${row.name}\` | ${row.format}${mismatch} | .${row.ext.toLowerCase()} | ${row.kb} KB |`,
    )
  }
  lines.push('')
  lines.push(
    '这些图片是平台客户端界面的截图，界面设计与其中的图标、文案归各平台权利人。对外发布前应替换为自绘示意或对平台名称做文字化处理，或取得权利人许可；仅在本机引导流程中使用不改变其权利归属。',
  )
  lines.push('')
} else {
  lines.push(
    '仓库不含平台客户端界面截图：二次开发的引导与说明改用文字步骤或本项目界面自截，避免把第三方软件界面、系统界面与他人品牌一并分发。',
  )
  lines.push('')
}
lines.push('仓库当前不内嵌第三方字体文件；如后续引入字体，须在本节补充字体名称、权利人与许可。')
lines.push('')
lines.push('## 7. 应用内入口')
lines.push('')
lines.push(
  '软件内「配置中心 → 关于 → 开源许可」（等价地址 `#/licenses`）可离线查阅本清单的机器可读版本：组件、版本、许可证与原文逐条可搜索。该页面数据由 `scripts/collectLicenses.mjs` 生成到 `src/generated/licenses.json`，随构建产物进入安装包，运行时不联网。',
)
lines.push('')
lines.push('## 8. 维护要求')
lines.push('')
lines.push(
  '1. 新增或升级依赖后执行 `npm run licenses:gen`，把生成结果与 `package-lock.json` 一并提交。',
)
lines.push(
  '2. 引入 copyleft 许可（GPL/AGPL/LGPL/SSPL 等）或来源不明代码前，先评估分发义务，不得直接合入。',
)
lines.push(
  '3. `scripts/packageSmoke.ts` 会校验本文件与打包产物中的副本逐字节一致、以及许可数据 chunk 是否随包，不一致即视为发布阻断。',
)
lines.push('')

const content = `${lines.join('\n')}\n`
const checkOnly = process.argv.includes('--check')

if (checkOnly) {
  const current = fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf8') : ''
  if (current !== content) {
    console.error(
      `${path.relative(root, outFile)} 与 package-lock.json 不一致，请执行 npm run licenses:gen 重新生成。`,
    )
    process.exit(1)
  }
  console.log(`第三方许可声明已是最新：${rows.length} 个生产依赖，${summary.size} 类许可`)
} else {
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, content, 'utf8')
  console.log(
    `已生成 ${path.relative(root, outFile)}：${rows.length} 个生产依赖，${summary.size} 类许可`,
  )
}
