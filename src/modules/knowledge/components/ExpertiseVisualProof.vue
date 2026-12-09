<script setup lang="ts">
import type { KnowledgeVisualEvidence } from '../../../shared/contracts/expertiseProof'
import { sourceFileLabel } from '../../../shared/knowledge/originLocatorTag'
import KnowledgeSourceImage from './ExpertiseOriginPicture.vue'
defineProps<{ evidence: KnowledgeVisualEvidence; load: (id: string) => Promise<string> }>()
</script>
<template>
  <aside class="knowledgeCardBody">
    <b>
      {{
        evidence.kind === 'image-text'
          ? '图片文字依据'
          : evidence.kind === 'visual-relationship'
            ? '图示关系依据'
            : '商品图片描述'
      }}
      · 待人工复核
    </b>
    <p>{{ sourceFileLabel(evidence.locator) }}</p>
    <p v-if="evidence.kind === 'visual-relationship'">
      {{ evidence.from }} → {{ evidence.to }}：{{ evidence.observation }}
    </p>
    <p v-else-if="evidence.kind === 'image-text'">{{ evidence.quote }}</p>
    <p v-else>{{ evidence.imagePath }}：{{ evidence.description }}</p>
    <KnowledgeSourceImage
      :asset-id="evidence.imageAssetId"
      :load="load"
      :locator="evidence.locator"
      label="候选依据图片"
    />
    <p>对照图片核实后再发布；图示关系不代表未显示的功能、因果或操作承诺。</p>
  </aside>
</template>
