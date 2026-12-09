<script setup lang="ts">
import {
  computed,
  defineAsyncComponent,
  onMounted,
  onBeforeUnmount,
  ref,
  shallowRef,
  watch,
} from 'vue'
import PageNavigation from '../../../shared/ui/PageNavigation.vue'
import type { ExpertiseMerchandiseCard } from '../../../shared/contracts/expertise'
import type { HeadingPairEntry } from '../../../shared/contracts/expertiseTenant'
import { tokenizeExpertise } from '../../../shared/expertiseHeadingWords'
import type { buildExpertiseTenant } from '../keeperService'
import ProductChoice from '../../../shared/ui/MerchandiseChoice.vue'

const ProductGraph = defineAsyncComponent(() => import('./ExpertiseProductGraph.vue'))

const props = defineProps<{
  storeId: string
  storeName: string
  product?: ExpertiseMerchandiseCard
  stores: { id: string; storeName: string }[]
  client: () => Pick<ReturnType<typeof buildExpertiseTenant>, 'query' | 'associateTitlePairs'>
  loadAsset: (id: string) => Promise<string>
}>()
const emit = defineEmits<{ close: []; linked: []; saving: [saving: boolean] }>()
const heading = ref<HTMLHeadingElement>()
const graphProduct = shallowRef(props.product)
const shops = computed(() => props.stores.filter((s) => s.id !== props.storeId))
const other = ref(''),
  pending = ref(false),
  saving = ref(false),
  error = ref('')
type Pair = {
  left: ExpertiseMerchandiseCard
  right: ExpertiseMerchandiseCard
  linked: boolean
}
const rows = ref<Pair[]>([]),
  selected = ref<string[]>([]),
  unmatched = ref(0)
const mode = ref<'all' | 'suggested' | 'linked'>('all')
const page = ref(1)
const pageSize = 12
const suggestions = computed(() => rows.value.filter((row) => !row.linked))
const linkedCount = computed(() => rows.value.length - suggestions.value.length)
const filtered = computed(() =>
  mode.value === 'all'
    ? rows.value
    : rows.value.filter((row) => row.linked === (mode.value === 'linked')),
)
const pages = computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize)))
const visible = computed(() =>
  filtered.value.slice((page.value - 1) * pageSize, page.value * pageSize),
)
const targetName = computed(() => shops.value.find((shop) => shop.id === other.value)?.storeName)
function selectMode(next: typeof mode.value) {
  mode.value = next
  page.value = 1
}
let ticket = 0
const title = (card: ExpertiseMerchandiseCard) =>
  card.displayTitle || card.binding.title || card.canonical.title
const picture = (card: ExpertiseMerchandiseCard) =>
  card.imageAssetIds?.[0] || card.sourceSummary.thumbnailAssetId || ''
