<script setup lang="ts">
import type { AnswerPhotoCondition } from '../contracts/assess'
import { productImageLocationLabel } from '../knowledge/merchandiseReferencePicture'

defineProps<{ photos: AnswerPhotoCondition[] }>()
const statusText = { pending: '待发送', sent: '已发送', 'not-sent': '未发送' }
</script>

<template>
  <ul class="replyPhotoList">
    <li v-for="(photo, index) in photos" :key="index">
      <strong>{{ photo.kind === 'buyer' ? '买家照片' : '商品参考图' }}</strong>
      <span>{{ photo.label }}</span>
      <span v-if="photo.locations?.length">{{
        photo.locations.map(productImageLocationLabel).join('、')
      }}</span>
      <time v-if="photo.at">{{ new Date(photo.at).toLocaleTimeString('zh-CN') }}</time>
      <span class="replyPhotoStatus">{{ statusText[photo.status] }}</span>
    </li>
  </ul>
</template>

<style scoped>
.replyPhotoList {
  display: grid;
  gap: 6px;
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
}
.replyPhotoList li {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
  overflow-wrap: anywhere;
}
.replyPhotoList time,
.replyPhotoStatus {
  color: #566478;
}
</style>
