<script setup lang="ts">
import { ref } from 'vue'
import BrandMark from './LabelMark.vue'
import IconMinus from '../../UI/icons/GlyphMinus.vue'
import IconFullScreen from '../../UI/icons/GlyphFullScreen.vue'
import IconClose from '../../UI/icons/GlyphShut.vue'
import { getDesktop } from '@/shared/platform/desktop'

const desktop = getDesktop()
const error = ref('')
async function windowAction(action: 'minimize' | 'toggleMaximize' | 'close') {
  if (!desktop.isElectron) return
  error.value = ''
  try {
    await desktop[action]()
  } catch {
    error.value = '窗口操作失败，请重试。'
  }
}
</script>
<template>
  <div class="appWindowBarShell">
    <header class="appWindowBar" data-window-drag @dblclick.self="windowAction('toggleMaximize')">
      <BrandMark size="md" />
      <nav data-no-drag aria-label="页面导航"><slot /></nav>
      <div class="appWindowDrag" aria-hidden="true" @dblclick="windowAction('toggleMaximize')" />
      <div v-if="desktop.isElectron" class="appNativeControls" data-no-drag>
        <button aria-label="最小化" title="最小化" @click="windowAction('minimize')">
          <IconMinus />
        </button>
        <button
          aria-label="最大化或还原"
          title="最大化或还原"
          @click="windowAction('toggleMaximize')"
        >
          <IconFullScreen />
        </button>
        <button class="close" aria-label="关闭" title="关闭" @click="windowAction('close')">
          <IconClose />
        </button>
      </div>
    </header>
    <p v-if="error" role="alert" class="appWindowError">{{ error }}</p>
  </div>
</template>
<style scoped>
.appWindowBarShell {
  position: sticky;
  top: 0;
  z-index: 10;
  background: #fff;
}
.appWindowBar {
  min-height: 64px;
  display: flex;
  align-items: center;
  gap: 24px;
  padding-left: 24px;
  border-bottom: 1px solid #dce8fb;
}
nav {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  -webkit-app-region: no-drag;
}
.appWindowDrag {
  flex: 1;
  align-self: stretch;
}
.appNativeControls {
  display: flex;
  align-self: stretch;
  -webkit-app-region: no-drag;
}
.appNativeControls button {
  width: 46px;
  border: 0;
  background: none;
  cursor: pointer;
  color: #60738d;
}
.appNativeControls svg {
  width: 16px;
  height: 16px;
}
.appNativeControls button:hover {
  background: #edf5ff;
}
.appNativeControls .close:hover {
  color: #fff;
  background: #dd4a4a;
}
.appWindowError {
  margin: 0;
  padding: 8px 24px;
  color: #b42318;
}
@media (max-width: 700px) {
  .appWindowBar {
    gap: 12px;
    padding-left: 12px;
  }
}
</style>
