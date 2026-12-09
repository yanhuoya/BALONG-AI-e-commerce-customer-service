<script setup lang="ts">
import { computed } from 'vue'
import type { ExpertiseListingSheet } from '../../../shared/contracts/expertiseAssembly'
import ProductChoice from '../../../shared/ui/MerchandiseChoice.vue'
const props = defineProps<{
  catalog: ExpertiseListingSheet
  all?: boolean
  viewOnly?: boolean
  busy: boolean
  loadThumbnail?: (productId: string) => Promise<string>
}>()
const selected = defineModel<string[]>('selected', { required: true })
const pageIds = computed(() => props.catalog.items.map(({ productId }) => productId))
const pageSelected = computed(() => pageIds.value.filter((id) => selected.value.includes(id)))
const allOnPage = computed(
  () => pageIds.value.length > 0 && pageSelected.value.length === pageIds.value.length,
)
function selectPage(event: Event) {
  if ((event.target as HTMLInputElement).checked)
    selected.value = [...new Set([...selected.value, ...pageIds.value])]
  else selected.value = selected.value.filter((id) => !pageIds.value.includes(id))
}
</script>
<template>
  <div class="knowledgeCatalogTableScroll">
    <table class="knowledgeCatalogTable">
      <thead>
        <tr>
          <th v-if="!viewOnly" class="catalogSelect">
            <input
              type="checkbox"
              aria-label="选择本页商品"
              :checked="all || allOnPage"
              :indeterminate="!all && !allOnPage && pageSelected.length > 0"
              :disabled="busy || all || !pageIds.length"
              @change="selectPage"
            />
          </th>
          <th>商品图片</th>
          <th>商品名称</th>
          <th>商品 ID</th>
          <th>商品编码</th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="item in catalog.items"
          :key="catalog.scopeToken + ':' + item.productId"
          :class="{ selected: !viewOnly && (all || selected.includes(item.productId)) }"
        >
          <td v-if="!viewOnly">
            <input
              v-if="all"
              type="checkbox"
              :aria-label="'选择商品 ' + item.title"
              checked
              disabled
            />
            <input
              v-else
              type="checkbox"
              :aria-label="'选择商品 ' + item.title"
              :value="item.productId"
              v-model="selected"
              :disabled="busy || all"
            />
          </td>
          <td>
            <ProductChoice
              image-only
              :title="item.title"
              :asset-id="item.hasThumbnail ? item.productId : undefined"
              :load-asset="loadThumbnail"
            />
          </td>
          <td class="catalogProductTitle">
            {{ item.title }}
            <span v-if="item.imported" class="catalogImported">已入库</span>
          </td>
          <td class="catalogProductId">{{ item.productId }}</td>
          <td class="catalogProductCode">
            {{ item.merchantCode === undefined ? '未读取' : item.merchantCode || '暂无编码' }}
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
<style scoped>
.catalogImported {
  color: #37604a;
  font-size: 12px;
  margin-inline-start: 6px;
  white-space: nowrap;
}
.knowledgeCatalogTableScroll {
  overflow: auto;
  max-height: min(56vh, 560px);
  border: 1px solid var(--kmBorder);
  border-radius: 8px;
  margin: 16px 0;
}
.knowledgeCatalogTable {
  width: 100%;
  border-collapse: collapse;
  text-align: left;
}
.knowledgeCatalogTable th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: #f5f8ff;
  color: #64748b;
  font-weight: 500;
  white-space: nowrap;
}
.knowledgeCatalogTable th,
.knowledgeCatalogTable td {
  padding: 12px;
  border-bottom: 1px solid var(--kmBorder);
  vertical-align: middle;
}
.knowledgeCatalogTable tr:last-child td {
  border-bottom: 0;
}
.knowledgeCatalogTable td {
  padding: 10px 12px;
}
.knowledgeCatalogTable .selected td {
  background: #f0f5ff;
}
.catalogSelect {
  width: 48px;
}
.catalogProductTitle {
  min-width: 180px;
  overflow-wrap: anywhere;
  line-height: 1.6;
}
.catalogProductId,
.catalogProductCode {
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
  min-width: 120px;
}
</style>
