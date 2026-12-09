<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import cytoscape, { type Core, type ElementDefinition } from 'cytoscape'
import type { ExpertiseMerchandiseCard, MerchandiseTie } from '../../../shared/contracts/expertise'
import type { buildExpertiseTenant } from '../keeperService'

const props = defineProps<{
  product: ExpertiseMerchandiseCard
  stores: { id: string; storeName: string }[]
  client: () => Pick<ReturnType<typeof buildExpertiseTenant>, 'query'>
}>()

const productNodeId = 'product'
const storeNodeId = (id: string) => `store:${id}`
const product = shallowRef(props.product)
const bindings = shallowRef<MerchandiseTie[]>([])
const storeSnapshot = shallowRef<typeof props.stores>([])
const selectedNode = ref(productNodeId)
const container = ref<HTMLElement>()
const graph = shallowRef<Core>()
const zoomPercent = ref(100)
const pending = ref(true)
const error = ref('')
const reload = ref(0)
const title = computed(
  () => product.value.displayTitle || product.value.binding.title || product.value.canonical.title,
)
const sourceId = computed(() => product.value.binding.storeId)
const shops = computed(() => {
  const byStore = new Map<string, MerchandiseTie[]>()
  for (const binding of bindings.value) {
    if (!binding.active || binding.storeId === sourceId.value) continue
    const products = byStore.get(binding.storeId) ?? []
    products.push(binding)
    byStore.set(binding.storeId, products)
  }
  return storeSnapshot.value.flatMap((store) => {
    const bindings = byStore.get(store.id)
    if (!bindings?.length) return []
    const byProduct = new Map<string, { id: string; title: string; skus: string[] }>()
    for (const binding of bindings) {
      const item = byProduct.get(binding.productId) ?? {
        id: binding.productId,
        title: '',
        skus: [],
      }
      if (binding.skuId) item.skus.push(binding.skuId)
      else item.title = binding.title
      byProduct.set(binding.productId, item)
    }
    return [{ ...store, nodeId: storeNodeId(store.id), products: [...byProduct.values()] }]
  })
})
const selectedShop = computed(() =>
  shops.value.find((store) => store.nodeId === selectedNode.value),
)
const sourceName = computed(
  () => storeSnapshot.value.find((store) => store.id === sourceId.value)?.storeName,
)
const elements = computed<ElementDefinition[]>(() => {
  const count = shops.value.length
  const radius = Math.max(195, count * 30)
  return [
    {
      group: 'nodes',
      data: { id: productNodeId, label: title.value },
      position: { x: 0, y: 0 },
      classes: 'product',
    },
    ...shops.value.flatMap<ElementDefinition>((store, index) => {
      const angle = count === 2 ? Math.PI * index : (2 * Math.PI * index) / count - Math.PI / 2
      return [
        {
          group: 'nodes',
          data: { id: store.nodeId, label: store.storeName },
          position: { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius },
        },
        {
          group: 'edges',
          data: { id: `link:${store.id}`, source: productNodeId, target: store.nodeId },
          selectable: false,
        },
      ]
    }),
  ]
})
function zoomBy(factor: number) {
  const view = graph.value
  if (!view) return
  view.zoom({
    level: Math.min(view.maxZoom(), Math.max(view.minZoom(), view.zoom() * factor)),
    renderedPosition: { x: view.width() / 2, y: view.height() / 2 },
  })
}

watch(
  container,
  (element, _, onCleanup) => {
    if (!element) return
    const view = cytoscape({
      container: element,
      elements: elements.value,
      layout: { name: 'preset', padding: 36 },
      boxSelectionEnabled: false,
      minZoom: 0.14,
      maxZoom: 2.5,
      style: [
        {
          selector: 'node',
          style: {
            shape: 'round-rectangle',
            width: 128,
            height: 44,
            label: 'data(label)',
            'text-wrap': 'ellipsis',
            'text-max-width': '112px',
            'text-halign': 'center',
            'text-valign': 'center',
            'font-size': 13,
            'font-weight': 600,
            'background-color': '#ffffff',
            'border-width': 1,
            'border-color': '#7facaa',
            color: '#235751',
          },
        },
        {
          selector: 'node.product',
          style: {
            width: 200,
            height: 66,
            'text-max-width': '175px',
            'background-color': '#244a85',
            'border-color': '#244a85',
            color: '#ffffff',
          },
        },
        { selector: 'node.focused', style: { 'border-width': 3, 'border-color': '#4b82d4' } },
        {
          selector: 'edge',
          style: { width: 2, 'line-color': '#76a7a2', 'curve-style': 'straight' },
        },
      ],
    })
    graph.value = view
    zoomPercent.value = Math.round(view.zoom() * 100)
    view.on('zoom', () => {
      zoomPercent.value = Math.round(view.zoom() * 100)
    })
    view.on('tap', 'node', (event) => {
      selectedNode.value = event.target.id()
    })
    const resize = new ResizeObserver(() => view.resize())
    resize.observe(element)
    onCleanup(() => {
      resize.disconnect()
      view.destroy()
      graph.value = undefined
    })
  },
  { flush: 'post' },
)
watch([graph, selectedNode], ([view, id]) => {
  if (!view) return
  view.batch(() => {
    view.nodes('.focused').removeClass('focused')
    view.getElementById(id).addClass('focused')
  })
})

