import { z } from 'zod'
import {
  receptionOccasionSchema,
  receptionRuleSetSchema,
  type ReceptionRuleSet,
} from '../src/shared/contracts/platformAction'
import type { ReceptionTimer } from './timerEngine'
export {
  receptionRuleSetSchema,
  type ReceptionRuleSet,
} from '../src/shared/contracts/platformAction'
const ruleSetSchema = z.array(receptionRuleSetSchema).max(100)

/** Accept facts from verified platform collectors, never from renderer-supplied visitor/order claims. */
export class ReceptionAutopilot {
  private rules: ReceptionRuleSet[]
  private now: () => number
  constructor(
    private options: {
      scheduler: ReceptionTimer
      load(): unknown
      save(rules: ReceptionRuleSet[]): void
      now?(): number
    },
  ) {
    this.rules = ruleSetSchema.parse(options.load() ?? [])
    if (new Set(this.rules.map((r) => r.id)).size !== this.rules.length)
      throw new Error('接待规则编号重复')
    this.now = options.now ?? Date.now
  }
  snapshot() {
    return structuredClone(this.rules)
  }
  saveRule(input: unknown) {
    const rule = receptionRuleSetSchema.parse(input)
    const old = this.rules.find((r) => r.id === rule.id)
    if (old && old.revision !== rule.revision) throw new Error('接待规则已更新，请载入最新配置')
    rule.revision = (old?.revision ?? 0) + 1
    const next = ruleSetSchema.parse([...this.rules.filter((r) => r.id !== rule.id), rule])
    this.options.scheduler.cancelRule(rule.id)
    this.options.save(next)
    this.rules = next
  }
  setEnabled(id: string, enabled: boolean) {
    const row = this.rules.find((r) => r.id === id)
    if (!row) throw new Error('接待规则不存在')
    this.saveRule({ ...row, enabled })
  }
  removeStore(storeId: string) {
    const removed = this.rules.filter((rule) => rule.storeId === storeId)
    if (!removed.length) return
    for (const rule of removed) this.options.scheduler.cancelRule(rule.id)
    const next = this.rules.filter((rule) => rule.storeId !== storeId)
    this.options.save(next)
    this.rules = next
  }
  removeRule(id: string, revision: number) {
    const old = this.rules.find((r) => r.id === id)
    if (!old || old.revision !== revision) throw new Error('接待规则已更新，请载入最新配置')
    this.options.scheduler.cancelRule(id)
    const next = this.rules.filter((r) => r.id !== id)
    this.options.save(next)
    this.rules = next
  }
  observe(input: unknown): number {
    const event = receptionOccasionSchema.parse(input)
    if (event.observedAt > this.now() + 5000) throw new Error('事件时间晚于当前时间')
    if (this.now() - event.observedAt > 600000) throw new Error('平台事件已过期，请重新只读采集')
    let count = 0
    for (const rule of this.rules) {
      if (!rule.enabled || rule.storeId !== event.storeId || rule.trigger !== event.type) continue
      const actions = rule.actions
        .filter((action) => {
          if (action.kind === 'payment-reminder') return event.type === 'unpaid-order'
          if (action.kind === 'transfer')
            return (
              event.type === 'transfer-request' && event.availableAgentIds.includes(action.agentId)
            )
          return true
        })
        .map((action) =>
          action.kind === 'payment-reminder' && event.type === 'unpaid-order'
            ? { ...action, orderId: event.orderId }
            : action,
        )
      if (!actions.length) continue
      count += this.options.scheduler.enqueueEvent({
        key: JSON.stringify([
          event.type,
          event.type === 'unpaid-order'
            ? event.orderId
            : event.type === 'visitor'
              ? event.sessionId
              : event.id,
          event.uid,
          event.type === 'visitor' ? event.sessionId : '',
        ]),
        ruleId: rule.id,
        storeId: event.storeId,
        uid: event.uid,
        actions: actions as import('../src/shared/contracts/timer').AutopilotAction[],
      })
    }
    return count
  }
}
