<!-- UpdateDownloadDialog：保留还原样式标记，业务能力由模块服务逐步接入。 -->
<script setup lang="ts">
interface Props {
  modelValue?: boolean
}
import { notifyUnavailable } from '@/shared/ui/feedback'
import IconClose from '../../../UI/icons/GlyphShut.vue'
import IconWarningFilled from '../../../UI/icons/GlyphWarningFilled.vue'
import IconOdometer from '../../../UI/icons/GlyphOdometer.vue'
import IconClock from '../../../UI/icons/GlyphClock.vue'
import BrandMark from '../../../shared/ui/LabelMark.vue'
import { ref, computed } from 'vue'
import { buildRefreshDownloadPopupDemo } from '../demo/RefreshDownloadPopup'
const demo = buildRefreshDownloadPopupDemo()
const __stub = notifyUnavailable
const closeOnPressEscape = ref(demo.closeOnPressEscape)
const style = computed(() => demo.style)
const updateDownloadBrand = computed(() => demo.updateDownloadBrand)
const updateDownloadBarFill = computed(() => demo.updateDownloadBarFill)
const src = ref(demo.src)

const props = withDefaults(defineProps<Props>(), { modelValue: false })

const emit = defineEmits<{
  'update:modelValue': [visible: boolean]
  'update:enterToSend': [enabled: boolean]
  'update:clearAfterSend': [enabled: boolean]
}>()
</script>

<template>
  <el-dialog
    :model-value="props.modelValue"
    @update:modelValue="emit('update:modelValue', $event)"
    class="updateDownloadDialog"
    width="520px"
    align-center=""
    :show-close="!1"
    :close-on-click-modal="!1"
    :close-on-press-escape="
      !closeOnPressEscape?.['dialogForce'] && closeOnPressEscape?.['downloadPhase'] !== 'installing'
    "
    :append-to-body="!0"
    data-v-ca527da7=""
    ><template v-if="props.modelValue"
      ><button
        type="button"
        class="updateDownloadClose"
        aria-label="关闭"
        @click="__stub('此操作')"
        data-v-ca527da7=""
      >
        <el-icon size="16" data-v-ca527da7=""
          ><component :is="IconClose" data-v-ca527da7=""></component
        ></el-icon></button
    ></template>
    <div class="updateDownloadBrand" data-v-ca527da7="">
      <BrandMark size="md" subtitle="" data-v-ca527da7=""></BrandMark>
    </div>
    <h3 data-v-ca527da7="">{{ updateDownloadBrand }}</h3>
    <template v-if="closeOnPressEscape?.['downloadPhase'] === 'error'"
      ><div class="updateDownloadError" data-v-ca527da7="">
        <el-icon size="28" data-v-ca527da7=""
          ><component :is="IconWarningFilled" data-v-ca527da7=""></component
        ></el-icon>
        <p data-v-ca527da7="">
          {{ closeOnPressEscape?.['downloadError'] || '下载失败，请稍后重试。' }}
        </p>
      </div>
      <div class="updateDownloadActions" data-v-ca527da7="">
        <button
          type="button"
          class="updateBtn updateBtnPrimary"
          @click="__stub('此操作')"
          data-v-ca527da7=""
        >
          重试下载</button
        ><button
          type="button"
          class="updateBtn updateBtnGhost"
          @click="emit('update:modelValue', false)"
          data-v-ca527da7=""
        >
          关闭
        </button>
      </div></template
    ><template v-else
      ><div class="updateDownloadMain" data-v-ca527da7="">
        <div class="update-download-progress-block" data-v-ca527da7="">
          <div class="updateDownloadPercent" data-v-ca527da7="">{{ style }}</div>
          <div class="updateDownloadBar" data-v-ca527da7="">
            <div class="updateDownloadBarFill" :style="{ width: style }" data-v-ca527da7=""></div>
          </div>
          <p class="updateDownloadBytes" data-v-ca527da7="">{{ updateDownloadBarFill }}</p>
        </div>
        <div class="updateDownloadMascot" aria-hidden="true" data-v-ca527da7="">
          <img :src="src" alt="" data-v-ca527da7="" /><i class="spark sparkA" data-v-ca527da7=""></i
          ><i class="spark sparkB" data-v-ca527da7=""></i>
        </div>
      </div>
      <div class="updateDownloadStats" data-v-ca527da7="">
        <div class="updateDownloadStat" data-v-ca527da7="">
          <el-icon size="16" data-v-ca527da7=""
            ><component :is="IconOdometer" data-v-ca527da7=""></component
          ></el-icon>
          <div data-v-ca527da7="">
            <span data-v-ca527da7="">下载速度</span
            ><strong data-v-ca527da7="">{{ closeOnPressEscape?.['downloadSpeedLabel'] }}</strong>
          </div>
        </div>
        <div class="updateDownloadStat" data-v-ca527da7="">
          <el-icon size="16" data-v-ca527da7=""
            ><component :is="IconClock" data-v-ca527da7=""></component
          ></el-icon>
          <div data-v-ca527da7="">
            <span data-v-ca527da7="">预计剩余时间</span
            ><strong data-v-ca527da7="">{{ closeOnPressEscape?.['downloadEtaLabel'] }}</strong>
          </div>
        </div>
      </div>
      <div class="updateDownloadActions" data-v-ca527da7="">
        <template
          v-if="
            closeOnPressEscape?.['downloadPhase'] === 'downloading' &&
            !closeOnPressEscape?.['dialogForce']
          "
          ><button
            type="button"
            class="updateBtn updateBtnGhost"
            @click="emit('update:modelValue', false)"
            data-v-ca527da7=""
          >
            取消下载
          </button></template
        ><template v-else-if="closeOnPressEscape?.['downloadPhase'] === 'installing'"
          ><p class="updateDownloadHint" data-v-ca527da7="">
            下载完成，正在自动启动安装…
          </p></template
        >
      </div></template
    ></el-dialog
  >
</template>
