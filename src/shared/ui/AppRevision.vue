<script setup lang="ts">
import { getDesktop } from '../platform/desktop'
import { appRevisionTag } from './appRevisionTag'

const label = appRevisionTag(
  __APP_VERSION__,
  getDesktop().isPackaged === true,
  import.meta.env.VITE_TEST_BUILD === '1',
)
</script>

<template>
  <span class="appVersion" :title="label" aria-label="软件版本">{{ label }}</span>
</template>

<style scoped>
.appVersion {
  display: block;
  flex: 0 0 auto;
  box-sizing: border-box;
  padding: 8px 12px;
  color: #64748b;
  font-size: 12px;
  line-height: 18px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
  user-select: text;
}
</style>
