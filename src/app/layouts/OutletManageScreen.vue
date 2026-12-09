<!--
  配置中心（源码级还原）
  原始实现：Vue3 + Element Plus，左侧功能导航 + 右侧动态面板。
  页面按注册面板导航，业务动作由领域模块服务处理。
-->
<script setup lang="ts">
import { computed, ref, watch, type Component } from 'vue'
import { openKnowledgeManager } from '@/modules/knowledge'
import type { ConfigurationWorkbenchAsk } from '../../shared/contracts/configurationPane'
import { getDesktop } from '@/shared/platform/desktop'
import { useEngineShop } from '../../shared/state/engine'
import { useRoute, useRouter } from 'vue-router'
import SidebarFooter from '@/app/components/SidebarFooter.vue'
import { useChore } from '../../shared/ui/useChore'
import {
  navGroups,
  boardRosterBoard,
  resolveBoardTokenKey,
  type BoardTokenKey,
  type NavItem,
} from '../navigation'
import { Picture } from '@element-plus/icons-vue'
import IconDataLine from '../../UI/icons/GlyphPayloadRowLine.vue'
import IconShop from '../../UI/icons/GlyphOutlet.vue'
import IconCopyDocument from '../../UI/icons/GlyphCopyDocument.vue'
import IconDocument from '../../UI/icons/GlyphDocument.vue'
import IconChatDotRound from '../../UI/icons/GlyphChatDotRound.vue'
import IconMonitor from '../../UI/icons/GlyphWatch.vue'
const navIcons: Partial<Record<BoardTokenKey, Component>> = {
  home: IconDataLine,
  shops: IconShop,
  media: IconCopyDocument,
  knowledge: IconDocument,
  qc: IconChatDotRound,
  training: IconMonitor,
  image: Picture,
}
const router = useRouter(),
  route = useRoute()
const desktop = getDesktop()
const runtime = useEngineShop()
const task = useChore()
const pendingReplyCount = computed(
  () => runtime.snapshot.review.replies.filter((reply) => reply.status === 'pending').length,
)
// 兼容旧收藏和看板入口，接待配置只保留店铺设置向导。
watch(
  [() => route.query.panel, () => runtime.selectedStoreId],
  ([panel, storeId]) => {
    if (panel !== 'transfer' && panel !== 'welcome') return
    if (!runtime.snapshot.stores.some((shop) => shop.id === storeId)) return
    const request: ConfigurationWorkbenchAsk = {
      action: `${panel}-settings`,
      workspaceId: runtime.snapshot.workspaceId,
      storeId,
    }
    void task.run(async () => {
      await router.replace({ name: 'shopManage', query: { panel: 'shops' } })
      if (
        runtime.snapshot.workspaceId !== request.workspaceId ||
        runtime.selectedStoreId !== storeId ||
        route.name !== 'shopManage' ||
        route.query.panel !== 'shops'
      )
        return
      if (desktop.isConfigurationWindow) {
        if (!desktop.openConfigurationWorkbench) throw Error('主工作台尚未就绪')
        await desktop.openConfigurationWorkbench(request)
      } else runtime.configurationWorkbenchRequest = request
    })
  },
  { immediate: true },
)
function expertiseDestination(key: 'knowledge' | 'qc' | 'training') {
  return {
    name: 'knowledgeManager',
    query: key === 'training' ? { view: 'training' } : key === 'qc' ? { view: 'problems' } : {},
  }
}
async function unlockLegacyTraining() {
  const requested = route.fullPath
  await task.run(async () => {
    await runtime.refresh()
    if (route.fullPath !== requested) return
    const storeId = runtime.selectedStoreId
    if (!storeId || !runtime.snapshot.stores.some((shop) => shop.id === storeId)) {
      await router.replace(expertiseDestination('training'))
      return
    }
    await router.replace({ name: 'shopManage', query: { panel: 'shops' } })
    await openKnowledgeManager(storeId, { tab: 'training' })
  })
}
watch(
  () => route.query.panel,
  (panel) => {
    if (route.name !== 'shopManage') return
    if (panel === 'sim' || panel === 'training') void unlockLegacyTraining()
    if (panel === 'knowledge' || panel === 'qc') void router.replace(expertiseDestination(panel))
  },
  { immediate: true },
)
const activeKey = computed(() =>
  route.name === 'knowledgeManager'
    ? route.query.view === 'problems'
      ? 'qc'
      : route.query.view === 'training'
        ? 'training'
        : 'knowledge'
    : resolveBoardTokenKey(route.query.panel),
)
const expanded = ref<Partial<Record<BoardTokenKey, boolean>>>({ shops: true, intent: true })
const currentPanel = computed(() => boardRosterBoard[activeKey.value].component)
const isNavOn = (key: BoardTokenKey) =>
  key === activeKey.value || (key === 'shops' && ['goods', 'desk'].includes(activeKey.value))
