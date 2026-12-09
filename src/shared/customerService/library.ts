import { z } from 'zod'
import data from './phrases.json'

const wordingSchema = z.object({
  id: z.string().min(1),
  scene: z.string().min(1),
  intent: z.string().min(1),
  triggers: z.array(z.string().min(1)).min(1),
  reply: z.string().min(1).max(160),
  contextRequired: z.array(z.string()),
  avoid: z.string(),
  sourceType: z.literal('editorial_generic_rewrite'),
  humanConfirmBeforeSend: z.literal(true),
  autoSend: z.literal(false),
})
export type CommonWording = Readonly<z.infer<typeof wordingSchema>>

/** Only the editorial library ships with the app; raw FAQ/rule candidates never enter it. */
export const commonWording: readonly CommonWording[] = Object.freeze(
  z
    .array(wordingSchema)
    .parse(data)
    .map((row) => Object.freeze(row)),
)
export const commonScenes = Object.freeze([...new Set(commonWording.map((row) => row.scene))])
const tidy = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const bigrams = (text: string) =>
  new Set(Array.from({ length: Math.max(0, text.length - 1) }, (_, i) => text.slice(i, i + 2)))

/** Browsing matches labels and wording; it makes no claim about semantic intent accuracy. */
export function browseCommonWording(query: string, scene = ''): readonly CommonWording[] {
  const terms = query.trim().toLowerCase().split(/\s+/u).filter(Boolean)
  return commonWording.filter(
    (row) =>
      (!scene || row.scene === scene) &&
      terms.every((term) =>
        [row.scene, row.intent, row.reply, ...row.triggers].join(' ').toLowerCase().includes(term),
      ),
  )
}

/** Bounded literal retrieval for wording references, never store facts or a sending decision. */
export function suggestCommonWording(query: string): readonly CommonWording[] {
  const tidied = tidy(query.slice(-2000))
  if (!tidied) return []
  const terms = bigrams(tidied)
  return commonWording
    .map((row) => {
      let score = 0
      for (const expression of [...row.triggers, row.intent]) {
        const trigger = tidy(expression)
        const triggerTerms = bigrams(trigger)
        const overlap = [...triggerTerms].filter((term) => terms.has(term)).length
        // Short greetings require an exact message match ("好的" must not match "不好的体验").
        const exact = trigger.length <= 2 ? trigger === tidied : tidied.includes(trigger)
        if (exact) score = Math.max(score, 10 + trigger.length / 100)
        else if (overlap >= 2 && overlap / triggerTerms.size >= 0.6)
          score = Math.max(score, overlap / triggerTerms.size)
      }
      return { row, score }
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.row.id.localeCompare(b.row.id))
    .slice(0, 3)
    .map((item) => item.row)
}
