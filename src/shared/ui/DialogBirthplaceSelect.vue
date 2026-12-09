<script setup lang="ts">
import { conversationMessageOrigins, type DialogNoticeBirthplace } from '../contracts/backend'
import { conversationOriginLabels } from '../contracts/dialogNotice'

const value = defineModel<DialogNoticeBirthplace | ''>({ default: '' })
</script>

<template>
  <select v-model="value" class="conversationOriginSelect" aria-label="消息来源">
    <option value="">全部消息</option>
    <option v-for="origin in conversationMessageOrigins" :key="origin" :value="origin">
      {{ conversationOriginLabels[origin] }}
    </option>
  </select>
</template>

<style scoped>
.conversationOriginSelect {
  max-width: 100%;
  padding: 4px 7px;
  border: 1px solid var(--el-border-color, #dcdfe6);
  border-radius: 5px;
  background: var(--el-bg-color, #fff);
  color: inherit;
}
</style>
