<!-- GoodsEditDialog：保留还原样式标记，业务能力由模块服务逐步接入。 -->
<script setup lang="ts">
import { notifyUnavailable } from '@/shared/ui/feedback'
import { computed } from 'vue'
import { buildGoodsEditPopupDemo } from '../demo/GoodsEditPopup'
const demo = buildGoodsEditPopupDemo()
interface Props {
  modelValue?: boolean
  shopName?: string
  batchCount?: number
  name?: string
  detail?: string
}
const props = withDefaults(defineProps<Props>(), {
  modelValue: false,
  shopName: '',
  batchCount: 0,
  name: '',
  detail: '',
})
const __stub = notifyUnavailable
const geHead = computed(() => demo.geHead)
const value = computed(() => demo.value)
const isGeEditor = computed(() => demo.isGeEditor)
const span = computed(() => demo.span)

const emit = defineEmits<{
  'update:modelValue': [visible: boolean]
  'update:enterToSend': [enabled: boolean]
  'update:clearAfterSend': [enabled: boolean]
}>()
</script>

<template>
  <Teleport to="body"
    ><template v-if="props.modelValue"
      ><div class="shopManage shopPortalRoot">
        <div class="mask" @click="emit('update:modelValue', false)"></div>
        <div
          class="modal modalGoodsEdit"
          role="dialog"
          aria-modal="true"
          aria-labelledby="goodsEditTitle"
          @click="__stub('此操作')"
        >
          <header class="geHead">
            <div class="geHeadMeta">
              <strong id="goodsEditTitle">商品知识配置</strong
              ><span class="geShopPill">{{ geHead }}</span>
            </div>
            <button
              type="button"
              class="geClose"
              aria-label="关闭"
              title="关闭"
              @click="emit('update:modelValue', false)"
            >
              ×
            </button>
          </header>
          <div class="geBody">
            <div class="geTopbar">
              <label class="geTitleRow"
                ><span>商品标题<em>只读</em></span
                ><input type="text" :value="value" maxlength="200" readonly disabled
              /></label>
            </div>
            <div class="geEditor">
              <div class="geEditorHd">
                <strong>商品详情知识库</strong
                ><span :class="['geCount', span]"
                  ><b>{{ isGeEditor }}</b
                  >{{ ' / ' + 3000 }}</span
                >
              </div>
              <textarea
                :value="props?.detail"
                rows="16"
                maxlength="3000"
                placeholder="填写商品知识库内容，供 AI 接待调用…"
                @input="__stub('此操作')"
              ></textarea>
            </div>
          </div>
          <footer class="geFoot">
            <button class="btn btnGhost" type="button" @click="emit('update:modelValue', false)">
              取消</button
            ><button class="btn btnPrimary" type="button" @click="__stub('此操作')">
              保存配置
            </button>
          </footer>
        </div>
      </div></template
    ></Teleport
  >
</template>
