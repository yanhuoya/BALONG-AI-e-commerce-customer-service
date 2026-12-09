import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { MerchandiseListingRow } from '../../../shared/contracts/merchandiseListing'
import {
  blankExtentRuleSetSketch,
  extentUnitTokenKey,
  extentUnitExtra,
  type ExtentRuleSetTie,
  type SizeRuleColumn,
  type ExtentRuleSetFields,
  type ExtentRuleSetPreview,
  type ExtentRuleSetMemo,
  type ExtentRuleSetMoldKind,
} from '../../../shared/contracts/extentRuleSet'
import { useEngineShop } from '../../../shared/state/engine'
import { downloadWordingText } from '../../../shared/platform/blobs'
import { buildExtentRuleSetTenant } from '../extentRuleSetService'

export type ExtentRuleSetSketch = ExtentRuleSetFields & {
  id?: string
  version?: number
  updatedAt?: number
}
const copy2 = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const noticeOf = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).replace(
    /^Error invoking remote method '[^']+': (?:Error: )?/,
    '',
  )

interface Holder {
  workspace: string
  request: number
  draft: number
}

/**
 * One owner for every asynchronous rule operation. Workspace change, component disposal,
 * a newer request or a user draft edit invalidates late success, failure and export results.
 */
export function useExtentRulesDriver() {
  const runtime = useEngineShop()
  const client = buildExtentRuleSetTenant((command) => runtime.run(command))
  const rules = ref<ExtentRuleSetMemo[]>([])
  const revision = ref(0)
  const units = ref(
    extentUnitTokenKey.map((value) => ({
      value,
      label: extentUnitExtra[value].label,
      group: extentUnitExtra[value].group,
    })),
  )
  const draft = ref<ExtentRuleSetSketch>(blankExtentRuleSetSketch())
  const dirty = ref(false)
  const pending = ref(false)
  const error = ref('')
  const notice = ref('')
  const tableText = ref('')
  const preview = ref<ExtentRuleSetPreview | null>(null)
  const deleteTarget = ref<ExtentRuleSetMemo | null>(null)
  const catalogStore = ref('')
  const catalogQuery = ref('')
  const catalogOffset = ref(0)
  const catalog = ref<MerchandiseListingRow[]>([])
  const catalogTotal = ref(0)
  const catalogLoading = ref(false)

  let alive = true
  let workspaceGeneration = 0
  let askGeneration = 0
  let sketchGeneration = 0
  let ruleSetTicket = 0
  let listingTicket = 0
  let resetting = false
  let askQueryTimer: ReturnType<typeof setTimeout> | undefined

  watch(
    draft,
    () => {
      if (!resetting) {
        dirty.value = true
        sketchGeneration += 1
      }
    },
    { deep: true, flush: 'sync' },
  )

  const templates: { kind: ExtentRuleSetMoldKind; label: string }[] = [
    { kind: 'blank', label: '空白新建' },
    { kind: 'women', label: '女装草稿' },
    { kind: 'men', label: '男装草稿' },
    { kind: 'shoes', label: '鞋码草稿' },
    { kind: 'storage', label: '收纳箱草稿' },
  ]
  const unitOptions = computed(() => units.value.filter((unit) => unit.value !== 'none'))
  const stores = computed(() => runtime.snapshot.stores)
  const shownTiedMerchandise = computed(() =>
    draft.value.bindings.map((binding) => ({
      ...binding,
      storeName:
        runtime.snapshot.stores.find((store) => store.id === binding.storeId)?.storeName ||
        binding.storeId,
    })),
  )

  function replaceSketch(value: ExtentRuleSetSketch) {
    resetting = true
    draft.value = copy2(value)
    sketchGeneration += 1
    resetting = false
  }
  function owner(): Holder {
    return {
      workspace: runtime.snapshot.workspaceId,
      request: ++askGeneration,
      draft: sketchGeneration,
    }
  }
  function current(holderWorth: Holder, contrastSketch = false): boolean {
    if (!alive) return false
    if (holderWorth.workspace !== runtime.snapshot.workspaceId) return false
    if (holderWorth.request !== askGeneration) return false
    return !contrastSketch || holderWorth.draft === sketchGeneration
  }
  async function run(
    job: (holderWorth: Holder) => Promise<void>,
    contrastSketch = false,
  ): Promise<boolean> {
    if (pending.value) return false
    const holderWorth = owner()
    pending.value = true
    error.value = ''
    notice.value = ''
    try {
      await job(holderWorth)
      if (!current(holderWorth, contrastSketch)) return false
      return true
    } catch (cause) {
      if (current(holderWorth, contrastSketch)) error.value = noticeOf(cause)
      return false
    } finally {
      if (current(holderWorth)) pending.value = false
    }
  }

  async function loadRules() {
    const generation = workspaceGeneration
    const ticket = ++ruleSetTicket
    const workspace = runtime.snapshot.workspaceId
    try {
      const result = await client.list()
      if (
        !alive ||
        generation !== workspaceGeneration ||
        ticket !== ruleSetTicket ||
        workspace !== runtime.snapshot.workspaceId
      )
        return
      rules.value = result.rules
      revision.value = result.revision
      units.value = result.units
      if (!dirty.value && draft.value.id) {
        const currentRuleSet = result.rules.find((rule) => rule.id === draft.value.id)
        if (currentRuleSet) replaceSketch(currentRuleSet)
      }
    } catch (cause) {
      if (alive && generation === workspaceGeneration && ticket === ruleSetTicket)
        error.value = noticeOf(cause)
    }
  }

  function loadCatalog() {
    const ticket = ++listingTicket
    const workspace = runtime.snapshot.workspaceId
    const storeId = catalogStore.value
    if (!storeId) {
      catalog.value = []
      catalogTotal.value = 0
      catalogLoading.value = false
      return
    }
    catalogLoading.value = true
    void client
      .products(storeId, catalogQuery.value, catalogOffset.value)
      .then((page) => {
        if (
          !alive ||
          ticket !== listingTicket ||
          workspace !== runtime.snapshot.workspaceId ||
          storeId !== catalogStore.value
        )
          return
        catalog.value = page.items
        catalogTotal.value = page.total
      })
      .catch((cause) => {
        if (alive && ticket === listingTicket && workspace === runtime.snapshot.workspaceId)
          error.value = noticeOf(cause)
      })
      .finally(() => {
        if (alive && ticket === listingTicket && workspace === runtime.snapshot.workspaceId)
          catalogLoading.value = false
      })
  }

  function setCatalogStore(storeId: string) {
    catalogStore.value = storeId
    catalogOffset.value = 0
    catalogQuery.value = ''
    loadCatalog()
  }
  function setCatalogQuery(query: string) {
    catalogQuery.value = query
    clearTimeout(askQueryTimer)
    askQueryTimer = setTimeout(() => {
      catalogOffset.value = 0
      loadCatalog()
    }, 180)
  }
  function pageCatalog(delta: number) {
    catalogOffset.value = Math.max(0, catalogOffset.value + delta)
    loadCatalog()
  }

  function pick(rule: ExtentRuleSetMemo) {
    replaceSketch(rule)
    dirty.value = false
    preview.value = null
    deleteTarget.value = null
    error.value = ''
    notice.value = ''
  }

  function useTemplate(kind: ExtentRuleSetMoldKind) {
    void run(async (holderWorth) => {
      const result = await client.template(kind)
      if (!current(holderWorth, true)) return
      replaceSketch(result)
      dirty.value = true
      preview.value = null
      notice.value = '模板已放入未保存草稿；不会自动启用、绑定商品或开启 AI。'
    }, true)
  }

  function addColumn() {
    let number = 1
    while (draft.value.columns.some((column) => column.id === `c${number}`)) number += 1
    const id = `c${number}`
    draft.value.columns.push({ id, name: `参数${number}`, kind: 'number', unit: 'cm' })
    for (const row of draft.value.rows) row.values[id] = ''
  }
  function removeColumn(id: string) {
    if (draft.value.columns.length <= 1) return
    draft.value.columns = draft.value.columns.filter((column) => column.id !== id)
    for (const row of draft.value.rows) delete row.values[id]
  }
  function refreshColumnKind(column: SizeRuleColumn) {
    if (column.kind === 'text') column.unit = 'none'
    else if (column.unit === 'none') column.unit = 'cm'
  }
  function addRow() {
    let number = 1
    while (draft.value.rows.some((row) => row.label === `规格${number}`)) number += 1
    draft.value.rows.push({
      label: `规格${number}`,
      values: Object.fromEntries(draft.value.columns.map((column) => [column.id, ''])),
    })
  }
  function removeRow(index: number) {
    if (draft.value.rows.length <= 1) return
    draft.value.rows.splice(index, 1)
  }
  function addMeasurement() {
    draft.value.measurements.push({ name: '', unit: 'cm' })
  }
  function removeMeasurement(index: number) {
    draft.value.measurements.splice(index, 1)
  }
  function tieTokenKey(binding: ExtentRuleSetTie) {
    return JSON.stringify([binding.storeId, binding.productId])
  }
  function ownerFor(binding: ExtentRuleSetTie) {
    const key = tieTokenKey(binding)
    return rules.value.find(
      (rule) =>
        rule.id !== draft.value.id && rule.bindings.some((item) => tieTokenKey(item) === key),
    )
  }
  function isBound(binding: ExtentRuleSetTie) {
    const key = tieTokenKey(binding)
    return draft.value.bindings.some((item) => tieTokenKey(item) === key)
  }
  function toggleBinding(binding: ExtentRuleSetTie, checked: boolean) {
    if (checked) {
      if (!isBound(binding)) draft.value.bindings.push({ ...binding })
    } else {
      const key = tieTokenKey(binding)
      draft.value.bindings = draft.value.bindings.filter((item) => tieTokenKey(item) !== key)
    }
  }
  function releaseBinding(binding: ExtentRuleSetTie) {
    toggleBinding(binding, false)
  }

  function fields(): ExtentRuleSetFields {
    const { id: _id, version: _version, updatedAt: _updated, ...value } = draft.value
    void _id
    void _version
    void _updated
    return copy2(value)
  }

  function persist() {
    void run(async (holderWorth) => {
      const value = fields()
      const result = await client.save({
        ...value,
        expectedRevision: revision.value,
        ...(draft.value.id && draft.value.version
          ? { id: draft.value.id, version: draft.value.version }
          : {}),
      })
      if (!current(holderWorth)) return
      revision.value = result.revision
      const index = rules.value.findIndex((rule) => rule.id === result.rule.id)
      if (index < 0) rules.value = [...rules.value, result.rule]
      else
        rules.value = rules.value.map((rule) => (rule.id === result.rule.id ? result.rule : rule))
      if (holderWorth.draft === sketchGeneration) {
        replaceSketch(result.rule)
        dirty.value = false
        preview.value = null
        notice.value = result.rule.enabled
          ? '尺码规则已保存；AI 开关未改变，请核对后再用于接待。'
          : '尺码规则草稿已保存；未自动启用、绑定商品或开启 AI。'
      } else {
        notice.value = '尺码规则已保存；保存期间的新草稿仍保留，尚未写入。'
      }
    })
  }

  function confirmRemove() {
    const target = deleteTarget.value
    if (!target?.version) return
    void run(async (holderWorth) => {
      const result = await client.remove({
        id: target.id,
        version: target.version,
        expectedRevision: revision.value,
        confirmed: true,
      })
      if (!current(holderWorth)) return
      revision.value = result.revision
      rules.value = rules.value.filter((rule) => rule.id !== target.id)
      deleteTarget.value = null
      replaceSketch(blankExtentRuleSetSketch())
      dirty.value = false
      notice.value = '规则已删除，原商品绑定已解除。'
    })
  }

  function previewTable() {
    void run(async (holderWorth) => {
      const result = await client.preview(tableText.value)
      if (!current(holderWorth, true)) return
      preview.value = result
    }, true)
  }
  function usePreview() {
    if (!preview.value) return
    draft.value.columns = copy2(preview.value.columns)
    draft.value.rows = copy2(preview.value.rows)
    preview.value = null
    notice.value = '预览表格已放入草稿，尚未保存。'
  }
  function requestDelete() {
    if (draft.value.id && draft.value.version) deleteTarget.value = draft.value as ExtentRuleSetMemo
  }
  function exportCsv() {
    if (!draft.value.id) {
      error.value = '请先保存规则再导出已保存表格'
      return
    }
    const id = draft.value.id
    void run(async (holderWorth) => {
      const result = await client.exportCsv(id)
      if (!current(holderWorth)) return
      downloadWordingText('尺码规格表.csv', '\uFEFF' + result.csv, 'text/csv;charset=utf-8')
    })
  }

  watch(
    () => runtime.snapshot.workspaceId,
    () => {
      workspaceGeneration += 1
      askGeneration += 1
      ruleSetTicket += 1
      listingTicket += 1
      rules.value = []
      revision.value = 0
      replaceSketch(blankExtentRuleSetSketch())
      dirty.value = false
      preview.value = null
      deleteTarget.value = null
      tableText.value = ''
      error.value = ''
      notice.value = ''
      catalog.value = []
      catalogTotal.value = 0
      pending.value = false
      catalogStore.value = runtime.selectedStoreId || runtime.snapshot.stores[0]?.id || ''
      void loadRules()
      loadCatalog()
    },
  )
  watch(
    () => runtime.snapshot.stores.map((store) => store.id).join('\n'),
    () => {
      if (!runtime.snapshot.stores.some((store) => store.id === catalogStore.value)) {
        catalogStore.value = runtime.snapshot.stores[0]?.id ?? ''
        loadCatalog()
      }
    },
  )

  onMounted(() => {
    alive = true
    catalogStore.value = runtime.selectedStoreId || runtime.snapshot.stores[0]?.id || ''
    void loadRules()
    loadCatalog()
  })
  onBeforeUnmount(() => {
    alive = false
    workspaceGeneration += 1
    askGeneration += 1
    ruleSetTicket += 1
    listingTicket += 1
    clearTimeout(askQueryTimer)
  })

  return {
    rules,
    revision,
    units,
    draft,
    dirty,
    pending,
    error,
    notice,
    tableText,
    preview,
    deleteTarget,
    catalogStore,
    catalogQuery,
    catalogOffset,
    catalog,
    catalogTotal,
    catalogLoading,
    templates,
    unitOptions,
    stores,
    visibleBoundProducts: shownTiedMerchandise,
    loadRules,
    loadCatalog,
    setCatalogStore,
    setCatalogQuery,
    pageCatalog,
    pick,
    useTemplate,
    addColumn,
    removeColumn,
    updateColumnKind: refreshColumnKind,
    addRow,
    removeRow,
    addMeasurement,
    removeMeasurement,
    ownerFor,
    isBound,
    toggleBinding,
    releaseBinding,
    persist,
    confirmRemove,
    previewTable,
    usePreview,
    requestDelete,
    exportCsv,
  }
}
