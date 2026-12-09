<!-- EnvHealthBanner：保留还原样式标记，业务能力由模块服务逐步接入。 -->
<script setup lang="ts">
import { notifyUnavailable } from '@/shared/ui/feedback'
import { ref, computed } from 'vue'
import { buildEnvVitalityBannerDemo } from '../demo/EnvVitalityBanner'
const demo = buildEnvVitalityBannerDemo()
const __stub = notifyUnavailable
const missing = ref(demo.missing)
const isTemplate = computed(() => demo.isTemplate)
const div = computed(() => demo.div)
const envHealthBanner__mark = computed(() => demo.envHealthBanner__mark)
const envHealthBanner__body = computed(() => demo.envHealthBanner__body)
const envHealthBanner__action = computed(() => demo.envHealthBanner__action)
const isTemplateSummary = computed(() => demo.isTemplateSummary)
</script>

<template>
  <template v-if="isTemplate"
    ><div :class="['envHealthBanner', div]" role="status" data-v-cdeeb7c1="">
      <span class="envHealthBannerMark" data-v-cdeeb7c1="">!</span>
      <div class="envHealthBannerBody" data-v-cdeeb7c1="">
        <strong data-v-cdeeb7c1="">{{ envHealthBanner__mark }}</strong>
        <p data-v-cdeeb7c1="">{{ envHealthBanner__body }}</p>
        <template v-if="missing?.['repairError']"
          ><p class="envHealthBannerErr" data-v-cdeeb7c1="">
            {{ missing?.['repairError'] }}
          </p></template
        >
      </div>
      <div class="envHealthBannerActs" data-v-cdeeb7c1="">
        <template v-if="isTemplateSummary"
          ><button
            type="button"
            class="envHealthBannerAction"
            :disabled="missing?.['repairing']"
            @click="__stub('此操作')"
            data-v-cdeeb7c1=""
          >
            {{ envHealthBanner__action }}
          </button></template
        ><button
          type="button"
          class="envHealthBannerClose"
          aria-label="关闭"
          @click="__stub('此操作')"
          data-v-cdeeb7c1=""
        >
          ×
        </button>
      </div>
    </div></template
  >
</template>
