<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import RuntimePanel from '../../../shared/ui/EngineBoard.vue'
import { useEngineShop } from '../../../shared/state/engine'
import {
  ceilingComposerPicture,
  clipboardPicture,
  composerPictureFault,
  toComposerPicture,
  type ComposerPicture,
} from '../../../shared/platform/pictureEntry'
import type { ExpertiseMerchandiseCard } from '../../../shared/contracts/expertise'
import ProductChoice from '../../../shared/ui/MerchandiseChoice.vue'
const props = withDefaults(
  defineProps<{
    storeId: string
    storeName?: string
    products?: ExpertiseMerchandiseCard[]
    productId?: string
    productLoading?: boolean
    productError?: string
    loadAsset?: (id: string) => Promise<string>
    session?: number
  }>(),
  {
    storeName: '',
    products: () => [],
    productId: '',
    productLoading: false,
    productError: '',
    session: 0,
  },
)
const emit = defineEmits<{
  'update:productId': [value: string]
  retryProducts: []
}>()
const runtime = useEngineShop()
const question = ref(''),
  images = ref<ComposerPicture[]>([]),
  imageError = ref(''),
  addingImages = ref(false),
  history = ref<{ from: 'buyer' | 'seller'; content: string }[]>([]),
  pending = ref(false),
  error = ref('')
const transcript = ref<HTMLElement>()
watch(
  [pending, () => history.value.at(-1)],
  () => {
    const log = transcript.value
    if (log) log.scrollTop = log.scrollHeight
  },
  { flush: 'post' },
)
let generation = 0,
  requestId = 0
