<!-- RuntimeDownloadToast：保留还原样式标记，业务能力由模块服务逐步接入。 -->
<script setup lang="ts">
import { notifyUnavailable } from '@/shared/ui/feedback'
import { ref, computed } from 'vue'
import { buildEngineDownloadToastDemo } from '../demo/EngineDownloadToast'
const demo = buildEngineDownloadToastDemo()
const __stub = notifyUnavailable
const span = computed(() => demo.span)
const isTemplate = computed(() => demo.isTemplate)
const style = computed(() => demo.style)
const isTemplateSummary = computed(() => demo.isTemplateSummary)
const runtimeDownloadToast__body = computed(() => demo.runtimeDownloadToast__body)
const displayText = ref(demo.displayText)
</script>

<template>
  <displayText name="runtime-toast" data-v-8625dcba=""
    ><template v-if="false"
      ><div class="runtimeDownloadToast" role="status" aria-live="polite" data-v-8625dcba="">
        <span
          :class="['runtimeDownloadToastIcon', { error: span === 'error', done: span === 'done' }]"
          data-v-8625dcba=""
          >{{ span === 'error' ? '!' : span === 'done' ? '✓' : 'i' }}</span
        >
        <div class="runtimeDownloadToastBody" data-v-8625dcba="">
          <p class="runtimeDownloadToastMsg" data-v-8625dcba="">
            {{ runtimeDownloadToast__body }}
          </p>
          <template v-if="isTemplate"
            ><div class="runtimeDownloadToastBar" data-v-8625dcba="">
              <i :style="{ width: style + '%' }" data-v-8625dcba=""></i></div></template
          ><template v-if="isTemplateSummary"
            ><div class="runtimeDownloadToastDetail" data-v-8625dcba="">
              {{ isTemplateSummary }}
            </div></template
          >
        </div>
        <button
          type="button"
          class="runtimeDownloadToastClose"
          aria-label="关闭"
          @click="__stub('此操作')"
          data-v-8625dcba=""
        >
          ×
        </button>
      </div></template
    ></displayText
  >
</template>
