<script setup lang="ts">
import logo from '@/UI/images/balong-logo.png'
import { productName } from '../label'
withDefaults(defineProps<{ subtitle?: string; size?: string }>(), { subtitle: '', size: 'md' })
</script>
<template>
  <div :class="['brandMark', 'brand-mark--' + size]" :aria-label="productName">
    <div class="brandMarkIcons">
      <img class="brandMarkIcon brandMarkIconPrimary" :src="logo" :alt="productName" />
    </div>
    <div class="brandMarkCopy">
      <strong>{{ productName }}</strong
      ><span v-if="subtitle">{{ subtitle }}</span>
    </div>
  </div>
</template>