const isChildActive = (item: NavItem) =>
  item.children?.some((child) => child.key === activeKey.value) ?? false
function toggle(key: BoardTokenKey) {
  expanded.value[key] = !expanded.value[key]
}
function select(key: BoardTokenKey) {
  if (key === 'knowledge' || key === 'qc' || key === 'training') {
    void router.push(expertiseDestination(key))
    return
  }
  const { source: _source, ...rest } = route.query
  void _source
  void router.replace({
    name: 'shopManage',
    query: { ...rest, panel: key, ...(key === 'intent-chat' ? { source: 'chats' } : {}) },
  })
}
async function openMonitor() {
  await task.run(async () => {
    await runtime.run({ action: 'open-reply-monitor' })
  })
}
</script>

<template>
  <div class="shopManage" data-v-105c9fec="">
    <div class="app" data-v-105c9fec="">
      <div class="shell" data-v-105c9fec="">
        <aside class="sider" aria-label="功能导航" data-v-105c9fec="">
          <nav class="siderNav" data-v-105c9fec="">
            <template v-for="(group, gi) in navGroups" :key="group.label ?? gi">
              <div
                v-if="group.label"
                class="siderGroup"
                :class="{ siderGroupFirst: gi === 0 }"
                data-v-105c9fec=""
              >
                {{ group.label }}
              </div>
              <template v-for="item in group.items" :key="item.key">
                <div
                  v-if="item.children && item.children.length"
                  class="siderFold"
                  data-v-105c9fec=""
                >
                  <div
                    class="siderFoldRow"
                    :class="{ 'is-on': isNavOn(item.key), 'is-in': isChildActive(item) }"
                    data-v-105c9fec=""
                  >
                    <button
                      type="button"
                      class="siderFoldMain"
                      :aria-current="isNavOn(item.key) ? 'page' : undefined"
                      @click="select(item.key)"
                      data-v-105c9fec=""
                    >
                      <span class="navIcon" aria-hidden="true"
                        ><component :is="navIcons[item.key]"
                      /></span>
                      {{ item.title }}
                    </button>
                    <span
                      class="siderFoldCaret"
                      :class="{ 'is-open': expanded[item.key] }"
                      role="button"
                      tabindex="0"
                      :aria-expanded="expanded[item.key] ? 'true' : 'false'"
                      @click="toggle(item.key)"
                      data-v-105c9fec=""
                    >
                      ▾
                    </span>
                  </div>
                  <div v-show="expanded[item.key]" class="siderFoldKids" data-v-105c9fec="">
                    <button
                      v-for="child in item.children"
                      :key="child.key"
                      type="button"
                      class="siderFoldChild"
                      :class="{ 'is-on': activeKey === child.key }"
                      :aria-current="activeKey === child.key ? 'page' : undefined"
                      @click="select(child.key)"
                      data-v-105c9fec=""
                    >
                      {{ child.title }}
                    </button>
                  </div>
                </div>
                <button
                  v-else
                  :key="item.key"
                  type="button"
                  :class="{ 'is-on': isNavOn(item.key) }"
                  :aria-current="isNavOn(item.key) ? 'page' : undefined"
                  @click="select(item.key)"
                  data-v-105c9fec=""
                >
                  <span class="navIcon" aria-hidden="true"
                    ><component :is="navIcons[item.key]"
                  /></span>
                  {{ item.title }}
                </button>
              </template>
            </template>
          </nav>
          <SidebarFooter
            :pending-count="pendingReplyCount"
            :monitor-busy="task.pending.value"
            :monitor-error="task.error.value"
            @reply-monitor="openMonitor"
          />
        </aside>

        <main
          :class="{
            analysisMain:
              activeKey === 'home' ||
              activeKey === 'qc' ||
              activeKey === 'knowledge' ||
              activeKey === 'training',
          }"
          class="main configAlignedMain"
          data-v-105c9fec=""
        >
          <div v-if="activeKey === 'goods' || activeKey === 'desk'" class="returnActions">
            <button
              class="btnSite goods-back"
              style="margin-left: auto"
              data-no-drag
              type="button"
              @click="select('shops')"
            >
              ← 返回店铺列表
            </button>
          </div>
          <div class="shopMainPanelHost is-active" data-v-105c9fec="">
            <router-view v-if="route.name === 'knowledgeManager'" class="shopMainPanel" />
            <component
              v-else
              :is="currentPanel"
              :key="activeKey"
              :view-key="activeKey"
              :source-key="route.query.source"
              @return-products="select('goods')"
              class="shopMainPanel"
            />
          </div>
        </main>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 配置中心复用工作台标题栏，只占用其下方的可用内容高度。 */
