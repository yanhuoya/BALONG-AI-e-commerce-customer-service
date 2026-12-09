import { z } from 'zod'
import { answerMerchandiseSchema } from './assess'

export const qcProofSchema = z.object({
  traceId: z.string().min(1),
  product: answerMerchandiseSchema.optional(),
  citations: z.array(
    z.object({
      entryId: z.string(),
      version: z.number().int(),
      question: z.string(),
      answer: z.string(),
    }),
  ),
})
export type QcProof = z.infer<typeof qcProofSchema>
