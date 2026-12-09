<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type {
  ExpertiseAssemblyOutcome,
  MerchandiseReferencePicturePreview,
} from '../../../shared/contracts/expertiseAssembly'
import { productImageLocationLabel } from '../../../shared/knowledge/merchandiseReferencePicture'
import KnowledgeThumbnail from './ExpertiseThumbnail.vue'

const props = defineProps<{
  load: () => Promise<ExpertiseAssemblyOutcome['product-training-context']>
  loadAsset: (assetId: string) => Promise<string>
}>()
const content = ref('')
const placeholder = ref('正在读取发送上下文…')
const images = ref<MerchandiseReferencePicturePreview[]>([])
const imageStatus = ref('正在读取商品图片…')

onMounted(async () => {
  try {
    const result = await props.load()
    content.value = result.content
    images.value = result.images
    imageStatus.value = '暂无已保存的商品图片。'
    placeholder.value = '暂无可用于整理的商品原始资料。'
  } catch (cause) {
    placeholder.value = (cause instanceof Error ? cause.message : String(cause))
      .replace(/^Error invoking remote method '[^']*':\s*/, '')
      .replace(/^Error:\s*/, '')
    imageStatus.value = '暂时无法读取商品图片。'
  }
})
</script>

<template>
  <textarea
    class="knowledgeSendContextText"
    aria-label="发送给 AI 的商品整理上下文"
    :value="content"
    :placeholder="placeholder"
    readonly
    spellcheck="false"
  />
  <section class="knowledgeSendAttachments" aria-label="商品参考图">
    <h4>
      商品参考图<span v-if="images.length"> · {{ images.length }} 张</span>
    </h4>
    <p v-if="!images.length">{{ imageStatus }}</p>
    <template v-else>
      <p>整件整理发送上方文字。客服识图按商品和规格选用已审核的参考图。</p>
      <ul class="knowledgeReferenceImages">
        <li v-for="image in images" :key="image.assetId">
          <KnowledgeThumbnail :asset-id="image.assetId" :load="loadAsset" />
          <div>
            <div>
              {{ image.locations.map(productImageLocationLabel).join('、') || image.label }}
            </div>
          </div>
        </li>
      </ul>
    </template>
  </section>
</template>

<style scoped>
.knowledgeSendContextText {
  box-sizing: border-box;
  display: block;
  width: 100%;
  height: min(58vh, 640px);
  min-height: 200px;
  padding: 14px 16px;
  border: 1px solid var(--kmBorder, #dcdfe6);
  border-radius: 8px;
  background: #fafbfc;
  color: var(--km-ink, #263142);
  font: 13px/1.65 var(--font, sans-serif);
  resize: none;
}
.knowledgeSendAttachments {
  padding: 14px 16px;
  margin-top: 12px;
  border: 1px solid var(--kmBorder, #dcdfe6);
  border-radius: 8px;
}
.knowledgeSendAttachments h4,
.knowledgeSendAttachments p {
  margin: 0 0 8px;
}
.knowledgeReferenceImages {
  display: grid;
  gap: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}
.knowledgeReferenceImages li {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 0;
  overflow-wrap: anywhere;
  border-top: 1px solid var(--kmBorder, #dcdfe6);
}
</style>
