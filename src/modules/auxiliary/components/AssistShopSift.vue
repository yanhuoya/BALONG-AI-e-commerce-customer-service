<script setup lang="ts">
import { computed } from 'vue'
import { ElOption, ElSelect } from 'element-plus'
import IconShop from '../../../UI/icons/GlyphOutlet.vue'
import type { OnsiteShop } from '@/shared/contracts/backend'
import { platformBrand } from '../../../shared/ui/platformLabel'

const props = defineProps<{ stores: OnsiteShop[]; disabled?: boolean }>()
const storeId = defineModel<string>({ required: true })
const selected = computed(() => props.stores.find((shop) => shop.id === storeId.value))
const selectedIcon = computed(() => selected.value && platformBrand(selected.value.platform).icon)
</script>

<template>
  <ElSelect
    v-model="storeId"
    :disabled="disabled"
    :empty-values="[null, undefined]"
    size="small"
    class="assistShopFilter"
    popper-class="assist-shop-filter-menu"
    :fit-input-width="false"
    placement="bottom-end"
    aria-label="辅助中心店铺筛选"
    placeholder="全部店铺"
  >
    <template #prefix>
      <img v-if="selectedIcon" :src="selectedIcon" class="shopFilterIcon" alt="" />
      <IconShop v-else class="shopFilterIcon" />
    </template>
    <ElOption value="" label="全部店铺">
      <span class="shopFilterOption"><IconShop class="shopFilterIcon" />全部店铺</span>
    </ElOption>
    <ElOption
      v-for="shop in stores"
      :key="shop.id"
      :value="shop.id"
      :label="shop.storeName || '待识别店铺'"
    >
      <span class="shopFilterOption" :title="shop.storeName">
        <img
          v-if="platformBrand(shop.platform).icon"
          :src="platformBrand(shop.platform).icon"
          class="shopFilterIcon"
          :alt="platformBrand(shop.platform).label"
        />
        <IconShop v-else class="shopFilterIcon" />
        <span>{{ shop.storeName || '待识别店铺' }}</span>
      </span>
    </ElOption>
  </ElSelect>
</template>

<style scoped>
.assistShopFilter {
  width: 112px;
  min-width: 0;
}
.shopFilterIcon {
  height: 15px;
  width: 15px;
  flex: none;
  object-fit: contain;
  border-radius: 3px;
}
.shopFilterOption {
  display: flex;
  align-items: center;
  gap: 7px;
  max-width: 210px;
}
.shopFilterOption > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
