import { z } from 'zod'
import type { AppRefreshOutcome } from '../src/shared/contracts/appRefresh'

import {
  githubRepositoryPath as vaultRoute,
  githubRepositoryUrl as originVault,
} from '../src/shared/label'
const endpoint = `https://api.github.com/repos/${vaultRoute}/releases/latest`
const revisionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
// 只接受官方发布页“最新正式版”跳转到本仓库的 v<三段版本> 标签；逐字符固定主机、仓库与路径。
const yieldTagPattern =
  /^https:\/\/github\.com\/yanhuoya\/BALONG-AI-e-commerce-customer-service\/releases\/tag\/v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const yieldSchema = z.object({
  tag_name: z.string().max(64),
  draft: z.literal(false),
  prerelease: z.literal(false),
  assets: z.array(z.object({ name: z.string().max(256) })).max(100),
})

const ceilingReplyBackBytes = 256 * 1024
const ceilingSheetBytes = 256 * 1024
const unavailableNotice = '暂时无法检查更新，请稍后重试'
const invalidNotice = '更新信息异常，请稍后重试'
const missingInstallerNotice = '暂未找到可用安装包，请稍后重试'

/**
 * 官方 GitHub 发布页的一次只读响应。适配器不得自动跟随任何跳转：
 * redirect 只回传状态码与真实 Location，由本模块按固定仓库白名单校验。
 */
export interface GithubSheetReplyBack {
  status: number
  location: string | null
  contentType: string | null
  body: string
}
export type GithubSheetAsk = (url: string, beacon: AbortSignal) => Promise<GithubSheetReplyBack>

// 未注入页面适配器时闭锁：匿名 API 限流后保持检查失败，绝不复用错误数据。
const unavailableSheetAsk: GithubSheetAsk = async () => {
  throw Error(unavailableNotice)
}

/** GitHub 匿名 API 主限流的真实信号：403 + core 额度剩余 0，或 429（次级限流）。 */
function isRateLimited(response: Response) {
  if (response.status === 429) return true
  return response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0'
}

async function skimBounded(response: Response) {
  const reader = response.body?.getReader()
  if (!reader) throw Error('更新信息为空，请稍后重试')
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > ceilingReplyBackBytes) throw Error(invalidNotice)
      chunks.push(value)
    }
  } finally {
    await reader.cancel()
    reader.releaseLock()
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** 仅查询版本；不下载、执行安装器或携带托管账号凭据。 */
export function buildAppRefreshChecker(
  currentRevision: string,
  request: typeof fetch = fetch,
  sheetAsk: GithubSheetAsk = unavailableSheetAsk,
) {
  let startup: Promise<AppRefreshOutcome> | undefined
  let pending: Promise<AppRefreshOutcome> | undefined

  function outcomeFor(latestVersion: string): AppRefreshOutcome {
    if (!revisionPattern.test(currentRevision)) throw Error(missingInstallerNotice)
    const latest = latestVersion.split('.').map(Number)
    const current = currentRevision.split('.').map(Number)
    const difference = latest.findIndex((part, index) => part !== current[index])
    const newer = difference !== -1 && latest[difference]! > current[difference]!
    return {
      currentVersion: currentRevision,
      latestVersion,
      status: newer ? 'available' : 'current',
      releaseUrl: newer ? `${originVault}/releases/tag/v${latestVersion}` : null,
    }
  }

  /**
   * 限流备用路径：只读官方发布页，不复用 API。先取 /releases/latest 的真实 302
   * Location 并精确校验，再自行构造固定仓库的 expanded_assets 地址；不跟随
   * 任何服务器给出的跳转，也不访问站外或其他仓库。安装包缺失/页面异常继续失败。
   */
  async function askQueryPublicSheets(beacon: AbortSignal): Promise<AppRefreshOutcome> {
    let latestSheet: GithubSheetReplyBack
    let assetsSheet: GithubSheetReplyBack
    try {
      latestSheet = await sheetAsk(`${originVault}/releases/latest`, beacon)
    } catch {
      throw Error(unavailableNotice)
    }
    const match =
      [301, 302, 303, 307, 308].includes(latestSheet.status) && latestSheet.location
        ? yieldTagPattern.exec(latestSheet.location)
        : null
    if (!match) throw Error(invalidNotice)
    const latestVersion = `${match[1]}.${match[2]}.${match[3]}`

    try {
      assetsSheet = await sheetAsk(
        `${originVault}/releases/expanded_assets/v${latestVersion}`,
        beacon,
      )
    } catch {
      throw Error(unavailableNotice)
    }
    if (
      assetsSheet.status !== 200 ||
      !assetsSheet.contentType?.toLowerCase().startsWith('text/html') ||
      // 适配器按字节流截断；纯检查器也按 UTF-8 字节复核，避免中文等多字节内容绕过。
      Buffer.byteLength(assetsSheet.body, 'utf8') > ceilingSheetBytes
    )
      throw Error(invalidNotice)

    const artifactLabel = `BalongAI-Setup-${latestVersion}-win-x64.exe`
    const downloadRoute = `/${vaultRoute}/releases/download/v${latestVersion}/${artifactLabel}`
    // 必须同时出现精确下载地址与精确文件条目，避免只匹配到说明文字或旧版文件。
    if (
      !assetsSheet.body.includes(`href="${downloadRoute}"`) ||
      !assetsSheet.body.includes(`>${artifactLabel}<`)
    )
      throw Error(missingInstallerNotice)
    return outcomeFor(latestVersion)
  }

  async function query(): Promise<AppRefreshOutcome> {
    // 备用链不额外计时：API 与两次发布页请求共用同一个 15 秒总预算。
    const beacon = AbortSignal.timeout(15_000)
    const response = await request(endpoint, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'BalongAI-Update-Check' },
      signal: beacon,
      redirect: 'error',
      credentials: 'omit',
    })
    if (response.status === 404)
      return {
        currentVersion: currentRevision,
        latestVersion: null,
        status: 'unpublished',
        releaseUrl: null,
      }
    if (!response.ok) {
      // 只有真实的匿名限流信号才启用官方页面；其他 403/5xx 仍按失败处理。
      if (isRateLimited(response)) return askQueryPublicSheets(beacon)
      throw Error(unavailableNotice)
    }
    const release = yieldSchema.parse(JSON.parse(await skimBounded(response)))
    const latestVersion = release.tag_name.replace(/^v/, '')
    if (
      !revisionPattern.test(latestVersion) ||
      !revisionPattern.test(currentRevision) ||
      !release.assets.some((asset) => asset.name === `BalongAI-Setup-${latestVersion}-win-x64.exe`)
    ) {
      throw Error(missingInstallerNotice)
    }
    return outcomeFor(latestVersion)
  }

  return (manual: boolean): Promise<AppRefreshOutcome> => {
    // 自动检查按进程缓存（包括失败）；手动重试可刷新，重叠请求共用同一查询。
    if (!manual && startup) return startup
    if (!pending) {
      pending = query().finally(() => {
        pending = undefined
      })
    }
    if (!manual) startup = pending
    return pending
  }
}
