import type { BackendStill } from '../src/shared/contracts/backend'

export interface ShopAnswerMode {
  online: boolean
  connectionRechecking?: boolean
  aiEnabled: boolean
  paused?: boolean
  name?: string
  open?: boolean
  authenticated?: boolean | null
  awaitingClient?: boolean
}

export function skimShopAnswerMode(
  snapshot: Pick<BackendStill, 'stores' | 'engine'>,
  storeId: string,
): ShopAnswerMode | undefined {
  const store = snapshot.stores.find((row) => row.id === storeId)
  if (!store) return
  return {
    name: store.storeName,
    open: store.runtime.open,
    authenticated: store.runtime.authenticated,
    awaitingClient: store.runtime.awaitingClient,
    online: store.runtime.online === true,
    connectionRechecking: store.runtime.connectionRechecking,
    aiEnabled: store.aiEnabled,
    paused: snapshot.engine[storeId]?.paused === true,
  }
}

export function shopAnswerIssue(state?: ShopAnswerMode, phase = '发送前复核时') {
  if (!state)
    return {
      code: 'missing',
      detail: 'store_missing',
      rule: '按候选记录的店铺 ID 查找当前店铺，未找到。',
      message: '候选对应的店铺已找不到，回复未发送。',
    } as const
  const store = state.name ? `「${state.name}」` : '该店铺'
  if (state.aiEnabled && state.paused)
    return {
      code: 'paused',
      detail: 'store_ai_paused',
      rule: '店铺 AI 已开启，但接待暂停状态为 true。',
      message: `${store}的巴龙 AI 已暂停，回复未发送。恢复接待后请核对当前会话。`,
    } as const
  if (!state.online) {
    // Only report state recorded by the platform adapter. An offline snapshot
    // alone does not prove a network fault, expired login or closed window.
    const cause = state.awaitingClient
      ? {
          detail: 'awaiting_platform_client',
          label: '正在等待平台客户端连接',
          rule: '平台聊天未就绪，且正在等待客户端连接。',
        }
      : state.open === false
        ? {
            detail: 'store_window_closed',
            label: '的店铺接待窗口未打开',
            rule: '平台聊天未就绪，且接待窗口未打开。',
          }
        : state.authenticated === false
          ? {
              detail: 'store_login_unconfirmed',
              label: '的店铺登录未确认',
              rule: '平台聊天未就绪，且店铺登录校验未通过。',
            }
          : {
              detail: 'platform_chat_not_ready',
              label: '的平台聊天连接未就绪',
              rule: '发送审核读取到平台聊天在线状态为 false，未放行。仅凭这项状态无法区分复检与实际断开。',
            }
    return {
      code: 'offline',
      detail: cause.detail,
      rule: cause.rule,
      message: `${phase}，${store}${cause.label}，回复未发送。恢复在线后请查看该买家的最新消息。`,
    } as const
  }
  if (!state.aiEnabled)
    return {
      code: 'disabled',
      detail: 'store_ai_disabled',
      rule: '店铺在线，但 AI 接待开关已关闭。',
      message: `${store}的 AI 接待开关已关闭，回复未发送。重新开启后请核对当前会话。`,
    } as const
}
