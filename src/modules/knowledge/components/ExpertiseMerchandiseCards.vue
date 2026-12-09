<script setup lang="ts">
import { productImageName } from '../../../shared/knowledge/merchandiseReferencePicture'
import type { ExpertiseMerchandiseCard, ExpertiseErrand } from '../../../shared/contracts/expertise'
import { isRecoverableExpertiseErrand } from '../../../shared/expertiseProgress'
import { sourceLabel } from '../keeperLabels'
import type { ExpertiseAssemblyEntry } from '../../../shared/contracts/expertiseAssembly'
import KnowledgeJobProgress from './ExpertiseErrandProgress.vue'
import KnowledgeProductGallery from './ExpertiseMerchandiseGallery.vue'
import { ElMessage } from 'element-plus'
import { computed, useId } from 'vue'
const menuPrefix = useId()
const props = withDefaults(
  defineProps<{
    jobs?: ExpertiseErrand[]
    pending?: boolean
    products: ExpertiseMerchandiseCard[]
    selection: string[]
    page: number
    canLearn: boolean
    loadAsset(id: string): Promise<string>
  }>(),
  { jobs: () => [], pending: false },
)
function studyErrand(row: ExpertiseMerchandiseCard) {
  return props.jobs
    .filter(
      (job) =>
        job.kind === 'learn' &&
        !job.payload?.automaticFill &&
        !job.payload?.organize &&
        job.storeId === row.binding.storeId &&
        Array.isArray(job.payload?.bindingIds) &&
        job.payload.bindingIds.includes(row.binding.id),
    )
    .sort(
      (a, b) =>
        Number(isRecoverableExpertiseErrand(b)) - Number(isRecoverableExpertiseErrand(a)) ||
        b.createdAt - a.createdAt,
    )[0]
}
function shownPicture(row: ExpertiseMerchandiseCard) {
  const ids = new Set(row.imageAssetIds?.slice(0, 6))
  if (row.sourceSummary.thumbnailAssetId) ids.add(row.sourceSummary.thumbnailAssetId)
  for (const image of row.sourceSummary.imageTraining ?? []) {
    if (ids.size >= 6) break
    if (image.assetId && image.status !== '下载失败') ids.add(image.assetId)
  }
  return [...ids].slice(0, 6).map((id, index) => ({ id, label: imageLabel(row, id, index) }))
}
function imageLabel(row: ExpertiseMerchandiseCard, id: string, index: number) {
  const image = row.sourceSummary.imageTraining?.find((item) => item.assetId === id)
  const position = productImageName(image?.group, image?.position ?? index + 1)
  return image?.status === '已审核' && image.description
    ? `${position} · ${image.description}`
    : `${productTitle(row)} · ${position}`
}
function productTitle(row: ExpertiseMerchandiseCard) {
  return row.displayTitle || row.binding.title || row.canonical.title
}
function hasDistinctCopy(row: ExpertiseMerchandiseCard) {
  const copy = row.summary?.trim()
  return !!copy && copy !== productTitle(row).trim()
}
function copyProductId(productId: string) {
  const inscribeMerchandiseIdent = (event: ClipboardEvent) => {
    event.clipboardData?.setData('text/plain', productId)
    event.preventDefault()
  }
  // Use the button's user gesture without requesting clipboard access from the desktop renderer.
  document.addEventListener('copy', inscribeMerchandiseIdent, { once: true })
  try {
    if (document.execCommand('copy')) {
      ElMessage.success('已复制商品 ID')
      return
    }
    ElMessage.error('复制失败，请重试')
  } finally {
    document.removeEventListener('copy', inscribeMerchandiseIdent)
  }
}
const cards = computed(() =>
  props.products.map((row) => {
    const job = studyErrand(row)
    // Finished draft generation already has a review link in the footer.
    const summarized = job?.status === 'succeeded' && row.drafts > 0 && !job.productLearningProgress
    return { row, images: shownPicture(row), job: summarized ? undefined : job }
  }),
)
const emit = defineEmits<{
  'job-action': [input: ExpertiseAssemblyEntry]
  select: [id: string, checked: boolean]
  edit: [row: ExpertiseMerchandiseCard, trigger?: HTMLElement]
  knowledge: [row: ExpertiseMerchandiseCard]
  bindings: [row: ExpertiseMerchandiseCard]
  training: [row: ExpertiseMerchandiseCard]
  learn: [row: ExpertiseMerchandiseCard]
  ocr: [row: ExpertiseMerchandiseCard]
  remove: [row: ExpertiseMerchandiseCard]
  sources: [row: ExpertiseMerchandiseCard]
  backup: [canonicalId: string, bindingId: string]
  'review-points': [row: ExpertiseMerchandiseCard, trigger: HTMLElement]
}>()
function editFromCard(row: ExpertiseMerchandiseCard, event: MouseEvent) {
  const card = event.currentTarget as HTMLElement
  const target = event.target
  if (
    !(target instanceof Element) ||
    target.closest(
      'button, input, a, select, textarea, label, summary, [contenteditable], [role="button"]',
    )
  )
    return
  const selection = window.getSelection()
  if (selection && !selection.isCollapsed && card.contains(selection.anchorNode)) return

  emit('edit', row, card.querySelector<HTMLElement>('.knowledgeCardEditTarget') ?? undefined)
}

