import { defineStore } from 'pinia'
import { watch } from 'vue'
import { useEngineShop } from '../../shared/state/engine'
import type { OutletReceptionKeywords, GreetingPreference } from '@/shared/contracts/backend'

export interface ReceptionPreferenceSketch {
  shopKeywords?: { expected: OutletReceptionKeywords; draft: OutletReceptionKeywords }
  welcome?: GreetingPreference
  inherited?: boolean
  keywords?: string
  globalKeywords?: string
  globalExpectedKeywords?: string[]
  manualKeywords?: string
  manualExpectedKeywords?: string[]
}
export interface ReceptionRuleSetSketch {
  form: {
    id: string
    revision: number
    enabled: boolean
    text: string
    agentId: string
    media: { kind: 'welcome-image' | 'welcome-video'; url: string }[]
  }
  dirty: boolean
}
/** 仅在本窗口暂存向导草稿；账号/工作区变化立即清除，不写入业务配置。 */
export const useReceptionSketchCache = defineStore('reception-setup-drafts', () => {
  const runtime = useEngineShop()
  const settings = new Map<string, ReceptionPreferenceSketch>()
  const rules = new Map<string, ReceptionRuleSetSketch>()
  // 已确认的欢迎保存回执与未保存草稿分开保存，仅在本窗口内跨组件卸载保留。
  const greetingReceipts = new Map<string, GreetingPreference>()
  watch(
    () => runtime.snapshot.workspaceId,
    () => {
      settings.clear()
      rules.clear()
      greetingReceipts.clear()
    },
    { flush: 'sync' },
  )
  const key = (workspaceId: string, storeId: string, view: string) =>
    JSON.stringify([workspaceId, storeId, view])
  const greetingTokenKey = (workspaceId: string, storeId: string) =>
    JSON.stringify([workspaceId, storeId])
  function getPreference(workspaceId: string, storeId: string, view: string) {
    return settings.get(key(workspaceId, storeId, view))
  }
  function putPreference(
    workspaceId: string,
    storeId: string,
    view: string,
    draft: ReceptionPreferenceSketch,
  ) {
    if (workspaceId === runtime.snapshot.workspaceId)
      settings.set(key(workspaceId, storeId, view), draft)
  }
  function getRuleSet(workspaceId: string, storeId: string, trigger: string) {
    return rules.get(key(workspaceId, storeId, trigger))
  }
  function putRuleSet(
    workspaceId: string,
    storeId: string,
    trigger: string,
    draft: ReceptionRuleSetSketch,
  ) {
    if (workspaceId !== runtime.snapshot.workspaceId) return
    if (draft.dirty) rules.set(key(workspaceId, storeId, trigger), draft)
    else rules.delete(key(workspaceId, storeId, trigger))
  }
  function getGreetingReceipt(workspaceId: string, storeId: string) {
    return greetingReceipts.get(greetingTokenKey(workspaceId, storeId))
  }
  function putGreetingReceipt(workspaceId: string, storeId: string, record: GreetingPreference) {
    if (workspaceId === runtime.snapshot.workspaceId)
      greetingReceipts.set(greetingTokenKey(workspaceId, storeId), { ...record })
  }
  function eraseGreetingReceipt(workspaceId: string, storeId: string) {
    greetingReceipts.delete(greetingTokenKey(workspaceId, storeId))
  }
  return {
    getSettings: getPreference,
    putSettings: putPreference,
    getRule: getRuleSet,
    putRule: putRuleSet,
    getWelcomeReceipt: getGreetingReceipt,
    putWelcomeReceipt: putGreetingReceipt,
    deleteWelcomeReceipt: eraseGreetingReceipt,
  }
})
