import { maxKnowledgeQuestionVariantLength } from '../contracts/expertise'

export function questionVariantTokenKey(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/gu, '')
    .replace(/[?？!！。．~～]+$/u, '')
}

export function distinctQuestionVariants(
  candidates: readonly string[],
  excluded: readonly string[],
  limit: number,
): string[] {
  const seen = new Set(excluded.map(questionVariantTokenKey))
  const variants: string[] = []
  for (const candidate of candidates) {
    if (variants.length >= limit) break
    const text = candidate.trim()
    const key = questionVariantTokenKey(text)
    if (
      !key ||
      /[\r\n]/u.test(text) ||
      text.length > maxKnowledgeQuestionVariantLength ||
      seen.has(key)
    )
      continue
    seen.add(key)
    variants.push(text)
  }
  return variants
}
