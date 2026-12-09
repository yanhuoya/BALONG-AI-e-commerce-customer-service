<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount, onMounted } from 'vue'
import { Goods, Picture } from '@element-plus/icons-vue'
import { priorityReasons } from '../priority'
import { skimUiPreference, inscribeUiPreference } from '@/shared/platform/uiPreferences'
import { legacyPreferencePrefix } from '@/shared/contracts/legacyFormats'
import { AddShopDialog, useShopMerchandiseListing } from '@/modules/shops'
import { buildExpertiseTenant, openKnowledgeManager } from '@/modules/knowledge'
import { platformBrand } from '../../../shared/ui/platformLabel'
import {
  describeNoticeLink,
  describePddCustomerPicture,
  messageLinkPreview,
} from '../../../shared/ui/noticeLink'
import { assembleQcMerchandiseCatalogIndex, qcDialogMerchandise } from '../qcMerchandise'
import QcTurns from './QcTurns.vue'
import QcColumnFilter from './QcColumnSift.vue'
import {
  defaults,
  calendarDayTag,
  shiftCalendarDay,
  paneBounds,
  reinstateFilters,
  keepFilters,
  type QcFilters,
} from '../filters'
import ProductSelect from '../../../shared/ui/MerchandiseSelect.vue'
import RuntimePanel from '../../../shared/ui/EngineBoard.vue'
import { useEngineShop } from '../../../shared/state/engine'
import { useChore } from '../../../shared/ui/useChore'
import { indexQcMessageJumps } from '../qcMessageJump'
import { qualitySchema, type QualityMemo } from '@/shared/contracts/backend'
const props = defineProps<{ storeId?: string }>()
const runtime = useEngineShop(),
  task = useChore()
const selected = ref<QualityMemo | null>(null),
  status = ref<'pending' | 'passed' | 'problem'>('pending'),
  note = ref('')
const shop = ref('')
const catalog = useShopMerchandiseListing(shop)
const expertiseMerchandise = ref<{ productId: string; title: string; imageUrl?: string }[]>([])
const catalogById = computed(() => {
  const byIdent = new Map(catalog.products.value.map((item) => [item.productId, item]))
  for (const item of expertiseMerchandise.value) {
    const prior = byIdent.get(item.productId)
    byIdent.set(item.productId, {
      ...prior,
      ...item,
      title: item.title || prior?.title || '',
      imageUrl: item.imageUrl || prior?.imageUrl,
    })
  }
  return byIdent
})
const merchandiseCatalogIndex = computed(() =>
  assembleQcMerchandiseCatalogIndex(runtime.snapshot.review),
)
const addingShop = ref(false)
const draft = ref({ keyword: '', priority: false }),
  columnDraft = ref(defaults()),
  filters = ref(defaults()),
  page = ref(1)
