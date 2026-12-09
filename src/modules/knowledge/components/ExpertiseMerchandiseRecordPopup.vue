<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { entryStatusLabel } from '../keeperLabels'
import type {
  ExpertiseMerchandiseRecord,
  ExpertiseMerchandiseRecordSheetForm,
  ExpertiseMerchandiseRecordBoard,
} from '../../../shared/contracts/expertiseMerchandiseRecord'
import { productImageLocationLabel } from '../../../shared/knowledge/merchandiseReferencePicture'
import KnowledgeProductImage from '../../../shared/ui/MerchandisePicture.vue'
const props = withDefaults(
  defineProps<{
    profile: ExpertiseMerchandiseRecord
    saving: boolean
    deleting?: boolean
    focusKnowledge?: boolean
    error: string
    loadAsset: (id: string) => Promise<string>
  }>(),
  {},
)
const emit = defineEmits<{
  change: [form: ExpertiseMerchandiseRecordSheetForm]
  cancel: []
  save: []
  'open-panel': [panel: ExpertiseMerchandiseRecordBoard, create?: boolean, entryId?: string]
  'delete-point': [entryId: string]
}>()
const form = ref<ExpertiseMerchandiseRecordSheetForm>({
  title: props.profile.title,
  specifications: props.profile.specifications ?? '',
  manualPrice: props.profile.manualPrice,
  notes: props.profile.notes,
  copy: props.profile.copy,
})
const copyInput = ref<HTMLTextAreaElement>(),
  knowledgeHeading = ref<HTMLElement>(),
  selected = ref(0)