.shopManage[data-v-105c9fec] {
  height: 100%;
  min-height: 0;
}
.shopManage .app {
  grid-template-rows: minmax(0, 1fr);
}
.shopManage .sider {
  /* 菜单与底栏分别滚动，窄窗口也能访问帮助和更新。 */
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  --sidebarFooterLabelSize: 14px;
  --navText: var(--desktopText);
  --navIconBackground: var(--desktopSegment);
  --navIconColor: var(--desktopMuted);
  --navSelectedBackground: var(--desktopAccentTint);
  --navSelectedColor: var(--desktopAccentStrong);
  --navSelectedIcon: var(--desktopAccent);
}
@media (width > 820px) {
  .shopManage .shell {
    grid-template-columns: clamp(174px, 13vw, 192px) minmax(0, 1fr);
  }
}
.siderNav {
  min-height: 0;
  overflow-y: auto;
}
.shopManage .siderNav .siderGroup {
  font-size: 13px;
  color: #596779;
}
.shopManage .analysisMain {
  display: flex;
  flex-direction: column;
  background: var(--desktopCanvas);
}
.analysisMain .shopMainPanelHost {
  padding: 0;
  min-height: 0;
  flex: 1;
  overflow: auto;
}

.shopManage .sider .siderNav button,
.shopManage .sider .siderFoldRow {
  border-radius: 10px;
  color: var(--navText);
  font-size: 16px;
  font-weight: 600;
  line-height: 1.35;
  box-shadow: none;
}
.shopManage .sider .siderNav > button,
.shopManage .sider .siderFoldMain {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
}
.shopManage .sider .siderFoldRow {
  height: auto;
  max-height: none;
}
.shopManage .sider .siderNav > button:not(.is-on):hover,
.shopManage .sider .siderFoldRow:not(.is-on):hover,
.shopManage .sider .siderFoldChild:not(.is-on):hover {
  background: var(--navIconBackground);
  color: var(--navText);
}
.shopManage .sider .siderNav > button:not(.is-on):hover .navIcon,
.shopManage .sider .siderFoldRow:not(.is-on):hover .navIcon {
  background: #fff;
}
.shopManage .sider .siderNav :is(button, .siderFoldCaret):focus-visible {
  outline: 2px solid var(--desktopAccent);
  outline-offset: -2px;
}
.navIcon {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  flex: none;
  border-radius: 7px;
  background: var(--navIconBackground);
  color: var(--navIconColor);
}
.navIcon :deep(svg) {
  width: 17px;
  height: 17px;
  fill: currentColor;
}
.shopManage .sider .siderNav button.is-on,
.shopManage .sider .siderFoldRow.is-on {
  background: var(--navSelectedBackground);
  color: var(--navSelectedColor);
  box-shadow: none;
  font-weight: 700;
}
.shopManage .sider .siderNav button[aria-current='page'] {
  position: relative;
  padding-inline-end: 28px;
}
.shopManage .sider .siderNav button[aria-current='page']::after {
  content: '';
  position: absolute;
  inset-inline-end: 13px;
  top: 50%;
  width: 6px;
  height: 6px;
  border-top: 2px solid currentColor;
  border-right: 2px solid currentColor;
  transform: translateY(-50%) rotate(45deg);
  pointer-events: none;
}
.shopManage .sider .siderNav button.is-on:hover,
.shopManage .sider .siderFoldRow.is-on:hover {
  background: var(--navSelectedBackground);
}
.shopManage .sider .siderFoldRow.is-on :is(.siderFoldMain, .siderFoldCaret),
.shopManage .sider .siderFoldRow.is-on :is(.siderFoldMain, .siderFoldCaret):hover {
  color: var(--navSelectedColor);
  background: transparent;
}
.shopManage .sider .is-on .navIcon {
  background: var(--navSelectedIcon);
  color: #fff;
}
.shopManage .sider .siderFoldKids {
  border-color: #e5e7eb;
}

