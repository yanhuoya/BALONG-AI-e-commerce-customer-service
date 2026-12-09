import {
  outletReceptionKeywordsScreen,
  type OutletReceptionKeywords,
  type BackendStill,
  type CommandEntry,
} from '@/shared/contracts/backend'

/**
 * 接待设置的复用与统一保存契约。
 *
 * 复制文字欢迎及本店转人工、客服接管的关键词和开关。平台人工账号、
 * 媒体、平台规则与全局关键词由各自原有入口维护，复用时不得顺带复制或执行。
 */
export interface ReceptionGreeting {
  text: string
  enabled: boolean
}
export interface ReceptionTransfer {
  local?: OutletReceptionKeywords
  inherited: boolean
  keywords: string[]
}
export interface ReceptionSetupSketch {
  welcome: ReceptionGreeting
  handoff: ReceptionTransfer
}
export interface ReceptionSetupTarget {
  /** version 是目标店铺保存时的乐观锁，来源版本绝不能带到目标。 */
  welcome: ReceptionGreeting & { version: number }
  handoff: ReceptionTransfer
}
export type ReceptionSetupPart = 'welcome' | 'handoff'
export type ReceptionStill = Pick<BackendStill, 'welcomeByStore' | 'handoffByStore'> &
  Partial<Pick<BackendStill, 'receptionKeywordsByStore'>>

function copyGreeting(value?: ReceptionGreeting): ReceptionGreeting {
  return { text: value?.text ?? '', enabled: value?.enabled === true }
}
export function copyTransfer(value: ReceptionTransfer): ReceptionTransfer {
  const local = value.local
  return {
    inherited: value.inherited,
    keywords: [...value.keywords],
    ...(local
      ? {
          local: {
            ...local,
            keywords: [...local.keywords],
            manualKeywords: [...local.manualKeywords],
            ...(local.keywordGroups
              ? {
                  keywordGroups: local.keywordGroups.map((group) => ({
                    ...group,
                    words: [...group.words],
                  })),
                }
              : {}),
          },
        }
      : {}),
  }
}

/** 优先读取迁移后的单店记录；旧快照在适配层仍可读取原继承状态。 */
export function skimReceptionSetup(
  snapshot: ReceptionStill,
  storeId: string,
): ReceptionSetupTarget {
  const welcome = snapshot.welcomeByStore[storeId]
  const handoff = snapshot.handoffByStore[storeId]
  const local = snapshot.receptionKeywordsByStore?.[storeId]
  return {
    welcome: { ...copyGreeting(welcome), version: welcome?.version ?? 0 },
    handoff: local
      ? copyTransfer({ inherited: false, keywords: local.keywords, local })
      : handoff
        ? { inherited: false, keywords: [...handoff.keywords] }
        : {
            inherited: true,
            keywords: [],
          },
  }
}

export interface ReceptionSetupOrigin {
  draft: ReceptionSetupSketch
  /** 来源未保存的接待项；对应目标值保留不变。 */
  missing: ReceptionSetupPart[]
  hints: string[]
}

/**
 * 只读来源店铺的接待配置，并合并到目标值上。
 * 欢迎语只有存在保存记录才算“已配置”，显式关闭仍会照常复制；转人工的
 * inherited 是有意义的显式状态，不能因为关键词为空而当作缺项。
 */
export function skimReceptionSetupOrigin(
  snapshot: ReceptionStill,
  sourceId: string,
  target: ReceptionSetupTarget,
): ReceptionSetupOrigin {
  const hasGreeting = Object.hasOwn(snapshot.welcomeByStore, sourceId)
  const source = skimReceptionSetup(snapshot, sourceId)
  const missing: ReceptionSetupPart[] = []
  const hints: string[] = []
  if (!hasGreeting) {
    missing.push('welcome')
    hints.push('来源店铺未保存文字欢迎设置，已保留本店欢迎语和启用状态')
  }
  return {
    draft: {
      welcome: copyGreeting(hasGreeting ? source.welcome : target.welcome),
      handoff: copyTransfer(source.handoff),
    },
    missing,
    hints,
  }
}

export interface ReceptionSetupPersistChoice {
  execute(command: CommandEntry): Promise<unknown>
  snapshot(): ReceptionStill
  assertCurrent(): void
}
export interface ReceptionSetupPersistLedger {
  saved: ReceptionSetupPart[]
  failed: { part: ReceptionSetupPart; message: string }[]
}
export interface ReceptionSetupSaver {
  precheck(storeId: string, expected: ReceptionSetupTarget, parts: ReceptionSetupPart[]): void
  save(
    storeId: string,
    values: ReceptionSetupSketch,
    expected: ReceptionSetupTarget,
    parts: ReceptionSetupPart[],
  ): Promise<ReceptionSetupPersistLedger>
  read(storeId: string): ReceptionSetupTarget
}