const gallery = computed(() => props.profile.images)
const currentImage = computed(
  () => gallery.value[Math.min(selected.value, gallery.value.length - 1)],
)
const platformPrice = computed(() => {
  const value = props.profile.platformPrice
  return {
    text: value.prices.length ? value.prices.join(' / ') : '尚无平台采集价',
    capturedAt: value.capturedAt ? new Date(value.capturedAt).toLocaleString() : '未取得动态快照',
    expiresAt: value.expiresAt
      ? value.expired
        ? `${new Date(value.expiresAt).toLocaleString()} 已过期`
        : `有效至 ${new Date(value.expiresAt).toLocaleString()}`
      : '无动态有效期',
    expired: value.expired,
  }
})
watch(form, (value) => emit('change', { ...value }), { deep: true, immediate: true })
watch(
  () => gallery.value.length,
  () => {
    if (selected.value >= gallery.value.length)
      selected.value = Math.max(gallery.value.length - 1, 0)
  },
)
function requestClose() {
  if (!props.saving) emit('cancel')
}
onMounted(async () => {
  await nextTick()
  if (!props.focusKnowledge) copyInput.value?.focus({ preventScroll: true })
})
watch(
  () => props.focusKnowledge && Boolean(knowledgeHeading.value),
  (focus) => {
    if (!focus) return
    knowledgeHeading.value?.scrollIntoView({ block: 'start' })
    knowledgeHeading.value?.focus({ preventScroll: true })
  },
  { flush: 'post' },
)
</script>
<template>
  <section class="knowledgeProductProfile" aria-label="编辑商品资料">
    <div class="knowledgeProductProfileBody">
      <div class="knowledgeProductProfileGrid">
        <section class="knowledgeProductProfileGallery" aria-label="商品图集">
          <div class="knowledgeProductProfileMainImage">
            <KnowledgeProductImage
              v-if="currentImage"
              :key="currentImage.assetId"
              :asset-id="currentImage.assetId"
              :alt="currentImage.name"
              :load-asset="loadAsset"
            />
            <span v-else class="knowledgeProductProfileEmpty"> 暂无平台商品图 </span>
          </div>
          <div v-if="currentImage" class="knowledgeProductProfileCaption">
            <strong v-if="!currentImage.locations.length">{{ currentImage.name }}</strong>
            <span
              v-for="location in currentImage.locations"
              :key="productImageLocationLabel(location)"
              >{{ productImageLocationLabel(location) }}</span
            >
          </div>
          <div
            v-if="gallery.length"
            class="knowledgeProductProfileThumbs"
            aria-label="切换商品图片"
          >
            <button
              v-for="(image, index) in gallery"
              :key="image.assetId"
              type="button"
              :class="{ active: index === selected }"
              :aria-label="`查看图片 ${image.name}`"
              :aria-pressed="index === selected"
              :disabled="saving"
              @click="selected = index"
            >
              <KnowledgeProductImage :asset-id="image.assetId" alt="" :load-asset="loadAsset" />
              <span>{{ image.name }}</span>
            </button>
          </div>
          <small v-if="gallery.length" class="knowledgeProductProfileImageCount"
            >图集 {{ gallery.length }} 张</small
          >
        </section>
        <section class="knowledgeProductProfileFields">
          <label>
            <span class="knowledgeProductProfileFieldLabel">商品标题</span>
            <input :value="profile.title" aria-label="商品标题" readonly />
          </label>
          <label>
            商品 ID
            <input :value="profile.productId" aria-label="商品 ID" readonly tabindex="-1" />
          </label>
          <dl
            v-if="profile.collectedFacts?.length"
            class="knowledgeProductProfileFacts"
            aria-label="平台采集属性"
          >
            <div v-for="(fact, index) in profile.collectedFacts" :key="index">
              <dt>{{ fact.label }}</dt>
              <dd>{{ fact.value }}</dd>
            </div>
          </dl>
          <div class="knowledgeProductProfilePlatform" aria-label="平台采集价格">
            <div>
              <span>平台采集价</span>
              <strong
                v-if="!profile.platformPrice.rows"
                :class="{ expired: platformPrice.expired }"
                >{{ platformPrice.text }}</strong
              >
            </div>
            <div
              v-for="row in profile.platformPrice.rows"
              :key="row.skuId"
              class="platformPriceRow"
            >
              <span>{{ row.label }}</span
              ><strong>{{ row.price || '未采到价格' }}</strong>
            </div>
            <small v-if="profile.platformPrice.rows?.length === 0">尚无平台采集价</small>
            <small>{{ platformPrice.capturedAt }} · {{ platformPrice.expiresAt }}</small>
          </div>
        </section>
      </div>
      <label class="knowledgeProductProfileCopy">
        <span
          >AI上下文
          <small data-testid="product-copy-count"
            >补充说明 {{ Array.from(form.copy).length }} 字</small
          ></span
        >
        <textarea
          ref="copyInput"
          v-model="form.copy"
          aria-label="AI上下文"
          placeholder="补充商品说明"
          rows="6"
          maxlength="20000"
          :disabled="saving"
        />
      </label>
      <section class="knowledgeProductProfileKnowledge" aria-label="商品知识点">
        <div>
          <b id="product-knowledge-heading" ref="knowledgeHeading" tabindex="-1"
            >知识点 · {{ profile.knowledgePoints.length }}</b
          >
          <span>{{ profile.knowledge.approved }} 条已审核</span>
          <span>{{ profile.knowledge.drafts }} 条待审核</span>
        </div>
        <div class="knowledgeProductProfilePanels">
          <button type="button" :disabled="saving" @click="emit('open-panel', 'trial')">
            AI训练场
          </button>

          <button
            type="button"
            class="primary"
            :disabled="saving"
            @click="emit('open-panel', 'qa', true)"
          >
            ＋ 增加一个知识点
          </button>
        </div>
        <ul v-if="profile.knowledgePoints.length" class="productKnowledgeCards">
          <li v-for="point in profile.knowledgePoints" :key="point.id">
            <button
              type="button"
              class="pointOpen"
              :disabled="saving"
              @click="emit('open-panel', 'qa', false, point.id)"
            >
              <strong>{{ point.question }}</strong>
              <span class="pointAnswer">{{ point.answer }}</span>
            </button>
            <div class="pointFooter">
              <small class="knowledgePointStatus" :data-state="point.status">
                <span v-if="point.status === 'approved'" aria-hidden="true">✓</span>
                {{ entryStatusLabel(point.status) }}
              </small>
              <button
                type="button"
                class="danger"
                :aria-label="'删除知识点：' + point.question"
                :disabled="saving || deleting"
                @click="emit('delete-point', point.id)"
              >
                删除
              </button>
            </div>
          </li>
        </ul>
        <p v-else class="productKnowledgeEmpty">暂无知识点</p>
      </section>
    </div>
    <footer class="knowledgeProductProfileFooter">
      <p v-if="error" class="knowledgeProductProfileError" role="alert">{{ error }}</p>
      <span v-else-if="saving">正在保存商品资料…</span>
      <button type="button" :disabled="saving" @click="requestClose">取消</button>
      <button type="button" class="primary" :disabled="saving" @click="emit('save')">保存</button>
    </footer>
  </section>
