<script setup lang="ts">
import type { ExpertiseRecord } from '../../../shared/contracts/expertise'
import KnowledgeProductImage from '../../../shared/ui/MerchandisePicture.vue'
defineProps<{
  products?: ExpertiseRecord['reviewProducts']
  load: (id: string) => Promise<string>
}>()
</script>
<template>
  <div v-for="product in products" :key="product.id" class="reviewProduct">
    <KnowledgeProductImage
      class="thumb"
      :asset-id="product.thumbnailAssetId"
      :load-asset="load"
      :alt="product.title"
    />
    <div>
      对应商品：<strong>{{ product.title || '未命名商品' }}</strong
      ><small
        >商品 ID {{ product.productId
        }}<span v-if="product.skuId"> · SKU {{ product.skuId }}</span></small
      >
    </div>
  </div>
</template>
<style scoped>
.reviewProduct {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 0 8px;
  overflow-wrap: anywhere;
}
.reviewProduct .thumb {
  width: 48px;
  height: 48px;
  flex: none;
  border-radius: 6px;
}
small {
  display: block;
  color: #667085;
}
</style>
