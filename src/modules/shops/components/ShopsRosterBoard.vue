<script setup lang="ts">
import AppActionButton from '@/shared/ui/AppActionButton.vue'
import PageNavigation from '@/shared/ui/PageNavigation.vue'
import GlassSelection from '@/shared/ui/GlassSelection.vue'
import { Search } from '@element-plus/icons-vue'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useEngineShop } from '../../../shared/state/engine'
import { useChore } from '../../../shared/ui/useChore'
import { getDesktop } from '@/shared/platform/desktop'
import type { OnsiteShop } from '@/shared/contracts/backend'
import type { OutletPreferenceAction } from '../../../shared/contracts/configurationPane'
import { isMerchantWebPlatform, isShopBackendPlatform } from '@/shared/contracts/merchantWeb'
import { openKnowledgeManager } from '@/modules/knowledge'
import AddShopDialog from './AddOutletPopup.vue'
import RemoveShopDialog from './DetachOutletPopup.vue'
import { useOutletSetupShop } from '../setupShop'
import { platformBrand } from '../../../shared/ui/platformLabel'

const setup = useOutletSetupShop()
const desktop = getDesktop()
const runtime = useEngineShop(),
  router = useRouter(),
  task = useChore()
const platform = ref(''),
  search = ref(''),
  status = ref('')
const page = ref(1),
  size = ref(10),
  adding = ref(false),
  removing = ref<OnsiteShop | null>(null)
const vFocusNote = {
  mounted(el: HTMLInputElement) {
    el.focus()
    el.select()
  },
}
const editingNote = ref('')
const noteDraft = ref('')
function editNote(shop: OnsiteShop) {
  editingNote.value = shop.id
  noteDraft.value = shop.note || ''
}
async function saveNote(shop: OnsiteShop) {
  const workspace = runtime.snapshot.workspaceId
  await task.run(async () => {
    const result = await runtime.run({
      action: 'set-store-note',
      storeId: shop.id,
      values: { note: noteDraft.value.trim() },
    })
    if (workspace === runtime.snapshot.workspaceId) {
      editingNote.value = ''
      task.message.value = result.message
    }
  })
}
const stores = computed(() => runtime.snapshot.stores)
const platforms = computed(() => [...new Set(stores.value.map((s) => s.platform))])
const platformName = (id: string) =>
  runtime.snapshot.capabilities.platforms.find((p) => p.id === id)?.label || platformBrand(id).label