function editFromMenu(row: ExpertiseMerchandiseCard, event: MouseEvent) {
  const menuButton = (event.currentTarget as HTMLElement)
    .closest('.knowledgeCardActions')
    ?.querySelector<HTMLElement>('.cardMore')
  emit('edit', row, menuButton ?? undefined)
}
</script>
<template>
  <article
    v-for="({ row, images, job }, index) in cards"
    :key="row.binding.id"
    class="knowledgeCard knowledgeCardEditable knowledgeProductCard"
    @click="editFromCard(row, $event)"
  >
    <button
      type="button"
      class="knowledgeCardEditTarget"
      data-testid="product-edit"
      :aria-label="`编辑「${productTitle(row)}」`"
      @click.stop="emit('edit', row, $event.currentTarget as HTMLElement)"
    />
    <input
      type="checkbox"
      :aria-label="`选择${productTitle(row)}`"
      :checked="selection.includes(row.binding.id)"
      @change="emit('select', row.binding.id, ($event.target as HTMLInputElement).checked)"
    />
    <div class="knowledgeCardBody">
      <div class="knowledgeCardHeading">
        <b
          ><span class="knowledgeCardNumber">{{ page * 20 + index + 1 }}</span>
          {{ productTitle(row) }}</b
        >
        <span v-if="row.productSummary?.price" class="cardTag cardPrice" title="采集时的规格价格">
          {{ row.productSummary.priceExpired ? '历史价 ' : '' }}¥{{ row.productSummary.price
          }}<template v-if="row.productSummary.priceMax"
            >–¥{{ row.productSummary.priceMax }}</template
          >
        </span>
        <button
          v-if="row.binding.productId"
          type="button"
          class="cardTag cardId"
          title="点击复制商品 ID"
          :aria-label="`复制商品 ID ${row.binding.productId}`"
          @click="copyProductId(row.binding.productId)"
        >
          ID:{{ row.binding.productId }}
        </button>
        <span class="cardTag">{{
          row.sourceSummary.kinds.map(sourceLabel).join(' / ') || '暂无来源'
        }}</span>
      </div>
      <p v-if="hasDistinctCopy(row)" class="knowledgeCardSummary">
        <span>商品描述</span>{{ row.summary }}
      </p>
      <p v-else-if="row.productSummary?.specifications.length" class="knowledgeCardSummary">
        <span>商品规格</span>{{ row.productSummary.specifications.join(' / ') }}
      </p>
      <div v-if="images.length || job" class="knowledgeCardMedia">
        <KnowledgeProductGallery :items="images" :load="loadAsset" />
        <KnowledgeJobProgress
          v-if="job"
          :job="job"
          :pending="pending"
          compact
          @action="(input) => emit('job-action', input)"
        />
      </div>
    </div>
    <div class="knowledgeCardActions">
      <div class="knowledgeCardActionTop">
        <button
          v-if="row.drafts > 0"
          type="button"
          class="knowledgeCardPending"
          data-testid="knowledge-card-pending"
          :disabled="pending"
          aria-label="有待审核知识点"
          :title="`有 ${row.drafts} 条待审核知识点`"
          @click="emit('review-points', row, $event.currentTarget as HTMLElement)"
        >
          待审核
        </button>
        <button type="button" class="cardMore" :popovertarget="`${menuPrefix}-${row.binding.id}`">
          更多
        </button>
      </div>
      <div class="knowledgeCardShortcuts">
        <button
          type="button"
          class="knowledgeCardCounts"
          data-testid="product-knowledge"
          @click="emit('knowledge', row)"
        >
          {{
            row.approved || row.drafts
              ? `${row.approved} 条已审核 · ${row.drafts} 条草稿`
              : '暂无知识点'
          }}
          <span aria-hidden="true">›</span>
        </button>
        <button
          type="button"
          class="knowledgeCardCounts"
          :disabled="pending"
          @click="emit('bindings', row)"
        >
          关联其他店铺 <span aria-hidden="true">›</span>
        </button>
      </div>
      <div
        :id="`${menuPrefix}-${row.binding.id}`"
        popover="auto"
        class="cardExtraActions"
        aria-label="更多商品操作"
        @click.capture="
          ($event.target as HTMLElement).closest('button') &&
          ($event.currentTarget as HTMLElement).hidePopover?.()
        "
      >
        <button type="button" data-testid="product-edit-menu" @click="editFromMenu(row, $event)">
          编辑
        </button>
        <button @click="emit('backup', row.canonical.id, row.binding.id)">同款备份</button>
        <button data-testid="product-training" @click="emit('training', row)">AI训练场</button>
      </div>
    </div>
  </article>
