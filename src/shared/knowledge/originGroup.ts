import type { ExpertiseOrigin } from '../contracts/expertise'
import { platformMerchandiseParticularSchema } from '../contracts/platformMerchandise'

export type ExpertiseOriginGroup = 'current' | 'materials' | 'history'

/** 存储、界面和导出共用分类，完整快照只接受已定义的平台商品契约。 */
export function knowledgeSourceGroup(source: ExpertiseOrigin): ExpertiseOriginGroup {
  if (source.removed) return 'history'
  if (source.kind === 'platform') {
    try {
      if (platformMerchandiseParticularSchema.safeParse(JSON.parse(source.text)).success)
        return 'current'
    } catch {
      // 纯文本、图片原料和旧目录记录归其他来源。
    }
  }
  return 'materials'
}
