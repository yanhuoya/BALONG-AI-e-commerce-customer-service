<script setup lang="ts">
import AppActionButton from '@/shared/ui/AppActionButton.vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ElDropdown, ElDropdownItem, ElDropdownMenu } from 'element-plus'
import type { DropdownInstance } from 'element-plus'
import IconClose from '../../../UI/icons/GlyphShut.vue'
import IconDocument from '../../../UI/icons/GlyphDocument.vue'
import IconMonitor from '../../../UI/icons/GlyphWatch.vue'
import IconSetting from '../../../UI/icons/GlyphPreference.vue'
import type { OnsiteShop } from '@/shared/contracts/backend'
import { canOpenStoreBackend } from '@/shared/contracts/merchantWeb'
import { simPlatformId } from '@/shared/contracts/simulation'
import { platformBrand } from '../../../shared/ui/platformLabel'

const props = defineProps<{
  shop: OnsiteShop
  selected?: boolean
  busy?: boolean
  onboardingPending?: boolean
  pauseReason?: string
}>()
const emit = defineEmits<{
  open: []
  toggleAi: []
  showPauseReason: []
  sendMode: [mode: 'review' | 'auto']
  onboarding: []
  setup: []
  importKnowledge: []
  settings: []
  backend: []
  close: []
}>()
const dropdown = ref<DropdownInstance>()
const menuOpen = ref(false)
const platform = computed(() => platformBrand(props.shop.platform))
const displayName = computed(
  () => props.shop.storeName.trim() || platform.value.label + '店铺（待识别）',
)
const online = computed(() => props.shop.runtime.online)
const loggedIn = computed(
  () => props.shop.runtime.authenticated === true && !props.shop.runtime.identityError,
)
const hasPlatformLogin = computed(() => props.shop.platform !== simPlatformId)
const needsLogin = computed(() => hasPlatformLogin.value && !loggedIn.value)
const status = computed(() =>
  !props.pauseReason && !props.shop.aiEnabled && props.shop.aiRestore?.desiredEnabled
    ? props.shop.aiRestore.status === 'failed'
      ? 'AI 待核对'
      : props.shop.aiRestore.status === 'restoring'
        ? '正在恢复 AI'
        : '等待恢复 AI'
    : online.value
      ? '在线'
      : !props.shop.runtime.open
        ? '未打开'
        : loggedIn.value
          ? '连接中'
          : '离线',
)
const error = computed(
  () =>
    props.shop.runtime.identityError ||
    props.shop.runtime.lastError ||
    props.shop.runtime.collectionError ||
    (!props.shop.aiEnabled && props.shop.aiRestore?.status === 'failed'
      ? props.shop.aiRestore.message
      : '') ||
    '',
)
type MenuCommand =
  | 'setup'
  | 'importKnowledge'
  | 'settings'
  | 'backend'
  | 'close'
  | 'review'
  | 'auto'
const menu = [
  { command: 'setup', label: '基础设置', icon: IconSetting },
  { command: 'importKnowledge', label: '知识库', icon: IconDocument },
  { command: 'backend', label: '店铺后台', icon: IconMonitor },
  { command: 'close', label: '关闭并退出登录', icon: IconClose },
] as const
function closeMenu() {
  dropdown.value?.handleClose()
}
function openShop() {
  if (!props.busy) emit('open')
}
function command(value: MenuCommand) {
  if (props.busy) return
  switch (value) {
    case 'setup':
      emit('setup')
      break
    case 'importKnowledge':
      emit('importKnowledge')
      break
    case 'settings':
      emit('settings')
      break
    case 'backend':
      emit('backend')
      break
    case 'close':
      emit('close')
      break
    case 'review':
    case 'auto':
      emit('sendMode', value)
      break
  }
}
function keyboard(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.stopPropagation()
    closeMenu()
  } else if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
    event.preventDefault()
    event.stopPropagation()
    if (!props.busy) dropdown.value?.handleOpen()
  } else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    event.stopPropagation()
    openShop()
  }
}
watch(() => [props.shop.id, props.selected, props.busy], closeMenu)
onBeforeUnmount(closeMenu)
</script>

