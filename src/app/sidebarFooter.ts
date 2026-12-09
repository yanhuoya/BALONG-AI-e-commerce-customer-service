import { computed } from 'vue'
import { useEngineShop } from '../shared/state/engine'
import { getDesktop } from '@/shared/platform/desktop'
import type { HostedMode } from '../shared/contracts/hosted'

/**
 * 左下角额度读取服务端账号聚合的 legacy `trial.remaining` 字段。
 * 字段名虽为 trial，服务端实际把试用和付费可用次数聚合在这里，因此界面
 * 只称“账号当前可用次数”，不能把它描述成试用剩余。
 * 这里的登录判定与 billing/useBilling.ts 保持一致；本机 Key、待重启和
 * 尚未同步的账号分别显示短状态，不能用 0 或演示数字冒充真实余额。
 */
export type SidebarBalanceMode = 'loading' | 'local' | 'login' | 'restart' | 'unknown' | 'ready'

export interface SidebarBalance {
  state: SidebarBalanceMode
  balance: number | null
  label: string
  detail: string
  canRecharge: boolean
}

export interface SidebarBalanceEntry {
  available: boolean
  workspaceId: string
  loading: boolean
  managed: HostedMode
}

const waiting = (detail: string): SidebarBalance => ({
  state: 'loading',
  balance: null,
  label: '待核对',
  detail,
  canRecharge: false,
})
function quotaTag(value: number | undefined): string | null {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return null
  return value.toLocaleString('zh-CN')
}

export function deriveSidebarBalance(input: SidebarBalanceEntry): SidebarBalance {
  if (!input.available) return waiting('浏览器预览或本机服务尚未就绪')
  if (!input.workspaceId && input.loading) return waiting('正在等待本机账号快照')
  const managed = input.managed
  if (managed.restartRequired) {
    return {
      state: 'restart',
      balance: null,
      label: '待重启',
      detail: '账号模式切换需要重启软件后生效',
      canRecharge: false,
    }
  }
  const signedIn =
    managed.active.mode === 'managed' &&
    !managed.restartRequired &&
    managed.session.status === 'signed_in'
  if (signedIn) {
    const remaining = managed.session.account?.trial.remaining
    const label = quotaTag(remaining)
    if (label === null) {
      return {
        state: 'unknown',
        balance: null,
        label: '待核对',
        detail: '已登录，但尚未取得可用额度',
        canRecharge: true,
      }
    }
    return {
      state: 'ready',
      balance: remaining!,
      label,
      detail: '账号当前可用次数',
      canRecharge: true,
    }
  }
  if (managed.active.mode === 'managed') {
    return {
      state: 'login',
      balance: null,
      label: '需登录',
      detail: '托管账号尚未登录',
      canRecharge: false,
    }
  }
  return {
    state: 'local',
    balance: null,
    label: '本机 Key',
    detail: '当前使用本机 Key，不读取托管账号算力',
    canRecharge: false,
  }
}

/**
 * 顶栏胶囊的短状态文案与配色。
 * 本机 Key 模式必须自报来源：此前只看托管登录态，本机 Key 在用时顶栏仍写「未登录」，
 * 用户无法判断模型调用到底走哪条通道。状态只由快照派生，读取中不放行任何结论。
 */
export type CapsuleTone = 'ok' | 'idle' | 'muted' | 'warn'

export function capsuleStateLabel(state: SidebarBalanceMode): string {
  switch (state) {
    case 'ready':
      return '已连接'
    case 'local':
      return '本机 Key'
    case 'login':
      return '未登录'
    case 'restart':
      return '待重启'
    case 'unknown':
      return '待核对'
    default:
      return '读取中'
  }
}

export function capsuleStateTone(state: SidebarBalanceMode): CapsuleTone {
  switch (state) {
    case 'ready':
      return 'ok'
    case 'local':
      return 'muted'
    case 'loading':
      return 'idle'
    default:
      return 'warn'
  }
}

/** 快照随启动同步及业务刷新更新；不在此处新增定时器或网络请求。 */
export function useSidebarBalance() {
  const runtime = useEngineShop()
  return computed(() =>
    deriveSidebarBalance({
      available: runtime.available,
      workspaceId: runtime.snapshot.workspaceId,
      loading: runtime.loading,
      managed: runtime.snapshot.managed,
    }),
  )
}

/** 教程使用固定官方地址，仍经既有受限 openExternal 桥接打开。 */
export const officialTutorialLink =
  'https://github.com/yanhuoya/BALONG-AI-e-commerce-customer-service#快速使用'

function isOfficialTutorialLink(value: string): boolean {
  try {
    const url = new URL(value)
    return (
      url.protocol === 'https:' &&
      url.hostname === 'github.com' &&
      !url.username &&
      !url.password &&
      url.pathname === '/yanhuoya/BALONG-AI-e-commerce-customer-service' &&
      decodeURIComponent(url.hash) === '#快速使用'
    )
  } catch {
    return false
  }
}

export async function unlockOfficialTutorial(): Promise<void> {
  const desktop = getDesktop()
  if (!desktop.isElectron) throw new Error('浏览器预览不支持打开使用教程')
  if (!isOfficialTutorialLink(officialTutorialLink)) throw new Error('使用教程地址无效')
  await desktop.openExternal(officialTutorialLink)
}
