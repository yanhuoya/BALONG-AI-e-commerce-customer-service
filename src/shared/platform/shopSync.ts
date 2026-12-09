import {
  syncAdoptSchema,
  syncReserveRosterSchema,
  syncEnvelopeSchema,
  syncPreviewSchema,
  syncAskSchema,
  syncOutcomeSchema,
  syncRollbackSchema,
  type ShopSyncTenant,
} from '../contracts/shopSync'

export type ShopSyncDuct =
  | 'store-sync:preview'
  | 'store-sync:apply'
  | 'store-sync:rollback'
  | 'store-sync:backups'
/** Narrow transport is supplied by app/preload integration, never exposed as arbitrary IPC. */
export function buildShopSyncTenant(
  summon: (channel: ShopSyncDuct, envelope: unknown) => Promise<unknown>,
  getWorkspaceIdent: () => string,
): ShopSyncTenant {
  async function call(channel: ShopSyncDuct, input?: unknown) {
    const workspaceId = getWorkspaceIdent()
    const envelope = syncEnvelopeSchema.parse({
      workspaceId,
      ...(input === undefined ? {} : { input }),
    })
    const value = await summon(channel, envelope)
    if (workspaceId !== getWorkspaceIdent()) throw Error('工作区已切换，已丢弃旧同步结果')
    return value
  }
  return {
    preview: async (input) =>
      syncPreviewSchema.parse(await call('store-sync:preview', syncAskSchema.parse(input))),
    apply: async (input) =>
      syncOutcomeSchema.parse(await call('store-sync:apply', syncAdoptSchema.parse(input))),
    rollback: async (input) =>
      syncOutcomeSchema.parse(await call('store-sync:rollback', syncRollbackSchema.parse(input))),
    backups: async () => syncReserveRosterSchema.parse(await call('store-sync:backups')),
  }
}