function failure(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
function sameTransfer(left: ReceptionTransfer, right: ReceptionTransfer): boolean {
  return (
    left.local?.handoffEnabled === right.local?.handoffEnabled &&
    left.local?.manualEnabled === right.local?.manualEnabled &&
    JSON.stringify(left.local?.manualKeywords) === JSON.stringify(right.local?.manualKeywords) &&
    JSON.stringify(left.local?.keywordGroups) === JSON.stringify(right.local?.keywordGroups) &&
    left.inherited === right.inherited &&
    left.keywords.length === right.keywords.length &&
    left.keywords.every((word, index) => word === right.keywords[index])
  )
}
function tidyKeywords(list: string[]): string[] {
  const result: string[] = []
  for (const raw of list) {
    const word = raw.trim()
    if (!word) continue
    if (word.length > 30) throw Error('本店转人工关键词每个最多30个字符')
    if (!result.includes(word)) result.push(word)
  }
  if (result.length > 100) throw Error('本店转人工关键词最多100个')
  return result
}

/**
 * 接待设置保存适配器。调用方必须先 precheck 再写政策，避免政策写入后才发现
 * 目标接待配置已被其他入口修改；写入后回读，只有真实一致才报告成功。
 */
export function buildReceptionSetupSaver(
  options: ReceptionSetupPersistChoice,
): ReceptionSetupSaver {
  function read(storeId: string) {
    return skimReceptionSetup(options.snapshot(), storeId)
  }
  function precheck(storeId: string, expected: ReceptionSetupTarget, parts: ReceptionSetupPart[]) {
    options.assertCurrent()
    const current = read(storeId)
    for (const part of parts) {
      if (part === 'welcome' && current.welcome.version !== expected.welcome.version)
        throw Error('本店欢迎语已被其他操作更新，请重新载入后再保存')
      if (part === 'handoff' && !sameTransfer(current.handoff, expected.handoff))
        throw Error('本店转人工设置已被其他操作更新，请重新载入后再保存')
    }
  }
  async function persistPart(
    storeId: string,
    values: ReceptionSetupSketch,
    expected: ReceptionSetupTarget,
    part: ReceptionSetupPart,
  ) {
    if (part === 'welcome') {
      const text = values.welcome.text.trim()
      if (values.welcome.enabled && !text) throw Error('请先填写文字欢迎语')
      if (text.length > 200) throw Error('文字欢迎语最多200个字符')
      await options.execute({
        action: 'save-welcome',
        storeId,
        values: {
          text,
          enabled: values.welcome.enabled,
          version: expected.welcome.version,
        },
      })
      options.assertCurrent()
      const after = options.snapshot().welcomeByStore[storeId]
      if (
        !after ||
        after.text !== text ||
        after.enabled !== values.welcome.enabled ||
        after.version <= expected.welcome.version
      )
        throw Error('欢迎语保存后回读不一致，请重新载入确认')
      return
    }
    const current = read(storeId)
    if (!sameTransfer(current.handoff, expected.handoff))
      throw Error('本店转人工设置已被其他操作更新，请重新载入后再保存')
    if (expected.handoff.local) {
      const value = copyTransfer(values.handoff).local
      if (!value) throw Error('店铺关键词草稿已过期，请重新载入')
      const next = {
        ...value,
        keywords: tidyKeywords(value.keywords),
        manualKeywords: tidyKeywords(value.manualKeywords),
      }
      await options.execute({
        action: 'save-config',
        screenId: outletReceptionKeywordsScreen,
        storeId,
        values: { next, expected: copyTransfer(expected.handoff).local },
      })
      options.assertCurrent()
      if (
        !sameTransfer(read(storeId).handoff, {
          inherited: false,
          keywords: next.keywords,
          local: next,
        })
      )
        throw Error('本店关键词保存后回读不一致，请重新载入确认')
      return
    }
    const keywords = values.handoff.inherited ? [] : tidyKeywords(values.handoff.keywords)
    await options.execute({
      action: 'save-store-handoff',
      storeId,
      values: values.handoff.inherited ? { mode: 'inherit' } : { mode: 'custom', keywords },
    })
    options.assertCurrent()
    const after = read(storeId)
    if (!sameTransfer(after.handoff, { inherited: values.handoff.inherited, keywords }))
      throw Error('转人工设置保存后回读不一致，请重新载入确认')
  }
  async function save(
    storeId: string,
    values: ReceptionSetupSketch,
    expected: ReceptionSetupTarget,
    parts: ReceptionSetupPart[],
  ): Promise<ReceptionSetupPersistLedger> {
    const report: ReceptionSetupPersistLedger = { saved: [], failed: [] }
    for (const part of parts) {
      // 租约失效是整体失败，不能写成某一项的普通失败。
      options.assertCurrent()
      try {
        await persistPart(storeId, values, expected, part)
        report.saved.push(part)
      } catch (cause) {
        report.failed.push({ part, message: failure(cause) })
      }
    }
    return report
  }
  return { precheck, save, read }
}