// 连接成功不能证明已登录；只有明确认证结果才显示登录状态。
function signinMode(shop: OnsiteShop) {
  return shop.runtime.authenticated === true && shop.runtime.online
    ? 'yes'
    : shop.runtime.authenticated === false
      ? 'no'
      : 'unknown'
}
function shopActionLabel(shop: OnsiteShop) {
  if (signinMode(shop) !== 'yes') return '登录 / 检查连接'
  return isShopBackendPlatform(shop.platform) ? '打开店铺后台' : '打开店铺'
}
const statusOptions = [
  { value: '', label: '全部' },
  { value: 'yes', label: '已登录' },
  { value: 'no', label: '未登录' },
  { value: 'unknown', label: '登录待确认' },
] as const
const statusCounts = computed(() => {
  const counts = { '': stores.value.length, yes: 0, no: 0, unknown: 0 }
  for (const shop of stores.value) counts[signinMode(shop)]++
  return counts
})
const hasFilters = computed(() => Boolean(status.value || platform.value || search.value.trim()))
const filtered = computed(() => {
  const query = search.value.trim().toLocaleLowerCase()
  return stores.value.filter(
    (s) =>
      (!platform.value || s.platform === platform.value) &&
      (!status.value || signinMode(s) === status.value) &&
      `${s.storeName} ${s.platformStoreName || ''} ${s.note || ''}`
        .toLocaleLowerCase()
        .includes(query),
  )
})
const pages = computed(() => Math.max(1, Math.ceil(filtered.value.length / size.value)))
const rows = computed(() =>
  filtered.value.slice((page.value - 1) * size.value, page.value * size.value).map((shop) => ({
    shop,
    configSource: runtime.shopConfigSource(shop.id),
  })),
)
watch([platform, status, search, size], () => {
  page.value = 1
})
watch(pages, (value) => {
  page.value = Math.min(page.value, value)
})
watch(
  () => runtime.snapshot.workspaceId,
  () => {
    editingNote.value = ''
    noteDraft.value = ''
    page.value = 1
  },
)
function openAutomation(shop: OnsiteShop) {
  runtime.selectedStoreId = shop.id
  void router.push({ path: '/shop/manage', query: { panel: 'auto' } })
}
function configureBasics(shop: OnsiteShop) {
  if (runtime.onboardingSupported) return connect(shop, 'basic-settings')
  runtime.selectedStoreId = shop.id
  setup.openBasicSettings(shop.id)
}
function addShop() {
  if (desktop.isConfigurationWindow) {
    void task.run(async () => {
      if (!desktop.openConfigurationWorkbench) throw Error('主工作台尚未就绪')
      await desktop.openConfigurationWorkbench({
        action: 'add-shop',
        workspaceId: runtime.snapshot.workspaceId,
      })
    })
  } else adding.value = true
}
async function refresh() {
  await task.run(async () => {
    await runtime.refresh()
    if (runtime.error) throw new Error(runtime.error)
  })
}
async function openShopAction(shop: OnsiteShop) {
  if (signinMode(shop) !== 'yes' || !isShopBackendPlatform(shop.platform)) {
    await connect(shop)
    return
  }
  await task.run(async () => {
    const result = await runtime.run({ action: 'open-store-backend', storeId: shop.id })
    task.message.value = result.message
  })
}
async function connect(
  shop: OnsiteShop,
  action: 'connect' | 'resume-onboarding' | OutletPreferenceAction = 'connect',
) {
  const workspace = runtime.snapshot.workspaceId,
    firstUnlock = !shop.runtime.open
  await task.run(async () => {
    if (desktop.isConfigurationWindow) {
      if (!desktop.openConfigurationWorkbench) throw Error('主工作台尚未就绪')
      await desktop.openConfigurationWorkbench({
        action,
        workspaceId: workspace,
        storeId: shop.id,
      })
      return
    }
    await runtime.run({ action: 'open-store', storeId: shop.id })
    if (workspace !== runtime.snapshot.workspaceId || !stores.value.some((s) => s.id === shop.id))
      return
    runtime.selectedStoreId = shop.id
    runtime.platformStoreId = isMerchantWebPlatform(shop.platform) ? '' : shop.id
    await router.push('/')
    // 模拟验收店仍走正常新店引导；真实店铺没有该标记。
    if (
      action !== 'connect' &&
      router.currentRoute.value.path === '/' &&
      workspace === runtime.snapshot.workspaceId &&
      runtime.selectedStoreId === shop.id
    ) {
      if (action === 'resume-onboarding') setup.resumeOnboarding(shop.id)
      else setup.openBasicSettings(shop.id, action)
    } else if (firstUnlock && shop.developerSimulation) setup.queueAfterLogin(shop.id)
  })
}
function closeRemove(visible: boolean) {
  if (!visible) removing.value = null
}
function removed(storeId: string, message: string) {
  if (runtime.platformStoreId === storeId) runtime.platformStoreId = ''
  task.message.value = message
  removing.value = null
}
function reset() {
  platform.value = ''
  search.value = ''
  status.value = ''
}
</script>

