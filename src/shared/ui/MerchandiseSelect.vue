<script setup lang="ts" generic="T extends string | string[]">
import { computed } from 'vue'
import { ElOption, ElSelect } from 'element-plus'
import ProductChoice from './MerchandiseChoice.vue'
import type { MerchandiseChoice } from './merchandiseChoice'

const model = defineModel<T>({ required: true })
const props = defineProps<{
  options: MerchandiseChoice[]
  label: string
  emptyLabel?: string
  loadAsset?: (id: string) => Promise<string>
  multiple?: boolean
  disabled?: boolean
}>()
const byValue = computed(() => new Map(props.options.map((option) => [option.value, option])))
</script>

<template>
  <ElSelect
    v-model="model"
    :aria-label="label"
    :placeholder="label"
    :multiple="multiple"
    :disabled="disabled"
    :empty-values="[null, undefined]"
    class="sharedProductSelect"
    :class="{ sharedProductSelectMultiple: multiple }"
    popper-class="sharedProductSelectPopper"
    filterable
  >
    <template #label="{ value, label: selectedLabel }">
      <ProductChoice
        v-if="byValue.has(value)"
        class="sharedProductSelectCurrent"
        v-bind="byValue.get(value)!"
        :load-asset="loadAsset"
      />
      <span v-else>{{ selectedLabel }}</span>
    </template>
    <ElOption v-if="emptyLabel" :label="emptyLabel" value="" />
    <ElOption
      v-for="item in options"
      :key="item.value"
      :label="[item.title, item.subtitle].filter(Boolean).join(' · ')"
      :value="item.value"
    >
      <ProductChoice v-bind="item" :load-asset="loadAsset" />
    </ElOption>
  </ElSelect>
</template>

<style>
.sharedProductSelect {
  width: 100%;
}
.sharedProductSelect .el-select__wrapper {
  min-height: 42px;
}
.sharedProductSelectCurrent {
  --productChoiceSize: 28px;
}
.sharedProductSelectMultiple .sharedProductSelectCurrent {
  --productChoiceSize: 19px;
}
.sharedProductSelectMultiple .sharedProductSelectCurrent small {
  display: none;
}
.sharedProductSelectPopper .el-select-dropdown__item:has(.productChoice) {
  height: auto;
  min-height: 52px;
  padding-block: 6px;
}
</style>