watch(
  [() => props.product.binding.id, reload],
  async (_, __, onCleanup) => {
    let current = true
    onCleanup(() => {
      current = false
    })
    pending.value = true
    error.value = ''
    product.value = props.product
    bindings.value = []
    selectedNode.value = productNodeId
    try {
      const { storeId, productId } = props.product.binding
      const service = props.client()
      const page = await service.query({ type: 'products', page: { storeId, productId, limit: 1 } })
      if (!current) return
      const card = page.items[0]
      if (!card) throw Error('商品已移除，请刷新商品列表')
      const detail = await service.query({ type: 'detail', canonicalId: card.canonical.id })
      if (!current) return
      if (!detail.bindings.some((binding) => binding.id === card.binding.id && binding.active))
        throw Error('商品关联已变化，请重新加载')
      product.value = card
      bindings.value = detail.bindings
      storeSnapshot.value = props.stores.map(({ id, storeName }) => ({ id, storeName }))
    } catch (cause) {
      if (current) error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
      if (current) pending.value = false
    }
  },
  { immediate: true },
)
</script>

<template>
  <div v-if="pending" class="graphState" role="status">正在读取关联店铺…</div>
  <div v-else-if="error" class="graphState" role="alert">
    {{ error }} <button type="button" @click="reload++">重新加载</button>
  </div>
  <section v-else class="productGraph" aria-label="商品关联图谱">
    <div class="canvas">
      <div ref="container" class="graphViewport" aria-hidden="true" />
      <div class="viewportTools" aria-label="图谱缩放">
        <button type="button" aria-label="放大" @click="zoomBy(1.25)">＋</button>
        <button type="button" aria-label="缩小" @click="zoomBy(0.8)">−</button>
        <span class="zoomPercent">{{ zoomPercent }}%</span>
        <button type="button" @click="graph?.fit(undefined, 36)">适应画布</button>
      </div>
    </div>
    <aside class="graphDetails" aria-label="关联详情">
      <p v-if="sourceName" class="sourceStore">
        {{ sourceName }} · {{ product.binding.productId }}
      </p>
      <h3>{{ title }}</h3>
      <h4>已关联店铺（{{ shops.length }}）</h4>
      <p v-if="!shops.length" class="sourceStore">这件商品还没有关联其他店铺。</p>
      <template v-else>
        <div class="shopChoices">
          <button type="button" :aria-pressed="!selectedShop" @click="selectedNode = productNodeId">
            全部
          </button>
          <button
            v-for="shop in shops"
            :key="shop.id"
            type="button"
            :aria-pressed="selectedNode === shop.nodeId"
            @click="selectedNode = shop.nodeId"
          >
            {{ shop.storeName }}
          </button>
        </div>
        <section
          v-for="shop in selectedShop ? [selectedShop] : shops"
          :key="shop.id"
          class="shopDetails"
        >
          <h5>{{ shop.storeName }}</h5>
          <ul>
            <li v-for="item in shop.products" :key="item.id">
              <strong>{{ item.title || item.id }}</strong>
              <small>商品 {{ item.id }}</small>
              <small v-if="item.skus.length">SKU {{ item.skus.join('、') }}</small>
            </li>
          </ul>
        </section>
      </template>
    </aside>
  </section>
</template>

<style scoped>
.productGraph {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(225px, 30%);
  flex: 1;
  min-height: 0;
  border: 1px solid #d8e2ef;
  border-radius: 12px;
  overflow: hidden;
}
.canvas {
  position: relative;
  min-height: 0;
  background: radial-gradient(circle, #d0dcea 1px, #f5f8fc 1px) 0 0 / 16px 16px;
}
.graphViewport {
  position: absolute;
  inset: 0;
}
.viewportTools {
  position: absolute;
  left: 12px;
  bottom: 12px;
  display: flex;
  align-items: center;
  gap: 4px;
}
.zoomPercent {
  min-width: 44px;
  text-align: center;
  font-size: 12px;
  color: #34445a;
}
.graphDetails {
  overflow: auto;
  border-left: 1px solid #e1e8f1;
  padding: 14px;
  overflow-wrap: anywhere;
}
.graphDetails h3,
.graphDetails h4,
.graphDetails h5 {
  margin: 5px 0 9px;
}
.graphDetails h3 {
  font-size: 16px;
}
.graphDetails h4,
.graphDetails h5 {
  font-size: 13px;
}
.sourceStore,
.graphDetails small {
  color: #516176;
  font-size: 12px;
}
.sourceStore {
  margin: 0 0 6px;
}
.shopChoices {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
button {
  min-height: 32px;
  padding: 4px 9px;
  border: 1px solid #d8e1ed;
  border-radius: 7px;
  background: #fff;
  color: #34445a;
  cursor: pointer;
}
button:hover,
button[aria-pressed='true'] {
  background: #eaf2ff;
  border-color: #97b7ed;
}
.shopDetails {
  border-top: 1px solid #e1e8f1;
  margin-top: 10px;
  padding-top: 6px;
}
.shopDetails ul {
  padding: 0;
  margin: 0;
  list-style: none;
}
.shopDetails li {
  display: grid;
  gap: 2px;
  padding: 3px 0 8px;
  font-size: 13px;
}
.graphState {
  min-height: 120px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}
@media (max-width: 650px) {
  .productGraph {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: 2fr minmax(90px, 1fr);
  }
  .graphDetails {
    border-left: 0;
    border-top: 1px solid #e1e8f1;
  }
}
</style>
