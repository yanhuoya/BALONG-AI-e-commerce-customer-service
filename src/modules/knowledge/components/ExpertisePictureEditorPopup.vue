<script setup lang="ts">
import { productImageName } from '../../../shared/knowledge/merchandiseReferencePicture'
import { computed, reactive, ref, watch } from 'vue'
import KnowledgeThumbnail from './ExpertiseThumbnail.vue'
import type { ExpertiseAssemblyOutcome } from '../../../shared/contracts/expertiseAssembly'
import type { PlatformPictureNote, PlatformPictureNotePersist } from '../platformPictureNotes'

const props = defineProps<{
  images: PlatformPictureNote[]
  loadAsset(id: string): Promise<string>
  saveDescription(item: PlatformPictureNotePersist): Promise<{ saved: number }>
  trainImage(
    item: Omit<PlatformPictureNotePersist, 'description'>,
  ): Promise<{ description: string }>
  readOnly?: boolean
  highlightedSourceId?: string
  batchUnavailable?: string
  trainBatch(
    items: Omit<PlatformPictureNotePersist, 'description'>[],
  ): Promise<ExpertiseAssemblyOutcome['train-detail-images']>
}>()

interface PictureSketch {
  sourceRevision: number
  text: string
  baseline: string
  saved: boolean
  error: string
  modelDescription?: string
}
const drafts = reactive(new Map<string, PictureSketch>())
const rows = computed(() =>
  props.images.flatMap((image) => {
    const draft = drafts.get(image.sourceId)
    return draft ? [{ image, draft }] : []
  }),
)
const saving = ref('')
const trainingImage = ref('')
const confirmingImage = ref('')
const hasUnsavedDescriptions = computed(() =>
  rows.value.some(({ draft }) => draft.text.trim() !== draft.baseline),
)

watch(
  () => props.images,
  (images) => {
    const active = new Set(images.map((image) => image.sourceId))
    for (const id of drafts.keys()) if (!active.has(id)) drafts.delete(id)
    for (const image of images) {
      const existing = drafts.get(image.sourceId)
      const unsaved = existing && existing.text.trim() !== existing.baseline
      if (existing?.sourceRevision === image.sourceRevision) {
        if (unsaved || saving.value === image.sourceId || trainingImage.value === image.sourceId)
          continue
      }
      drafts.set(image.sourceId, {
        sourceRevision: image.sourceRevision,
        text: unsaved ? existing.text : image.description,
        baseline: image.description,
        saved: false,
        error: unsaved ? '平台图片已更新，请核对图片后再保存说明。' : '',
        modelDescription:
          existing?.sourceRevision === image.sourceRevision ? existing.modelDescription : undefined,
      })
    }
  },
  { immediate: true },
)

const imageLabel = (image: PlatformPictureNote) =>
  [productImageName(image.group, image.position), image.skuId ? 'SKU ' + image.skuId : '']
    .filter(Boolean)
    .join(' · ')
function faultWordingText(error: unknown) {
  return (error instanceof Error ? error.message : String(error))
    .replace(/^Error invoking remote method '[^']*':\s*/, '')
    .replace(/^Error:\s*/, '')
    .trim()
}

async function save(image: PlatformPictureNote, draft: PictureSketch) {
  const description = draft.text.trim()
  if (
    props.readOnly ||
    saving.value ||
    trainingImage.value ||
    productTraining.value ||
    !image.assetId ||
    !description ||
    description === draft.baseline
  )
    return
  saving.value = image.sourceId
  draft.error = ''
  try {
    const result = await props.saveDescription({
      sourceId: image.sourceId,
      description,
      expectedSourceRevision: image.sourceRevision,
      expectedAssetId: image.assetId,
    })
    if (result.saved !== 1) throw Error('图片说明未保存，请重试。')
    draft.baseline = description
    draft.saved = true
  } catch (error) {
    draft.error = faultWordingText(error) || '保存失败，请重试。'
  } finally {
    saving.value = ''
  }
}

async function train(image: PlatformPictureNote, draft: PictureSketch) {
  if (
    props.readOnly ||
    saving.value ||
    trainingImage.value ||
    productTraining.value ||
    !image.assetId ||
    draft.text.trim() !== draft.baseline ||
    confirmingImage.value !== image.sourceId
  )
    return
  confirmingImage.value = ''
  trainingImage.value = image.sourceId
  draft.error = ''
  try {
    const result = await props.trainImage({
      sourceId: image.sourceId,
      expectedSourceRevision: image.sourceRevision,
      expectedAssetId: image.assetId,
    })
    if (drafts.get(image.sourceId) === draft) draft.modelDescription = result.description
  } catch (error) {
    draft.error = faultWordingText(error) || '训练失败，请重试。'
  } finally {
    trainingImage.value = ''
  }
}

