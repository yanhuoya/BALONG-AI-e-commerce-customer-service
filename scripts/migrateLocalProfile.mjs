import { lstatSync, readdirSync, renameSync } from 'node:fs'
import path from 'node:path'

function entryAt(file) {
  try {
    return lstatSync(file)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return undefined
  }
}

function requireDirectory(directory) {
  if (!entryAt(directory)?.isDirectory()) {
    throw new Error('资料或登录分区目录不存在，或指向其他位置。')
  }
}

function migrateProfile(source, namespace) {
  if (!source || !path.isAbsolute(source) || !namespace || !/^[a-z0-9-]+$/.test(namespace)) {
    throw new Error('请提供原资料目录的绝对路径及原登录分区命名空间。')
  }

  const profile = path.resolve(source)
  const target = path.join(path.dirname(profile), 'balong-ai')
  if (entryAt(target)) throw new Error('目标资料目录已存在，迁移未执行。')

  requireDirectory(profile)
  requireDirectory(path.join(profile, 'local-runtime'))
  const partitions = path.join(profile, 'Partitions')
  const plan = []
  if (entryAt(partitions)) {
    requireDirectory(partitions)
    const prefixes = ['balong-assist-', 'balong-']
    const assigned = new Set()
    const names = readdirSync(partitions)
    for (const name of names) {
      const prefix = prefixes.find((value) => name.startsWith(value))
      if (!prefix || !name.startsWith(prefix + namespace + '-')) continue

      const before = path.join(partitions, name)
      requireDirectory(before)
      const store = name.slice((prefix + namespace + '-').length)
      const after = path.join(partitions, prefix + 'local-' + store)
      if (!store) throw new Error('原登录分区名称无效，迁移未执行。')
      if (before === after) continue
      if (assigned.has(after) || entryAt(after)) {
        throw new Error('目标登录分区已存在或分区名称无效，迁移未执行。')
      }
      assigned.add(after)
      plan.push({ before, after })
    }
    const hasUnmigratedPartition = names.some((name) => {
      const prefix = prefixes.find((value) => name.startsWith(value))
      return prefix && !name.startsWith(prefix + 'local-')
    })
    if (!plan.length && hasUnmigratedPartition) {
      throw new Error('资料目录中没有匹配原命名空间的分区，迁移未执行。')
    }
  }

  const moved = []
  try {
    for (const partition of plan) {
      renameSync(partition.before, partition.after)
      moved.push(partition)
    }
    renameSync(profile, target)
  } catch (error) {
    try {
      for (const { before, after } of moved.reverse()) renameSync(after, before)
    } catch {
      throw new Error('迁移中断，部分分区未能还原。请保留原目录并检查后再启动巴龙。')
    }
    throw error
  }
  return moved.length
}

try {
  const moved = migrateProfile(process.argv[2], process.argv[3])
  console.log(`已迁移巴龙本机资料和 ${moved} 个登录分区。`)
} catch (error) {
  console.error(
    error.code ? `迁移失败（${error.code}）。请关闭巴龙并确认资料目录可写。` : error.message,
  )
  process.exitCode = 1
}
