<script setup lang="ts">
import { ref, onMounted, computed, nextTick, watch } from 'vue'
import { useEngineShop } from '../../../shared/state/engine'
import type { DialogNoticeBirthplace, QualityMemo } from '@/shared/contracts/backend'
import {
  conversationOriginLabel,
  conversationSide,
  isPlatformConversationMessage,
  blendDialogNotice,
  withDialogBirthplace,
} from '../../../shared/contracts/dialogNotice'
import ConversationOriginSelect from '../../../shared/ui/DialogBirthplaceSelect.vue'
import { useDialogNotice } from '../../../shared/ui/useDialogNotice'
import {
  editableTurn,
  turnKey,
  turnQuestion,
  type TurnScreen,
  type TurnNotice,
  type turnChangeSchema,
} from '@/shared/contracts/qcTurns'
import type { z } from 'zod'
import IconEditPen from '../../../UI/icons/GlyphEditPen.vue'
import IconDocument from '../../../UI/icons/GlyphDocument.vue'
import MessageLinkCard from '../../../shared/ui/NoticeLinkCard.vue'
import {
  describeNoticeLink,
  describeNoticeLinkCard,
  describePddCustomerPicture,
  catalogIndexNoticeLinkMerchandise,
  messageLinkPreview,
} from '../../../shared/ui/noticeLink'
import { indexQcMessageJumps } from '../qcMessageJump'
import QcReplyEvidence from './QcAnswerProof.vue'
import QcSaveAnswerDialog from './QcPersistAnswerPopup.vue'
const props = defineProps<{
  record: QualityMemo
  messages: TurnNotice[]
  targetTurn?: string
  catalog?: { productId?: string; title?: string; imageUrl?: string }[]
}>()
const emit = defineEmits<{ editing: [active: boolean]; 'open-product': [id: string] }>()
const runtime = useEngineShop(),
  view = ref<TurnScreen>({ turns: {}, products: [] })
const options = computed(() => {
  const catalog = props.catalog ?? []
  const bound = new Set(view.value.products.map((item) => item.productId))
  const images = new Map(catalog.map((item) => [item.productId, item.imageUrl]))
  return [
    ...view.value.products.map((item) => ({
      value: 'binding:' + item.id,
      title: item.title,
      subtitle: item.productId,
      imageUrl: images.get(item.productId),
    })),
    ...catalog
      .filter((item) => item.productId && !bound.has(item.productId))
      .map((item) => ({
        value: 'catalog:' + item.productId,
        title: item.title || item.productId!,
        subtitle: item.productId,
        imageUrl: item.imageUrl,
      })),
  ]
})
const active = ref(''),
  answer = ref(''),
  rewriteInput = ref<HTMLTextAreaElement[]>([]),
  saveTarget = ref<{ message: TurnNotice; question: string; answer: string }>()
const busy = ref(false),
  error = ref(''),
  notice = ref('')
const revision = ref(0)
watch([active, saveTarget], () => emit('editing', Boolean(active.value || saveTarget.value)), {
  flush: 'sync',
})
const entry = (m: TurnNotice) => view.value.turns[turnKey(m)]
const effective = (m: TurnNotice) => entry(m)?.edit || m.content
const originFilter = ref<DialogNoticeBirthplace | ''>('')
const { remote: offsite } = useDialogNotice(
  () => ({
    workspaceId: runtime.snapshot.workspaceId,
    storeId: props.record.storeId,
    conversationId: props.record.uid,
  }),
  () => props.messages,
)
const reachedNotice = computed(() => {
  const archive = props.messages.map(withDialogBirthplace)
  const exactIds = new Set(archive.map((message) => message.msgId).filter(Boolean))
  const times = archive.map((message) => message.ts)
  const start = Math.min(...times),
    end = Math.max(...times)
  return blendDialogNotice(
    archive,
    offsite.value.filter(
      (message) =>
        (!!message.msgId && exactIds.has(message.msgId)) ||
        (isPlatformConversationMessage(message) && message.ts >= start && message.ts <= end),
    ),
  )
})
const turnNotice = computed(() =>
  reachedNotice.value.filter((message) => !isPlatformConversationMessage(message)),
)
const questionFor = (m: TurnNotice) => turnQuestion(turnNotice.value, m)
const transcript = computed(() => {
  const catalog = catalogIndexNoticeLinkMerchandise(props.catalog)
  const evidence = catalogIndexNoticeLinkMerchandise(
    props.messages.map((message) => message.qcEvidence?.product),
  )
  return indexQcMessageJumps(reachedNotice.value)
    .filter(({ message }) => !originFilter.value || message.origin === originFilter.value)
    .map(({ message, jumpKey }) => {
      const text = isPlatformConversationMessage(message) ? message.content : effective(message)
      const link = describeNoticeLink(text)
      const card =
        describePddCustomerPicture(text, props.record.platform, message.from, message.type) ||
        (link && describeNoticeLinkCard(link, props.record.platform, catalog, evidence))
      const productId = link?.platform === props.record.platform ? link?.productId : undefined
      return { message, text, card, productId, jumpKey }
    })
})
function begin(m: TurnNotice) {
  revision.value = entry(m)?.revision || 0
  error.value = ''
  notice.value = ''
}
async function openRewrite(m: TurnNotice) {
  begin(m)
  active.value = turnKey(m)
  answer.value = effective(m)
  await nextTick()
  rewriteInput.value[0]?.focus()
}
function openSave(m: TurnNotice) {
  begin(m)
  saveTarget.value = { message: m, question: questionFor(m), answer: effective(m) }
}
function cancelEdit() {
  if (busy.value) return
  active.value = ''
  saveTarget.value = undefined
  error.value = ''
}
const canRewrite = (m: TurnNotice) =>
  !busy.value && Boolean(answer.value.trim()) && answer.value.trim() !== effective(m).trim()