const today = () => calendarDayTag(new Date())
function showLastMonth() {
  refreshFilters({ days: 30 })
}
function refreshFilters(patch: Partial<QcFilters>) {
  filters.value = { ...filters.value, ...patch }
  page.value = 1
  keepFilters(shop.value, filters.value)
}
function search() {
  refreshFilters(draft.value)
}
// 顶部搜索与每列筛选各自提交，切换弹层时从已应用的条件重新取值。
function openColumnFilter() {
  columnDraft.value = { ...filters.value }
}
function applyColumn(key: 'buyer' | 'product' | 'days' | 'source' | 'state') {
  const { days, from, to } = columnDraft.value
  if (key === 'days') {
    if (
      days === -1 &&
      (!from || !to || from > to || to > today() || to > shiftCalendarDay(from, 89))
    )
      return '请选择不超过 90 天的日期范围，结束日期最晚为今天'
    refreshFilters({ days, from, to })
  } else refreshFilters({ [key]: columnDraft.value[key] })
}
function reset() {
  const initial = defaults()
  draft.value = { keyword: initial.keyword, priority: initial.priority }
  refreshFilters(initial)
}
watch(
  () => columnDraft.value.days,
  (d) => {
    if (d === -1 && !columnDraft.value.from) {
      columnDraft.value.from = shiftCalendarDay(today(), -6)
      columnDraft.value.to = today()
    }
  },
)
watch(
  [
    () => runtime.snapshot.workspaceId,
    () => runtime.snapshot.stores.map((s) => s.id),
    () => props.storeId,
  ],
  ([ws, ids, pinnedShop], previous) => {
    if (pinnedShop !== undefined) {
      shop.value = ids.includes(pinnedShop) ? pinnedShop : ''
      return
    }
    if (previous?.[0] === ws && ids.includes(shop.value)) return
    const last =
      skimUiPreference('balong:qc:shop') ||
      skimUiPreference(legacyPreferencePrefix + 'qc:shop') ||
      ''
    shop.value = ids.includes(last)
      ? last
      : ids.includes(runtime.selectedStoreId)
        ? runtime.selectedStoreId
        : ids[0] || ''
  },
  { immediate: true },
)
watch(
  [shop, () => runtime.snapshot.workspaceId],
  ([id]) => {
    selected.value = null
    filters.value = reinstateFilters(id)
    const { keyword, priority } = filters.value
    draft.value = { keyword, priority }
    page.value = 1
    if (id && props.storeId === undefined) inscribeUiPreference('balong:qc:shop', id)
  },
  { immediate: true },
)
const productOptions = computed(() => {
  const options = new Map<
    string,
    { value: string; title: string; subtitle: string; imageUrl?: string }
  >()
  for (const row of rows.value) {
    if (!row.productKey) continue
    options.set(row.productKey, {
      value: row.productKey,
      title: row.product || row.productKey,
      subtitle: row.productKey,
      imageUrl: row.linked?.imageUrl || options.get(row.productKey)?.imageUrl,
    })
  }
  for (const product of catalog.products.value)
    options.set(product.productId, {
      value: product.productId,
      title: product.title || product.productId,
      subtitle: product.productId,
      imageUrl: product.imageUrl || options.get(product.productId)?.imageUrl,
    })
  return [...options.values()]
})
const rows = computed(() => {
  const storePlatform = runtime.snapshot.stores.find((store) => store.id === shop.value)?.platform
  const conversations = new Map(
    runtime.snapshot.conversations.filter((c) => c.storeId === shop.value).map((c) => [c.uid, c]),
  )
  return runtime.snapshot.quality
    .filter((q) => q.storeId === shop.value)
    .map((q) => {
      const chat = conversations.get(q.uid)
      const list = [...(chat?.messages || [])].sort((a, b) => a.ts - b.ts)
      const ai = list.filter((m) => m.replySource === 'ai').length
      const human = list.filter((m) => m.replySource === 'human').length
      const linked = qcDialogMerchandise(
        merchandiseCatalogIndex.value,
        q.storeId,
        q.uid,
        list,
        storePlatform ?? q.platform,
      )
      const listingItem = linked?.productId ? catalogById.value.get(linked.productId) : undefined
      const product =
        linked?.title ||
        listingItem?.title ||
        (linked?.productId ? '商品编号 ' + linked.productId : '') ||
        list.find(
          (m) => ['product', 'goods'].includes(m.type || '') && !describeNoticeLink(m.content),
        )?.content ||
        ''
      const start = list[0]?.ts || 0
      const end = list.at(-1)?.ts || 0
      return {
        q,
        list,
        photos: indexQcMessageJumps(list).flatMap(({ message, jumpKey }) => {
          const card = describePddCustomerPicture(
            message.content,
            storePlatform ?? q.platform,
            message.from,
            message.type,
          )
          return card || message.type === 'image' ? [{ key: jumpKey, url: card?.images[0] }] : []
        }),
        ai,
        human,
        product,
        linked,
        catalogItem: listingItem,
        productKey: linked?.productId || product,
        start,
        end,
        first: list.find((m) => m.from === 'buyer')?.content || '',
        reviewed: q.status !== 'pending' || Boolean(q.markedReviewed),
        reasons: priorityReasons(list, q.riskSignals),
      }
    })
    .sort((a, b) => b.end - a.end)
})
const visible = computed(() => {
  const f = filters.value
  const [from, to] = paneBounds(f)
  return rows.value.filter(
    (r) =>
      r.end >= from &&
      r.start < to &&
      r.q.name.includes(f.buyer.trim()) &&
      (!f.keyword.trim() || r.list.some((m) => m.content.includes(f.keyword.trim()))) &&
      (!f.product || r.productKey === f.product) &&
      (!f.priority || r.reasons.length > 0) &&
      (!f.source || (f.source === 'ai' ? r.ai : r.human)) &&
      (!f.state || f.state === (r.q.turnState || (r.reviewed ? 'done' : 'pending'))),
  )
})
const detail = computed(() => rows.value.find((r) => r.q.id === selected.value?.id))
const particularMerchandiseIds = computed(() => {
  const row = detail.value
  if (!row) return ''
  const ids = new Set<string>()
  if (row.linked?.productId) ids.add(row.linked.productId)
  for (const message of row.list) {
    const link = describeNoticeLink(message.content)
    if (link?.productId && link.platform === row.q.platform) ids.add(link.productId)
  }
  return [...ids].join(',')
})
watch(
  [shop, () => runtime.snapshot.workspaceId, particularMerchandiseIds],
  async ([storeId, workspaceId, ids], _, onCleanup) => {
    expertiseMerchandise.value = []
    if (!storeId || !workspaceId || !ids) return
    let current = true
    onCleanup(() => {
      current = false
    })
    const service = buildExpertiseTenant(workspaceId)
    const results = await Promise.allSettled(
      ids.split(',').map(async (productId) => {
        const { items } = await service.query({
          type: 'products',
          page: { storeId, productId, limit: 1 },
        })
        if (!current) return null
        const card = items.find(
          ({ binding }) =>
            binding.active &&
            binding.storeId === storeId &&
            binding.productId === productId &&
            !binding.skuId,
        )
        if (!card) return null
        const assetId = card.sourceSummary.thumbnailAssetId
        return {
          productId,
          title: card.binding.title || card.canonical.title,
          imageUrl: assetId ? await service.asset(assetId).catch(() => undefined) : undefined,
        }
      }),
    )
    if (current)
      expertiseMerchandise.value = results.flatMap((r) =>
        r.status === 'fulfilled' && r.value ? [r.value] : [],
      )
  },
  { immediate: true },
)
const detailShop = computed(() => runtime.snapshot.stores.find((store) => store.id === shop.value))
const detailProduct = computed(() => {
  const row = detail.value
  if (!row?.product && !row?.linked?.productId) return null
  const id = row.linked?.productId
  const item = row.catalogItem
  return {
    id,
    title: item?.title || row.linked?.title || (!id ? row.product : ''),
    imageUrl: item?.imageUrl || row.linked?.imageUrl,
    price: item?.price,
  }
})
const failedProductImage = ref('')
const turnEditing = ref(false)
const targetTurn = ref('')
function scrollToTurn() {
  const body = detailBody.value
  if (!body || !targetTurn.value) return
  const target = body.querySelector<HTMLElement>('article[data-jump-target="true"]')
  if (!target) return
  const viewport = body.getBoundingClientRect()
  const row = target.getBoundingClientRect()
  body.scrollBy({ top: row.top - viewport.top - (viewport.height - row.height) / 2 })
  target.focus({ preventScroll: true })
}
async function openProductKnowledge(storeId: string, productId: string) {
  if (turnEditing.value) return
  await task.run(async () => {
    const original = selected.value
    const workspaceId = runtime.snapshot.workspaceId
    const { items } = await buildExpertiseTenant(workspaceId).query({
      type: 'products',
      page: { storeId, productId, limit: 1 },
    })
    if (workspaceId !== runtime.snapshot.workspaceId || storeId !== shop.value) return
    if (!items.length) throw Error('这个商品尚未加入当前店铺的知识库')
    await openKnowledgeManager(storeId, { tab: 'products', productId })
    if (selected.value === original) selected.value = null
  })
}
function resetParticularScroll() {
  if (detailBody.value) detailBody.value.scrollTop = 0
  failedProductImage.value = ''
  turnEditing.value = false
}
const detailBody = ref<HTMLElement>()
watch(() => selected.value?.id, resetParticularScroll, { flush: 'post' })

