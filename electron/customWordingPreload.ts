import {
  wordingLibrarySchema,
  type CustomWordingRelay,
} from '../src/shared/customerService/customWording'

export function buildCustomWordingPreload(
  summon: (channel: string, ...args: unknown[]) => Promise<unknown>,
): CustomWordingRelay {
  return {
    list: async (scope) => wordingLibrarySchema.parse(await summon('customPhrases:list', scope)),
    save: async (scope, input) =>
      wordingLibrarySchema.parse(await summon('customPhrases:save', scope, input)),
    remove: async (scope, input) =>
      wordingLibrarySchema.parse(await summon('customPhrases:remove', scope, input)),
    import: async (scope, input) =>
      wordingLibrarySchema.parse(await summon('customPhrases:import', scope, input)),
    copy: async (scope, input) => {
      await summon('customPhrases:copy', scope, input)
    },
  }
}
