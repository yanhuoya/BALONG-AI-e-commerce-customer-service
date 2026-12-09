import type { CommandEntry } from '@/shared/contracts/backend'
import {
  sightModelExpectedSchema,
  sightModelProbeOutcomeSchema,
  sightModelPersistEntrySchema,
  sightModelPreferenceScreenSchema,
  sightModelConfirmOutcomeSchema,
  type SightModelExpected,
  type SightModelProbeOutcome,
  type SightModelPersistEntry,
  type SightModelService,
  type SightModelPreferenceScreen,
  type SightModelConfirmOutcome,
} from '../../../shared/contracts/sight'

type Execute = (command: CommandEntry) => Promise<{ data: Record<string, unknown> }>
const record = (value: object): Record<string, unknown> => Object.fromEntries(Object.entries(value))

/** Renderer adapter for the fixed local-runtime vision commands. */
export function buildSightModelService(execute: Execute): SightModelService {
  return {
    async load(): Promise<SightModelPreferenceScreen> {
      return sightModelPreferenceScreenSchema.parse(
        (await execute({ action: 'get-vision-model-settings', values: {} })).data,
      )
    },
    async save(input: SightModelPersistEntry): Promise<SightModelPreferenceScreen> {
      return sightModelPreferenceScreenSchema.parse(
        (
          await execute({
            action: 'save-vision-model-settings',
            values: record(sightModelPersistEntrySchema.parse(input)),
          })
        ).data,
      )
    },
    async probe(options = {}): Promise<SightModelProbeOutcome> {
      if (!options.expected) throw new Error('请先载入图片模型配置再测试连接')
      return sightModelProbeOutcomeSchema.parse(
        (
          await execute({
            action: 'probe-vision-model',
            values: record(sightModelExpectedSchema.parse(options.expected)),
          })
        ).data,
      )
    },
    async verify(options = {}): Promise<SightModelConfirmOutcome> {
      if (!options.expected) throw new Error('请先载入图片模型配置再验证图片')
      return sightModelConfirmOutcomeSchema.parse(
        (
          await execute({
            action: 'verify-vision-model',
            values: record(sightModelExpectedSchema.parse(options.expected)),
          })
        ).data,
      )
    },
    async clearKey(expected: SightModelExpected): Promise<SightModelPreferenceScreen> {
      return sightModelPreferenceScreenSchema.parse(
        (
          await execute({
            action: 'clear-vision-key',
            values: record(sightModelExpectedSchema.parse(expected)),
          })
        ).data,
      )
    },
  }
}
