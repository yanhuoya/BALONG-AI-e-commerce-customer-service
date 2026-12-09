<script setup lang="ts">
defineProps<{
  label: string
  completed?: number
  total?: number
}>()
</script>

<template>
  <div class="estimateProgress">
    <span role="status">{{ label }}</span>
    <progress :value="completed" :max="total ?? 1" :aria-label="label" />
  </div>
</template>

<style scoped>
.estimateProgress {
  display: grid;
  gap: 6px;
}
.estimateProgress progress {
  width: 100%;
  height: 8px;
  accent-color: var(--kmAccent, #2456d8);
}
</style>
