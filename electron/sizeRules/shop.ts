import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  extentRuleSetFieldsSchema,
  extentRuleSetBlobSchema,
  extentRuleSetDetachCargoSchema,
  extentRuleSetPersistCargoSchema,
  type ExtentTieCondition,
  type ExtentRuleSetTie,
  type ExtentRuleSetBlob,
  type ExtentRuleSetMemo,
} from '../../src/shared/contracts/extentRuleSet'
import {
  assertDistinctTieOwnership,
  assertDistinctRuleSetIds,
  tieTokenKey,
  distinctTie,
} from './confirm'

export interface ExtentRuleSetShopChoice {
  directory: string
  assertActive(): void
  checkBinding?(binding: ExtentRuleSetTie): Promise<ExtentTieCondition>
  /** Legacy boolean test port; production uses checkBinding to distinguish lookup errors. */
  isBindingValid?(binding: ExtentRuleSetTie): Promise<boolean>
  now?(): number
  id?(): string
  /** Test-only injection for proving the original file survives a failed atomic replace. */
  atomicWrite?(file: string, content: string): void
}

function noticeOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function confirmationNotice(error: unknown): string {
  if (error && typeof error === 'object' && 'issues' in error) {
    const issues = Reflect.get(error, 'issues')
    if (Array.isArray(issues))
      return issues
        .slice(0, 3)
        .map((issue) => String(Reflect.get(issue as object, 'message') ?? ''))
        .filter(Boolean)
        .join('；')
  }
  return noticeOf(error)
}

/** Write through a same-directory temp file; only fsync + rename makes the new state visible. */
export function inscribeExtentRuleSetAtomic(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = `${file}.${randomUUID()}.tmp`
  let descriptor: number | undefined
  try {
    descriptor = fs.openSync(temporary, 'wx', 0o600)
    fs.writeFileSync(descriptor, content, 'utf8')
    fs.fsyncSync(descriptor)
    fs.closeSync(descriptor)
    descriptor = undefined
    fs.renameSync(temporary, file)
    // Directory fsync is best-effort on Windows; a failure after rename does not lose the new file.
    try {
      const directory = fs.openSync(path.dirname(file), 'r')
      try {
        fs.fsyncSync(directory)
      } finally {
        fs.closeSync(directory)
      }
    } catch {
      /* Windows does not always allow opening a directory as a file. */
    }
  } finally {
    if (descriptor !== undefined) {
      try {
        fs.closeSync(descriptor)
      } catch {
        /* The write error remains the actionable failure. */
      }
    }
    if (fs.existsSync(temporary)) {
      try {
        fs.unlinkSync(temporary)
      } catch {
        /* A locked temp file must not hide the original write failure. */
      }
    }
  }
}