function reset() {
  ticket++
  rows.value = []
  selected.value = []
  unmatched.value = 0
  mode.value = 'all'
  page.value = 1
  error.value = ''
  other.value = ''
  pending.value = false
}
async function choose(id: string) {
  if (saving.value) return
  reset()
  other.value = id
  const request = ticket
  pending.value = true
  try {
    const service = props.client()
    async function read(storeId: string) {
      const cards: ExpertiseMerchandiseCard[] = []
      let revision: number | undefined
      while (request === ticket) {
        const page = await service.query({
          type: 'products',
          page: { storeId, offset: cards.length, limit: 100 },
        })
        if (revision !== undefined && page.revision !== revision)
          throw Error('商品列表已变化，请重新加载')
        revision = page.revision
        cards.push(...page.items)
        if (cards.length >= page.total) break
        if (!page.items.length) throw Error('商品列表已变化，请重新加载')
      }
      return cards
    }
    const [left, right] = await Promise.all([
      props.product
        ? service
            .query({
              type: 'products',
              page: {
                storeId: props.storeId,
                productId: props.product.binding.productId,
                limit: 1,
              },
            })
            .then((page) => page.items)
        : read(props.storeId),
      read(id),
    ])
    if (request !== ticket) return
    if (props.product && !left.length) throw Error('本店商品已移除，请关闭后刷新商品列表')
    const byCanonical = new Map<string, ExpertiseMerchandiseCard[]>()
    const byWord = new Map<string, { card: ExpertiseMerchandiseCard; size: number }[]>()
    for (const card of right) {
      const group = byCanonical.get(card.canonical.id) ?? []
      group.push(card)
      byCanonical.set(card.canonical.id, group)
      const words = new Set(tokenizeExpertise(title(card)))
      const candidate = { card, size: words.size }
      for (const word of words) {
        const entries = byWord.get(word) ?? []
        entries.push(candidate)
        byWord.set(word, entries)
      }
    }
    let missing = 0
    const matches: Pair[] = []
    for (const card of left) {
      const linked = byCanonical.get(card.canonical.id)
      if (linked) {
        for (const target of linked) matches.push({ left: card, right: target, linked: true })
        continue
      }
      const words = new Set(tokenizeExpertise(title(card)))
      const overlaps = new Map<{ card: ExpertiseMerchandiseCard; size: number }, number>()
      for (const word of words) {
        for (const candidate of byWord.get(word) ?? []) {
          overlaps.set(candidate, (overlaps.get(candidate) ?? 0) + 1)
        }
      }
      let best: ExpertiseMerchandiseCard | undefined,
        score = 0,
        tied = false
      for (const [candidate, overlap] of overlaps) {
        const similarity = overlap / Math.max(candidate.size, words.size, 1)
        if (similarity < 0.5) continue
        if (similarity > score) {
          best = candidate.card
          score = similarity
          tied = false
        } else if (similarity === score) tied = true
      }
      if (best && !tied) matches.push({ left: card, right: best, linked: false })
      else missing++
    }
    rows.value = [...matches.filter((row) => !row.linked), ...matches.filter((row) => row.linked)]
    unmatched.value = missing
  } catch (e) {
    if (request === ticket) error.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (request === ticket) pending.value = false
  }
}
async function link() {
  if (saving.value || !selected.value.length) return
  const service = props.client(),
    request = ticket
  saving.value = true
  emit('saving', true)
  error.value = ''
  try {
    const pairs: HeadingPairEntry[] = []
    const selectedIds = new Set(selected.value)
    for (const row of suggestions.value.filter((r) => selectedIds.has(r.left.binding.id))) {
      const { binding } = row.left
      const detail = await service.query({
        type: 'detail',
        canonicalId: binding.canonicalId,
        storeId: props.storeId,
      })
      const family = detail.bindings.filter(
        (b) => b.storeId === props.storeId && b.productId === binding.productId,
      )
      if (!family.some((b) => b.id === binding.id && b.revision === binding.revision))
        throw Error('商品已变化，请重新匹配')
      pairs.push({
        rootBindingId: binding.id,
        canonicalId: row.right.canonical.id,
        expectedCanonicalRevision: row.right.canonical.revision,
        targetBindingId: row.right.binding.id,
        targetBindingRevision: row.right.binding.revision,
        bindings: family.map((b) => ({ id: b.id, expectedRevision: b.revision })),
      })
    }
    if (ticket !== request) return
    await service.associateTitlePairs(props.storeId, other.value, pairs)
    if (ticket === request) emit('linked')
  } catch (e) {
    if (ticket === request) error.value = e instanceof Error ? e.message : String(e)
  } finally {
    saving.value = false
    emit('saving', false)
  }
}
onMounted(() => {
  heading.value?.focus()
  if (!graphProduct.value) openMatches()
})
watch(graphProduct, () => heading.value?.focus(), { flush: 'post' })
function openMatches() {
  graphProduct.value = undefined
  if (!other.value && shops.value.length === 1) void choose(shops.value[0]!.id)
}
onBeforeUnmount(() => {
  ticket++
})
</script>
<template>
  <section
    class="productRelationsPage"
    aria-labelledby="pair-heading"
    @keydown.esc.stop.prevent="!saving && emit('close')"
  >
    <header class="relationPageHeader">
      <button type="button" class="relationPageBack" :disabled="saving" @click="emit('close')">
        ‹ 返回商品列表
      </button>
      <h1 id="pair-heading" ref="heading" tabindex="-1">
        {{ graphProduct ? '商品关联图谱' : '跨店商品关系图' }}
      </h1>
      <button v-if="graphProduct" type="button" class="graphToMatches" @click="openMatches">
        {{ product ? '按标题匹配' : '返回批量匹配' }}
      </button>
    </header>
    <div v-if="graphProduct" class="graphBody">
      <ProductGraph :product="graphProduct" :stores="stores" :client="client" />
    </div>
    <div v-if="!graphProduct" class="shopBar">
      <span>对比店铺</span>
      <button
        v-for="shop in shops"
        :key="shop.id"
        type="button"
        :aria-pressed="other === shop.id"
        :disabled="saving"
        @click="other !== shop.id && choose(shop.id)"
      >
        {{ shop.storeName }}
      </button>
    </div>
    <div v-if="!graphProduct" class="matchesBody">
      <div v-if="!other" class="empty">
        <ProductChoice
          v-if="product"
          class="focusNode"
          :title="title(product)"
          :subtitle="storeName"
          :asset-id="picture(product)"
          :load-asset="loadAsset"
        />
        <p>{{ shops.length ? '选择一家店铺查看商品关系' : '暂无其他店铺可关联' }}</p>
      </div>
      <p v-else-if="pending" class="empty" role="status">正在读取商品关系…</p>
      <template v-else-if="other">
        <div class="tools">
          <div class="filters" aria-label="关系筛选">
            <button type="button" :aria-pressed="mode === 'all'" @click="selectMode('all')">
              全部 {{ rows.length }}
            </button>
            <button
              type="button"
              :aria-pressed="mode === 'suggested'"
              @click="selectMode('suggested')"
            >
              待关联 {{ suggestions.length }}
            </button>
            <button type="button" :aria-pressed="mode === 'linked'" @click="selectMode('linked')">
              已关联 {{ linkedCount }}
            </button>
          </div>
          <button
            v-if="suggestions.length && mode !== 'linked' && !product"
            type="button"
            :disabled="saving"
            @click="
              selected =
                selected.length === suggestions.length
                  ? []
                  : suggestions.map((row) => row.left.binding.id)
            "
          >
            {{ selected.length === suggestions.length ? '取消全选' : '全选待关联' }}
          </button>
        </div>
        <div v-if="visible.length" class="graph" aria-label="跨店商品关系">
          <div class="columns">
            <b>{{ storeName || '当前店铺' }}</b>
            <b>{{ targetName }}</b>
          </div>
          <div
            v-for="row in visible"
            :key="`${row.left.binding.id}:${row.right.binding.id}`"
            class="relation"
            :class="{ linked: row.linked }"
          >
            <button type="button" class="node" :disabled="saving" @click="graphProduct = row.left">
              <ProductChoice
                :title="title(row.left)"
                :subtitle="`商品 ${row.left.binding.productId}`"
                :asset-id="picture(row.left)"
                :load-asset="loadAsset"
              />
            </button>
            <div class="edge">
              <span v-if="row.linked">已关联</span>
              <label
                v-else
                :title="
                  row.left.sharedAcrossStores
                    ? '确认后，本店商品及其 SKU 将移入右侧共享组'
                    : '标题相近，核对后勾选关联'
                "
              >
                <input
                  v-model="selected"
                  type="checkbox"
                  :aria-label="`关联 ${title(row.left)} 与 ${title(row.right)}`"
                  :value="row.left.binding.id"
                  :disabled="saving"
                />
                <span>标题相近</span>
              </label>
            </div>
            <button type="button" class="node" :disabled="saving" @click="graphProduct = row.right">
              <ProductChoice
                :title="title(row.right)"
                :subtitle="`商品 ${row.right.binding.productId}`"
                :asset-id="picture(row.right)"
                :load-asset="loadAsset"
              />
            </button>
            <small v-if="!row.linked && row.left.sharedAcrossStores" class="groupNote"
              >确认后，本店商品将移入右侧共享组</small
            >
          </div>
        </div>
        <div v-else-if="!error" class="empty">
          <ProductChoice
            v-if="product && !rows.length"
            class="focusNode"
            :title="title(product)"
            :subtitle="storeName"
            :asset-id="picture(product)"
            :load-asset="loadAsset"
          />
          <p>{{ mode === 'linked' ? '两家店铺还没有已关联商品' : '没有找到可显示的商品关系' }}</p>
        </div>
        <p v-if="unmatched && !error && mode !== 'linked'" class="note">
          {{
            product ? '未找到唯一的相近标题。' : `另有 ${unmatched} 件商品未找到唯一的相近标题。`
          }}
        </p>
        <PageNavigation v-if="pages > 1" v-model:page="page" :pages="pages" />
      </template>
      <p v-if="error" role="alert">
        {{ error }}
        <button type="button" :disabled="saving" @click="choose(other)">重新匹配</button>
      </p>
    </div>
    <footer v-if="!graphProduct">
      <span v-if="selected.length" role="status"
        >已选 {{ selected.length }} 件，本店商品及其全部 SKU 将加入右侧共享组。</span
      >
      <button
        type="button"
        class="primary"
        :disabled="saving || !selected.length || mode === 'linked'"
        @click="link"
      >
        {{ saving ? '关联中…' : '确认关联' }}
      </button>
    </footer>
  </section>
