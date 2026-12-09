<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useEngineShop } from '../../../shared/state/engine'
import { getDesktop } from '@/shared/platform/desktop'
import { useChore } from '../../../shared/ui/useChore'
import type { DialogNoticeBirthplace } from '@/shared/contracts/backend'
import ConversationOriginSelect from '../../../shared/ui/DialogBirthplaceSelect.vue'
import { useDialogNotice } from '../../../shared/ui/useDialogNotice'
import { useShopMerchandiseListing } from '@/modules/shops'
import MessageLinkCard from '../../../shared/ui/NoticeLinkCard.vue'
import {
  describeNoticeLinkCard,
  catalogIndexNoticeLinkMerchandise,
} from '../../../shared/ui/noticeLink'
import { selectAnswerWatch } from '../answerWatch'

const runtime = useEngineShop(),
  task = useChore(),
  desktop = getDesktop()
const bubbleZone = ref<HTMLElement>()
const selected = computed(() => selectAnswerWatch(runtime.snapshot))
const originFilter = ref<DialogNoticeBirthplace | ''>('')
const { messages } = useDialogNotice(
  () => ({
    workspaceId: runtime.snapshot.workspaceId,
    storeId: selected.value.conversation?.storeId,
    conversationId: selected.value.conversation?.uid,
  }),
  () => selected.value.conversation?.messages ?? [],
  4000,
)
const monitor = computed(() => selectAnswerWatch(runtime.snapshot, messages.value))
watch(
  () =>
    [
      runtime.snapshot.workspaceId,
      selected.value.conversation?.storeId,
      selected.value.conversation?.uid,
    ].join('/'),
  () => {
    originFilter.value = ''
  },
)
const linkedShopIdent = computed(() => {
  const { store, conversation, log, bubbles } = monitor.value
  if (store?.id !== (conversation?.storeId ?? log?.storeId)) return ''
  return store && bubbles.some(({ link }) => link?.productId && link.platform === store.platform)
    ? store.id
    : ''
})
const catalog = useShopMerchandiseListing(linkedShopIdent)
const bubblesWithCards = computed(() => {
  const { bubbles, conversation, product, store } = monitor.value
  const products = catalogIndexNoticeLinkMerchandise(catalog.products.value)
  const evidence = catalogIndexNoticeLinkMerchandise([
    product,
    ...(conversation?.messages.map((message) => message.qcEvidence?.product) ?? []),
  ])
  return bubbles
    .filter((bubble) => !originFilter.value || bubble.origin === originFilter.value)
    .map((bubble) => ({
      ...bubble,
      card:
        bubble.photo ||
        (bubble.link && describeNoticeLinkCard(bubble.link, store?.platform, products, evidence)),
    }))
})
const status = computed(() => monitor.value.status),
  pendingCount = computed(() => monitor.value.pendingCount)
const storeName = computed(
  () =>
    monitor.value.store?.storeName ||
    monitor.value.reply?.storeName ||
    monitor.value.log?.storeName ||
    '暂无店铺',
)
const buyerName = computed(
  () =>
    monitor.value.conversation?.name ||
    monitor.value.reply?.buyerName ||
    monitor.value.log?.buyerName ||
    '等待买家消息',
)
const mode = computed(() => (monitor.value.store?.sendMode === 'auto' ? '自动发送' : '审核发送'))
const canReview = computed(() => monitor.value.reply?.status === 'pending')
const product = computed(() => monitor.value.product)
const productImage = computed(() => {
  const value = product.value?.imageUrl
  if (!value) return ''
  try {
    return new URL(value).protocol === 'https:' ? value : ''
  } catch {
    return ''
  }
})
const productTitle = computed(() => product.value?.title || '商品标题未识别')
const productId = computed(() =>
  product.value?.productId ? `商品 ID ${product.value.productId}` : '商品 ID 未识别',
)
const reason = computed(() => {
  const value =
    task.error.value ||
    runtime.error ||
    monitor.value.reason ||
    (runtime.available ? '开启店铺 AI 后显示回复进度' : '浏览器仅预览，操作需要桌面版')
  // 状态行已经展示同一句 AI 原因时不再重复；气泡正文也不在原因区复述。
  return value === monitor.value.status ? '' : value
})
const failed = computed(
  () => Boolean(task.error.value || runtime.error) || monitor.value.reply?.status === 'expired',
)
async function scrollLatest() {
  await nextTick()
  const element = bubbleZone.value
  if (element) element.scrollTop = element.scrollHeight
}
watch(bubblesWithCards, scrollLatest, { flush: 'post' })
onMounted(scrollLatest)
async function decide(approve: boolean) {
  const id = monitor.value.reply?.id
  if (!id || !canReview.value) return
  await task.run(async () => {
    await runtime.run({ action: 'review-reply', values: { id, approve } })
  })
}
async function openLogs() {
  await task.run(async () => {
    await runtime.run({ action: 'open-runtime-logs' })
  })
}
async function close() {
  await task.run(async () => {
    await desktop.close()
  })
}
</script>

