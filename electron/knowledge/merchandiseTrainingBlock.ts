import { z } from 'zod'
import {
  fallbackDefaultMerchandiseTrainingBlock,
  type MerchandiseTrainingBlock,
} from '../../src/shared/contracts/expertiseAssembly'
import type { ExpertiseVault } from './vault'

export const merchandiseTrainingBlockTokenKey = 'product-training-sections'
// Keep the legacy prefix for deleting old per-product rows during a purge.
export const merchandiseTrainingBlockPrefix = 'product-training-sections:'
const blockPreference = z.object({ services: z.boolean(), shipping: z.boolean() }).strict()

export function merchandiseTrainingBlock(
  vault: ExpertiseVault,
  change?: { section: MerchandiseTrainingBlock; enabled: boolean },
) {
  const read = () => {
    const saved = vault.getMetadata(merchandiseTrainingBlockTokenKey)
    // A legacy item preference cannot establish a workspace-wide decision.
    return saved === null
      ? { ...fallbackDefaultMerchandiseTrainingBlock }
      : blockPreference.parse(JSON.parse(saved))
  }
  if (!change) return read()
  return vault.transaction(() => {
    const sections = { ...read(), [change.section]: change.enabled }
    vault.setMetadata(merchandiseTrainingBlockTokenKey, JSON.stringify(sections))
    return sections
  })
}
