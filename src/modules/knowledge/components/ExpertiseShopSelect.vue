<script setup lang="ts">
import { computed } from 'vue'
import { ElOption, ElSelect } from 'element-plus'
import type { OnsiteShop } from '@/shared/contracts/backend'
import { platformBrand } from '../../../shared/ui/platformLabel'

const props = withDefaults(
  defineProps<{ stores: OnsiteShop[]; value: string; disabled?: boolean }>(),
  { disabled: false },
)
const emit = defineEmits<{ change: [storeId: string] }>()
const current = computed(() => props.stores.find((shop) => shop.id === props.value))
const currentBrand = computed(() =>
  current.value ? platformBrand(current.value.platform) : undefined,
)
const name = (shop: OnsiteShop) => shop.storeName || shop.id
const optionLabel = (shop: OnsiteShop) => `${name(shop)} / ${platformBrand(shop.platform).label}`
const currentLabel = computed(() => (current.value ? optionLabel(current.value) : ''))
function select(next: unknown) {
  if (typeof next === 'string' && next && next !== props.value) emit('change', next)
}
</script>
<template>
  <label class="knowledge-store-picker" :title="currentLabel || undefined">
    <span class="knowledgeStorePickerLabel">当前店铺</span>
    <ElSelect
      class="knowledgeStoreSelect"
      data-testid="knowledge-store"
      :data-store-id="value"
      popper-class="knowledgeStorePopper"
      :model-value="value"
      :disabled="disabled || !stores.length"
      placeholder="请先添加店铺"
      aria-label="当前店铺"
      @update:model-value="select"
    >
      <template #prefix>
        <img v-if="currentBrand?.icon" class="knowledgeStoreIcon" :src="currentBrand.icon" alt="" />
      </template>
      <ElOption v-for="shop in stores" :key="shop.id" :value="shop.id" :label="optionLabel(shop)">
        <span class="knowledgeStoreOption" :data-store-id="shop.id">
          <img
            v-if="platformBrand(shop.platform).icon"
            class="knowledgeStoreIcon"
            :src="platformBrand(shop.platform).icon"
            alt=""
          />
          <span class="knowledgeStoreOptionName">{{ name(shop) }}</span>
          <span class="knowledgeStoreOptionPlatform"
            >/ {{ platformBrand(shop.platform).label }}</span
          >
        </span>
      </ElOption>
    </ElSelect>
  </label>
</template>
