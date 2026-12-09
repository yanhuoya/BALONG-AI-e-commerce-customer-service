<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import AppActionButton from './AppActionButton.vue'
import { platformBrand } from './platformLabel'
import { useEngineShop } from '../state/engine'

const props = defineProps<{
  storeId: string
  jobId: string
  platform?: string
  disabled?: boolean
}>()
const runtime = useEngineShop()
const opening = ref(false)
const brand = computed(
  () =>
    platformBrand(
      props.platform ||
        runtime.snapshot.stores?.find((shop) => shop.id === props.storeId)?.platform ||
        '',
    ).label,
)

async function open() {
  if (opening.value || props.disabled) return
  opening.value = true
  try {
    const result = await runtime.run({
      action: 'open-store-verification',
      storeId: props.storeId,
      values: { jobId: props.jobId },
    })
    if (result.status !== 'ok') ElMessage.error(result.message)
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : String(cause))
  } finally {
    opening.value = false
  }
}
</script>

<template>
  <AppActionButton :loading="opening" :disabled="disabled" @click="open">
    打开{{ brand }}验证页
  </AppActionButton>
</template>