<template>
  <section class="shopsRestored" data-v-ffbd3484="">
    <div class="pageHead" data-v-ffbd3484="">
      <h1>店铺与商品</h1>
      <div class="pageHeadActs">
        <AppActionButton :disabled="!runtime.available || task.pending.value" @click="addShop">
          添加店铺</AppActionButton
        ><button
          class="btn btnGhost"
          :disabled="runtime.loading || task.pending.value"
          @click="refresh"
        >
          刷新
        </button>
      </div>
    </div>
    <p v-if="!runtime.available" role="status">浏览器仅提供界面预览，请在桌面版管理店铺。</p>
    <p v-if="task.error.value || runtime.error" class="listError" role="alert">
      {{ task.error.value || runtime.error }}
    </p>
    <p v-if="task.message.value" role="status">{{ task.message.value }}</p>
    <div class="panel shopsPanel" data-v-ffbd3484="">
      <div class="shopToolbar">
        <div class="shopToolbarLead">
          <h2>店铺列表</h2>
          <div
            class="shopStatusFilters workbenchGlassTrack workbenchGlassMaterial"
            role="group"
            aria-label="登录状态筛选"
          >
            <GlassSelection :active-key="status" />
            <button
              v-for="option in statusOptions"
              :key="option.value"
              type="button"
              :aria-pressed="status === option.value"
              :class="{ active: status === option.value }"
              @click="status = option.value"
            >
              {{ option.label }} <span>{{ statusCounts[option.value] }}</span>
            </button>
          </div>
        </div>
        <div class="shopToolbarTools">
          <label class="shopSearch">
            <Search aria-hidden="true" />
            <input
              v-model="search"
              type="search"
              aria-label="搜索店铺"
              placeholder="搜索店名或备注"
            />
          </label>
          <select v-model="platform" aria-label="平台筛选">
            <option value="">全部平台</option>
            <option v-for="id in platforms" :key="id" :value="id">{{ platformName(id) }}</option>
          </select>
          <button v-if="hasFilters" type="button" class="clearShopFilters" @click="reset">
            清除筛选
          </button>
        </div>
      </div>
      <div class="shopsList" :aria-busy="runtime.loading">
        <article
          v-for="{ shop, configSource } in rows"
          :key="shop.id"
          class="shopCard"
          :data-store="shop.id"
        >
          <div class="shopCardLead">
            <img
              v-if="platformBrand(shop.platform).icon"
              class="storePlatform"
              :src="platformBrand(shop.platform).icon"
              :alt="platformName(shop.platform)"
            />
            <span
              v-else
              class="storePlatform"
              role="img"
              :aria-label="platformName(shop.platform)"
              >{{ platformName(shop.platform).slice(0, 1) }}</span
            >
            <div class="storeIdentity">
              <div class="storeName">
                <strong
                  >{{ shop.storeName || '待识别店铺'
                  }}<span v-if="shop.note?.trim()" class="platformName"
                    >（{{ shop.platformStoreName || '待识别店铺' }}）</span
                  ></strong
                >
                <button
                  class="noteEdit"
                  type="button"
                  :aria-label="`编辑${shop.storeName}的备注`"
                  :disabled="!runtime.available || task.pending.value"
                  @click="editNote(shop)"
                >
                  备注
                </button>
              </div>
              <form
                v-if="editingNote === shop.id"
                class="noteForm"
                @submit.prevent="saveNote(shop)"
              >
                <input
                  v-model="noteDraft"
                  v-focus-note
                  aria-label="店铺备注"
                  placeholder="输入备注名"
                  maxlength="200"
                  :disabled="task.pending.value"
                  @keydown.esc.prevent="editingNote = ''"
                />
                <button type="submit" :disabled="task.pending.value">保存</button>
                <button type="button" :disabled="task.pending.value" @click="editingNote = ''">
                  取消
                </button>
              </form>
              <small
                v-if="shop.runtime.lastError || shop.runtime.identityError"
                class="listError"
                >{{ shop.runtime.lastError || shop.runtime.identityError }}</small
              >
            </div>
          </div>
          <div class="shopActionStrip">
            <div class="shopActionGroup receptionGroup" role="group" aria-label="接待配置">
              <b class="shopActionLabel">接待配置</b>
              <div class="shopActionButtons">
                <span v-if="configSource" class="shopReuseSource">
                  复用「{{ configSource.name }}」店铺配置
                </span>
                <AppActionButton
                  v-if="setup.hasPendingOnboarding(shop.id)"
                  data-action="resume-onboarding"
                  plain
                  size="small"
                  :disabled="task.pending.value"
                  :aria-label="shop.storeName + '，新手引导未完成，继续引导'"
                  @click="connect(shop, 'resume-onboarding')"
                >
                  新手引导未完成 · 继续引导 <span aria-hidden="true">›</span>
                </AppActionButton>
                <template v-else-if="!configSource">
                  <button
                    type="button"
                    class="shopActionChip"
                    data-action="basic-settings"
                    @click="configureBasics(shop)"
                  >
                    基础设置
                  </button>
                  <button
                    type="button"
                    class="shopActionChip"
                    data-panel="auto"
                    @click="openAutomation(shop)"
                  >
                    自动操作·全局
                  </button>
                </template>
              </div>
            </div>
            <div class="shopActionGroup" role="group" aria-label="商品知识">
              <b class="shopActionLabel">商品知识</b>
              <div class="shopActionButtons">
                <button
                  type="button"
                  class="shopActionChip"
                  data-panel="goods"
                  @click="task.run(() => openKnowledgeManager(shop.id))"
                >
                  查看知识库
                </button>
                <button
                  type="button"
                  class="shopActionChip"
                  :disabled="task.pending.value"
                  @click="openShopAction(shop)"
                >
                  {{ shopActionLabel(shop) }}
                </button>
              </div>
            </div>
          </div>
          <button class="shopCardDel" :disabled="task.pending.value" @click="removing = shop">
            移除
          </button>
        </article>
        <div v-if="!rows.length" class="shopsEmpty">
          <template v-if="runtime.loading">正在读取店铺…</template
          ><template v-else-if="!stores.length">尚未添加店铺，请先添加并登录店铺。</template
          ><template v-else
            >没有符合筛选条件的店铺 <button @click="reset">清空筛选</button></template
          >
        </div>
      </div>
      <PageNavigation v-model:page="page" :pages="pages" class="shopsPagination">
        <template #summary>
          <span>共 {{ filtered.length }} 家店铺</span>
          <select v-model.number="size" aria-label="每页数量">
            <option v-for="n in [5, 10, 20, 50]" :key="n" :value="n">{{ n }} 条/页</option>
          </select>
        </template>
      </PageNavigation>
    </div>
    <AddShopDialog v-model="adding" />
    <RemoveShopDialog
      :model-value="Boolean(removing)"
      :shop="removing"
      @update:model-value="closeRemove"
      @done="removed"
    />
  </section>