const storeLabel = computed(() => props.storeName || props.storeId || '未选择店铺')
const productPickerOpen = ref(false)
const productSearch = ref('')
const storeProducts = computed(() =>
  props.products.filter((row) => row.binding.storeId === props.storeId),
)
const selectedProduct = computed(() =>
  storeProducts.value.find((row) => row.binding.productId === props.productId),
)
const selectedThumbnail = computed(
  () => selectedProduct.value && thumbnailId(selectedProduct.value),
)
const visibleProducts = computed(() => {
  const search = productSearch.value.trim().toLowerCase()
  if (!search) return storeProducts.value
  return storeProducts.value.filter((row) =>
    [productTitle(row), row.binding.productId, productCode(row)].some((text) =>
      text.toLowerCase().includes(search),
    ),
  )
})
function productTitle(row: ExpertiseMerchandiseCard) {
  return row.displayTitle || row.binding.title || row.canonical.title || row.binding.productId
}
function productCode(row: ExpertiseMerchandiseCard) {
  return row.productSummary?.code || row.canonical.code
}
function thumbnailId(row: ExpertiseMerchandiseCard) {
  return row.imageAssetIds?.[0] || row.sourceSummary.thumbnailAssetId || ''
}
function openProductPicker() {
  productSearch.value = ''
  productPickerOpen.value = true
}
function selectProduct(productId: string) {
  productPickerOpen.value = false
  emit('update:productId', productId)
}
watch(
  () => [props.storeId, props.session] as const,
  () => {
    productPickerOpen.value = false
  },
  { flush: 'sync' },
)
const productIssue = computed(() => {
  if (!props.productId) return ''
  if (props.productLoading) return '正在核对所选商品，请稍候。'
  if (props.productError) return '商品读取失败，请重试后再测试。'
  return selectedProduct.value ? '' : '所选商品不可用，请重新选择商品，或明确选择“不指定商品”。'
})
async function addPicture(files: Iterable<File>) {
  if (pending.value || addingImages.value || runtime.showShopConfigLock(props.storeId)) return
  const list = Array.from(files)
  if (!list.length) return
  imageError.value = ''
  if (images.value.length + list.length > ceilingComposerPicture) {
    imageError.value = `最多 ${ceilingComposerPicture} 张图片，请先移除多余的图片`
    return
  }
  const context = generation
  addingImages.value = true
  try {
    for (const file of list) {
      const image = await toComposerPicture(file, file.name)
      if (context !== generation) return
      const next = [...images.value, image]
      const error = composerPictureFault(next, [])
      if (error) {
        imageError.value = error
        return
      }
      images.value = next
    }
  } catch (cause) {
    if (context !== generation) return
    imageError.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    if (context === generation) addingImages.value = false
  }
}
async function onPaste(event: ClipboardEvent) {
  const files = clipboardPicture(event.clipboardData)
  if (!files.length) return
  event.preventDefault()
  await addPicture(files)
}
async function onDrop(event: DragEvent) {
  await addPicture(clipboardPicture(event.dataTransfer))
}
function removeImage(id: string) {
  images.value = images.value.filter((image) => image.id !== id)
  imageError.value = ''
}
function wipePicture() {
  images.value = []
  imageError.value = ''
}
/** Shop/product changes invalidate both the visible transcript and any in-flight model result. */
function resetFrame() {
  generation++
  requestId++
  addingImages.value = false
  pending.value = false
  error.value = ''
  question.value = ''
  wipePicture()
  history.value = []
}
watch(() => [props.storeId, props.productId, props.session] as const, resetFrame, {
  flush: 'sync',
})
onBeforeUnmount(() => {
  generation++
  requestId++
})
function clearConversation() {
  wipePicture()
  history.value = []
}
function onQuestionEnter(event: KeyboardEvent) {
  if (
    event.shiftKey ||
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    event.isComposing ||
    event.keyCode === 229
  )
    return
  event.preventDefault()
  if (!event.repeat && runtime.available && props.storeId && !productIssue.value) void send()
}
async function send() {
  if (pending.value || addingImages.value) return
  if (!props.storeId || productIssue.value) {
    error.value = productIssue.value || '请先选择店铺'
    return
  }
  const text = question.value.trim()
  if (!text) return
  const ticket = ++requestId,
    storeId = props.storeId,
    selectedProduct = props.productId,
    currentGeneration = generation
  pending.value = true
  error.value = ''
  try {
    const problem = composerPictureFault(images.value, [])
    if (problem) {
      imageError.value = problem
      return
    }
    const affixed = images.value.map((image) => image.url)
    const result = await runtime.run({
      action: 'start-training',
      ...(storeId ? { storeId } : {}),
      values: {
        question: text,
        // Vue turns stored rows into reactive proxies; Electron's IPC structured clone
        // rejects them ("An object could not be cloned.") before the main process runs.
        history: history.value
          .slice(-20)
          .map((item) => ({ from: item.from, content: item.content })),
        ...(selectedProduct ? { productId: selectedProduct } : {}),
        ...(affixed.length ? { images: affixed } : {}),
      },
    })
    if (
      ticket !== requestId ||
      currentGeneration !== generation ||
      storeId !== props.storeId ||
      selectedProduct !== props.productId
    )
      return
    if (typeof result.data.reply !== 'string') throw new Error('模型未返回有效回复')
    history.value.push(
      { from: 'buyer', content: affixed.length ? `[图片] ${text}` : text },
      { from: 'seller', content: result.data.reply },
    )
    history.value = history.value.slice(-20)
    question.value = ''
    wipePicture()
  } catch (cause) {
    if (
      ticket === requestId &&
      currentGeneration === generation &&
      storeId === props.storeId &&
      selectedProduct === props.productId
    )
      error.value = (cause instanceof Error ? cause.message : String(cause)).replace(
        /^Error invoking remote method '[^']+': (?:Error: )?/,
        '',
      )
  } finally {
    if (ticket === requestId) pending.value = false
  }
}
</script>
<template>
  <RuntimePanel v-if="runtime.shopConfigSource(storeId)" class="knowledgeTrainingPanel" title="">
    <p>本店正在复用「{{ runtime.shopConfigSource(storeId)?.name }}」的基础设置。</p>
    <el-button @click="runtime.showShopConfigLock(storeId)">查看修改方式</el-button>
  </RuntimePanel>
  <RuntimePanel v-else class="knowledgeTrainingPanel" title="" :error="error">
    <div class="knowledge-training-products">
      <div class="trainingProductBar">
        <span class="trainingProductLabel">训练商品</span>
        <div
          class="trainingProductCurrent"
          :class="{ hasProduct: productId }"
          data-testid="training-product-current"
          :data-product-id="productId"
        >
          <ProductChoice
            v-if="selectedProduct"
            :title="productTitle(selectedProduct)"
            :subtitle="'商品 ID ' + selectedProduct.binding.productId"
            :asset-id="selectedThumbnail || undefined"
            :load-asset="loadAsset"
          />
          <span v-else>{{ productId || '不指定商品' }}</span>
        </div>
        <el-button
          type="primary"
          plain
          aria-haspopup="dialog"
          data-testid="training-product-picker"
          :disabled="pending || productLoading || !storeId"
          @click="openProductPicker"
          >{{ productId ? '更换商品' : '选择商品' }}</el-button
        >
        <el-button
          class="trainingClear"
          :disabled="pending || addingImages"
          @click="clearConversation"
        >
          清空模拟对话
        </el-button>
      </div>
      <p v-if="productIssue" class="knowledgeAlert error" role="alert">{{ productIssue }}</p>
      <p v-if="productLoading" class="knowledgeMuted">正在读取当前店铺全部商品…</p>
      <p v-else-if="productError" class="knowledgeAlert error" role="alert">
        {{ productError }}
        <button type="button" @click="emit('retryProducts')">重试读取</button>
      </p>
    </div>
    <el-dialog
      v-model="productPickerOpen"
      title="选择训练商品"
      width="min(760px, calc(100vw - 32px))"
      top="8vh"
      destroy-on-close
    >
      <el-input
        v-model="productSearch"
        aria-label="搜索训练商品"
        placeholder="搜索商品名称、商品 ID 或编码"
        clearable
      />
      <div class="trainingProductOptions" role="group" aria-label="可选商品">
        <button
          type="button"
          class="trainingProductOption trainingProductOptionGeneral"
          data-testid="training-product-general"
          :aria-pressed="!productId"
          @click="selectProduct('')"
        >
          不指定商品
        </button>
        <p v-if="!visibleProducts.length" class="trainingProductEmpty">
          {{ storeProducts.length ? '没有匹配的商品' : '当前店铺暂无商品' }}
        </p>
        <button
          v-for="row in visibleProducts"
          :key="row.binding.id"
          type="button"
          class="trainingProductOption"
          data-testid="training-product-option"
          :aria-pressed="row.binding.productId === productId"
          @click="selectProduct(row.binding.productId)"
        >
          <ProductChoice
            :title="productTitle(row)"
            :subtitle="
              ['商品 ID ' + row.binding.productId, productCode(row) && '编码 ' + productCode(row)]
                .filter(Boolean)
                .join(' · ')
            "
            :asset-id="thumbnailId(row) || undefined"
            :load-asset="loadAsset"
          />
          <span v-if="row.binding.productId === productId" class="trainingProductPicked">已选</span>
        </button>
      </div>
    </el-dialog>
    <section class="trainingChat" :aria-label="storeLabel + '模拟对话'">
      <div ref="transcript" class="trainingChatLog" role="log" aria-label="模拟对话">
        <p v-if="!history.length && !pending" class="trainingChatEmpty">
          输入一条买家消息开始测试。消息不会发给买家。
        </p>
        <div v-for="(item, index) in history" :key="index" :class="['runtimeMessage', item.from]">
          <b>{{ item.from === 'buyer' ? '你' : 'AI' }}</b>
          <div>{{ item.content }}</div>
        </div>
        <template v-if="pending">
          <div class="runtimeMessage buyer">
            <b>你</b>
            <div>{{ question.trim() }}</div>
          </div>
          <div class="runtimeMessage seller" role="status">
            <b>AI</b>
            <div>正在回复…</div>
          </div>
        </template>
      </div>
      <form class="runtimeForm trainingChatComposer" @submit.prevent="send">
        <div class="trainingInput" @dragover.prevent @drop.prevent="onDrop">
          <div v-if="images.length" class="trainingImagesList" aria-label="已添加图片">
            <figure v-for="(image, index) in images" :key="image.id">
              <img :src="image.url" :alt="`测试图片 ${index + 1}`" />
              <button
                type="button"
                :aria-label="`移除第 ${index + 1} 张测试图片`"
                :disabled="pending"
                @click="removeImage(image.id)"
              >
                ×
              </button>
            </figure>
          </div>
          <div class="trainingInputRow">
            <el-input
              v-model="question"
              type="textarea"
              :rows="2"
              placeholder="输入买家消息，可用 Ctrl+V 粘贴图片。Enter 发送，Shift + Enter 换行"
              @keydown.enter="onQuestionEnter"
              @paste="onPaste"
              aria-label="模拟买家问题"
              maxlength="2000"
              :disabled="pending"
            />
            <el-button
              type="primary"
              native-type="submit"
              :loading="pending"
              :disabled="
                !runtime.available ||
                !storeId ||
                !question.trim() ||
                Boolean(productIssue) ||
                addingImages
              "
            >
              发送
            </el-button>
          </div>
        </div>
        <p v-if="imageError" class="trainingImagesError" role="alert">{{ imageError }}</p>
        <p v-else-if="addingImages" class="trainingImagesStatus" role="status">正在处理图片…</p>
      </form>
    </section>
  </RuntimePanel>
