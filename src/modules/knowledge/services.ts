import {
  intentsSchema,
  merchandiseSheetSchema,
  type CommandEntry,
  type IntentBundle,
} from '@/shared/contracts/backend'
import { nomineePresent, nomineeBundle, merchandiseNominee, type StudyNominee } from './study'

type Execute = (command: CommandEntry) => Promise<{ data: Record<string, unknown> }>

/** 只复用现有业务命令；没有平台采集接口时不发明平台请求。 */
export function buildStudyService(execute: Execute) {
  let saving = false
  return {
    async products(storeId: string) {
      const page = merchandiseSheetSchema.parse(
        (await execute({ action: 'list-products', storeId, values: { offset: 0, limit: 100 } }))
          .data,
      )
      return {
        candidates: merchandiseNominee(storeId, page.items),
        total: page.total,
        loaded: page.items.length,
      }
    },
    async confirm(
      candidate: StudyNominee,
      confirmed: boolean,
      isCurrent: () => boolean = () => true,
    ) {
      if (!confirmed) throw new Error('请先预览并确认候选')
      if (saving) throw new Error('正在入库，请稍候')
      saving = true
      try {
        const pack = nomineeBundle(candidate)
        const packs: IntentBundle[] = intentsSchema.parse(
          (await execute({ action: 'list-intent-packs' })).data,
        ).packs
        if (nomineePresent(candidate, packs))
          throw new Error('此来源与问答已入库，请到意图知识查看')
        if (!isCurrent()) throw new Error('店铺或工作区已变化，请重新预览')
        return await execute({ action: 'save-intent-pack', values: { ...pack } })
      } finally {
        saving = false
      }
    },
  }
}
