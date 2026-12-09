import { z } from 'zod'

export const autopilotSpareSchema = z
  .object({
    enabled: z.boolean(),
    seconds: z.number().int().min(1).max(120),
    text: z.string().trim().max(500),
  })
  .strict()

export type AutopilotSpare = z.infer<typeof autopilotSpareSchema>

export const fallbackDefaultAutopilotSpare: AutopilotSpare = {
  enabled: false,
  seconds: 100,
  text: '在的亲，稍等一下，马上为您处理~',
}
