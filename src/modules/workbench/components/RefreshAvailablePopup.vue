<!-- UpdateAvailableDialog：保留还原样式标记，业务能力由模块服务逐步接入。 -->
<script setup lang="ts">
interface Props {
  modelValue?: boolean
}
import { notifyUnavailable } from '@/shared/ui/feedback'
import IconClose from '../../../UI/icons/GlyphShut.vue'
import IconPromotion from '../../../UI/icons/GlyphPromotion.vue'
import IconDocument from '../../../UI/icons/GlyphDocument.vue'
import IconConnection from '../../../UI/icons/GlyphConnection.vue'
import IconDataLine from '../../../UI/icons/GlyphPayloadRowLine.vue'
import IconInfoFilled from '../../../UI/icons/GlyphParticularFilled.vue'
import BrandMark from '../../../shared/ui/LabelMark.vue'
import { ref } from 'vue'
import { buildRefreshAvailablePopupDemo } from '../demo/RefreshAvailablePopup'
const demo = buildRefreshAvailablePopupDemo()
const __stub = notifyUnavailable
const closeOnClickModalItems = ref(demo.closeOnClickModalItems)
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
    class="updateAvailableDialog"
    width="560px"
    align-center=""
    :show-close="!1"
    :close-on-click-modal="!closeOnClickModalItems?.['dialogForce']"
    :close-on-press-escape="!closeOnClickModalItems?.['dialogForce']"
    :append-to-body="!0"
    data-v-9372a261=""
    ><button
      type="button"
      class="updateDialogClose"
      aria-label="关闭"
      @click="__stub('此操作')"
      data-v-9372a261=""
    >
      <el-icon size="16" data-v-9372a261=""
        ><component :is="IconClose" data-v-9372a261=""></component
      ></el-icon>
    </button>
    <div class="updateDialogBrand" data-v-9372a261="">
      <BrandMark size="md" subtitle="" data-v-9372a261=""></BrandMark>
    </div>
    <div class="updateDialogTitleRow" data-v-9372a261="">
      <h2 data-v-9372a261="">发现新版本</h2>
      <span class="updateNewBadge" data-v-9372a261="">NEW</span>
    </div>
    <div class="updateVersionRow" data-v-9372a261="">
      <span class="updateVersionPill" data-v-9372a261=""></span
      ><span class="updateVersionArrow" data-v-9372a261="">→</span
      ><span class="updateVersionPill updateVersionPillNext" data-v-9372a261=""></span>
    </div>
    <template v-if="props.modelValue"
      ><p class="updateForceTip" data-v-9372a261="">
        当前版本过低，必须更新后才能继续使用。
      </p></template
    >
    <div class="updateBody" data-v-9372a261="">
      <ul class="updateChangelog" data-v-9372a261="">
        <template :key="index" v-for="(item, index) in closeOnClickModalItems?.['changelog']"
          ><li data-v-9372a261="">
            <span class="updateChangeIcon" :data-tone="item?.['icon']" data-v-9372a261=""
              ><el-icon size="14" data-v-9372a261=""
                ><component
                  :is="
                    {
                      rocket: IconPromotion,
                      document: IconDocument,
                      flow: IconConnection,
                      chart: IconDataLine,
                    }?.[item?.['icon']] || IconPromotion
                  "
                  data-v-9372a261=""
                ></component></el-icon></span
            ><span data-v-9372a261="">{{ item?.['text'] }}</span>
          </li></template
        >
      </ul>
      <div class="updateMascot" aria-hidden="true" data-v-9372a261="">
        <img :src="src" alt="" data-v-9372a261="" /><i class="spark sparkA" data-v-9372a261=""></i
        ><i class="spark sparkB" data-v-9372a261=""></i
        ><i class="spark sparkC" data-v-9372a261=""></i>
      </div>
    </div>
    <div class="updateDialogFooter" data-v-9372a261="">
      <template v-if="closeOnClickModalItems?.['packageSizeLabel']"
        ><div class="updateMeta" data-v-9372a261="">
          <div class="updateSize" data-v-9372a261="">
            <el-icon size="14" data-v-9372a261=""
              ><component :is="IconInfoFilled" data-v-9372a261=""></component></el-icon
            ><span data-v-9372a261=""></span>
          </div></div
      ></template>
      <div class="updateActions" data-v-9372a261="">
        <button
          type="button"
          class="updateBtn updateBtnGhost"
          @click="__stub('此操作')"
          data-v-9372a261=""
        >
          稍后提醒</button
        ><button
          type="button"
          class="updateBtn updateBtnPrimary"
          @click="__stub('此操作')"
          data-v-9372a261=""
        >
          立即更新
        </button>
      </div>
    </div></el-dialog
  >
</template>