</template>

<style scoped>
.shopsRestored {
  padding: 20px 24px;
  color: #1f2329;
  height: 100%;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  min-height: 0;
}
.shopsRestored .pageHead {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  margin: 0 0 16px;
}
.shopsRestored h1 {
  font-size: calc(var(--configBody, 15px) * 1.65);
  font-weight: 700;
  color: var(--desktopText);
  margin: 0;
  letter-spacing: -0.01em;
}
.shopsRestored p,
.shopsRestored small {
  color: #646a73;
  font-size: 13px;
  margin: 0;
}
.shopsRestored p[role='status'] {
  margin-bottom: 12px;
  padding: 8px 12px;
  border-radius: 6px;
  background: #f0f7ff;
  border: 1px solid #d0e2ff;
  color: #1e40af;
  font-size: 12px;
  display: flex;
  align-items: center;
  gap: 6px;
}
.shopsRestored .pageHeadActs {
  display: flex;
  gap: 8px;
  align-items: center;
}
.shopsRestored button,
.shopsRestored select,
.shopsRestored input {
  font: inherit;
}
.shopsRestored button {
  cursor: pointer;
  white-space: nowrap;
}
.shopsRestored button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.shopsRestored button:focus-visible,
.shopsRestored input:focus-visible,
.shopsRestored select:focus-visible {
  outline: 2px solid #3366ff;
  outline-offset: 1px;
}
.shopsRestored .pageHeadActs .btn {
  min-height: 36px;
  padding: 0 14px;
  border-radius: 999px;
  font-size: var(--configBody, 14px);
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: all 0.15s ease;
}
.pageHeadActs .appActionButton {
  --actionButtonColor: var(--desktopAccent);
  border-radius: 999px;
}
.shopActionButtons .appActionButton {
  border-radius: 999px;
}
.shopsRestored .pageHeadActs .btnGhost {
  background: #fff;
  border: 1px solid #dcdfe6;
  color: #606266;
}
.shopsRestored .pageHeadActs .btnGhost:hover:not(:disabled) {
  border-color: #c6e2ff;
  color: #3366ff;
  background: #ecf5ff;
}
.shopsRestored .shopsPanel {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border: 1px solid #e4e7ed;
  border-radius: 8px;
  background: #fff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.02);
  overflow: hidden;
}
.shopToolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px 16px;
  padding: 10px 16px;
  background: var(--desktopToolbar);
  border-bottom: 1px solid var(--desktopLineSoft);
}
.shopToolbarLead,
.shopToolbarTools {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}
.shopToolbarLead {
  gap: 10px 16px;
}
.shopToolbarLead h2 {
  margin: 0;
  color: #192638;
  font-size: var(--configBody, 15px);
  font-weight: 700;
  white-space: nowrap;
}
.shopStatusFilters {
  display: inline-grid;
  grid-auto-columns: 1fr;
  grid-auto-flow: column;
  gap: 2px;
  padding: 3px;
  max-width: 100%;
}
.shopStatusFilters button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 30px;
  min-width: 0;
  padding: 0 clamp(5px, 0.6vw, 10px);
  border: 1px solid transparent;
  background: transparent;
  font-size: var(--configCaption, 13px);
  font-weight: 600;
}

