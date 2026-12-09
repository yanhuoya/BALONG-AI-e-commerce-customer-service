import { z } from 'zod'

export const wordingReachSchema = z
  .object({
    workspaceId: z.string().min(1).max(128),
    storeId: z.string().min(1).max(128),
  })
  .strict()
export const wordingSketchSchema = z
  .object({
    title: z.string().trim().min(1).max(80),
    scene: z.string().trim().min(1).max(40),
    reply: z.string().trim().min(1).max(4000),
  })
  .strict()
export const customWordingSchema = wordingSketchSchema.extend({ id: z.string().uuid() })
export const wordingLibrarySchema = z
  .object({
    revision: z.number().int().nonnegative(),
    rows: z.array(customWordingSchema).max(500),
  })
  .strict()
  .refine(
    (value) => new Set(value.rows.map((row) => row.id)).size === value.rows.length,
    '话术 ID 重复',
  )
export const wordingPersistSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    id: z.string().uuid().optional(),
    draft: wordingSketchSchema,
  })
  .strict()
export const wordingDetachSchema = z
  .object({ revision: z.number().int().nonnegative(), id: z.string().uuid() })
  .strict()
export const wordingBringSchema = z
  .object({ revision: z.number().int().nonnegative(), text: z.string().max(2_000_000) })
  .strict()
export const wordingCopySchema = z.object({ id: z.string().uuid() }).strict()
export type WordingReach = z.infer<typeof wordingReachSchema>
export type WordingSketch = z.infer<typeof wordingSketchSchema>
export type CustomWording = z.infer<typeof customWordingSchema>
export type WordingLibrary = z.infer<typeof wordingLibrarySchema>
export type WordingPersist = z.infer<typeof wordingPersistSchema>
export type WordingDetach = z.infer<typeof wordingDetachSchema>
export type WordingBring = z.infer<typeof wordingBringSchema>

const dumpSchema = z
  .object({ version: z.literal(1), phrases: z.array(wordingSketchSchema).max(500) })
  .strict()
export function decodeWordingBring(text: string): WordingSketch[] {
  if (text.length > 2_000_000) throw new Error('导入内容超过 2 MB 限制')
  try {
    return dumpSchema.parse(JSON.parse(text.replace(/^\uFEFF/, ''))).phrases
  } catch {
    throw new Error(
      '话术 JSON 格式错误：需要 version: 1 和 phrases，每条包含 title、scene、reply（最多 500 条）',
    )
  }
}
export function packUpWordingDump(rows: readonly CustomWording[]): string {
  return JSON.stringify(
    dumpSchema.parse({
      version: 1,
      phrases: rows.map(({ title, scene, reply }) => ({ title, scene, reply })),
    }),
    null,
    2,
  )
}

/** Narrow capability: only persisted IDs can be copied, with no send or arbitrary file access. */
export interface CustomWordingRelay {
  list(scope: WordingReach): Promise<WordingLibrary>
  save(scope: WordingReach, input: WordingPersist): Promise<WordingLibrary>
  remove(scope: WordingReach, input: WordingDetach): Promise<WordingLibrary>
  import(scope: WordingReach, input: WordingBring): Promise<WordingLibrary>
  copy(scope: WordingReach, input: { id: string }): Promise<void>
}
