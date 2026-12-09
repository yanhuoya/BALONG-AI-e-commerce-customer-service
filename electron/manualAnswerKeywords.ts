/** 客服接管关键词：全局保存，卖家侧消息命中后由既有 reply-engine 取消该会话 AI。 */
export const manualAnswerKeywordsScreen = 'MANUAL_REPLY_KEYWORDS'
export const manualAnswerKeywordCeilingSpanLength = 30
export const manualAnswerKeywordCeilingTallyCount = 100

/**
 * 主进程保存边界：逐行 trim、丢弃空行、按首次出现去重。
 * 每个词 1–30 个字符、最多 100 个；非法输入整体拒绝，不写入部分结果。
 */
export function tidyManualAnswerKeywords(input: unknown): string[] {
  if (!Array.isArray(input)) throw new Error('客服接管关键词格式无效')
  const keywords: string[] = []
  for (const value of input) {
    if (typeof value !== 'string') throw new Error('客服接管关键词必须为文本')
    const word = value.trim()
    if (!word) continue
    if (word.length > manualAnswerKeywordCeilingSpanLength)
      throw new Error(`客服接管关键词每个最多 ${manualAnswerKeywordCeilingSpanLength} 个字符`)
    if (!keywords.includes(word)) keywords.push(word)
  }
  if (keywords.length > manualAnswerKeywordCeilingTallyCount)
    throw new Error(`客服接管关键词最多 ${manualAnswerKeywordCeilingTallyCount} 个`)
  return keywords
}
