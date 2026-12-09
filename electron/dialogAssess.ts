import { z } from 'zod'

export const sheetAssessSchema = z.object({
  known: z.boolean(),
  uid: z.string(),
  page: z.string(),
  reason: z.string().optional(),
  messages: z.array(
    z.object({
      from: z.enum(['buyer', 'seller']),
      msgId: z.string().optional(),
      content: z.string(),
      media: z.array(z.string()).default([]),
    }),
  ),
})

export function repeatsVendorAnswer(
  reply: string,
  messages: readonly { from: string; content: string }[],
): boolean {
  const tidy = (value: string) =>
    value
      .normalize('NFKC')
      .replace(/[\p{P}\s]/gu, '')
      .toLowerCase()
  const key = tidy(reply)
  if (!key) return false
  const recentAnswer = messages.filter((message) => message.from === 'seller').slice(-12)
  const matches = recentAnswer.filter((message) => tidy(message.content) === key).length
  return matches >= (key.length >= 12 ? 1 : 2)
}
/** 网页重绘、补全消息 ID 和秒/毫秒差异不代表新消息；这里只比较当前会话的有序正文与媒体。 */
export function sheetAssessFingerprint(input: unknown): string | undefined {
  const parsed = sheetAssessSchema.safeParse(input)
  if (
    !parsed.success ||
    !parsed.data.known ||
    !parsed.data.uid ||
    !parsed.data.page ||
    !parsed.data.messages.length
  )
    return
  const value = parsed.data
  return JSON.stringify({
    uid: value.uid,
    page: value.page,
    messages: value.messages.map((m) => ({
      from: m.from,
      content: m.content.replace(/\r\n?/g, '\n').normalize('NFC'),
      media: m.media,
    })),
  })
}
