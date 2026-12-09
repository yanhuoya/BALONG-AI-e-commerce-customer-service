// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  legacyKnowledgeExportFormat,
  legacyLearningAuditSchema,
  legacyPlatformLearningSchema,
  legacyPreferencePrefix,
  legacySizeTableMarker,
  matchesAnything,
} from '../src/shared/contracts/legacyFormats'
import { legacyPartitionPrefixes, legacyRecordFolders } from '../electron/appIdentityMark'

/**
 * 2026-12-08 品牌口径：源码里不再出现更早的品牌字面量，历史别名统一指向当前巴龙标记，
 * 资料目录/分区接管名单置空。这里把当前行为钉死，避免以后误以为还有兼容分支。
 */
describe('历史兼容值', () => {
  it('资料目录与分区前缀不再接管旧命名', () => {
    expect(legacyRecordFolders).toHaveLength(0)
    expect(legacyPartitionPrefixes).toHaveLength(0)
  })

  it('存储格式的历史别名与当前巴龙标记一致', () => {
    for (const value of [
      legacyLearningAuditSchema,
      legacyPlatformLearningSchema,
      legacyKnowledgeExportFormat,
      legacySizeTableMarker,
      legacyPreferencePrefix,
    ]) {
      expect(value.toLowerCase()).toContain('balong')
    }
    expect(legacyLearningAuditSchema).toBe('balong-learning-v1')
    expect(legacyKnowledgeExportFormat).toBe('balong-knowledge-v1')
  })

  it('读取分支对当前值与别名得到同一结果', () => {
    expect(
      matchesAnything('balong-learning-v1', 'balong-learning-v1', [legacyLearningAuditSchema]),
    ).toBe(true)
    expect(
      matchesAnything(legacyLearningAuditSchema, 'balong-learning-v1', [legacyLearningAuditSchema]),
    ).toBe(true)
    expect(matchesAnything('other-v1', 'balong-learning-v1', [legacyLearningAuditSchema])).toBe(
      false,
    )
    expect(matchesAnything(undefined, 'balong-learning-v1', [legacyLearningAuditSchema])).toBe(
      false,
    )
  })
})