</template>
<style scoped>
.knowledgeProductProfile {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  color: #252a32;
  background: var(--kmCard, #fff);
}
.knowledgeProductProfile button,
.knowledgeProductProfile input,
.knowledgeProductProfile textarea {
  font: inherit;
}
.knowledgeProductProfile button {
  min-height: 34px;
  padding: 6px 12px;
  color: #252a32;
  background: var(--kmCard, #fff);
  border: 1px solid var(--kmBorder, #e1dfda);
  border-radius: 8px;
  cursor: pointer;
}
.knowledgeProductProfile button:hover:not(:disabled) {
  background: #f5f7fa;
}
.knowledgeProductProfile button:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}
.knowledgeProductProfile button.primary {
  color: #fff;
  background: var(--kmAccent, #405fe5);
  border-color: var(--kmAccent, #405fe5);
}
.knowledgeProductProfile button.primary:hover:not(:disabled) {
  background: #334fc8;
}
.knowledgeManager .knowledgeProductProfile input:not([type='checkbox']),
.knowledgeManager .knowledgeProductProfile textarea {
  width: 100%;
  color: #252a32;
  background: var(--kmCard, #fff);
  border: 1px solid var(--kmBorder, #e1dfda);
  border-radius: 8px;
  padding: 9px 11px;
}
.knowledgeManager .knowledgeProductProfile input[readonly]:not([type='checkbox']) {
  color: var(--kmMuted, #62656b);
  background: #f7f8fa;
}
.knowledgeProductProfile input::placeholder,
.knowledgeProductProfile textarea::placeholder {
  color: var(--kmMuted, #62656b);
  opacity: 1;
}
.knowledgeProductProfile textarea {
  resize: vertical;
  line-height: 1.6;
}
.knowledgeProductProfile input:focus-visible,
.knowledgeProductProfile textarea:focus-visible,
.knowledgeProductProfile button:focus-visible {
  outline: 2px solid var(--kmAccent, #405fe5);
  outline-offset: 2px;
}
.knowledgeProductProfileBody {
  min-height: 0;
  padding: var(--productEditorInset, 18px);
  overflow: auto;
  scrollbar-gutter: stable both-edges;
}
.knowledgeProductProfileGrid {
  display: grid;
  grid-template-columns: minmax(260px, 30%) minmax(0, 1fr);
  gap: 22px;
}
.knowledgeProductProfileGallery {
  min-width: 0;
}
.knowledgeProductProfileMainImage {
  width: min(100%, 400px);
  aspect-ratio: 1;
  overflow: hidden;
  border: 1px solid var(--kmBorder, #e1dfda);
  border-radius: 12px;
}
.knowledgeProductProfileEmpty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  color: var(--kmMuted, #62656b);
  font-size: 13px;
  text-align: center;
}
.knowledgeProductProfileCaption {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  margin: 8px 0 0;
  color: #323944;
  font-size: 13px;
  overflow-wrap: anywhere;
}
.knowledgeProductProfileThumbs {
  display: flex;
  gap: 8px;
  margin-top: 10px;
  padding-bottom: 4px;
  overflow-x: auto;
}
.knowledgeProductProfileThumbs button {
  display: grid;
  grid-template-rows: 56px auto;
  align-content: start;
  gap: 4px;
  width: 88px;
  flex: none;
  padding: 4px;
  line-height: 1.25;
  overflow-wrap: anywhere;
}
.knowledgeProductProfileThumbs button > span:last-child {
  font-size: 12px;
}
.knowledgeProductProfileThumbs button.active {
  border-color: var(--kmAccent, #405fe5);
  box-shadow: 0 0 0 1px var(--kmAccent, #405fe5);
}
.knowledgeProductProfileImageCount {
  display: block;
  color: var(--kmMuted, #62656b);
  font-size: 12px;
}
.knowledgeProductProfileFields {
  display: flex;
  flex-direction: column;
  gap: 9px;
  min-width: 0;
}
.knowledgeProductProfileFields label,
.knowledgeProductProfileCopy {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: #323944;
  font-size: 13px;
}
.knowledgeProductProfileFieldLabel {
  display: flex;
  align-items: center;
  gap: 7px;
}
.knowledgeProductProfileFields small {
  color: var(--kmMuted, #62656b);
  font-size: 12px;
}
.knowledgeProductProfilePlatform {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 11px 12px;
  background: #f7f8fa;
  border: 1px solid var(--kmBorder, #e1dfda);
  border-radius: 8px;
}
.knowledgeProductProfilePlatform > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.platformPriceRow {
  padding: 4px 0;
  border-top: 1px solid var(--kmBorder, #e1dfda);
}
.platformPriceRow strong {
  white-space: nowrap;
}
.knowledgeProductProfilePlatform span {
  color: var(--kmMuted, #62656b);
  font-size: 13px;
}
.knowledgeProductProfilePlatform strong {
  color: #252a32;
  font-weight: 600;
}
.knowledgeProductProfilePlatform strong.expired {
  color: #8a570a;
}
.knowledgeProductProfilePlatform small {
  color: var(--kmMuted, #62656b);
  font-size: 12px;
}
.knowledgeProductProfileCopy {
  margin-top: 18px;
}
.knowledgeProductProfileCopy > span {
  display: flex;
  justify-content: space-between;
  color: #323944;
}
.knowledgeProductProfileFacts {
  margin: 0;
  padding: 4px 12px;
  background: #f7f8fa;
  border: 1px solid var(--kmBorder, #e1dfda);
  border-radius: 8px;
}
.knowledgeProductProfileFacts > div {
  display: grid;
  grid-template-columns: minmax(6em, 20%) minmax(0, 1fr);
  align-items: baseline;
  gap: 8px;
  padding: 6px 0;
}
.knowledgeProductProfileFacts > div + div {
  border-top: 1px solid var(--kmBorder, #e1dfda);
}
.knowledgeProductProfileFacts dt {
  color: var(--kmMuted, #62656b);
}
.knowledgeProductProfileFacts dt,
.knowledgeProductProfileFacts dd {
  margin: 0;
  font-size: 13px;
  overflow-wrap: anywhere;
}
.knowledgeProductProfileCopy small {
  color: var(--kmMuted, #62656b);
  font-size: 12px;
}
.knowledgeProductProfileKnowledge {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-top: 14px;
  padding: 10px 12px;
  background: #f7f8fa;
  border: 1px solid var(--kmBorder, #e1dfda);
  border-radius: 10px;
}
.productKnowledgeCards {
  display: grid;
  width: 100%;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 215px), 1fr));
  gap: 10px;
  list-style: none;
  margin: 0;
  padding: 0;
}
.productKnowledgeCards li {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: 1px solid var(--kmBorder, #e1dfda);
  border-radius: 8px;
  background: #fff;
}
.productKnowledgeCards .pointOpen {
  display: grid;
  align-content: start;
  gap: 6px;
  flex: 1;
  border: 0;
  background: transparent;
  text-align: left;
  overflow-wrap: anywhere;
}
.productKnowledgeCards .pointOpen:hover {
  background: #f7f8fa;
}
.pointFooter {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 10px 6px;
}
.pointFooter button {
  min-height: 28px;
  padding: 0 6px;
  border: 0;
  background: transparent;
}
.productKnowledgeCards .pointAnswer,
.productKnowledgeCards strong {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
}
.productKnowledgeCards small,
.productKnowledgeEmpty {
  color: var(--kmMuted, #62656b);
}
.productKnowledgeEmpty {
  width: 100%;
  margin: 0;
}
.knowledgeProductProfileKnowledge > div {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.knowledgeProductProfilePanels button {
  min-height: 30px;
  padding: 3px 9px;
  font-size: 12px;
}
.knowledgeProductProfileKnowledge span {
  color: var(--kmMuted, #62656b);
  font-size: 13px;
}
.knowledgeProductProfileError {
  flex: 1;
  min-width: 0;
  margin: 0 auto 0 0;
  padding: 6px 9px;
  color: #a22832;
  background: #fff3f3;
  border: 1px solid #f1c9cc;
  border-radius: 8px;
}
.knowledgeProductProfileFooter {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  flex: none;
  min-height: 54px;
  padding: 10px var(--productEditorInset, 18px);
  border-top: 1px solid var(--kmBorder, #e1dfda);
}
.knowledgeProductProfileFooter button {
  min-height: 32px;
}
.knowledgeProductProfileFooter span {
  margin-right: auto;
  color: var(--kmMuted, #62656b);
  font-size: 12px;
}
@media (max-width: 760px) {
  .knowledgeProductProfileGrid {
    grid-template-columns: 1fr;
    gap: 18px;
  }
  .knowledgeProductProfileMainImage {
    width: min(100%, 260px);
    height: auto;
    aspect-ratio: 1 / 1;
    margin: 0 auto;
  }
  .knowledgeProductProfileKnowledge {
    align-items: flex-start;
    flex-direction: column;
  }
  .knowledgeProductProfileFooter {
    flex-wrap: nowrap;
  }
  .knowledgeProductProfileFooter span {
    flex: 1;
    min-width: 0;
  }
}
</style>
