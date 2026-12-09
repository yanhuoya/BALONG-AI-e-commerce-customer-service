// 收集随包分发的许可原文，产出界面可直接展示的许可数据集。
// 只读 package-lock.json、node_modules 与仓库内的许可材料，不联网、不写散文件。
// 输出 src/generated/licenses.json（构建期生成，git 忽略），文本按哈希去重，避免重复体积。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const root = path.resolve('.')
const outFile = path.join(root, 'src/generated/licenses.json')
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'))
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))

const MAX_TEXT_BYTES = 262_144
const LICENSE_FILE_PATTERN =
  /^(licen[cs]e|copying|copyright|notice|unlicense)([.-][\w-]+)?(\.(md|txt|markdown))?$/i
const TEXT_EXTENSION_PATTERN = /(\.(md|txt|markdown))?$/i

const normalizeLicense = (license) => {
  if (!license) return 'UNKNOWN'
  if (typeof license === 'string') return license
  if (Array.isArray(license)) return license.map((item) => item?.type ?? String(item)).join(' OR ')
  return license.type ?? 'UNKNOWN'
}

/** 文本去重：同一份 MIT 原文只存一次，组件条目只留哈希引用。 */
const texts = new Map()
const rememberText = (label, body) => {
  const text = String(body).replaceAll('\r\n', '\n').trimEnd()
  if (!text) return null
  if (Buffer.byteLength(text, 'utf8') > MAX_TEXT_BYTES) {
    const clipped = `${text.slice(0, MAX_TEXT_BYTES)}\n\n[文本超过本文件收录上限，已截断；完整原文见组件包内的 ${label}]`
    const id = crypto.createHash('sha256').update(clipped).digest('hex').slice(0, 16)
    texts.set(id, clipped)
    return id
  }
  const id = crypto.createHash('sha256').update(text).digest('hex').slice(0, 16)
  texts.set(id, text)
  return id
}

const readIfPresent = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '')

const findLicenseFiles = (directory) => {
  if (!fs.existsSync(directory)) return []
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter((name) => LICENSE_FILE_PATTERN.test(name) && TEXT_EXTENSION_PATTERN.test(name))
    .sort((a, b) => {
      const rank = (name) => (/^licen[cs]e/i.test(name) ? 0 : /^copying/i.test(name) ? 1 : 2)
      return rank(a) - rank(b) || a.localeCompare(b)
    })
}

const packages = []
for (const [key, value] of Object.entries(lock.packages ?? {})) {
  if (!key || !key.includes('node_modules/')) continue
  if (value.dev) continue
  const name = value.name ?? key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length)
  if (name.startsWith('.')) continue
  const version = value.version ?? '0.0.0'
  const directory = path.join(root, key)
  const licenseFiles = findLicenseFiles(directory)
  const textIds = []
  for (const file of licenseFiles) {
    const id = rememberText(`${name}/${file}`, readIfPresent(path.join(directory, file)))
    if (id && !textIds.includes(id)) textIds.push(id)
  }
  packages.push({
    name,
    version,
    license: normalizeLicense(value.license),
    optional: Boolean(value.optional),
    textIds,
    source: licenseFiles.length ? 'package' : 'none',
  })
}

/**
 * 有些发包时没带 LICENSE（element-plus、js-tiktoken 等），平台分包则只带自己的壳。
 * 处理顺序：优先用人工归档的上游原文（docs/legal/third-party/），再退到同族主包（如 @napi-rs/canvas-* → @napi-rs/canvas）。
 */
const byName = new Map(packages.map((item) => [item.name, item]))
for (const item of packages) {
  if (item.textIds.length) continue
  const archiveName = `${item.name.replaceAll('/', '__')}@${item.version}.txt`
  const archived = path.join(root, 'docs/legal/third-party', archiveName)
  if (fs.existsSync(archived)) {
    const id = rememberText(`${item.name}/upstream`, readIfPresent(archived))
    if (id) {
      item.textIds.push(id)
      item.source = 'archive'
      continue
    }
  }
  let base = item.name
  while (base.includes('-')) {
    base = base.slice(0, base.lastIndexOf('-'))
    const donor = byName.get(base)
    if (donor?.textIds.length) {
      item.textIds.push(...donor.textIds)
      item.source = `inherited:${base}`
      break
    }
  }
}
packages.sort((a, b) => a.name.localeCompare(b.name))