const time = (ts: number) =>
  ts
    ? new Date(ts).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—'
const paged = computed(() => visible.value.slice((page.value - 1) * 20, page.value * 20))
watch(
  () => visible.value.length,
  (n) => {
    page.value = Math.min(page.value, Math.max(1, Math.ceil(n / 20)))
  },
)
const detailIds = ref<string[]>([])
const index = computed(() => detailIds.value.indexOf(selected.value?.id || ''))
function move(delta: number) {
  if (turnEditing.value) return
  const row = rows.value.find((r) => r.q.id === detailIds.value[index.value + delta])
  if (row) edit(row.q, false)
}
function keyboard(e: KeyboardEvent) {
  if (
    !selected.value ||
    turnEditing.value ||
    e.defaultPrevented ||
    (e.target instanceof Element &&
      e.target.closest('input,textarea,select,[contenteditable=true],[role=combobox]'))
  )
    return
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    move(e.key === 'ArrowDown' ? 1 : -1)
  }
}
onMounted(() => document.addEventListener('keydown', keyboard))
onBeforeUnmount(() => document.removeEventListener('keydown', keyboard))
async function markAll() {
  await task.run(async () => {
    const result = await runtime.run({ action: 'mark-shop-reviewed', storeId: shop.value })
    task.message.value = result.message
  })
}
function openTableRow(row: { q: QualityMemo }) {
  edit(row.q)
}
const marking = new Set<string>()
async function markViewed(row: QualityMemo) {
  const workspace = runtime.snapshot.workspaceId
  const key = JSON.stringify([workspace, row.storeId, row.id])
  if (marking.has(key)) return
  marking.add(key)
  try {
    await runtime.run({
      action: 'mark-one-reviewed',
      storeId: row.storeId,
      conversationId: row.uid,
      values: { id: row.id },
    })
  } catch (error) {
    if (runtime.snapshot.workspaceId === workspace && shop.value === row.storeId)
      task.error.value = error instanceof Error ? error.message : '标记已检失败，请重新打开对话'
  } finally {
    marking.delete(key)
  }
}
function edit(row: QualityMemo, capture = true, target = '') {
  targetTurn.value = target
  if (capture) detailIds.value = paged.value.map((r) => r.q.id)
  selected.value = qualitySchema.parse(row)
  status.value = row.status
  note.value = row.note
  if (!row.markedReviewed && row.status === 'pending') void markViewed(row)
}
async function review() {
  await task.run(async () => {
    if (!selected.value) throw new Error('请选择质检记录')
    const row = selected.value
    const result = await runtime.run({
      action: 'review-conversation',
      values: { id: row.id, version: row.version, status: status.value, note: note.value },
    })
    selected.value = null
    task.message.value = result.message
  })
}
</script>
<template>
  <RuntimePanel
    class="qcWorkspace"
    :class="{ qcWorkspaceEmbedded: props.storeId !== undefined }"
    :title="props.storeId === undefined ? '对话质检' : ''"
    :error="task.error.value"
    :message="task.message.value"
  >
    <AddShopDialog v-if="addingShop" v-model="addingShop" />
    <el-tabs v-if="storeId === undefined && runtime.snapshot.stores.length" v-model="shop"
      ><el-tab-pane
        v-for="s in runtime.snapshot.stores"
        :key="s.id"
        :name="s.id"
        :label="s.storeName"
        ><template #label
          ><span class="qcTab"
            ><img :src="platformBrand(s.platform).icon" alt="" />{{ s.storeName }}</span
          ></template
        ></el-tab-pane
      ></el-tabs
    >
    <form class="qcSurface qcSearchBar" aria-label="搜索对话" @submit.prevent="search">
      <label class="qcKeyword">
        内容关键词
        <el-input
          v-model="draft.keyword"
          aria-label="内容关键词"
          placeholder="例如：退货、尺码"
          clearable
        />
      </label>
      <div class="qcPriority">
        <span>只看建议优先</span><el-switch v-model="draft.priority" aria-label="只看建议优先" />
      </div>
      <div class="qcFilterActions">
        <el-button native-type="submit" type="primary">搜索</el-button>
        <el-button title="重置全部筛选" @click="reset">重置</el-button>
      </div>
    </form>
    <section class="qcSurface qcRecords">
      <div class="qcListHead">
        <h3>
          对话记录 <small>共 {{ visible.length }} 条</small>
        </h3>
        <el-button
          :disabled="!visible.length || task.pending.value"
          title="标记当前店铺全部对话，包括筛选范围外的记录"
          @click="markAll"
          >全部已检</el-button
        >
      </div>
      <el-table
        :key="JSON.stringify([runtime.snapshot.workspaceId, shop])"
        @row-click="openTableRow"
        :data="paged"
        row-key="q.id"
        empty-text="没有符合条件的对话"
      >
        <el-table-column prop="q.name" label="买家" min-width="136" show-overflow-tooltip>
          <template #header>
            <QcColumnFilter
              label="买家昵称"
              :active="Boolean(filters.buyer.trim())"
              :apply="() => applyColumn('buyer')"
              @open="openColumnFilter"
            >
              <template #label>买家</template>
              <el-input
                v-model="columnDraft.buyer"
                aria-label="买家昵称"
                placeholder="输入买家昵称"
                clearable
              />
            </QcColumnFilter>
          </template>
          <template #default="{ row }"
            ><span class="qcBuyer"
              ><i aria-hidden="true">{{ Array.from(String(row.q.name || row.q.uid))[0] }}</i
              >{{ row.q.name || row.q.uid }}</span
            ></template
          ></el-table-column
        ><el-table-column label="商品" min-width="230" show-overflow-tooltip>
          <template #header>
            <QcColumnFilter
              label="商品"
              :active="Boolean(filters.product)"
              :apply="() => applyColumn('product')"
              @open="openColumnFilter"
            >
              <ProductSelect
                v-model="columnDraft.product"
                label="筛选商品"
                empty-label="全部"
                :options="productOptions"
                :teleported="false"
              />
            </QcColumnFilter>
          </template>
          <template #default="{ row }">
            <button
              v-if="row.linked?.productId"
              class="qcProductLink"
              type="button"
              :title="'打开商品知识库 · ' + row.product"
              @click.stop="openProductKnowledge(row.q.storeId, row.linked.productId)"
            >
              {{ row.product }}
            </button>
            <span v-else>{{ row.product || '未识别商品' }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="first" label="买家首句" min-width="180" show-overflow-tooltip />
        <el-table-column
          v-if="paged.some((row) => row.photos.length)"
          label="图片"
          width="126"
          class-name="qcPhotoCell"
        >
          <template #default="{ row }">
            <div v-if="row.photos.length" class="qcPhotoStrip">
              <button
                v-for="(photo, photoIndex) in row.photos"
                :key="photo.key"
                type="button"
                :aria-label="'定位对话图片 ' + (Number(photoIndex) + 1)"
                :title="'定位对话图片 ' + (Number(photoIndex) + 1)"
                @click.stop="edit(row.q, true, photo.key)"
              >
                <img
                  v-if="photo.url"
                  :src="photo.url"
                  alt=""
                  loading="lazy"
                  referrerpolicy="no-referrer"
                  @error="($event.target as HTMLImageElement).hidden = true"
                />
                <Picture aria-hidden="true" />
              </button>
            </div>
            <span v-else>—</span>
          </template>
        </el-table-column>
        <el-table-column label="对话时间" min-width="160">
          <template #header>
            <QcColumnFilter
              label="对话时间"
              :active="filters.days !== 7"
              :apply="() => applyColumn('days')"
              @open="openColumnFilter"
            >
              <el-select v-model="columnDraft.days" aria-label="对话时间" :teleported="false">
                <el-option
                  v-for="n in [1, 7, 30, -1]"
                  :key="n"
                  :value="n"
                  :label="n === -1 ? '自定义' : n === 1 ? '今天' : '近' + n + '天'"
                />
              </el-select>
              <div v-if="columnDraft.days === -1" class="qcDateRange">
                <label
                  >开始日期<input
                    v-model="columnDraft.from"
                    type="date"
                    :max="columnDraft.to || today()"
                /></label>
                <label
                  >结束日期<input
                    v-model="columnDraft.to"
                    type="date"
                    :min="columnDraft.from"
                    :max="today()"
                /></label>
              </div>
            </QcColumnFilter>
          </template>
          <template #default="{ row }"
            >{{ time(row.start) }} – {{ time(row.end) }}</template
          ></el-table-column
        >
        <el-table-column label="消息数" width="70" align="center"
          ><template #default="{ row }">{{ row.list.length }}</template></el-table-column
        >
        <el-table-column label="回复" width="88">
          <template #header>
            <QcColumnFilter
              label="回复来源"
              :active="Boolean(filters.source)"
              :apply="() => applyColumn('source')"
              @open="openColumnFilter"
            >
              <template #label>回复</template>
              <el-select
                v-model="columnDraft.source"
                aria-label="回复来源"
                :teleported="false"
                :empty-values="[null, undefined]"
              >
                <el-option label="全部" value="" />
                <el-option label="AI" value="ai" />
                <el-option label="人工" value="human" />
              </el-select>
            </QcColumnFilter>
          </template>
          <template #default="{ row }">{{
            [row.ai ? 'AI ' + row.ai : '', row.human ? '人工 ' + row.human : '']
              .filter(Boolean)
              .join(' / ') || '—'
          }}</template></el-table-column
        >
        <el-table-column label="质检状态" width="112">
          <template #header>
            <QcColumnFilter
              label="质检状态"
              :active="Boolean(filters.state)"
              :apply="() => applyColumn('state')"
              @open="openColumnFilter"
            >
              <el-select
                v-model="columnDraft.state"
                aria-label="质检状态"
                :teleported="false"
                :empty-values="[null, undefined]"
              >
                <el-option label="全部" value="" />
                <el-option label="未质检" value="pending" />
                <el-option label="已质检" value="done" />
                <el-option label="已改写" value="edited" />
                <el-option label="已补充答案" value="saved" />
              </el-select>
            </QcColumnFilter>
          </template>
          <template #default="{ row }"
            ><span
              class="qcStatus"
              :class="{ pending: !row.reviewed, problem: row.q.status === 'problem' }"
              >{{
                row.q.turnState === 'saved'
                  ? '已补充答案'
                  : row.q.turnState === 'edited'
                    ? '已改写'
                    : !row.reviewed
                      ? '未质检'
                      : row.q.status === 'problem'
                        ? '已质检 · 有问题'
                        : '已质检'
              }}</span
            ></template
          ></el-table-column
        >
        <el-table-column label="操作" width="112" align="center" class-name="qcActionCell"
          ><template #default="{ row }"
            ><el-button link @click.stop="edit(row.q)">查看对话</el-button></template
          ></el-table-column
        >
        <template #empty
          ><div v-if="!runtime.snapshot.stores.length" class="qcEmpty">
            <strong>还没有店铺</strong
            ><el-button type="primary" @click="addingShop = true">添加店铺</el-button>
          </div>
          <div v-else>没有符合条件的对话</div>
          <el-button v-if="shop && filters.days !== 30" link @click="showLastMonth"
            >看近 30 天</el-button
          ><el-button v-if="shop" link @click="reset">重置筛选</el-button></template
        >
      </el-table>
      <el-pagination
        v-if="visible.length > 20"
        class="appPagination"
        v-model:current-page="page"
        :page-size="20"
        :total="visible.length"
        layout="total, prev, pager, next"
      />
    </section>
    <el-dialog
      :model-value="Boolean(selected)"
      title="对话详情"
      class="qcDetailDialog"
      width="820px"
      align-center
      append-to-body
      :close-on-click-modal="!turnEditing"
      :close-on-press-escape="!turnEditing"
      :show-close="!turnEditing"
      @opened="scrollToTurn"
      @update:model-value="$event || turnEditing || (selected = null)"
    >
      <div v-if="selected" class="qcDetailContent">
        <div class="qcDetailSummary">
          <div class="qcDetailMeta">
            <span v-if="detailShop">{{ detailShop.storeName }} · </span>
            <strong>{{ selected.name || selected.uid }}</strong>
            <span v-if="detail?.start"> · {{ new Date(detail.start).toLocaleString() }}</span>
          </div>
          <component
            :is="detailProduct?.id ? 'button' : 'section'"
            class="qcDetailProduct"
            :type="detailProduct?.id ? 'button' : undefined"
            :disabled="detailProduct?.id && turnEditing"
            :title="detailProduct?.id ? '打开商品知识库' : undefined"
            aria-label="当前商品"
            @click="detailProduct?.id && openProductKnowledge(selected.storeId, detailProduct.id)"
          >
            <img
              v-if="detailProduct?.imageUrl && detailProduct.imageUrl !== failedProductImage"
              :src="detailProduct.imageUrl"
              alt=""
              referrerpolicy="no-referrer"
              @error="failedProductImage = detailProduct.imageUrl || ''"
            />
            <div v-else class="qcDetailProductPlaceholder" aria-hidden="true"><Goods /></div>
            <div class="qcDetailProductInfo">
              <span>当前商品</span>
              <b v-if="detailProduct?.title" :title="detailProduct.title">{{
                detailProduct.title
              }}</b>
              <b v-else-if="detailProduct?.id">商品编号 {{ detailProduct.id }}</b>
              <span v-else>未识别到商品</span>
              <span v-if="detailProduct?.title && detailProduct.id"
                >商品编号 {{ detailProduct.id }}</span
              >
            </div>
            <b v-if="detailProduct?.price" class="qcDetailPrice">{{ detailProduct.price }}</b>
          </component>
        </div>
        <div ref="detailBody" class="qcDetailLog">
          <p v-if="detail?.reasons.length">建议优先查看：{{ detail.reasons.join('、') }}</p>
          <el-alert
            v-if="task.error.value"
            :title="task.error.value"
            type="error"
            :closable="false"
          />
          <QcTurns
            v-if="detail"
            :key="detail.q.id"
            :record="detail.q"
            :messages="detail.list"
            :catalog="[...catalogById.values()]"
            :target-turn="targetTurn"
            @open-product="openProductKnowledge(detail.q.storeId, $event)"
            @editing="turnEditing = $event"
          />
          <div
            v-for="event in selected.events"
            :key="event.code + event.buyerMessage"
            class="runtimeCard"
          >
            <b>{{ event.code }} · {{ event.delivery }}</b>
            <p>{{ messageLinkPreview(event.buyerMessage) }}</p>
            <p>{{ messageLinkPreview(event.reply) }}</p>
          </div>
          <details class="qcDetailReview" :key="selected.id">
            <summary>质检状态与备注</summary>
            <form class="runtimeForm" @submit.prevent="review">
              <label>
                质检状态
                <el-select v-model="status">
                  <el-option value="pending" label="待检查" />
                  <el-option value="passed" label="通过" />
                  <el-option value="problem" label="存在问题" />
                </el-select>
              </label>
              <label>质检备注<el-input v-model="note" type="textarea" maxlength="2000" /></label>
              <el-button native-type="submit" :loading="task.pending.value">保存质检</el-button>
            </form>
          </details>
        </div>
      </div>
      <template #footer>
        <div v-if="selected" class="qcDetailNav">
          <el-button :disabled="turnEditing || index <= 0" @click="move(-1)">上一条</el-button>
          <el-button
            :disabled="turnEditing || index < 0 || index >= detailIds.length - 1"
            @click="move(1)"
            >下一条</el-button
          >
          <el-button
            class="qcDetailClose"
            type="primary"
            :disabled="turnEditing"
            @click="selected = null"
            >关闭</el-button
          >
        </div>
      </template>
    </el-dialog>
  </RuntimePanel>
