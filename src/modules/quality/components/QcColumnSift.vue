<script setup lang="ts">
import { ref, watch } from 'vue'
import { Filter } from '@element-plus/icons-vue'

const props = defineProps<{
  label: string
  active: boolean
  apply: () => string | void
}>()
const emit = defineEmits<{ open: [] }>()
const expanded = ref(false)
const error = ref('')

watch(expanded, (shown) => {
  if (!shown) return
  error.value = ''
  emit('open')
})

function submit() {
  error.value = props.apply() || ''
  if (!error.value) expanded.value = false
}
</script>

<template>
  <span class="qcColumnHeading">
    <slot name="label">{{ label }}</slot>
    <el-popover
      v-model:visible="expanded"
      trigger="click"
      role="dialog"
      placement="bottom-start"
      width="min(300px, calc(100vw - 32px))"
      :persistent="false"
    >
      <template #reference>
        <button
          type="button"
          class="qcColumnFilterButton"
          :class="{ active }"
          :aria-label="'筛选' + label + (active ? '（已筛选）' : '')"
          :title="'筛选' + label"
        >
          <Filter aria-hidden="true" />
        </button>
      </template>
      <form
        class="qcColumnFilterForm"
        :aria-label="'筛选' + label"
        @submit.prevent="submit"
        @keydown.esc.stop="expanded = false"
      >
        <slot />
        <p v-if="error" role="alert">{{ error }}</p>
        <el-button native-type="submit" type="primary">筛选</el-button>
      </form>
    </el-popover>
  </span>
</template>

<style scoped>
.qcColumnHeading {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}
.qcColumnFilterButton {
  display: inline-grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: #58667a;
  cursor: pointer;
}
.qcColumnFilterButton:hover,
.qcColumnFilterButton.active,
.qcColumnFilterButton[aria-expanded='true'] {
  background: #e6eeff;
  color: #2458bc;
}
.qcColumnFilterButton svg {
  width: 15px;
  height: 15px;
}
.qcColumnFilterForm {
  display: grid;
  gap: 10px;
}
.qcColumnFilterForm > .el-button {
  justify-self: end;
}
.qcColumnFilterForm > p {
  margin: 0;
  color: var(--el-color-danger);
}
</style>