/** 仓库自身的许可材料：即便打包后读不到源码目录，界面也能展示同一份文本。 */
const projectFiles = [
  { label: 'LICENSE', file: 'LICENSE' },
  { label: 'NOTICE', file: 'NOTICE' },
  { label: '许可范围（LICENSE_SCOPE）', file: 'docs/legal/LICENSE_SCOPE.md' },
  { label: '许可政策（LICENSING）', file: 'docs/legal/LICENSING.md' },
  { label: '第三方组件声明（THIRD_PARTY_NOTICES）', file: 'docs/legal/THIRD_PARTY_NOTICES.md' },
  { label: '商业授权说明（COMMERCIAL_LICENSE）', file: 'docs/legal/COMMERCIAL_LICENSE.md' },
]
const project = []
for (const { label, file } of projectFiles) {
  const body = readIfPresent(path.join(root, file))
  if (!body) continue
  const id = rememberText(file, body)
  project.push({ label, id })
}

const vendored = [
  {
    label: 'vendor/balong-runtime（桌面运行时）',
    license: 'Apache-2.0',
    files: ['vendor/balong-runtime/LICENSE', 'vendor/balong-runtime/LICENSING.md'],
  },
  {
    label: 'vendor/xianyu-bridge（闲鱼桥接脚本）',
    license: 'Apache-2.0',
    files: ['vendor/xianyu-bridge/LICENSE'],
  },
].map((entry) => {
  const textIds = []
  for (const file of entry.files) {
    const id = rememberText(file, readIfPresent(path.join(root, file)))
    if (id && !textIds.includes(id)) textIds.push(id)
  }
  return { ...entry, files: undefined, textIds }
})

const runtime = {
  label: 'Electron / Chromium 运行时',
  license: 'MIT（Electron）/ BSD-3-Clause 等（Chromium 及其第三方组件）',
  // Chromium 的完整清单在安装目录的 LICENSES.chromium.html，体量过大不内联，这里只给指路说明。
  textIds: [
    rememberText(
      'electron-runtime',
      [
        'Electron 及其捆绑的 Chromium 含大量第三方组件，完整许可文本由运行时自身随包提供：',
        '',
        '- 安装目录下的 LICENSES.chromium.html（Chromium 及其第三方组件全量清单）',
        '- 安装目录下的 LICENSE（Electron 自身许可）',
        '- 安装目录下的 version（运行时版本，便于定位对应清单）',
        '',
        '这些文件随安装包原样分发，不得删除或改写。',
      ].join('\n'),
    ),
  ].filter(Boolean),
}

const summary = new Map()
for (const item of packages) summary.set(item.license, (summary.get(item.license) ?? 0) + 1)

const dataset = {
  schemaVersion: 1,
  product: {
    name: packageJson.productName ?? packageJson.name,
    version: packageJson.version,
    license: 'Apache-2.0',
  },
  summary: {
    packageCount: packages.length,
    licenseCount: summary.size,
    missingTextCount: packages.filter((item) => item.textIds.length === 0).length,
    byLicense: [...summary.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([license, count]) => ({ license, count })),
  },
  project,
  vendored,
  runtime,
  packages,
  texts: Object.fromEntries([...texts.entries()].sort((a, b) => a[0].localeCompare(b[0]))),
}

const content = `${JSON.stringify(dataset, null, 2)}\n`
const checkOnly = process.argv.includes('--check')
const label = path.relative(root, outFile)

if (checkOnly) {
  const current = fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf8') : ''
  if (current !== content) {
    console.error(
      `${label} 与 package-lock.json / node_modules 不一致，请执行 npm run licenses:gen。`,
    )
    process.exit(1)
  }
  console.log(`许可数据集已是最新：${packages.length} 个组件，${texts.size} 份去重文本`)
} else {
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, content, 'utf8')
  const sizeMb = (Buffer.byteLength(content, 'utf8') / 1024 / 1024).toFixed(2)
  console.log(`已生成 ${label}：${packages.length} 个组件，${texts.size} 份去重文本，${sizeMb} MB`)
}
