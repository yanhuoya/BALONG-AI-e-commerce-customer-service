<script setup lang="ts">
import type { KnowledgeOcrPreview } from '../../../shared/contracts/expertiseAssembly'
import KnowledgeThumbnail from './ExpertiseThumbnail.vue'
import KnowledgeSourceImage from './ExpertiseOriginPicture.vue'
defineProps<{ preview: KnowledgeOcrPreview; loadAsset(id: string): Promise<string> }>()
defineEmits<{ close: [] }>()
</script>
<template>
  <div class="knowledgeModalBackdrop">
    <section class="knowledgeModal" role="dialog" aria-modal="true" aria-label="图片文字识别结果">
      <h2>图片文字识别结果</h2>
      <p>
        本机识别 {{ preview.images }} 张图片、{{ preview.items.length }} 个分块，共
        {{ preview.characters }} 字。OCR可能误读，须结合原图审核；尚未生成或发布知识。
      </p>
      <div class="ocrItems">
        <article
          v-for="item in preview.items"
          :key="item.sourceId + ':' + item.tileAssetId + ':' + item.image"
        >
          <KnowledgeThumbnail :asset-id="item.tileAssetId" :load="loadAsset" />
          <div>
            <b>图片 {{ item.image }} · 分块 {{ item.tile }}</b>
            <KnowledgeSourceImage
              :asset-id="item.tileAssetId"
              :load="loadAsset"
              :locator="{ image: item.image, tile: item.tile }"
              label="OCR依据分块"
            />
            <pre>{{ item.text || '未识别到可读文字；不代表图片没有商品信息。' }}</pre>
          </div>
        </article>
      </div>
      <footer><button @click="$emit('close')">关闭</button></footer>
    </section>
  </div>
</template>
<style scoped>
.ocrItems {
  max-height: 55vh;
  overflow: auto;
}
.ocrItems article {
  display: flex;
  gap: 16px;
  padding: 12px 0;
  border-bottom: 1px solid #e2e8f0;
}
.ocrItems article > div {
  min-width: 0;
}
.ocrItems pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font: inherit;
}
</style>