function prepareShut() {
  if (saving.value || trainingImage.value || productTraining.value)
    throw Error('正在处理详情页资料，请完成后再离开。')
  if (hasUnsavedDescriptions.value && !window.confirm('详情页资料有未保存的修改。放弃修改并离开？'))
    throw Error('请先保存详情页资料。')
}
defineExpose({ prepareClose: prepareShut })

const productTraining = ref(false)
const batchStatus = ref('')
const batchError = ref('')
const availableImages = computed(() => props.images.filter(({ assetId }) => Boolean(assetId)))
const unavailableImages = computed(() => props.images.length - availableImages.value.length)

async function trainAllImages() {
  if (
    props.readOnly ||
    props.batchUnavailable ||
    productTraining.value ||
    trainingImage.value ||
    saving.value ||
    hasUnsavedDescriptions.value ||
    !availableImages.value.length
  )
    return

  const items = availableImages.value.flatMap((image) =>
    image.assetId
      ? [
          {
            sourceId: image.sourceId,
            expectedSourceRevision: image.sourceRevision,
            expectedAssetId: image.assetId,
          },
        ]
      : [],
  )
  confirmingImage.value = ''
  productTraining.value = true
  batchError.value = ''
  batchStatus.value = `正在逐张训练 ${items.length} 张图片…`
  try {
    const result = await props.trainBatch(items)
    for (const item of result.items) {
      const draft = drafts.get(item.sourceId)
      const submitted = items.find(({ sourceId }) => sourceId === item.sourceId)
      if (!draft || draft.sourceRevision !== submitted?.expectedSourceRevision) continue
      draft.error = item.error ?? ''
      if (item.description) draft.modelDescription = item.description
    }
    const learned = result.items.filter(({ description }) => Boolean(description)).length
    const skipped = result.items.filter(({ alreadyTrained }) => alreadyTrained).length
    batchStatus.value = `本次完成 ${learned} 张`
    if (learned) batchStatus.value += '，待审核'
    if (skipped) batchStatus.value += `，跳过 ${skipped} 张已训练图片`
    const failures = result.items.length - learned - skipped
    if (failures) batchStatus.value += `，${failures} 张未完成`
    batchError.value = result.stopped ?? ''
  } catch (error) {
    batchStatus.value = ''
    batchError.value = faultWordingText(error) || '图片训练失败。'
  } finally {
    productTraining.value = false
  }
}
</script>

