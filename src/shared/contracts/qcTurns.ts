import { z } from 'zod'
import type { Dialog } from './backend'
import { expertiseSketchSchema } from './expertise'

export type TurnNotice = Dialog['messages'][number]
export function turnKey(message: TurnNotice) {
  return JSON.stringify([message.from, message.msgId || '', message.ts])
}
export function editableTurn(m: TurnNotice) {
  return m.from === 'seller' && (!m.type || m.type === 'text') && Boolean(m.content.trim())
}
export function turnQuestion(messages: TurnNotice[], reply: TurnNotice) {
  const index = messages.indexOf(reply)
  for (let i = index - 1; i >= 0; i--) {
    const m = messages[i]
    if (m.from === 'seller') break
    if (m.from === 'buyer' && (!m.type || m.type === 'text') && m.content.trim())
      return m.content.trim()
  }
  return ''
}
export const turnChangeSchema = z.object({
  key: z.string().max(2000),
  original: z.string(),
  revision: z.number().int().nonnegative(),
  operation: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('edit'), answer: z.string().trim().min(1).max(8000) }),
    z.object({ kind: z.literal('restore') }),
    z.object({
      kind: z.literal('save'),
      question: z.string().trim().min(1).max(1000),
      answer: z.string().trim().min(1).max(8000).optional(),
      category: expertiseSketchSchema.shape.category,
      keywords: expertiseSketchSchema.shape.keywords.removeDefault().optional(),
      answerImageIds: expertiseSketchSchema.shape.answerImageIds,
      matchEnabled: expertiseSketchSchema.shape.matchEnabled,
      scope: z.enum(['store', 'products']),
      bindings: z.array(z.string().min(1)).max(100),
      catalogProductIds: z.array(z.string().min(1).max(200)).max(100).optional(),
    }),
  ]),
})
export type PersistTurnExpertise = Extract<
  z.infer<typeof turnChangeSchema>['operation'],
  { kind: 'save' }
>
export interface PersistedTurnExpertise {
  entryId: string
  revision: number
  at: number
  question: string
  answer: string
  label: string
  outcome: '新增' | '更新' | '已存在' | '新增问法'
  removed?: boolean
  reviewStatus?: 'pending' | 'published' | 'superseded'
}
export interface TurnRecord {
  revision: number
  edit?: string
  saves: PersistedTurnExpertise[]
}
export interface TurnScreen {
  turns: Record<string, TurnRecord>
  products: { id: string; title: string; productId: string }[]
}
