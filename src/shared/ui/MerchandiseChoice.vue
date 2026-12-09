<script setup lang="ts">
import ProductImage from './MerchandisePicture.vue'

defineProps<{
  title: string
  subtitle?: string
  assetId?: string
  imageUrl?: string
  loadAsset?: (id: string) => Promise<string>
  textOnly?: boolean
  imageOnly?: boolean
}>()
</script>

<template>
  <span class="productChoice">
    <ProductImage
      v-if="!textOnly"
      class="productChoiceImage"
      defer
      :asset-id="assetId"
      :src="imageUrl"
      :load-asset="loadAsset"
      :alt="imageOnly ? title : ''"
    />
    <span v-if="!imageOnly" class="productChoiceText">
      <strong :title="title">{{ title }}</strong>
      <small v-if="subtitle">{{ subtitle }}</small>
    </span>
    <slot />
  </span>
</template>

<style scoped>
.productChoice {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  text-align: left;
  line-height: 1.4;
}
.productChoice .productChoiceImage {
  width: var(--productChoiceSize, 40px);
  height: var(--productChoiceSize, 40px);
  flex: none;
  box-sizing: border-box;
  border: 1px solid var(--kmBorder, #dce2eb);
  border-radius: 7px;
}
.productChoiceText {
  display: grid;
  gap: 2px;
  min-width: 0;
  flex: 1;
}
.productChoiceText strong,
.productChoiceText small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.productChoiceText strong {
  font-size: 13px;
  font-weight: 600;
}
.productChoiceText small {
  color: var(--kmMuted, #606a7c);
  font-size: 11px;
}
.productChoiceImage :deep(.knowledgeProductImageState) {
  padding: 2px;
  font-size: 9px;
}
</style>