.shopManage[data-v-105c9fec] {
  --configCanvas: var(--colorSettingsCanvas);
  --line: var(--desktopLine);
  --primary: var(--desktopAccent);
  font-family: var(--desktopFont);
  background: var(--configCanvas);
}
.shopManage .app,
.shopManage .shell,
.shopManage .main,
.shopManage .main > .shopMainPanelHost,
.shopManage .main :deep(.shopsRestored) {
  background: var(--configCanvas);
}
.shopManage .main {
  border: 0;
  border-radius: 0;
  box-shadow: none;
  backdrop-filter: none;
}
.shopManage .sider {
  background: var(--desktopSidebar);
  border-color: var(--colorSettingsBorder);
  box-shadow: none;
  backdrop-filter: none;
}
.shopManage .main > .shopMainPanelHost {
  padding: 0;
}
/* Match the sidebar bounds and replace the legacy host and per-page insets. */
.shopManage .main.configAlignedMain > .shopMainPanelHost.is-active {
  padding: 0;
}
.shopManage .main.configAlignedMain > .shopMainPanelHost > :deep(.shopMainPanel) {
  box-sizing: border-box;
  padding: 10px clamp(12px, 1.6vw, 24px) 12px;
  background: var(--configCanvas);
}
.shopManage .main > .returnActions {
  padding: 8px 16px 0;
  text-align: right;
}

/* Typography shared by configuration pages, scoped away from the workbench and dialogs. */
.shopManage .main > .shopMainPanelHost {
  --configTitle: 26px;
  --configSection: 18px;
  --configBody: 16px;
  --configCaption: 14px;
  font-size: var(--configBody);
  line-height: 1.55;
}
.shopManage .main .shopMainPanelHost :deep(h1) {
  font-size: var(--configTitle);
  line-height: 1.35;
  font-weight: 650;
  letter-spacing: 0;
  color: var(--desktopText);
  margin-block: 0;
}
.shopManage .main .shopMainPanelHost :deep(:is(h2, h3, .panelTitle)) {
  font-size: var(--configSection);
  line-height: 1.45;
  font-weight: 600;
  color: #2c343e;
}
.shopManage
  .main
  .shopMainPanelHost
  :deep(
    :is(.el-button, .el-input__inner, .el-select__selected-item, .el-table, .runtimeForm label)
  ) {
  font-size: var(--configBody);
}
.shopManage
  .main
  .shopMainPanelHost
  :deep(:is(.pageHead p, .runtimePageHead p, .library header > span, small)) {
  font-size: var(--configCaption);
  line-height: 1.6;
  font-weight: 400;
  color: var(--desktopMuted);
}
</style>
