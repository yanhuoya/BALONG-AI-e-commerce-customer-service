<!-- ShopPicker：保留还原样式标记，业务能力由模块服务逐步接入。 -->
<script setup lang="ts">
import { notifyUnavailable } from '@/shared/ui/feedback'
import { ref, computed } from 'vue'
import { buildOutletPickerDemo } from '../demo/OutletPicker'
const demo = buildOutletPickerDemo()
interface Props {
  modelValue?: string
  shops?: { length: number }
  disabled?: boolean
  placeholder?: string
}
const props = withDefaults(defineProps<Props>(), {
  modelValue: '',
  shops: () => ({ length: 0 }),
  disabled: false,
  placeholder: '',
})
const __stub = notifyUnavailable

const isDiv = ref(demo.isDiv)
const input = ref(demo.input)
const style = ref(demo.style)
const online = computed(() => demo.online)
const src = computed(() => demo.src)
const rows = computed(() => demo.rows)
</script>

<template>
  <div :class="['shopPicker', { 'is-open': isDiv, 'is-off': props?.disabled }]" data-v-c9398f55="">
    <button
      type="button"
      class="shopPickerBtn"
      :disabled="props?.disabled"
      :title="props?.placeholder"
      aria-expanded="false"
      aria-haspopup="listbox"
      @click="__stub('此操作')"
      data-v-c9398f55=""
    >
      <template v-if="true"
        ><img
          class="shopPickerPlat"
          :src="src?.icon"
          :alt="src?.name"
          data-v-c9398f55="" /></template
      ><template v-else
        ><span class="shopPickerPlat shopPickerPlatEmpty" data-v-c9398f55="">店</span></template
      ><span class="shopPickerCopy" data-v-c9398f55=""
        ><strong data-v-c9398f55="">{{ props?.placeholder }}</strong
        ><template v-if="online"><em data-v-c9398f55=""></em></template></span
      ><span class="shopPickerCaret" data-v-c9398f55="">▾</span></button
    ><Teleport to="body" data-v-c9398f55=""
      ><template v-if="isDiv"
        ><div class="shopPickerDrop" role="listbox" :style="style" data-v-c9398f55="">
          <label class="shopPickerSearch" data-v-c9398f55=""
            ><span data-v-c9398f55="">⌕</span
            ><input
              v-show="input"
              @update:modelValue="__stub('此操作')"
              type="search"
              placeholder="搜索店铺或平台"
              autocomplete="off"
              data-v-c9398f55=""
          /></label>
          <div class="shopPickerList" data-v-c9398f55="">
            <template :key="entryIndex" v-for="(item, entryIndex) in rows"
              ><button
                type="button"
                :class="[
                  'shopPickerItem',
                  { 'is-on': String(item?.id) === String(props?.modelValue || '') },
                ]"
                role="option"
                aria-selected="false"
                @click="__stub('此操作')"
                data-v-c9398f55=""
              >
                <template v-if="false"
                  ><img class="shopPickerPlat" :src="''" :alt="''" data-v-c9398f55="" /></template
                ><template v-else
                  ><span
                    class="shopPickerPlat shopPickerPlatEmpty"
                    data-v-c9398f55=""
                  ></span></template
                ><span class="shopPickerCopy" data-v-c9398f55=""
                  ><strong data-v-c9398f55="">{{ item?.name }}</strong
                  ><em data-v-c9398f55=""></em></span
                ><span
                  :class="['shopPickerStatus', item?.online ? 'is-on' : 'is-off']"
                  data-v-c9398f55=""
                  >{{ item?.online ? '已登录' : '未登录' }}</span
                >
              </button></template
            >
            <p class="shopPickerEmpty" data-v-c9398f55="">没有符合条件的店铺</p>
          </div>
        </div></template
      ></Teleport
    >
  </div>
</template>