<template>
  <ElDropdown
    ref="dropdown"
    class="storeSidebarDropdown"
    trigger="contextmenu"
    placement="bottom-end"
    :disabled="busy"
    :show-timeout="0"
    :hide-timeout="0"
    :popper-options="{
      modifiers: [{ name: 'flip', options: { fallbackPlacements: ['top-end'] } }],
    }"
    @command="command"
    @visible-change="menuOpen = $event"
  >
    <div class="storeSidebarTrigger" tabindex="-1">
      <article
        class="storeSidebarCard"
        :class="{ selected, busy }"
        :data-store="shop.id"
        role="button"
        tabindex="0"
        :title="needsLogin && !busy ? '点击登录' : undefined"
        :aria-label="needsLogin ? `点击登录${displayName}` : `打开${displayName}工作台`"
        :aria-pressed="Boolean(selected)"
        :aria-disabled="Boolean(busy)"
        @click="openShop"
        @keydown="keyboard"
      >
        <img v-if="platform.icon" class="platformLogo" :src="platform.icon" :alt="platform.label" />
        <span v-else class="platformPlaceholder" aria-hidden="true">店</span>
        <div class="storeInformation">
          <div class="storeTitleRow">
            <span class="storeName" :title="needsLogin ? undefined : displayName">{{
              displayName
            }}</span>
            <button
              type="button"
              class="storeMore"
              title="更多操作，也可右键店铺卡片"
              :aria-label="displayName + '的更多操作'"
              aria-haspopup="menu"
              :aria-expanded="menuOpen"
              :disabled="busy"
              @click.stop="menuOpen ? closeMenu() : dropdown?.handleOpen()"
              @keydown.enter.stop
              @keydown.space.stop
            >
              ⋯
            </button>
            <button
              type="button"
              class="storeAiSwitch"
              :class="{ enabled: shop.aiEnabled }"
              role="switch"
              :aria-checked="shop.aiEnabled"
              :title="pauseReason || shop.aiRestore?.message"
              :aria-label="`${shop.aiEnabled ? '关闭' : shop.aiRestore?.desiredEnabled && ['waiting', 'restoring'].includes(shop.aiRestore.status) ? '取消恢复' : '开启'}${displayName} AI`"
              :disabled="busy"
              @click.stop="!busy && emit('toggleAi')"
              @keydown.stop
            >
              <span class="switchThumb" /><span class="switchLabel">AI</span>
            </button>
          </div>
          <div class="storeStatusRow">
            <span class="storeStatus" :class="{ online }"
              ><i /><span>{{ status }}</span></span
            >
            <span v-if="!platform.icon" class="platformLabel">{{ platform.label }}</span>
            <span v-if="hasPlatformLogin" class="storeLogin" :class="{ loginAction: needsLogin }">{{
              loggedIn ? '已登录' : '点击登录'
            }}</span>
            <span class="sendMode">{{ shop.sendMode === 'auto' ? '自动发送' : '审核发送' }}</span>
          </div>
          <button
            v-if="pauseReason && online"
            type="button"
            class="storeAiPaused"
            :title="pauseReason"
            @click.stop="emit('showPauseReason')"
            @keydown.stop
          >
            AI 已暂停 · 查看原因
          </button>
          <span v-else-if="error" class="storeError" :title="error">{{ error }}</span>
          <AppActionButton
            v-if="onboardingPending"
            plain
            stretch
            size="small"
            class="storeOnboarding"
            :aria-label="displayName + '，新手引导未完成，继续引导'"
            :disabled="busy"
            @click.stop="emit('onboarding')"
            @keydown.stop
          >
            新手引导未完成 · 继续 <span aria-hidden="true">›</span>
          </AppActionButton>
        </div>
      </article>
    </div>
    <template #dropdown>
      <ElDropdownMenu class="storeSidebarMenu" @keydown.esc="closeMenu">
        <ElDropdownItem
          v-for="item in menu"
          :key="item.command"
          :command="item.command"
          :disabled="busy || (item.command === 'backend' && !canOpenStoreBackend(shop))"
          :divided="item.command === 'close'"
          :class="{ closeItem: item.command === 'close' }"
        >
          <span class="menuIcon" aria-hidden="true"><component :is="item.icon" /></span>
          {{ item.label }}
        </ElDropdownItem>
        <ElDropdownItem
          command="review"
          :disabled="busy"
          divided
          :class="{ modeSelected: shop.sendMode !== 'auto' }"
        >
          <span class="menuIcon" aria-hidden="true">{{ shop.sendMode !== 'auto' ? '✓' : '' }}</span
          >审核发送
        </ElDropdownItem>
        <ElDropdownItem
          command="auto"
          :disabled="busy"
          :class="{ modeSelected: shop.sendMode === 'auto' }"
        >
          <span class="menuIcon" aria-hidden="true">{{ shop.sendMode === 'auto' ? '✓' : '' }}</span
          >自动发送
        </ElDropdownItem>
      </ElDropdownMenu>
    </template>
  </ElDropdown>
</template>