.shopStatusFilters button span {
  min-width: 17px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.shopToolbarTools {
  gap: 7px;
}
.shopSearch {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  width: 200px;
  max-width: 100%;
  min-height: 34px;
  padding: 0 9px;
  border: 1px solid var(--desktopLine);
  border-radius: 999px;
  background: var(--colorSurface);
  color: #586a81;
}
.shopSearch:focus-within {
  border-color: #3366ff;
  background: #fff;
}
.shopSearch svg {
  width: 15px;
  height: 15px;
  flex: none;
}
.shopsRestored .shopSearch input {
  flex: 1;
  width: 0;
  min-width: 0;
  padding: 4px 0;
  border: none;
  background: transparent;
  color: #25364f;
  font-size: var(--configCaption, 13px);
  outline-offset: 1px;
}
.shopToolbarTools select {
  min-height: 34px;
  padding: 0 8px;
  border: 1px solid var(--desktopLine);
  border-radius: 999px;
  background: #fff;
  color: #40516a;
  font-size: var(--configCaption, 13px);
}
.shopToolbarTools select {
  max-width: 150px;
}
.clearShopFilters {
  min-height: 34px;
  padding: 0 5px;
  border: none;
  background: transparent;
  color: #2456b6;
  font-size: var(--configCaption, 13px);
  white-space: nowrap;
}
.clearShopFilters:hover {
  text-decoration: underline;
}
.shopsRestored .shopsList {
  flex: 1;
  min-height: 180px;
  overflow: auto;
  padding: 0 16px;
}
.shopsRestored .shopCard {
  display: grid;
  grid-template-columns: minmax(210px, 1fr) minmax(0, 2.5fr) auto;
  gap: 16px;
  align-items: center;
  padding: 13px 10px;
  background: var(--colorSurface);
}
.shopsRestored .shopCard + .shopCard {
  border-top: 1px solid var(--desktopLineSoft);
}
.shopsRestored .shopCard:is(:hover, :focus-within) {
  background: var(--desktopToolbar);
}
.shopsRestored .shopCardLead {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.storePlatform {
  background: #f2f3f5;
  color: #3366ff;
  border-radius: 9px;
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  font-weight: 600;
}
.storeIdentity {
  min-width: 0;
}
.storeName {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: var(--configBody, 15px);
}
.platformName {
  color: #667085;
  font-weight: 400;
  font-size: var(--configCaption, 13px);
}
.noteEdit,
.noteForm button {
  color: #315ebc;
  background: transparent;
  border: 0;
  cursor: pointer;
}
.noteForm {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  margin-top: 5px;
}
.noteForm input {
  min-width: 0;
  width: 9em;
  padding: 4px 6px;
  border: 1px solid #bac8db;
  border-radius: 4px;
}
.storeName strong {
  overflow-wrap: anywhere;
  color: #172235;
  font-size: calc(var(--configBody, 15px) + 1px);
  font-weight: 750;
}
.shopsRestored small {
  display: block;
  margin-top: 4px;
  color: #8f959e;
  overflow-wrap: anywhere;
}
.shopActionStrip {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
  gap: 14px;
  min-width: 0;
}
.shopActionGroup {
  display: grid;
  align-content: start;
  gap: 4px;
  min-width: 0;
  padding-inline-start: 14px;
  border-inline-start: 1px solid var(--desktopLineSoft);
}

.shopActionLabel {
  color: var(--desktopMuted);
  font-size: var(--configCaption, 13px);
  font-weight: 600;
}
.shopReuseSource {
  display: flex;
  align-items: center;
  min-height: 29px;
  color: var(--desktopMuted);
  font-size: var(--configCaption, 13px);
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.shopActionButtons {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}
.shopActionChip {
  min-height: 29px;
  max-width: 100%;
  padding: 4px 10px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: var(--desktopSegment);
  color: var(--desktopText);
  font-size: var(--configCaption, 13px);
  font-weight: 500;
  white-space: nowrap;
  transition:
    background-color 150ms ease,
    border-color 150ms ease;
}
.shopActionChip:hover:not(:disabled) {
  border-color: var(--desktopLine);
  background: color-mix(in srgb, var(--desktopAccentTint) 60%, var(--desktopSegment));
}
.shopsRestored .shopCardDel {
  border: 0;
  background: transparent;
  color: #687381;
  padding: 4px 8px;
  font-size: var(--configCaption, 13px);
  border-radius: 4px;
  transition: all 0.15s ease;
}
.shopsRestored .shopCardDel:hover:not(:disabled) {
  color: #f56c6c;
  background: #fef0f0;
}
.shopsRestored .shopsEmpty {
  padding: 64px 16px;
  text-align: center;
  color: #687381;
  font-size: var(--configBody, 14px);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
}
.shopsRestored .shopsEmpty button {
  margin-left: 6px;
  color: #3366ff;
  border: none;
  background: none;
  text-decoration: underline;
  cursor: pointer;
  padding: 0;
}
.shopsPagination {
  --page-navigation-padding: 10px 16px;
  border-top: 1px solid var(--desktopLineSoft);
  background: var(--desktopToolbar);
  font-size: var(--configCaption, 13px);
  color: #687381;
}
.shopsPagination select {
  height: 32px;
  border: 1px solid #dcdfe6;
  border-radius: 999px;
  background: var(--colorSurface);
  color: #606266;
  padding: 0 6px;
}
.shopsRestored .listError {
  color: #c43c3c;
  margin-bottom: 8px;
}
@media (max-width: 1350px) {
  .shopsRestored .shopCard {
    grid-template-columns: minmax(170px, 1fr) minmax(0, 2.7fr) auto;
  }
}
@media (max-width: 1000px) {
  .shopsRestored {
    padding: 20px 12px;
    overflow: auto;
  }
  .shopsRestored .shopCard {
    grid-template-columns: 1fr;
  }
  .shopsRestored .shopCardDel {
    grid-column: 1;
    justify-self: start;
  }
  .shopsRestored .shopsPanel {
    flex: none;
    min-height: 500px;
  }
  .shopsRestored .pageHead {
    flex-wrap: wrap;
  }
}
@media (max-width: 560px) {
  .shopActionStrip {
    grid-template-columns: 1fr;
  }
  .shopActionGroup {
    padding: 8px 0 0;
    border-inline-start: 0;
    border-top: 1px solid var(--desktopLineSoft);
  }
}
</style>
