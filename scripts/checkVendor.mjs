import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

// vendor 上游清单校验：任何一项不成立都阻断发布，并把问题一次性列全，
// 避免逐个文件抛错让人反复重跑。
let failed = false
for (const directory of ['vendor/balong-runtime']) {
  const root = path.resolve(directory)
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'source-files.json'), 'utf8'))
  const missing = []
  const drifted = []
  for (const file of manifest.files) {
    const target = path.resolve(root, file.path)
    if (!target.startsWith(root + path.sep)) throw new Error('上游清单包含非法路径')
    if (!fs.existsSync(target)) {
      missing.push(file.path)
      continue
    }
    const hash = crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex')
    if (hash !== file.sha256) drifted.push(file.path)
  }
  if (missing.length || drifted.length) {
    failed = true
    console.error(`${directory} 上游清单校验未通过（固定提交 ${manifest.commit.slice(0, 7)}）：`)
    for (const file of missing) {
      console.error(`  清单有条目但本地缺失：${file}`)
    }
    for (const file of drifted) {
      console.error(`  文件已改动且缺少一致说明：${file}`)
    }
    console.error('  处理方式见 vendor/balong-runtime/PROVENANCE.md 的升级与回填流程。')
    continue
  }
  console.log(
    `${directory} 上游源码完整性通过：${manifest.files.length} 个文件，固定提交 ${manifest.commit.slice(0, 7)}`,
  )
}
if (failed) process.exit(1)
