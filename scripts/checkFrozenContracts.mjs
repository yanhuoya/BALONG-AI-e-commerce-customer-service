/**
 * 冻结契约门禁：改名/重构后，对外协议字面量、平台页面 hook 名称、存储键与
 * vendor 上游字节必须完全不变。任何一项缺失都说明改动越过了契约边界。
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import process from 'node:process'

const root = path.resolve(import.meta.dirname, '..')

const failures = []
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')

function assertTokens(file, tokens) {
  const text = read(file)
  for (const token of tokens)
    if (!text.includes(token)) failures.push(`${file} 缺少冻结字面量：${token}`)
}

function assertAnywhere(dirs, tokens) {
  const texts = dirs.map((dir) => readTree(path.join(root, dir))).join('\n')
  for (const token of tokens) if (!texts.includes(token)) failures.push(`缺少冻结字面量：${token}`)
}

function readTree(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) return readTree(full)
      return /\.(ts|vue|cjs|js)$/.test(entry.name) ? [fs.readFileSync(full, 'utf8')] : []
    })
    .join('\n')
}

// 1. AI 回复工具协议：工具名、阶段名、wire 字段与引用前缀。
assertTokens('electron/merchandiseAnswerContract.ts', [
  "'get_product_detail'",
  "'get_product_stock'",
  "'get_product_material'",
  "'query_products'",
  "'get_product_skus'",
  'product_code',
  'sku_id',
  'reference_id',
  'client_request_id',
  'product_codes',
  'requires_details',
  'tool_call_id',
  'isAudited',
  'serviceCommitments',
  'capturedAt',
  '采集信息',
  '基本信息',
  '商品属性',
  '商品描述',
  '服务与承诺',
  '配送规则',
  '运费模板',
  '包邮配送区域',
  '买家付运费区域',
  '不配送区域',
])

// 2. 页面桥传输层的注入侧契约。
assertTokens('electron/xianyu/relayTenant.ts', [
  'window.balongXianyuTransport',
  'window.balongXianyuBridge',
  'ipc.postMessage',
  "'reply'",
  "'event'",
  "'ready'",
  "'alarm'",
  'goofish.com',
])

// 3. Adapter Contract v2 的失败枚举与接入方式。
assertTokens('electron/xianyu/connector.ts', [
  'hook_not_ready',
  'input_not_found',
  'input_busy',
  'send_unconfirmed',
])

// 4. 拼多多页面 hook 的操作名与全局名。
assertAnywhere(
  ['electron'],
  [
    '__pddWeb',
    '__PDD_WEB_VER',
    'reviewHistory',
    'prepareNativeTextSend',
    'confirmNativeTextSend',
    'cancelNativeTextSend',
    'scanProductCards',
    'readTabCounts',
    'data-balong-thread',
  ],
)

// 5. 商品列表查询的分页与完整标题字段。
assertAnywhere(['electron', 'src'], ['page_size', 'total_pages', 'full_name', 'merchant_code'])

// 6. 渲染层与主进程之间的桥名与 IPC 前缀。
assertAnywhere(
  ['electron', 'src'],
  ["'balongDesktop'", 'business:', 'knowledge:', 'win:', 'configuration:'],
)

// 6. 存储键与资料目录名。
assertAnywhere(
  ['electron', 'src'],
  [
    'platform-products',
    'simulator-stores.json',
    'startup-agreement.json',
    'store-purges',
    'balong-ai',
    'balong-local',
  ],
)

// 7. vendor 上游字节必须与清单一致。
for (const directory of ['vendor/balong-runtime']) {
  const base = path.resolve(root, directory)
  const manifest = JSON.parse(fs.readFileSync(path.join(base, 'source-files.json'), 'utf8'))
  for (const file of manifest.files) {
    const target = path.resolve(base, file.path)
    if (!target.startsWith(base + path.sep)) throw new Error('上游清单包含非法路径')
    const hash = crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex')
    if (hash !== file.sha256) failures.push(`${directory} 上游文件已改动：${file.path}`)
  }
}

if (failures.length) {
  console.error(`冻结契约校验失败 ${failures.length} 项：\n${failures.join('\n')}`)
  process.exitCode = 1
} else {
  console.log('冻结契约校验通过：工具协议、hook 契约、IPC、存储键与 vendor 字节均未改变')
}