</template>

<style scoped>
.knowledgeCard {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  column-gap: 14px;
  padding: 14px 18px;
  border-radius: 16px;
  background: var(--kmCard, white);
  box-shadow: 0 2px 6px rgb(37 34 28 / 4%);
  container-type: inline-size;
}
.knowledgeProductCard {
  cursor: pointer;
}
.knowledgeProductCard:hover {
  border-color: color-mix(in srgb, var(--kmAccent) 48%, var(--kmBorder));
}
.knowledgeProductCard > .knowledgeCardEditTarget {
  pointer-events: none;
}
.knowledgeCard > input {
  grid-area: 1 / 1;
  align-self: center;
  justify-self: center;
  margin: 0;
}
.knowledgeCardBody {
  grid-area: 1 / 2;
  padding-left: 23px;
}
.knowledgeCardHeading {
  position: relative;
  gap: 4px 8px;
  align-items: center;
  min-height: 28px;
  line-height: 1.4;
}
.knowledgeCardHeading b {
  font-size: 15px;
  color: #212738;
}
.knowledgeCardNumber {
  position: absolute;
  right: calc(100% + 7px);
  top: 6px;
  color: #77808c;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.knowledgeCardHeading > .cardTag {
  box-sizing: border-box;
  height: 20px;
  min-height: 20px;
  padding: 0 8px;
  border: 0;
  color: #5b5a58;
  background: #f2f1ee;
  border-radius: 999px;
  font-size: 12px;
  line-height: 20px;
  white-space: nowrap;
}
.cardId {
  cursor: pointer;
  font-family: Consolas, monospace;
}
.knowledgeCardHeading > .cardId:hover,
.knowledgeCardHeading > .cardId:focus-visible {
  color: var(--kmAccent);
  text-decoration: underline;
}
.knowledgeCardHeading > .cardPrice {
  color: #3454c8;
  background: #edf1ff;
  font-weight: 600;
}
.knowledgeCardBody .knowledgeCardSummary {
  display: -webkit-box;
  margin: 5px 0 0;
  overflow: hidden;
  color: #505a67;
  font-size: 13px;
  line-height: 1.55;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
}
.knowledgeCardSummary span {
  margin-right: 7px;
  color: #6d7481;
}
.knowledgeCardMedia {
  gap: 5px;
  margin-top: 8px;
  flex-wrap: wrap;
}
.knowledgeCardMedia :deep(.knowledgeThumbnail) {
  width: 46px;
  height: 46px;
  border-radius: 8px;
  padding: 0;
  cursor: zoom-in;
}
.knowledgeCardMedia :deep(button.knowledgeThumbnail:enabled:hover) {
  border-color: var(--kmAccent);
  box-shadow: 0 0 0 2px #e3e9ff;
}
.knowledgeCardShortcuts {
  display: grid;
  gap: 5px;
}
.knowledgeCardShortcuts > button.knowledgeCardCounts {
  background: #eff3ff;
  border: 1px solid #d2dcf7;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: 23px;
  border-radius: 999px;
  padding: 1px 9px;
  font-size: 12px;
  color: #3654bb;
  font-weight: 600;
}
.knowledgeCardActions {
  grid-area: 1 / 3;
  display: grid;
  align-self: start;
  justify-self: end;
  gap: 7px;
  width: auto;
  max-width: 100%;
  margin: 0;
}
.knowledgeCardActionTop {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  gap: 6px;
}
.knowledgeCardActions button,
.knowledgeCardActions .cardMore {
  min-height: 28px;
  border-radius: 8px;
  padding: 3px 10px;
  font-size: 13px;
  line-height: 20px;
}
.knowledgeCardActionTop > button:not(.primary) {
  background: #fff;
  border: 1px solid var(--kmBorder);
}
.knowledgeCardActionTop > button:not(.primary):enabled:hover,
.knowledgeCardShortcuts > button.knowledgeCardCounts:enabled:hover {
  background: #e8eeff;
  border-color: #a8b9ed;
}
.knowledgeCardActions .cardMore {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--kmBorder);
  list-style: none;
}
.cardMore::after {
  content: '';
  width: 6px;
  height: 6px;
  border: solid currentColor;
  border-width: 0 1.5px 1.5px 0;
  transform: translateY(-2px) rotate(45deg);
}
.knowledgeCardActions:has(:popover-open) .cardMore::after {
  transform: translateY(2px) rotate(225deg);
}
.knowledgeCardActions:has(:popover-open) .cardMore,
.cardMore:hover {
  background: #f4f5fb;
}
.cardExtraActions {
  position: fixed;
  inset: auto;
  position-area: bottom span-left;
  position-try-fallbacks: flip-block;
  justify-self: end;
  min-width: 132px;
  margin: 4px 0;
  gap: 2px;
  padding: 4px;
  border: 1px solid var(--kmBorder);
  border-radius: 9px;
  color: inherit;
  background: white;
  box-shadow: 0 6px 22px rgb(32 36 58 / 14%);
}
.cardExtraActions:popover-open {
  display: grid;
}
.cardExtraActions button {
  border-color: transparent;
  text-align: left;
}
.cardExtraActions button.primary {
  background: white;
  color: #314fbd;
  border-color: transparent;
}
.cardExtraActions button:enabled:hover,
.cardExtraActions button:focus-visible {
  background: #eff3ff;
  color: #314fbd;
}
@container (max-width: 520px) {
  .knowledgeCard > input {
    grid-row: 1 / 3;
  }
  .knowledgeCardBody {
    grid-area: 1 / 2 / 2 / -1;
    padding-left: 17px;
  }
  .knowledgeCardActions {
    grid-area: 2 / 2 / 3 / -1;
    margin-top: 8px;
  }
}
</style>