<template>
  <main class="replyMonitor">
    <header>
      <b>回复监控</b>
      <span class="mode">{{ mode }}</span>
      <button class="close" aria-label="关闭监控" @click="close">×</button>
    </header>
    <div class="monitorBody">
      <section class="monitorPane">
        <div class="monitorContent">
          <div class="identity">
            <strong :title="storeName">{{ storeName }}</strong
            ><span :title="buyerName">{{ buyerName }}</span>
          </div>
          <section
            class="productSummary"
            :class="{ missing: !product }"
            data-product
            aria-label="当前咨询商品"
          >
            <img
              v-if="productImage"
              data-product-image
              :src="productImage"
              alt=""
              loading="lazy"
              referrerpolicy="no-referrer"
            />
            <div class="productCopy">
              <strong :title="product ? productTitle : '未取得可靠编号或标题'">{{
                product ? productTitle : '当前咨询商品未识别'
              }}</strong>
              <small v-if="product && productId" :title="productId">{{ productId }}</small>
            </div>
          </section>
          <ConversationOriginSelect
            v-if="monitor.conversation"
            v-model="originFilter"
            class="monitorOrigin"
          />
          <div
            ref="bubbleZone"
            class="bubbles"
            data-zone="bubbles"
            role="log"
            aria-label="当前会话消息"
            aria-live="polite"
          >
            <article
              v-for="bubble in bubblesWithCards"
              :key="bubble.key"
              class="bubble"
              :class="{ linkBubble: bubble.card }"
              :data-side="bubble.side"
              :data-candidate-status="bubble.status"
              :data-origin="bubble.origin || undefined"
            >
              <span class="bubbleLabel">{{ bubble.label }}</span>
              <MessageLinkCard v-if="bubble.card" :card="bubble.card" />
              <p v-else>{{ bubble.text }}</p>
            </article>
            <p v-if="!bubblesWithCards.length" class="bubbleEmpty">
              {{
                originFilter
                  ? '暂无这类消息'
                  : monitor.conversation
                    ? '本会话暂无消息'
                    : '等待买家消息'
              }}
            </p>
          </div>
          <div class="state" aria-live="polite">
            <i :class="{ failed: monitor.reply?.status === 'failed' }" />{{ status
            }}<span v-if="pendingCount > 1"> · {{ pendingCount }} 条待确认</span>
          </div>
          <p v-if="reason" class="detail" :class="{ error: failed }" :title="reason">
            {{ reason }}
          </p>
        </div>
        <footer>
          <button data-action="logs" class="logs" :disabled="task.pending.value" @click="openLogs">
            高级日志
          </button>
          <template v-if="canReview">
            <button data-action="cancel" :disabled="task.pending.value" @click="decide(false)">
              取消
            </button>
            <button
              data-action="approve"
              class="primary"
              :disabled="task.pending.value"
              @click="decide(true)"
            >
              确认发送
            </button>
          </template>
        </footer>
      </section>
    </div>
  </main>
</template>

