<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { sourceFileLabel } from '../../../shared/knowledge/originLocatorTag'
import type { ExpertiseOriginLocator } from '../../../shared/contracts/expertise'
const props = defineProps<{
  assetId: string
  load: (id: string) => Promise<string>
  label?: string
  locator?: ExpertiseOriginLocator
  inline?: boolean
}>()
const image = ref(''),
  error = ref('')
const loading = ref(false)
const previewOpen = ref(false)
const closeButton = ref<HTMLButtonElement>()
let opener: HTMLElement | undefined
let haulSerial = 0
async function loadImage() {
  const serial = ++haulSerial
  loading.value = true
  error.value = ''
  try {
    const next = await props.load(props.assetId)
    if (serial === haulSerial) image.value = next
  } catch (cause) {
    if (serial === haulSerial) error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    if (serial === haulSerial) loading.value = false
  }
}
async function open(event: MouseEvent) {
  const target = event.currentTarget
  if (!image.value) await loadImage()
  if (!image.value) return
  opener = target instanceof HTMLElement ? target : undefined
  previewOpen.value = true
  await nextTick()
  closeButton.value?.focus({ preventScroll: true })
}
async function close() {
  previewOpen.value = false
  const target = opener
  opener = undefined
  await nextTick()
  if (target?.isConnected) target.focus({ preventScroll: true })
}
function imageFailed() {
  image.value = ''
  error.value = '图片无法显示，请重新读取'
}
// 内联预览只通过模块传入的受限资产服务读取；切换来源或卸载后丢弃迟到图片。
watch(
  () => [props.assetId, props.load, props.inline],
  () => {
    haulSerial++
    image.value = ''
    error.value = ''
    loading.value = false
    previewOpen.value = false
    if (props.inline) void loadImage()
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  haulSerial++
})
</script>
<template>
  <div v-if="inline" class="knowledgeInlineImage">
    <button
      v-if="image"
      type="button"
      class="inlineImageButton"
      :aria-label="`放大${label || '资料图片'}`"
      @click="open"
    >
      <img :src="image" :alt="label || '来源资料图片'" @error="imageFailed" />
      <span>点击放大</span>
    </button>
    <p v-else-if="loading" role="status">正在读取图片…</p>
    <template v-else>
      <p role="alert">{{ error || '图片暂不可用' }}</p>
      <button type="button" @click="loadImage">重新读取图片</button>
    </template>
  </div>
  <template v-else>
    <button type="button" :disabled="loading" @click="open">查看资料图片</button
    ><span v-if="error">{{ error }}</span>
  </template>
  <div v-if="previewOpen && image" class="sourceImagePreviewBackdrop" @click.self="close">
    <section
      class="sourceImagePreview"
      role="dialog"
      aria-modal="true"
      aria-label="来源图片预览"
      @keydown.esc.stop.prevent="close"
    >
      <header>
        <p>{{ label || '资料图片' }} · {{ locator ? sourceFileLabel(locator) : '只读预览' }}</p>
        <button ref="closeButton" type="button" @click="close">关闭图片</button>
      </header>
      <div class="sourceImagePreviewBody" tabindex="0" aria-label="图片滚动区域">
        <img :src="image" alt="来源资料原图或页面分块" />
      </div>
    </section>
  </div>
</template>

<style scoped>
.sourceImagePreviewBackdrop {
  position: fixed;
  inset: var(--titlebarHeight, 52px) 0 0;
  z-index: 40;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: #0f17244d;
}
.sourceImagePreview {
  display: flex;
  flex-direction: column;
  width: min(100%, 850px);
  max-height: 100%;
  min-height: 0;
  overflow: hidden;
  border-radius: 12px;
  background: #fff;
  box-shadow: 0 25px 80px #0f17244d;
}
.sourceImagePreview header {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid #dcdfe6;
}
.sourceImagePreview header p {
  min-width: 0;
  margin: 0;
  overflow-wrap: anywhere;
}
.sourceImagePreview header button {
  flex: none;
}
.sourceImagePreviewBody {
  min-height: 0;
  overflow: auto;
  padding: 12px 16px;
}
.sourceImagePreviewBody img {
  display: block;
  max-width: 100%;
  height: auto;
  margin: auto;
}

.knowledgeInlineImage {
  min-width: 0;
}
.inlineImageButton {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 100%;
  padding: 8px;
  background: #f5f7fb;
  border: 1px solid #e0e7f2;
  border-radius: 8px;
  cursor: zoom-in;
}
.inlineImageButton img {
  display: block;
  width: 100%;
  height: 190px;
  object-fit: contain;
}
.inlineImageButton span {
  margin-top: 6px;
  color: #62728b;
  font-size: 12px;
}
</style>