export function buildExtentRuleSetShop(options: ExtentRuleSetShopChoice) {
  const file = path.join(options.directory, 'size-rules.json')
  const write = options.atomicWrite ?? inscribeExtentRuleSetAtomic
  const now = options.now ?? Date.now
  const id = options.id ?? randomUUID
  const auditTie =
    options.checkBinding ??
    (options.isBindingValid
      ? async (binding: ExtentRuleSetTie): Promise<ExtentTieCondition> =>
          (await options.isBindingValid!(binding)) ? 'valid' : 'missing'
      : async () => 'valid')
  let state = load()

  function load(): ExtentRuleSetBlob {
    options.assertActive()
    if (!fs.existsSync(file)) return { version: 1, revision: 0, rules: [] }
    try {
      const parsed = extentRuleSetBlobSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')))
      assertDistinctRuleSetIds(parsed.rules)
      assertDistinctTieOwnership(parsed.rules)
      return parsed
    } catch (error) {
      throw new Error(`尺码规格数据损坏，原文件未改动，请恢复备份：${confirmationNotice(error)}`)
    }
  }

  function commit(next: ExtentRuleSetBlob): void {
    assertDistinctRuleSetIds(next.rules)
    assertDistinctTieOwnership(next.rules)
    try {
      write(file, JSON.stringify(next))
    } catch {
      throw new Error('尺码规格保存失败，请检查数据目录权限；原文件未改动')
    }
    state = next
  }

  return {
    snapshot(): ExtentRuleSetBlob {
      options.assertActive()
      return structuredClone(state)
    },
    async save(input: unknown): Promise<{ rule: ExtentRuleSetMemo; revision: number }> {
      options.assertActive()
      let value
      try {
        value = extentRuleSetPersistCargoSchema.parse(input)
      } catch (error) {
        throw new Error(`尺码规格校验失败：${confirmationNotice(error)}`)
      }
      if (value.expectedRevision !== state.revision)
        throw new Error('尺码规格列表已更新，请刷新后重试')
      const old = value.id ? state.rules.find((rule) => rule.id === value.id) : undefined
      if (value.id && !old) throw new Error('尺码规格规则不存在，请刷新后重试')
      if (old && value.version !== old.version)
        throw new Error('尺码规格规则已更新，请重新载入后再保存')
      const { id: _id, version: _version, expectedRevision: _expected, ...fields } = value
      void _id
      void _version
      void _expected
      const data = extentRuleSetFieldsSchema.parse(fields)
      for (const binding of distinctTie(data.bindings)) {
        options.assertActive()
        let status: ExtentTieCondition
        try {
          status = await auditTie(binding)
        } catch {
          status = 'error'
        }
        if (status === 'error')
          throw new Error('商品目录暂时无法核对绑定，请稍后重试；原文件未改动')
        if (status === 'missing')
          throw new Error('绑定的店铺或商品不在当前商品目录中，请刷新后重新选择')
        options.assertActive()
      }
      // The catalog checks are asynchronous. Recheck both CAS tokens immediately before
      // the synchronous commit so two stale saves cannot both apply.
      if (state.revision !== value.expectedRevision)
        throw new Error('尺码规格列表已更新，请刷新后重试')
      if (value.id) {
        const concurrent = state.rules.find((rule) => rule.id === value.id)
        if (!concurrent || concurrent.version !== value.version)
          throw new Error('尺码规格规则已更新，请重新载入后再保存')
      }
      const nextRuleSet: ExtentRuleSetMemo = {
        ...data,
        id: old?.id ?? id(),
        version: (old?.version ?? 0) + 1,
        updatedAt: now(),
      }
      const rules = old
        ? state.rules.map((rule) => (rule.id === old.id ? nextRuleSet : rule))
        : [...state.rules, nextRuleSet]
      const next = extentRuleSetBlobSchema.parse({
        version: 1,
        revision: state.revision + 1,
        rules,
      })
      commit(next)
      options.assertActive()
      return { rule: structuredClone(nextRuleSet), revision: next.revision }
    },
    remove(input: unknown): { revision: number } {
      options.assertActive()
      let value
      try {
        value = extentRuleSetDetachCargoSchema.parse(input)
      } catch {
        throw new Error('请确认删除尺码规格规则并解除商品绑定')
      }
      if (value.expectedRevision !== state.revision)
        throw new Error('尺码规格列表已更新，请刷新后重试')
      const old = state.rules.find((rule) => rule.id === value.id)
      if (!old) throw new Error('尺码规格规则不存在，请刷新后重试')
      if (old.version !== value.version) throw new Error('尺码规格规则已更新，请重新核对')
      const next = extentRuleSetBlobSchema.parse({
        version: 1,
        revision: state.revision + 1,
        rules: state.rules.filter((rule) => rule.id !== value.id),
      })
      commit(next)
      return { revision: next.revision }
    },
    removeStoreBindings(storeId: string): number {
      options.assertActive()
      let removed = 0
      const rules = state.rules.flatMap((rule) => {
        const bindings = rule.bindings.filter((binding) => binding.storeId !== storeId)
        if (bindings.length === rule.bindings.length) return [rule]
        removed += rule.bindings.length - bindings.length
        // A rule that only ever bound this store contains store-specific size data;
        // a rule with other-store bindings remains and only loses this store.
        if (!bindings.length) return []
        return [{ ...rule, bindings, version: rule.version + 1, updatedAt: now() }]
      })
      if (!removed) return 0
      commit(
        extentRuleSetBlobSchema.parse({
          version: 1,
          revision: state.revision + 1,
          rules,
        }),
      )
      return removed
    },
    has(binding: ExtentRuleSetTie): boolean {
      const key = tieTokenKey(binding)
      return state.rules.some((rule) => rule.bindings.some((item) => tieTokenKey(item) === key))
    },
  }
}