</template>

<style scoped>
.productRelationsPage {
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
  gap: 12px;
}
header,
footer,
.shopBar,
.tools,
.filters {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.tools {
  justify-content: space-between;
}
.relationPageHeader h1:focus {
  outline: none;
}
.graphToMatches {
  margin-left: auto;
}
.shopBar {
  border: 1px solid #e8edf4;
  border-radius: 9px;
  padding: 8px;
  background: #f8fafc;
}
.shopBar > span {
  margin-right: 6px;
  color: #516176;
  font-size: 13px;
}
.graphBody,
.matchesBody {
  flex: 1;
  min-height: 0;
}
.graphBody {
  display: flex;
  flex-direction: column;
}
.matchesBody {
  overflow: auto;
}
.tools {
  margin-bottom: 10px;
}
button {
  min-height: 32px;
  border: 1px solid #d8e1ed;
  border-radius: 8px;
  padding: 4px 11px;
  background: #fff;
  color: #34445a;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
button:hover:enabled,
button[aria-pressed='true'] {
  background: #eaf2ff;
  border-color: #97b7ed;
  color: #244d9e;
}
button:disabled {
  opacity: 0.5;
  cursor: default;
}
button.primary {
  color: #fff;
  background: #285bc3;
  border-color: #285bc3;
}
button.primary:hover:enabled {
  color: #fff;
  background: #1e479e;
}
.graph {
  padding: 12px;
  border: 1px solid #e1e8f3;
  border-radius: 12px;
  background: radial-gradient(circle, #dbe4f1 1px, #f8faff 1px) 0 0 / 15px 15px;
}
.columns,
.relation {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(85px, 16vw, 172px) minmax(0, 1fr);
  align-items: center;
}
.columns {
  color: #394c66;
  font-size: 13px;
  margin: 0 8px 9px;
}
.columns b:last-child {
  grid-column: 3;
}
.relation + .relation {
  margin-top: 9px;
}
.node,
.focusNode {
  padding: 8px;
  border: 1px solid #cfddee;
  border-radius: 9px;
  background: #fff;
}
.relation:has(input:checked) .node {
  border-color: #7299e3;
  background: #f0f5ff;
}
.edge {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  text-align: center;
}
.edge::before,
.edge::after {
  content: '';
  border-top: 2px dashed #8195af;
}
.linked .edge::before,
.linked .edge::after {
  border-top: 2px solid #378165;
}
.edge > span,
.edge label {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  padding: 3px 5px;
  border-radius: 5px;
  background: #eaf0fa;
  color: #304f7c;
  font-size: 12px;
}
.edge label {
  cursor: pointer;
}
.edge input {
  margin: 0;
  accent-color: #285bc3;
}
.linked .edge > span {
  background: #e5f3eb;
  color: #24664d;
}
.groupNote {
  grid-column: 1 / -1;
  margin: 3px 8px 0;
  color: #79501e;
}
.empty {
  padding: 34px 0;
  text-align: center;
  color: #516176;
}
.empty p {
  margin: 10px 0 0;
}
.focusNode {
  width: min(440px, 100%);
  margin-inline: auto;
}
.note,
footer span {
  color: #516176;
  font-size: 13px;
}
footer {
  border-top: 1px solid #e8edf4;
  justify-content: flex-end;
}
footer span {
  margin-right: auto;
}
@media (max-width: 640px) {
  .graph {
    padding: 6px;
  }
  .node {
    padding: 6px;
    --productChoiceSize: 24px;
  }
}
</style>
