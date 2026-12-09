<script setup lang="ts">
import { computed, ref } from 'vue'
import { Goods, Link, Picture } from '@element-plus/icons-vue'
import type { NoticeLinkCardParticular } from './noticeLink'

const props = defineProps<{ card: NoticeLinkCardParticular & { photo?: boolean } }>()
const failedImages = ref(new Set<string>())
const image = computed(() => props.card.images.find((url) => !failedImages.value.has(url)))
</script>

<template>
  <div
    class="messageLinkCard"
    :class="{ messageLinkProduct: card.product, messageLinkPhoto: card.photo && image }"
  >
    <img
      v-if="image"
      :src="image"
      class="messageLinkImage"
      loading="lazy"
      referrerpolicy="no-referrer"
      :alt="card.photo ? card.title : ''"
      @error="failedImages.add(image)"
    />
    <span v-else class="messageLinkIcon" aria-hidden="true">
      <component :is="card.photo ? Picture : card.product ? Goods : Link" />
    </span>
    <div v-if="!card.photo || !image" class="messageLinkCopy">
      <strong>{{ card.title }}</strong>
      <span>{{ card.detail }}</span>
    </div>
  </div>
</template>

<style scoped>
.messageLinkCard {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 10px;
  padding: 12px 16px;
  border: 1px solid #dfe4ed;
  border-radius: 5px 14px 14px;
  box-shadow: 0 2px 5px #202c380a;
  background: white;
  color: #202c38;
  font-size: 15px;
  line-height: 1.55;
}
.messageLinkIcon {
  display: grid;
  place-items: center;
  flex: 0 0 34px;
  height: 34px;
  border-radius: 8px;
  color: #315bcc;
  background: #eaf0ff;
}
.messageLinkIcon svg {
  width: 18px;
}
.messageLinkProduct .messageLinkIcon,
.messageLinkImage {
  flex: 0 0 48px;
  width: 48px;
  height: 48px;
  border-radius: 8px;
}
.messageLinkImage {
  object-fit: cover;
}
.messageLinkPhoto .messageLinkImage {
  flex: 0 0 auto;
  width: auto;
  height: auto;
  max-width: min(280px, 100%);
  max-height: 240px;
  object-fit: contain;
}
.messageLinkCopy {
  display: grid;
  min-width: 0;
  gap: 2px;
  overflow-wrap: anywhere;
}
.messageLinkCopy span {
  color: #59697a;
  font-size: 12px;
}
</style>