</template>

<style scoped>
.qcDetailMeta {
  margin-bottom: 11px;
  color: #536174;
  overflow-wrap: anywhere;
}
.qcDetailMeta strong {
  font-weight: 600;
}
.qcDetailProduct {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  padding: 11px 13px;
  border: 1px solid #dce2e9;
  border-radius: 14px;
  background: #f8fafd;
}
button.qcDetailProduct {
  width: 100%;
  text-align: start;
  cursor: pointer;
}
button.qcDetailProduct:disabled {
  cursor: default;
}
button.qcDetailProduct:hover:not(:disabled) {
  background: #eef4fd;
}
.qcProductLink {
  display: block;
  width: 100%;
  padding: 0;
  color: #2456a6;
  border: 0;
  background: transparent;
  cursor: pointer;
  font: inherit;
  text-align: start;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.qcProductLink:hover {
  text-decoration: underline;
}
.qcPhotoStrip {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 2px;
  overflow-x: auto;
}
.qcPhotoStrip button {
  position: relative;
  display: grid;
  place-items: center;
  flex: 0 0 30px;
  height: 30px;
  padding: 0;
  color: #526784;
  background: #eef2f8;
  border: 1px solid #dce3ed;
  border-radius: 6px;
  cursor: pointer;
}
.qcPhotoStrip img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  object-fit: cover;
}
.qcPhotoStrip svg {
  width: 14px;
}
.qcDetailProduct img,
.qcDetailProductPlaceholder {
  width: clamp(40px, 7vw, 58px);
  aspect-ratio: 1;
  border-radius: 8px;
  object-fit: cover;
}
.qcDetailProductPlaceholder {
  display: grid;
  place-items: center;
  color: #395caa;
  background: #e9effa;
}
.qcDetailProductPlaceholder svg {
  width: 22px;
}
.qcDetailProductInfo {
  grid-column: 2;
  display: grid;
  gap: 6px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.qcDetailProductInfo b {
  color: #202c38;
  font-size: 16px;
  line-height: 1.4;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}
.qcDetailProductInfo span {
  color: #59697a;
  font-size: 12px;
}
.qcDetailProductInfo span:first-child {
  font-weight: 600;
}
.qcDetailPrice {
  grid-column: 3;
  max-width: 10ch;
  color: #202c38;
  font-size: 17px;
  overflow-wrap: anywhere;
}
.qcDetailReview {
  margin-top: 22px;
  padding-top: 12px;
  border-top: 1px solid #e3e9f0;
}
.qcDetailReview summary {
  cursor: pointer;
  color: #425773;
}
.qcDetailReview form {
  margin-top: 12px;
}
.qcDetailNav {
  display: flex;
  gap: 8px;
}
.qcDetailNav .el-button {
  height: 38px;
  margin: 0;
  padding: 0 14px;
  border-radius: 9px;
  font-weight: 600;
}
.qcDetailNav .el-button:not(.qcDetailClose) {
  --el-button-bg-color: #eef1f5;
  --el-button-border-color: transparent;
  --el-button-hover-bg-color: #e5ecf6;
  --el-button-hover-border-color: transparent;
  --el-button-disabled-bg-color: #f5f6f8;
  --el-button-disabled-border-color: transparent;
}
.qcDetailNav .el-button:first-child::before,
.qcDetailNav .el-button:nth-child(2)::after {
  content: '';
  width: 5px;
  height: 5px;
  border: solid currentColor;
  border-width: 1.5px 1.5px 0 0;
}
.qcDetailNav .el-button:first-child::before {
  margin-right: 8px;
  transform: rotate(-135deg);
}
.qcDetailNav .el-button:nth-child(2)::after {
  margin-left: 8px;
  transform: rotate(45deg);
}
.qcDetailNav .qcDetailClose {
  margin-left: auto;
  padding-inline: 18px;
}
.qcWorkspace {
  background: #f5f6f4;
  color: #202c38;
  padding: clamp(16px, 2vw, 30px);
  container-type: inline-size;
}
.qcWorkspaceEmbedded {
  padding: 0;
  background: transparent;
}
.qcWorkspace :deep(.runtimePageHead) {
  margin-bottom: 12px;
}
.qcWorkspace :deep(.el-tabs__nav-wrap::after) {
  display: none;
}
.qcWorkspace :deep(.el-tabs__active-bar) {
  display: none;
}
.qcWorkspace :deep(.el-tabs__item) {
  padding: 0 15px !important;
  border: 1px solid #dce2e8;
  border-radius: 10px;
  background: white;
  height: 38px;
  margin-right: 7px;
}
.qcWorkspace :deep(.el-tabs__item.is-active) {
  background: #eaf1ff;
  color: #2453d8;
  border-color: #9bb7fa;
}
.qcTab,
.qcListHead,
.qcFilterActions {
  display: flex;
  align-items: center;
  gap: 9px;
}
.qcTab img {
  width: 19px;
  height: 19px;
  object-fit: contain;
}
.qcSurface {
  background: white;
  border: 1px solid #dfe4e8;
  border-radius: 16px;
  padding: 20px;
  margin: 0 0 16px;
  box-shadow: 0 2px 8px #29323d08;
}
.qcSurface h2,
.qcListHead h3 {
  font-size: 18px;
  color: #202c38;
  margin: 0;
}
.qcListHead {
  justify-content: space-between;
  margin-bottom: 16px;
}
.qcFilterActions :deep(.el-button) {
  margin: 0;
}
.qcRecords :deep(.el-table) {
  --el-table-header-bg-color: #f4f6f9;
  --el-table-row-hover-bg-color: #f2f6ff;
  --el-table-border-color: #e8edf1;
}
.qcRecords :deep(.el-table__cell) {
  padding: 12px 0;
}
.qcRecords :deep(.qcActionCell .cell) {
  padding-inline: 8px;
}
.qcRecords :deep(.qcActionCell .el-button) {
  padding-inline: 4px;
}
.qcRecords :deep(.el-table__row) {
  cursor: pointer;
}
.qcStatus {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 20px;
  background: #dff3e7;
  color: #1e6746;
  white-space: nowrap;
}
.qcStatus.pending {
  background: #f0f1f2;
  color: #565e67;
}
.qcStatus.problem {
  background: #fceae8;
  color: #9a382d;
}
.qcEmpty {
  display: grid;
  justify-items: center;
  gap: 12px;
  padding: 28px 0;
  line-height: 1.6;
}
.qcEmpty strong {
  font-weight: 600;
  color: #59697a;
}
@container (max-width:600px) {
  .qcSurface {
    padding: 12px;
  }
}

.qcWorkspace :deep(.runtimePageHead h1) {
  font-size: 26px;
  letter-spacing: -0.025em;
  color: #172438;
}
.qcWorkspace :deep(.el-tabs__item) {
  border: 0;
  border-radius: 0;
  background: transparent;
  height: 46px;
  color: #626975;
}
.qcWorkspace :deep(.el-tabs__item.is-active) {
  background: transparent;
  color: #183c74;
  font-weight: 700;
}
.qcWorkspace :deep(.el-tabs__active-bar) {
  display: block;
  background: #3676e8;
  height: 3px;
}
.qcWorkspace :deep(.el-tabs__nav-wrap) {
  border-bottom: 1px solid #dce1e5;
}
.qcSearchBar,
.qcKeyword,
.qcPriority {
  display: flex;
  align-items: center;
  gap: 10px;
}
.qcSearchBar {
  flex-wrap: wrap;
  gap: 12px 20px;
  padding: 10px 16px;
  margin-bottom: 12px;
}
.qcKeyword,
.qcPriority,
.qcDateRange label {
  font-size: 13px;
  font-weight: 600;
  color: #354358;
}
.qcKeyword {
  flex: 0 1 340px;
  min-width: 0;
  white-space: nowrap;
}
.qcSearchBar :deep(.el-input__wrapper) {
  background: #f2f4f6;
  box-shadow: none;
  border-radius: 8px;
}
.qcSearchBar :deep(.el-input__wrapper:focus-within) {
  outline: 2px solid #4979d0;
}
.qcDateRange {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.qcDateRange label {
  display: grid;
  gap: 4px;
}
.qcDateRange input {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  padding: 5px;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  font: inherit;
}
.qcRecords {
  padding: 0;
  overflow: hidden;
}
.qcRecords > .qcListHead {
  margin: 0;
  padding: 15px 20px;
}
.qcListHead h3 small {
  font-size: 13px;
  font-weight: 400;
  color: #657488;
  margin-left: 6px;
}
.qcRecords :deep(.el-table__cell) {
  padding: 13px 0;
}
.qcRecords :deep(th.el-table__cell .cell) {
  padding-inline: 8px;
}
.qcRecords :deep(.el-pagination) {
  padding: 10px 18px;
}
.qcBuyer {
  white-space: nowrap;
}
.qcBuyer i {
  display: inline-grid;
  place-items: center;
  vertical-align: middle;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  margin-right: 8px;
  background: #eaf0fb;
  color: #315ea7;
  font-style: normal;
  font-weight: 600;
}
</style>

<style>
.qcDetailDialog.el-dialog {
  --qcDetailInset: clamp(16px, 3vw, 28px);
  width: min(820px, calc(100% - 24px));
  height: min(88dvh, 780px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 0;
  border-radius: 14px;
}
.qcDetailDialog .el-dialog__header {
  flex-shrink: 0;
  padding: 17px var(--qcDetailInset);
  text-align: center;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.qcDetailDialog .el-dialog__title {
  font-size: 18px;
  font-weight: 700;
}
.qcDetailDialog .el-dialog__body {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  padding: 0;
}
.qcDetailContent {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
}
.qcDetailSummary {
  flex: 0 0 auto;
  padding: 14px var(--qcDetailInset);
  border-bottom: 1px solid #e6ebf3;
}
.qcDetailLog {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 16px var(--qcDetailInset) 24px;
}
.qcDetailDialog .el-dialog__footer {
  flex-shrink: 0;
  padding: 14px var(--qcDetailInset);
  border-top: 1px solid var(--el-border-color-lighter);
}
</style>