async function request(m?: TurnNotice, operation?: z.infer<typeof turnChangeSchema>['operation']) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    const result = await runtime.run({
      action: m ? 'qc-change-turn' : 'qc-turn-details',
      storeId: props.record.storeId,
      conversationId: props.record.uid,
      values: {
        id: props.record.id,
        version: props.record.version,
        ...(m
          ? {
              change: {
                key: turnKey(m),
                original: m.content,
                revision:
                  active.value === turnKey(m) || operation?.kind === 'save'
                    ? revision.value
                    : entry(m)?.revision || 0,
                operation,
              },
            }
          : {}),
      },
    })
    if (result.status !== 'ok') throw Error(result.message)
    view.value = result.data as unknown as TurnScreen
    if (m) {
      active.value = ''
      saveTarget.value = undefined
      notice.value =
        operation?.kind === 'save'
          ? '补充答案已保存，可在记录中查看审核状态'
          : operation?.kind === 'restore'
            ? '已恢复原回复'
            : '改写已保存'
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}
onMounted(() => request())
</script>
<template>
  <section class="qcTurns" aria-label="对话内容" :aria-busy="busy">
    <ConversationOriginSelect v-model="originFilter" />
    <p v-if="originFilter && !transcript.length">暂无这类消息</p>
    <article
      v-for="{ message: m, text, card, productId, jumpKey } in transcript"
      :key="jumpKey"
      :class="'turn-' + conversationSide(m)"
      :data-origin="m.origin || undefined"
      :data-jump-target="targetTurn === jumpKey || undefined"
      :tabindex="targetTurn === jumpKey ? -1 : undefined"
    >
      <header>
        <b>{{ conversationOriginLabel(m) }}</b>
        <time>{{ new Date(m.ts).toLocaleString() }}</time>
      </header>
      <form
        v-if="active === turnKey(m)"
        class="turnRewrite"
        @submit.prevent="canRewrite(m) && request(m, { kind: 'edit', answer })"
      >
        <textarea
          ref="rewriteInput"
          v-model="answer"
          aria-label="改写回复"
          rows="3"
          maxlength="8000"
          :disabled="busy"
        />
        <div class="turnRewriteActions">
          <el-button text :disabled="busy" @click="cancelEdit">取消</el-button>
          <el-button type="primary" native-type="submit" :disabled="!canRewrite(m)" :loading="busy">
            保存改写
          </el-button>
        </div>
      </form>
      <button
        v-else-if="card && productId"
        class="qcProductCardLink"
        type="button"
        title="打开商品知识库"
        :disabled="Boolean(active || saveTarget)"
        @click="emit('open-product', productId)"
      >
        <MessageLinkCard class="qcMessageLink" :card="card" />
      </button>
      <MessageLinkCard v-else-if="card" class="qcMessageLink" :card="card" />
      <p v-else class="turnBubble">{{ text }}</p>
      <details v-if="!isPlatformConversationMessage(m) && entry(m)?.edit">
        <summary>查看原回复</summary>
        <p>{{ messageLinkPreview(m.content) }}</p>
      </details>
      <QcReplyEvidence
        v-if="m.from === 'seller' && !isPlatformConversationMessage(m)"
        :evidence="m.qcEvidence"
      />
      <template v-if="!isPlatformConversationMessage(m) && editableTurn(m)">
        <div v-if="active !== turnKey(m)" class="actions">
          <el-button link :icon="IconEditPen" :disabled="busy || !!active" @click="openRewrite(m)">
            改写
          </el-button>
          <el-button
            v-if="entry(m)?.edit"
            text
            :disabled="busy || !!active"
            @click="request(m, { kind: 'restore' })"
            >恢复原回复</el-button
          >
          <el-button
            v-if="questionFor(m)"
            link
            type="primary"
            :icon="IconDocument"
            :disabled="busy || !!active"
            @click="openSave(m)"
            >存进知识库</el-button
          >
        </div>
        <details v-if="entry(m)?.saves.length">
          <summary>存入记录（{{ entry(m).saves.length }}）</summary>
          <section v-for="(saved, i) in entry(m).saves" :key="i">
            <b
              >{{ saved.label }} · {{ saved.outcome
              }}{{
                saved.removed
                  ? ' · 已移除'
                  : saved.reviewStatus === 'pending'
                    ? ' · 待审核'
                    : saved.reviewStatus === 'published'
                      ? ' · 已发布'
                      : ' · 已被更新版本替代'
              }}</b
            >
            <time>{{ new Date(saved.at).toLocaleString() }}</time>
            <p>{{ saved.question }}</p>
            <p>{{ saved.answer }}</p>
          </section>
          <el-button text :disabled="busy" @click="request()">刷新记录</el-button>
        </details>
      </template>
    </article>
    <div v-if="error && !saveTarget" role="alert">
      {{ error }} <el-button text @click="request()">刷新</el-button>
    </div>
    <div v-if="notice" role="status">{{ notice }}</div>
    <QcSaveAnswerDialog
      v-if="saveTarget"
      :workspace-id="runtime.snapshot.workspaceId"
      :question="saveTarget.question"
      :answer="saveTarget.answer"
      :options="options"
      :saving="busy"
      :error="error"
      @close="cancelEdit"
      @save="(operation) => saveTarget && request(saveTarget.message, operation)"
    />
  </section>