<style scoped>
.replyMonitor {
  box-sizing: border-box;
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--desktopCanvas);
  color: var(--desktopText);
  font:
    12px/1.5 -apple-system,
    BlinkMacSystemFont,
    'Segoe UI',
    sans-serif;
}
header {
  /* 使用原生拖动，避免 Windows 缩放时连续 setPosition 累积尺寸误差。 */
  -webkit-app-region: drag;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 30px;
  flex-shrink: 0;
  padding: 0 12px;
  border-bottom: 1px solid var(--desktopLine);
  background: var(--desktopToolbar);
}
header b {
  font-size: 13px;
}
.mode {
  border-radius: 4px;
  padding: 1px 5px;
  background: #f1f5fa;
  color: #61718a;
  font-size: 10px;
}
button {
  border: 1px solid var(--desktopLine);
  border-radius: 5px;
  padding: 4px 10px;
  background: #fff;
  color: #58677c;
  cursor: pointer;
  font: inherit;
}
button:disabled {
  opacity: 0.5;
  cursor: wait;
}
.close {
  -webkit-app-region: no-drag;
  margin-left: auto;
  border: 0;
  padding: 0 3px;
  font-size: 20px;
  line-height: 24px;
}
.monitorBody {
  flex: 1;
  min-height: 0;
  display: flex;
}
.monitorPane {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.monitorContent {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
  overflow: hidden;
  padding: 4px 10px 3px;
}
.identity {
  display: flex;
  gap: 10px;
  flex: 0 0 auto;
  line-height: 16px;
}
.identity strong,
.identity span {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.identity strong {
  max-width: 55%;
}
.identity span {
  color: #6b788b;
}
.productSummary {
  display: flex;
  align-items: center;
  gap: 7px;
  flex: 0 0 auto;
  border: 1px solid #e9edf3;
  border-radius: 6px;
  padding: 2px 7px;
  background: #fbfcfe;
}
.productSummary img {
  width: 24px;
  height: 24px;
  flex: 0 0 auto;
  border-radius: 4px;
  object-fit: cover;
}
.productSummary.missing {
  border-style: dashed;
  background: #fff;
  color: #8a95a5;
}
.productCopy {
  min-width: 0;
  display: flex;
  flex-direction: column;
  line-height: 13px;
}
.productCopy strong,
.productCopy small {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.productCopy strong {
  color: #33435a;
  font-size: 11px;
  font-weight: 600;
}
.productCopy small {
  color: #8a95a5;
  font-size: 10px;
}
.monitorContent .monitorOrigin {
  flex: 0 0 auto;
  min-height: 24px;
  padding: 1px 7px;
  font: inherit;
}
.bubbles {
  flex: 1 1 64px;
  min-height: 46px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  overflow-x: hidden;
  overflow-y: auto;
  padding: 1px 2px 2px;
}
.bubble {
  max-width: 84%;
  border-radius: 8px;
  padding: 4px 7px 5px;
  border: 1px solid transparent;
  line-height: 1.45;
}
.bubble p {
  margin: 1px 0 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.bubbleLabel {
  display: block;
  color: #8a95a5;
  font-size: 9px;
}
.bubble.linkBubble {
  max-width: 94%;
  padding: 0;
  border: 0;
  background: transparent;
}
.linkBubble .bubbleLabel {
  margin: 0 0 2px 2px;
}
[data-side='buyer'] {
  align-self: flex-start;
  border-color: #e6ebf2;
  background: #f3f6fa;
}
[data-side='seller'] {
  align-self: flex-end;
  border-color: #d8e5fb;
  background: #eaf1fd;
}
[data-side='system'] {
  align-self: center;
  max-width: 92%;
  border-style: dashed;
  border-color: #e3e7ee;
  background: #f7f8fa;
  color: #7d8797;
}
[data-side='candidate'] {
  align-self: flex-end;
  border-style: dashed;
  border-color: #e5b96a;
  background: #fffaf0;
}
[data-side='candidate'][data-candidate-status='sending'] {
  border-color: #8fb7ee;
  background: #f5f9ff;
}
[data-side='candidate'][data-candidate-status='sent'] {
  border-color: #a8ceb4;
  background: #f1f8f3;
}
[data-side='candidate'][data-candidate-status='failed'] {
  border-color: #dc705c;
  background: #fff4f2;
}
.bubbleEmpty {
  margin: auto;
  color: #9aa4b2;
  font-size: 11px;
}
.state {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  color: #76849a;
  font-size: 11px;
}
i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  margin-right: 5px;
  background: #6298ec;
}
i.failed {
  background: #dc705c;
}
.detail {
  margin: 0;
  flex: 0 1 auto;
  color: #8a95a5;
  font-size: 11px;
  max-height: 48px;
  overflow: auto;
  overflow-wrap: anywhere;
}
.detail.error {
  color: #c65746;
}
footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 7px;
  flex: 0 0 auto;
  padding: 8px 12px;
  border-top: 1px solid #f0f2f5;
}
.logs {
  margin-right: auto;
  padding-left: 0;
  border: 0;
  color: #758399;
}
.primary {
  background: var(--desktopAccent);
  border-color: var(--desktopAccent);
  color: white;
}
</style>
