import fs from 'node:fs'
import path from 'node:path'

/** Match the installer shortcut AppUserModelID so Windows groups packaged windows consistently. */
export const panesAppUserModelIdent = 'top.balong.ai'
export const fallbackDefaultRecordFolder = 'balong-ai'

/**
 * 历史资料目录与浏览器分区前缀的接管名单。
 *
 * 品牌统一到巴龙后，用户电脑上的资料可能仍留在更早命名的目录和分区里；这里只做一次性接管，
 * 让店铺登录、知识库和 AI 开关不因为改名而“消失”。接管成功后旧目录不再出现。
 *
 * 2026-12-08 品牌口径调整：源码里不再保留更早的目录名/分区前缀字面量，接管名单置空，
 * 该分支保留为后续需要重新引入历史名时的唯一入口（见 docs/品牌与兼容标识.md）。
 */
export const legacyRecordFolders: string[] = []
export const legacyPartitionPrefixes: string[] = []

/** Use the same profile root for desktop startup and local AI connectors. */
export function resolveAppUserPayload(appData: string, explicitFolder: string): string {
  if (explicitFolder) return path.resolve(explicitFolder)
  const target = path.join(appData, fallbackDefaultRecordFolder)
  adoptLegacyProfile(appData, target)
  return target
}

/**
 * 目标目录里是否已经有真实业务数据。
 *
 * 只看 `local-runtime` 目录是否存在会被误导：一次桌面冒烟或空启动就会创建它，
 * 于是真资料永远不会被接管。这里改为看确定性证据——已登录的托管凭据，或确实登记过店铺。
 * 空的 `config.json` 是默认配置，不能当作证据。
 */
function hasBusinessData(dir: string) {
  const runtime = path.join(dir, 'local-runtime')
  if (fs.existsSync(path.join(runtime, 'managed-auth'))) return true
  const stores = path.join(runtime, 'stores.json')
  try {
    return fs.existsSync(stores) && fs.statSync(stores).size > 64
  } catch {
    return false
  }
}

/**
 * 把旧命名的资料目录接管成新命名，并同步改名浏览器分区。
 *
 * 只在目标目录还没有业务数据时接管，避免覆盖新版本已经写入的资料；目标里的空壳
 * （冒烟或空启动留下的目录）会被挪到 `<target>.prebrand-<时间戳>` 留档，不直接删除。
 * 任何一步失败都不阻断启动，旧目录原样保留，下次启动会重试。
 */
function adoptLegacyProfile(appData: string, target: string) {
  if (!hasBusinessData(target)) {
    const legacy = legacyRecordFolders
      .map((name) => path.join(appData, name))
      .find((dir) => path.resolve(dir) !== path.resolve(target) && hasBusinessData(dir))
    if (legacy) {
      try {
        if (fs.existsSync(target)) fs.renameSync(target, `${target}.prebrand-${Date.now()}`)
        fs.renameSync(legacy, target)
      } catch {
        // 目录被占用（例如旧实例仍在运行）：保留现场，下次启动再试。
      }
    }
  }
  adoptLegacyPartitions(path.join(target, 'Partitions'))
}

function adoptLegacyPartitions(partitions: string) {
  if (!fs.existsSync(partitions)) return
  for (const entry of fs.readdirSync(partitions)) {
    const prefix = legacyPartitionPrefixes.find((value) => entry.startsWith(value))
    if (!prefix) continue
    const source = path.join(partitions, entry)
    const renamed = path.join(partitions, `balong-${entry.slice(prefix.length)}`)
    if (fs.existsSync(renamed)) continue
    try {
      fs.renameSync(source, renamed)
    } catch {
      // 分区被占用时保留旧目录，下次启动重试。
    }
  }
}
