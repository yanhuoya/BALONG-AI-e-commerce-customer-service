import {
  extentRuleSetDumpOutcomeSchema,
  extentRuleSetFieldsSchema,
  extentRuleSetRosterOutcomeSchema,
  extentRuleSetPreviewSchema,
  extentRuleSetDetachOutcomeSchema,
  extentRuleSetPersistOutcomeSchema,
  extentRuleSetMoldKindSchema,
  type ExtentRuleSetDumpOutcome,
  type ExtentRuleSetFields,
  type ExtentRuleSetRosterOutcome,
  type ExtentRuleSetPreview,
  type ExtentRuleSetDetachCargo,
  type ExtentRuleSetDetachOutcome,
  type ExtentRuleSetPersistCargo,
  type ExtentRuleSetPersistOutcome,
  type ExtentRuleSetMoldKind,
} from '../../shared/contracts/extentRuleSet'
import { merchandiseListingSheetSchema } from '../../shared/contracts/merchandiseListing'
import type { CommandEntry } from '../../shared/contracts/backend'

type Execute = (command: CommandEntry) => Promise<{ data: Record<string, unknown> }>

/** Renderer boundary: every command still goes through the existing runtime.execute bridge. */
export function buildExtentRuleSetTenant(execute: Execute) {
  return {
    async list(): Promise<ExtentRuleSetRosterOutcome> {
      return extentRuleSetRosterOutcomeSchema.parse(
        (await execute({ action: 'list-size-rules', values: {} })).data,
      )
    },
    async save(payload: ExtentRuleSetPersistCargo): Promise<ExtentRuleSetPersistOutcome> {
      return extentRuleSetPersistOutcomeSchema.parse(
        (await execute({ action: 'save-size-rule', values: payload })).data,
      )
    },
    async remove(payload: ExtentRuleSetDetachCargo): Promise<ExtentRuleSetDetachOutcome> {
      return extentRuleSetDetachOutcomeSchema.parse(
        (await execute({ action: 'remove-size-rule', values: payload })).data,
      )
    },
    async preview(table: string): Promise<ExtentRuleSetPreview> {
      return extentRuleSetPreviewSchema.parse(
        (await execute({ action: 'preview-size-table', values: { table } })).data,
      )
    },
    async exportCsv(id: string): Promise<ExtentRuleSetDumpOutcome> {
      return extentRuleSetDumpOutcomeSchema.parse(
        (await execute({ action: 'export-size-table', values: { id } })).data,
      )
    },
    async template(kind: ExtentRuleSetMoldKind): Promise<ExtentRuleSetFields> {
      return extentRuleSetFieldsSchema.parse(
        (
          await execute({
            action: 'size-rule-template',
            values: { kind: extentRuleSetMoldKindSchema.parse(kind) },
          })
        ).data,
      )
    },
    async products(storeId: string, query: string, offset: number) {
      return merchandiseListingSheetSchema.parse(
        (
          await execute({
            action: 'list-products',
            storeId,
            values: { offset, limit: 20, query },
          })
        ).data,
      )
    },
  }
}
