<script setup lang="ts">
import { scopeLabel, fieldLabel } from '../keeperLabels'
import type { ExpertiseRecord } from '../../../shared/contracts/expertise'
defineProps<{
  entries: ExpertiseRecord[]
  affected: string[]
  excluded: string[]
  pending: boolean
}>()
const emit = defineEmits<{
  exclude: [entryId: string, excluded: boolean]
  confirm: []
  close: []
}>()
</script>
<template>
  <div class="knowledgeModalBackdrop">
    <section class="knowledgeModal" role="dialog" aria-modal="true" aria-label="审核发布">
      <h2>审核发布 {{ entries.length }} 条</h2>
      <p>
        受影响店铺：{{
          affected.join('、') || '尚未绑定店铺'
        }}。请逐条核对；取消勾选即排除本次发布。
      </p>
      <label v-for="entry in entries" :key="entry.id" class="knowledgeReviewRow"
        ><input
          type="checkbox"
          :checked="!excluded.includes(entry.id)"
          @change="emit('exclude', entry.id, !($event.target as HTMLInputElement).checked)"
        />
        <div>
          <b>{{ entry.draft.question }}</b>
          <p>{{ entry.draft.answer }}</p>
          <div v-if="entry.draft.keywords.length" class="knowledge-review-variants">
            <span>相似问法（{{ entry.draft.keywords.length }}）</span>
            <ul>
              <li v-for="(keyword, index) in entry.draft.keywords" :key="index">{{ keyword }}</li>
            </ul>
          </div>
          <small
            >{{ scopeLabel(entry.draft.scope.kind) }} · {{ fieldLabel(entry.draft.field) }} · 来源
            {{ JSON.stringify(entry.draft.sourceRefs) }} ·
            {{
              entry.draft.expiresAt
                ? new Date(entry.draft.expiresAt).toLocaleString() + '到期'
                : '无动态有效期'
            }}</small
          >
        </div></label
      >
      <footer>
        <button @click="emit('close')">继续编辑</button
        ><button class="primary" :disabled="pending" @click="emit('confirm')">
          明确审核并发布所选条目
        </button>
      </footer>
    </section>
  </div>
</template>