<style scoped>
.storeSidebarDropdown,
.storeSidebarTrigger {
  display: block;
  width: 100%;
  min-width: 0;
}
.storeSidebarCard {
  box-sizing: border-box;
  position: relative;
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 72px;
  padding: 11px 10px 11px 12px;
  border: 1px solid transparent;
  border-left: 3px solid transparent;
  border-radius: 7px;
  color: #25344c;
  cursor: pointer;
  text-align: left;
  background: transparent;
}
.storeSidebarCard:hover {
  background: #f1f5ff;
}
.storeSidebarCard.selected {
  border-color: #e0e8fc;
  border-left-color: #3478fa;
  background: #eaf0fd;
}
.storeSidebarCard:focus-visible {
  outline: 2px solid #3478fa;
  outline-offset: -2px;
}
.storeSidebarCard.busy {
  cursor: progress;
  opacity: 0.65;
}
.storeOnboarding {
  margin-top: 6px;
}
.platformLogo,
.platformPlaceholder {
  width: 43px;
  height: 43px;
  flex: 0 0 43px;
  object-fit: contain;
  border-radius: 9px;
}
.platformPlaceholder {
  display: grid;
  place-items: center;
  background: #dfeaff;
  color: #3478fa;
  font-size: 22px;
}
.storeInformation {
  flex: 1;
  min-width: 0;
}
.storeTitleRow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
}
.storeName {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 600;
  line-height: 22px;
}
.storeMore {
  flex: 0 0 24px;
  height: 24px;
  margin-left: auto;
  padding: 0;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: #52627a;
  font-size: 18px;
  cursor: pointer;
}
.storeMore:hover,
.storeMore:focus-visible {
  background: #dce6ff;
  color: #2453e8;
}
.storeAiSwitch {
  display: flex;
  flex: 0 0 30px;
  align-items: center;
  justify-content: space-between;
  width: 30px;
  height: 16px;
  padding: 1px 3px 1px 1px;
  border: 0;
  border-radius: 9px;
  background: #dce2ec;
  color: #8493a9;
  cursor: pointer;
}
.switchThumb {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: white;
  box-shadow: 0 1px 3px #9aabc4;
}
.switchLabel {
  font-size: 8px;
  line-height: 1;
}
.storeAiSwitch.enabled {
  background: #3478fa;
  color: white;
  flex-direction: row-reverse;
  padding: 1px 1px 1px 3px;
}
.storeAiSwitch:disabled {
  cursor: progress;
}
.storeStatusRow {
  display: flex;
  align-items: center;
  gap: 6px;
  color: #8a9ab2;
  font-size: 11px;
  line-height: 19px;
}
.storeStatus {
  display: inline-flex;
  min-width: 0;
  align-items: center;
  gap: 4px;
  color: #8a9ab2;
}
.storeStatus i {
  width: 5px;
  height: 5px;
  flex: 0 0 5px;
  border-radius: 50%;
  background: #a9b4c5;
}
.storeStatus.online {
  color: #3478fa;
}
.storeStatus.online i {
  background: #3478fa;
}
.storeLogin {
  color: #52627a;
  white-space: nowrap;
}
.storeLogin.loginAction {
  color: #2453e8;
}
.storeSidebarCard:hover .loginAction,
.storeSidebarCard:focus-visible .loginAction {
  text-decoration: underline;
}
.storeStatus span,
.platformLabel,
.storeError {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.storeError {
  display: block;
  color: #c15e46;
  font-size: 10px;
  line-height: 13px;
  max-width: 100%;
}
.storeAiPaused {
  display: block;
  margin-top: 3px;
  padding: 2px 6px;
  border: 0;
  border-radius: 4px;
  background: #fff0e9;
  color: #a13f24;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.storeSidebarMenu {
  box-sizing: border-box;
  width: 154px;
  padding: 6px 0;
}
.storeSidebarMenu :deep(.el-dropdown-menu__item) {
  gap: 10px;
  min-height: 31px;
  padding: 0 15px;
  font-size: 13px;
}
.menuIcon {
  display: grid;
  flex: 0 0 16px;
  place-items: center;
  width: 16px;
  text-align: center;
  font-size: 16px;
}
.menuIcon svg {
  display: block;
  width: 14px;
  height: 14px;
}
.storeSidebarMenu :deep(.closeItem:not(.is-disabled)) {
  color: #f04f4f;
}
.sendMode {
  margin-left: auto;
  font-size: 10px;
  white-space: nowrap;
}
.storeSidebarMenu :deep(.modeSelected) {
  color: #3478fa;
}
</style>
