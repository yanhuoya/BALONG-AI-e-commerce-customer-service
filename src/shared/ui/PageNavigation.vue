<script setup lang="ts">
defineProps<{ page: number; pages: number }>()
const emit = defineEmits<{ 'update:page': [page: number] }>()
</script>

<template>
  <nav class="pageNavigation" aria-label="分页">
    <div v-if="$slots.summary" class="pageSummary"><slot name="summary" /></div>
    <div class="pagerActions">
      <button type="button" :disabled="page <= 1" @click="emit('update:page', page - 1)">
        上一页
      </button>
      <span aria-live="polite">{{ page }} / {{ pages }}</span>
      <button type="button" :disabled="page >= pages" @click="emit('update:page', page + 1)">
        下一页
      </button>
      <slot name="actions" />
    </div>
  </nav>
</template>

<style scoped>
.pageNavigation {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 4px 12px;
  flex: none;
  padding: var(--page-navigation-padding, 4px 0);
  color: var(--desktopMuted, #687381);
  font-size: var(--configCaption, 13px);
}
.pageSummary,
.pagerActions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 8px;
}
.pagerActions span {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.pageNavigation .pagerActions button,
.pagerActions :slotted(button) {
  min-height: 32px;
  height: 32px;
  padding: 0 10px;
  font: inherit;
  white-space: nowrap;
  border: 1px solid var(--desktopLine, #dcdfe6);
  border-radius: 999px;
  background: var(--colorSurface, #fff);
  color: var(--desktopText, #606266);
  cursor: pointer;
  transition:
    background-color 150ms,
    border-color 150ms,
    color 150ms;
}
.pageNavigation .pagerActions button:hover:enabled,
.pagerActions :slotted(button:hover:enabled) {
  color: var(--desktopAccent, #3366ff);
  border-color: #b3d8ff;
  background: #ecf5ff;
}
.pageNavigation .pagerActions button:disabled {
  opacity: 0.45;
  cursor: default;
}
</style>
