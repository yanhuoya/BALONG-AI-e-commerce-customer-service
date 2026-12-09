<script setup lang="ts">
import type { QcProof } from '../../../shared/contracts/qcProof'
defineProps<{ evidence?: QcProof }>()
</script>
<template>
  <details v-if="evidence?.citations.length" class="qcEvidence">
    <summary>本轮检索到的问答（{{ evidence.citations.length }}）</summary>
    <dl v-for="item in evidence.citations" :key="item.entryId">
      <dt>{{ item.question }}</dt>
      <dd>{{ item.answer }}</dd>
    </dl>
  </details>
</template>
<style scoped>
.qcEvidence {
  margin-block: 8px;
}
summary {
  cursor: pointer;
}
dt {
  font-weight: 600;
}
dd {
  margin: 4px 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