</template>

<style scoped>
.knowledgeTrainingPanel {
  display: flex;
  flex-direction: column;
  min-height: 100%;
  gap: 12px;
  padding: 12px 4px 0;
  background: transparent;
}
.trainingProductBar,
.trainingProductCurrent,
.trainingProductOption {
  display: flex;
  align-items: center;
  gap: 12px;
}
.trainingProductBar {
  flex-wrap: wrap;
}
.trainingProductBar .trainingClear {
  flex: none;
  margin-inline-start: auto;
}
.trainingProductLabel {
  flex: none;
  font-weight: 600;
  color: #303133;
}
.trainingProductCurrent {
  min-width: 0;
  max-width: min(520px, 100%);
}
.trainingProductCurrent:not(.hasProduct) {
  color: var(--kmMuted, #606e80);
}
.trainingProductCurrent.hasProduct {
  min-height: 36px;
  padding: 6px 12px;
  border: 1px solid var(--kmBorder, #dfe6ef);
  border-radius: 8px;
  background: var(--kmCard, #fff);
}
.trainingProductCurrent > span {
  overflow-wrap: anywhere;
}
.trainingProductEmpty {
  color: var(--kmMuted, #606e80);
}
.trainingProductOptions {
  display: grid;
  gap: 6px;
  max-height: min(52dvh, 480px);
  overflow-y: auto;
  margin-top: 12px;
  padding: 2px;
}
.trainingProductOption {
  width: 100%;
  min-width: 0;
  padding: 8px 10px;
  text-align: left;
  color: var(--el-text-color-primary, #303133);
  border: 1px solid var(--kmBorder, #dfe6ef);
  border-radius: 8px;
  background: var(--kmCard, #fff);
  cursor: pointer;
}
.trainingProductOption:hover,
.trainingProductOption[aria-pressed='true'] {
  border-color: var(--el-color-primary, #2f5bde);
  background: var(--el-color-primary-light-9, #eef4ff);
}
.trainingProductOption:focus-visible {
  outline: 2px solid var(--el-color-primary, #2f5bde);
  outline-offset: -2px;
}
.trainingProductOptionGeneral {
  min-height: 38px;
}
.trainingProductPicked {
  flex: none;
  margin-inline-start: auto;
  color: var(--el-color-primary, #2f5bde);
}
.trainingProductEmpty {
  margin: 12px 8px;
}
.trainingChat {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 280px;
  min-width: 0;
  overflow: hidden;
  border: 1px solid #dfe6ef;
  border-radius: 12px;
  background: #fff;
}
.trainingChatLog {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  overflow-y: auto;
  padding: 16px;
}
.trainingChatEmpty {
  margin: auto;
  color: #606e80;
}
.trainingChatLog .runtimeMessage {
  width: fit-content;
  max-width: 86%;
  margin: 0;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.trainingChatLog .buyer {
  align-self: flex-end;
}
.trainingChatLog .seller {
  align-self: flex-start;
}
.trainingChatComposer.runtimeForm {
  flex: none;
  width: 100%;
  max-width: none;
  box-sizing: border-box;
  gap: 8px;
  margin: 0;
  padding: 12px 16px;
  border-top: 1px solid #e8edf3;
}
.trainingInput {
  display: grid;
  gap: 8px;
  min-width: 0;
}
.trainingInputRow {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: end;
  gap: 12px;
}
.trainingImagesList {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.trainingImagesList figure {
  position: relative;
  width: 68px;
  height: 68px;
  margin: 0;
  overflow: hidden;
  background: #fff;
  border: 1px solid #ebeef5;
  border-radius: 6px;
}
.trainingImagesList img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.trainingImagesList button {
  position: absolute;
  top: 0;
  right: 0;
  width: 22px;
  height: 22px;
  padding: 0;
  font-size: 14px;
  line-height: 20px;
  color: #909399;
  cursor: pointer;
  background: rgb(255 255 255 / 85%);
  border: 0;
  border-bottom-left-radius: 6px;
}
.trainingImagesList button:hover {
  color: #f56c6c;
}
.trainingImagesStatus,
.trainingImagesError {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
}
.trainingImagesStatus {
  color: #626d7a;
}
.trainingImagesError {
  color: #f56c6c;
}
</style>