<template>
  <section class="platformLearningMaterials" aria-label="详情页资料">
    <header class="platformLearningHeading">
      <h3>详情页资料</h3>
      <button
        type="button"
        :disabled="
          readOnly ||
          Boolean(batchUnavailable || saving || trainingImage) ||
          productTraining ||
          hasUnsavedDescriptions ||
          !availableImages.length
        "
        @click="trainAllImages"
      >
        {{ productTraining ? '正在逐张训练…' : '详情页资料快速训练' }}
      </button>
    </header>
    <p v-if="!rows.length" class="knowledgeMuted">暂无平台图片资料。</p>
    <p v-else class="knowledgeMuted">
      {{
        batchUnavailable ||
        `逐张训练 ${availableImages.length} 张图片，使用托管学习额度，已完成的图片会跳过。`
      }}
      <span v-if="unavailableImages"> {{ unavailableImages }} 张图片需重新采集。</span>
    </p>
    <p v-if="batchStatus" role="status">{{ batchStatus }}</p>
    <p v-if="batchError" class="knowledgeAlert error" role="alert">{{ batchError }}</p>
    <article
      v-for="({ image, draft }, index) in rows"
      :key="image.sourceId"
      class="platformImageCard"
      :class="{ platformImageHighlighted: image.sourceId === highlightedSourceId }"
    >
      <div class="platformImagePreview">
        <KnowledgeThumbnail v-if="image.assetId" :asset-id="image.assetId" :load="loadAsset" />
        <span v-else>图片不可用</span>
      </div>
      <div class="platformImageFields">
        <div class="platformImageMeta">
          <b>{{ imageLabel(image) }}</b>
          <span v-if="image.imagePath" class="platformImagePath">{{ image.imagePath }}</span>
          <span class="platformImageStatus">{{
            draft.saved
              ? '已审核'
              : draft.modelDescription && image.status === '暂未进行AI训练'
                ? '已理解，待审核'
                : image.status
          }}</span>
        </div>
        <div class="platformImageEdit">
          <textarea
            v-model="draft.text"
            :aria-label="'第 ' + (index + 1) + ' 张图片的训练说明'"
            maxlength="30000"
            rows="2"
            placeholder="输入训练状态、图片卖点或文字说明"
            :disabled="
              readOnly ||
              !image.assetId ||
              productTraining ||
              saving === image.sourceId ||
              trainingImage === image.sourceId
            "
          />
          <button
            type="button"
            class="primary"
            :disabled="
              readOnly ||
              Boolean(saving) ||
              Boolean(trainingImage) ||
              productTraining ||
              !image.assetId ||
              !draft.text.trim() ||
              draft.text.trim() === draft.baseline
            "
            @click="save(image, draft)"
          >
            {{ saving === image.sourceId ? '保存中…' : '保存' }}
          </button>
          <button
            type="button"
            :disabled="
              readOnly ||
              Boolean(saving || trainingImage) ||
              productTraining ||
              !image.assetId ||
              draft.text.trim() !== draft.baseline
            "
            @click="confirmingImage = image.sourceId"
          >
            {{ trainingImage === image.sourceId ? '训练中…' : '单独训练' }}
          </button>
        </div>
        <div v-if="confirmingImage === image.sourceId" class="platformImageConfirm">
          <span>将使用此图进行 AI 训练，可能产生费用。</span>
          <button type="button" class="primary" @click="train(image, draft)">确认训练</button>
          <button type="button" @click="confirmingImage = ''">取消</button>
        </div>
        <details
          v-if="image.modelDescription || draft.modelDescription"
          class="platformImageResult"
        >
          <summary>查看 AI 训练结果</summary>
          <p>{{ image.modelDescription || draft.modelDescription }}</p>
          <button
            type="button"
            :disabled="
              readOnly ||
              Boolean(saving || trainingImage) ||
              productTraining ||
              draft.text.trim() !== draft.baseline
            "
            @click="draft.text = image.modelDescription || draft.modelDescription || ''"
          >
            填入说明
          </button>
        </details>
        <p v-if="draft.error || image.error" class="knowledgeAlert error" role="alert">
          {{ draft.error || image.error }}
        </p>
        <small v-else-if="draft.saved && draft.text.trim() === draft.baseline" role="status"
          >已保存</small
        >
      </div>
    </article>
  </section>
</template>

<style scoped>
.platformLearningMaterials {
  display: grid;
  gap: 10px;
  min-width: 0;
}
.platformLearningHeading,
.platformImageMeta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
}
.platformLearningHeading {
  justify-content: space-between;
}
.platformLearningHeading h3 {
  margin: 0;
}
.platformImageCard {
  padding: 12px;
  border: 1px solid var(--ui-border, #e5e7eb);
  border-radius: 10px;
  background: #fff;
}
.platformImageCard {
  display: grid;
  grid-template-columns: clamp(56px, 10vw, 92px) minmax(0, 1fr);
  gap: 12px;
}
.platformImageHighlighted {
  border-color: #96acf4;
}
.platformImagePreview {
  display: grid;
  place-items: center;
  aspect-ratio: 1;
  align-self: start;
  background: #f5f7fb;
  border-radius: 8px;
  overflow: hidden;
  color: #6b7280;
  font-size: 12px;
}
.platformImagePreview :deep(.knowledgeThumbnail) {
  width: 100%;
  height: 100%;
  margin: 0;
}
.platformImagePreview :deep(img) {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.platformImageFields {
  display: grid;
  align-content: start;
  gap: 7px;
  min-width: 0;
}
.platformImageMeta {
  font-size: 13px;
}
.platformImagePath {
  color: #5f6b7a;
  overflow-wrap: anywhere;
  min-width: 0;
}
.platformImageStatus {
  color: #315bcc;
  background: #eef3ff;
  padding: 1px 6px;
  border-radius: 4px;
  white-space: nowrap;
}
.platformImageEdit {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: start;
  gap: 8px;
}
.platformImageEdit textarea {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  min-height: 54px;
  padding: 8px;
  border: 1px solid #dce2ea;
  border-radius: 6px;
  color: inherit;
  font: inherit;
  resize: vertical;
}
.platformImageEdit button {
  white-space: nowrap;
}
.platformImageConfirm {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.platformImageResult p {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
@media (max-width: 600px) {
  .platformImageEdit {
    grid-template-columns: 1fr auto;
  }
  .platformImageEdit textarea {
    grid-column: 1 / -1;
  }
}
.platformImageFields p {
  margin: 0;
}
</style>