</template>
<style scoped>
.qcTurns article[data-jump-target='true'] {
  outline: 2px solid #8bb4ed;
  outline-offset: 3px;
  border-radius: 8px;
}
.qcProductCardLink {
  max-width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  text-align: start;
  cursor: pointer;
}
.qcProductCardLink:hover:not(:disabled) :deep(.messageLinkCard) {
  background: #f0f5ff;
}
.qcTurns {
  display: flex;
  flex-direction: column;
  gap: clamp(14px, 2.6dvh, 24px);
}
.qcTurns article {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}
.qcTurns .turn-seller {
  align-items: flex-end;
}
.qcTurns .turn-system {
  align-items: center;
}
.qcTurns .turnBubble,
.qcTurns .qcMessageLink {
  max-width: min(82%, 600px);
}
.qcTurns .turnBubble {
  margin: 0;
  padding: 12px 16px;
  border: 1px solid #dfe4ed;
  border-radius: 5px 14px 14px;
  box-shadow: 0 2px 5px #202c380a;
  background: white;
  color: #202c38;
  font-size: 15px;
  line-height: 1.55;
}
.qcTurns .turn-seller :is(.turnBubble, .qcMessageLink) {
  border-color: #cbdcff;
  border-radius: 14px 5px 14px 14px;
  background: #edf3ff;
}
.qcTurns .turn-system :is(.turnBubble, .qcMessageLink) {
  border: 0;
  border-radius: 8px;
  background: #f4f6f9;
  color: #59697a;
}
.actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 12px;
  padding-inline: 4px;
}
.actions .el-button {
  min-height: 22px;
  height: auto;
  padding: 2px 0;
  font-size: 13px;
  font-weight: 500;
  margin: 0;
}
.actions .el-button :deep(.el-icon + span) {
  margin-left: 5px;
}
.qcTurns header b {
  overflow-wrap: anywhere;
}
.qcTurns header time {
  flex-shrink: 0;
}
.qcTurns header {
  display: flex;
  align-items: center;
  gap: 10px;
}
.qcTurns time {
  color: #697887;
  font-size: 12px;
}
.qcTurns p {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  margin: 6px 0;
}
.qcTurns summary {
  cursor: pointer;
  color: #385d82;
}
.turnRewrite {
  display: grid;
  gap: 8px;
  width: min(84%, 560px);
  min-width: 0;
}
.turnRewrite textarea {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  min-height: 90px;
  padding: 11px 13px;
  border: 1px solid #9bb0de;
  border-radius: 11px 4px 11px 11px;
  background: #fff;
  color: #202c38;
  font: inherit;
  line-height: 1.55;
  resize: vertical;
}
.turnRewrite textarea:focus-visible {
  outline: 2px solid #4c72e3;
  outline-offset: 1px;
}
.turnRewriteActions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
}
.turnRewriteActions .el-button {
  margin: 0;
}
.qcTurns [role='alert'] {
  color: #aa2727;
}
.qcTurns [role='status'] {
  color: #16734e;
}
</style>
