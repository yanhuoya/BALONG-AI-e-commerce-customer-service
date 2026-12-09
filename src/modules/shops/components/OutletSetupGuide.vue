<script setup lang="ts">
import InitialProductLearning from './InitialMerchandiseStudy.vue'
import AppActionButton from '@/shared/ui/AppActionButton.vue'
import ShopWizardSteps from './OutletWizardSteps.vue'
import { computed, nextTick, reactive, ref, watch } from 'vue'
import {
  ChatDotRound,
  Headset,
  Suitcase,
  Lightning,
  Sunny,
  Van,
  CircleCheck,
} from '@element-plus/icons-vue'
import setupChecklist from '@/UI/images/shopSetup/checklist.webp'
import { fallbackDefaultAnswerCadence } from '@/shared/contracts/backend'
import { describeReplyPacing } from '../../../shared/answerCadence'
import { currentAnswerStyle } from '../setupRuleSet'
import { ElMessage, ElMessageBox } from 'element-plus'
import { withAnswerStyleCue } from '../answerStyleCue'
import { ShopOpsPanel, skimReceptionSetup } from '@/modules/reception'
import { SetupAnswerImages, SetupFaqFieldGroup, openKnowledgeManager } from '@/modules/knowledge'
import { ReplyPacingSettings } from '@/modules/settings'
import { useRoute, useRouter } from 'vue-router'
import { useEngineShop } from '../../../shared/state/engine'
import { platformBrand } from '../../../shared/ui/platformLabel'
import { useOutletSetupShop } from '../setupShop'
const setup = useOutletSetupShop(),
  runtime = useEngineShop(),
  router = useRouter(),
  route = useRoute()
const platformName = (id: string) =>
  runtime.snapshot.capabilities.platforms.find((item) => item.id === id)?.label ||
  platformBrand(id).label
const introTopics = [
  { label: '客服风格', icon: Headset },
  { label: '物流与发货', icon: Van },
  { label: '接待设置', icon: ChatDotRound },
  { label: '售后政策', icon: CircleCheck },
]
function chooseReuseSource(value: string) {
  void setup.selectReuseSource(value)
}
function applyReuse() {
  if (!setup.reuse.loaded || (setup.reuseNeedsReplace && !setup.reuse.replaceConfirm)) return
  void setup.changeConfigReuse(setup.reuse.loaded.storeId)
}
async function cancelConfigReuse() {
  const source = setup.configSource
  const target = setup.storeId
  if (!source || setup.saving) return
  try {
    await ElMessageBox.confirm(
      '取消后，本店会保留当前从「' + source.name + '」复用的配置。之后可以单独修改本店。',
      '取消复用店铺配置',
      {
        confirmButtonText: '取消复用',
        cancelButtonText: '继续复用',
        customClass: 'cancelConfigReuseBox',
      },
    )
  } catch {
    return
  }
  if (target === setup.storeId && source.id === setup.configSource?.id)
    await setup.changeConfigReuse(source.id, true)
}
async function finishConfirmedPersist() {
  if (setup.onboardingPhase === 'settings') await setup.completeOnboarding()
  else if (await setup.saveRules()) setup.step = 5
}
async function retryPacingSave() {
  const applied = setup.reuseApplied
  if (setup.saving || !applied?.pacing?.pending) return
  const id = setup.storeId
  const workspace = runtime.snapshot.workspaceId
  const latest = { ...(runtime.snapshot.pacingByStore[id] ?? fallbackDefaultAnswerCadence) }
  try {
    await ElMessageBox.confirm(
      `本店当前为「${describeReplyPacing(latest)}」，将替换为「${describeReplyPacing(applied.pacing.value)}」。`,
      '核对本店回复间隔',
      {
        confirmButtonText: '确认并重试',
        cancelButtonText: '取消',
        customClass: 'shopSetupConflictBox',
      },
    )
  } catch {
    return
  }
  if (
    id !== setup.storeId ||
    workspace !== runtime.snapshot.workspaceId ||
    applied !== setup.reuseApplied ||
    !setup.adoptPacingBaseline(latest)
  )
    return
  await finishConfirmedPersist()
}
async function retryReuseSave() {
  const applied = setup.reuseApplied
  if (!applied || setup.saving) return
  const id = setup.storeId
  const workspace = runtime.snapshot.workspaceId
  const latest = skimReceptionSetup(runtime.snapshot, id)
  const details: string[] = []
  if (applied.parts.welcome === 'pending')
    details.push(
      `文字欢迎当前为「${latest.welcome.text || '空'}」（${latest.welcome.enabled ? '开启' : '关闭'}），将替换为「${applied.reception.welcome.text || '空'}」（${applied.reception.welcome.enabled ? '开启' : '关闭'}）。`,
    )
  if (applied.parts.handoff === 'pending') {
    const describe = (value: typeof latest.handoff) => {
      const local = value.local
      if (!local) return value.keywords.join('、') || '未单独设置'
      const group = (enabled: boolean, words: string[]) =>
        (enabled ? '开启' : '关闭') + '，' + (words.join('、') || '无关键词')
      return `转人工（${group(local.handoffEnabled, local.keywords)}），客服接管（${group(local.manualEnabled, local.manualKeywords)}）`
    }
    details.push(
      `本店当前为「${describe(latest.handoff)}」，将替换为「${describe(applied.reception.handoff)}」。`,
    )
  }
  if (!details.length) return
  try {
    await ElMessageBox.confirm(details.join('\n'), '确认覆盖本店最新接待配置', {
      confirmButtonText: '确认覆盖并重试',
      cancelButtonText: '取消',
      type: 'warning',
      customClass: 'shopSetupConflictBox',
    })
  } catch {
    return
  }
  if (
    setup.storeId !== id ||
    runtime.snapshot.workspaceId !== workspace ||
    setup.reuseApplied !== applied
  )
    return
  if (!setup.adoptReceptionBaseline(latest)) return
  await finishConfirmedPersist()
}
const receptionPending = reactive({ transfer: false, welcome: false })
const receptionBusy = computed(() => receptionPending.transfer || receptionPending.welcome)
const pacingBusy = ref(false)
const fieldsBusy = computed(() => setup.saving || receptionBusy.value)
const navigationBusy = computed(() => fieldsBusy.value || pacingBusy.value)
watch(navigationBusy, (busy) => (setup.settingsNavigationBusy = busy), { flush: 'sync' })
const onSetupRoute = computed(
  () => route.path === '/' || (setup.keepKnowledgeOpen && route.name === 'knowledgeManager'),
)
watch(receptionBusy, async (busy) => {
  if (!busy && !onSetupRoute.value && setup.visible) {
    await nextTick()
    if (!receptionBusy.value && !onSetupRoute.value) setup.pauseForConfiguration()
  }
})
watch([() => setup.visible, () => setup.keepKnowledgeOpen], ([visible]) => {
  if (!visible) {
    receptionPending.transfer = false
    receptionPending.welcome = false
  }
  if (visible && !onSetupRoute.value) void router.push('/')
})
watch(
  () => route.path,
  () => {
    if (!onSetupRoute.value && !receptionBusy.value && (setup.visible || setup.awaitingLogin))
      setup.pauseForConfiguration()
  },
)
watch(
  () => [setup.visible, setup.storeId],
  () => {
    if (
      setup.visible &&
      setup.storeId &&
      runtime.available &&
      !setup.loaded &&
      !setup.loading &&
      !setup.error
    )
      void setup.loadRules()
  },
  { immediate: true },
)
const guideBody = ref<HTMLElement>()
const welcomeSection = ref<HTMLElement>()
const transferSection = ref<HTMLElement>()
watch(
  [() => setup.receptionFocus, () => setup.loading, fieldsBusy, welcomeSection, transferSection],
  ([target, loading, busy, welcome, transfer]) => {
    if (!target || loading || busy) return
    const targets = {
      'welcome-settings': welcome,
      'transfer-settings': transfer,
    }
    const section = targets[target]
    if (!section) return
    section.scrollIntoView({ block: 'start' })
    section.focus({ preventScroll: true })
    setup.receptionFocus = undefined
  },
  { flush: 'post' },
)
function acceptLatestFaq() {
  setup.faq.acceptLatest()
  setup.error = ''
}
const faqStep = computed(() => setup.visible && (setup.step === 2 || setup.step === 4))
watch(
  [faqStep, () => setup.storeId, () => setup.loaded],
  ([shown, id, loaded]) => {
    if (shown && id && loaded && !setup.faq.loaded && !setup.faq.loading && !setup.faq.error)
      void setup.faq.load(runtime.snapshot.workspaceId, id)
  },
  { immediate: true },
)
watch(
  [
    () => setup.focusTopic,
    () => setup.loaded,
    () => setup.step,
    () => setup.faq.loading,
    guideBody,
  ],
  async () => {
    const topic = setup.focusTopic
    if (!topic || !setup.loaded || setup.faq.loading) return
    await nextTick()
    const row = guideBody.value?.querySelector<HTMLElement>(`[data-policy-topic="${topic}"]`)
    row?.focus({ preventScroll: true })
  },
  { flush: 'post' },
)
const steps = ['引导页面', '客服风格', '物流与发货政策', '接待设置', '售后政策', '完成设置']
const styles = [
  {
    id: 'soft',
    name: '自然友好',
    icon: ChatDotRound,
    description: '像日常聊天一样，亲切自然。',
    sample: '你看中的是哪一款呀？发我商品链接，我帮你看看有哪些尺寸。',
  },
  {
    id: 'professional',
    name: '专业严谨',
    icon: Suitcase,
    description: '先给结论，再说明依据。',
    sample: '可选尺寸因款式而异。请提供商品链接，我为您核对对应的尺寸表。',
  },
  {
    id: 'practical',
    name: '高效简洁',
    icon: Lightning,
    description: '一句话说清重点。',
    sample: '请发商品链接，我帮你查尺寸。',
  },
  {
    id: 'warm',
    name: '热情活泼',
    icon: Sunny,
    description: '语气轻快，回应有活力。',
    sample: '来啦！把看中的款式发给我吧，我帮你看看都有哪些尺寸！',
  },
] as const
const selectedStyle = computed(
  () => styles.find((style) => style.id === currentAnswerStyle(setup.draft.style)) ?? styles[0],
)
async function chooseReplyStyle(style: (typeof styles)[number]['id']) {
  if (setup.saving || setup.loading) return
  const prompt = withAnswerStyleCue(setup.draft.customPrompt ?? '', style)
  if (prompt.length > 8000) {
    ElMessage.warning('回复要求超过 8000 字，请缩短后再选择风格')
    return
  }
  setup.draft.style = style
  setup.draft.customPrompt = prompt
  if (runtime.available && (await setup.saveReplyStyle())) ElMessage.success('客服风格保存成功')
}
const productCount = computed(() => runtime.snapshot.products.byStore[setup.storeId] ?? 0)
const origins = [
  '浙江',
  '广东',
  '江苏',
  '上海',
  '福建',
  '山东',
  '河北',
  '河南',
  '湖北',
  '四川',
  '北京',
]
const carriers = [
  '圆通快递',
  '申通快递',
  '中通快递',
  '韵达快递',
  '顺丰速运',
  '邮政快递',
  '极兔速递',
  '京东物流',
]
const dispatchOptions = ['24小时内', '48小时内', '72小时内', '14点前下单 当天发货']
const otherPost = ref(false)
watch(
  () => setup.storeId,
  () => {
    otherPost.value = false
  },
)
const dispatchChoice = computed({
  get: () =>
    otherPost.value ||
    (setup.draft.dispatchTime && !dispatchOptions.includes(setup.draft.dispatchTime))
      ? '其他'
      : setup.draft.dispatchTime,
  set: (value: string) => {
    otherPost.value = value === '其他'
    setup.draft.dispatchTime = value === '其他' ? '' : value
  },
})
const validation = ref('')
const fieldValidation = computed(
  () =>
    validation.value ||
    (setup.step === 2 && setup.onboardingShippingBlocked ? setup.shippingValidationMessage() : ''),
)
watch(
  () => setup.step,
  () => {
    validation.value = ''
  },
)
function next() {
  validation.value = setup.step === 2 ? setup.shippingValidationMessage() : ''
  setup.onboardingShippingBlocked = false
  if (!validation.value) setup.step++
}
async function save() {
  validation.value = ''
  if (setup.onboardingPhase === 'settings') {
    setup.step = 5
    return
  }
  if (await setup.saveRules()) setup.step = 5
}
function goToStep(index: number) {
  if (setup.loading || navigationBusy.value || (index === 5 && !setup.saved)) return
  if (index > 0 && runtime.showShopConfigLock(setup.storeId)) return
  if (index > 0 && index < 5) setup.saved = false
  setup.step = index
}
function editAgain() {
  setup.saved = false
  setup.step = setup.onboardingPhase === 'settings' ? 4 : 1
}
async function configure(panel: string) {
  const target = setup.storeId
  setup.pauseForConfiguration()
  try {
    if (panel === 'training' || panel === 'knowledge') {
      await openKnowledgeManager(target, { tab: panel === 'training' ? 'training' : 'products' })
      return
    }
    await router.push({ path: '/shop/manage', query: { panel } })
  } catch (cause) {
    if (target && setup.storeId === target) {
      setup.error = cause instanceof Error ? cause.message : String(cause)
      setup.resume()
    }
  }
}
const policyDialog = ref<HTMLDialogElement>()
const focusedFaq = computed(() => setup.focusTopic && setup.faq.rows[setup.focusTopic]?.draft)
watch(
  policyDialog,
  (dialog) => {
    if (dialog && !dialog.open) dialog.showModal?.()
  },
  { flush: 'post' },
)
const yesNo = (value: boolean | null) => (value === null ? '未填写' : value ? '是' : '否')
const payerNames = { '': '未填写', merchant: '商家承担', buyer: '买家承担', negotiate: '双方协商' }
const afterSales = [
  {
    topic: 'exchange',
    key: 'exchangeSupported',
    title: '支持换货吗？',
    policy: 'exchangePolicy',
    label: '换货说明',
  },
  {
    topic: 'return',
    key: 'returnSupported',
    title: '支持退货退款吗？',
    policy: 'returnPolicy',
    label: '退货退款条件',
  },
  {
    topic: 'cashback',
    key: 'cashbackSupported',
    title: '有好评返现活动吗？',
    policy: 'cashbackProcess',
    label: '返现流程',
  },
  {
    topic: 'compensation',
    key: 'compensationSupported',
    title: '支持小额补偿吗？',
    policy: 'compensationPolicy',
    label: '补偿说明',
  },
] as const
</script>
<template>
  <AppActionButton
    v-if="setup.returnAvailable && !setup.visible && !setup.onboardingPhase"
    class="shopSetupResume"
    @click="setup.resume()"
    >继续基础设置</AppActionButton
  >
  <component
    :is="setup.focusTopic ? 'dialog' : 'main'"
    ref="policyDialog"
    @cancel.prevent="!navigationBusy && setup.dismiss()"
    v-if="
      setup.visible &&
      !setup.viewingOnboardingProducts &&
      (!setup.onboardingPhase || setup.onboardingPhase === 'settings') &&
      (onSetupRoute || receptionBusy)
    "
    class="shopSetupPage"
    :class="{
      policyDialog: !!setup.focusTopic,
      newStoreSettings: setup.onboardingPhase === 'settings',
      introSettingsPage: setup.onboardingPhase === 'settings' && setup.step === 0,
      receptionStepPage: setup.step === 3,
    }"
    :role="setup.focusTopic ? 'dialog' : 'region'"
    :aria-label="setup.focusTopic ? '编辑问答组' : '店铺信息助手'"
    @keydown.esc="!setup.onboardingPhase && !navigationBusy && setup.dismiss()"
  >
    <header v-if="setup.focusTopic" class="policyDialogHead">
      <label
        v-if="setup.loaded && focusedFaq && (!setup.configSource || setup.step === 0)"
        class="policyCategory"
      >
        <strong>问题类型</strong>
        <el-input
          v-model="focusedFaq.category"
          placeholder="基础设置"
          maxlength="100"
          :disabled="setup.loading || fieldsBusy"
        />
      </label>
      <button
        type="button"
        aria-label="关闭编辑"
        :disabled="navigationBusy"
        @click="setup.dismiss()"
      >
        ×
      </button>
    </header>
    <div ref="guideBody" class="wizardScroll" :class="{ finishScroll: setup.step === 5 }">
      <div v-if="!setup.focusTopic && setup.onboardingPhase !== 'settings'" class="wizardStepRow">
        <ShopWizardSteps
          :steps="steps"
          :current="setup.step"
          label="店铺设置步骤"
          :disabled="(index) => setup.loading || navigationBusy || (index === 5 && !setup.saved)"
          :step-title="
            (index, label) =>
              index === 5 && !setup.saved ? '保存成功后查看完成设置' : `进入${label}`
          "
          @select="goToStep"
        />
        <button
          type="button"
          class="wizardDismiss"
          data-dismiss
          aria-label="关闭引导"
          :disabled="navigationBusy"
          @click="setup.dismiss()"
        >
          ×
        </button>
      </div>
      <div
        v-if="setup.reuseApplied && setup.reuseSummary && setup.step !== 5"
        class="reuseBanner"
        data-reuse-banner
      >
        <span
          >已复用「{{ setup.reuseSummary.storeName }}」的{{
            setup.reuseSummary.sections.join('、')
          }}；一次性复制到本店草稿，不建立关联。</span
        >
        <span v-if="setup.reuseSummary.retainedReception.length"
          >保留之前的{{ setup.reuseSummary.retainedReception.join('、') }}草稿。</span
        >
      </div>
      <section
        class="wizardCard"
        :class="{
          introCard: setup.step === 0,
          shippingCard: setup.step === 2,
          receptionCard: setup.step === 3,
          finishCard: setup.step === 5,
        }"
        :aria-busy="setup.loading || navigationBusy"
      >
        <div
          v-if="
            setup.loading || (setup.focusTopic && !focusedFaq && !setup.faq.error && !setup.error)
          "
          class="loadingBanner"
          role="status"
        >
          正在读取本店设置，请稍候…
        </div>
        <div v-if="faqStep && setup.faq.error" role="alert">
          问答设置读取失败。<el-button
            @click="setup.faq.load(runtime.snapshot.workspaceId, setup.storeId)"
            >重试</el-button
          >
        </div>
        <fieldset
          class="wizardFields"
          v-if="!setup.configSource || setup.step === 0"
          v-show="!setup.focusTopic || (setup.loaded && focusedFaq)"
          :disabled="setup.loading || fieldsBusy"
          :inert="setup.loading || fieldsBusy"
        >
          <div v-if="focusedFaq" class="policyMatching">
            <label class="fieldLabel"
              >问题<el-input v-model="focusedFaq.question" maxlength="200"
            /></label>
            <SetupFaqFieldGroup
              v-model:keywords="focusedFaq.keywords"
              :question="focusedFaq.question"
            />
          </div>
          <template v-if="setup.step === 0">
            <InitialProductLearning
              collection-only
              @open-products="configure('knowledge')"
              v-if="setup.onboardingPhase !== 'settings'"
              :store-id="setup.storeId"
              :workspace-id="runtime.snapshot.workspaceId"
            />
            <div v-if="setup.onboardingPhase !== 'settings'" class="introCount">
              <strong data-product-count>{{ productCount }}</strong
              ><span>本店已采集商品</span>
            </div>
            <div class="introLayout">
              <div class="introCopy">
                <h1 v-if="setup.configSource">
                  本店正在复用「{{ setup.configSource.name }}」的基础设置
                </h1>
                <h1 v-else>完善店铺信息</h1>
                <p v-if="setup.configSource">
                  如需修改共用配置，请前往来源店铺。取消复用后可单独修改本店。
                </p>
                <p v-else>设置客服风格、发货规则和售后政策。</p>
                <ul class="introTopics">
                  <li v-for="topic in introTopics" :key="topic.label">
                    <span class="introTopicIcon" aria-hidden="true"
                      ><component :is="topic.icon"
                    /></span>
                    <button
                      v-if="setup.configSource"
                      type="button"
                      class="linkedTopic"
                      @click="runtime.showShopConfigLock(setup.storeId)"
                    >
                      {{ topic.label }}
                    </button>
                    <template v-else>{{ topic.label }}</template>
                  </li>
                </ul>
              </div>
              <div class="introArt" aria-hidden="true">
                <img :src="setupChecklist" alt="" width="260" height="220" />
              </div>
            </div>
            <div v-if="setup.configSource" class="introActions">
              <el-button data-cancel-config-reuse :loading="setup.saving" @click="cancelConfigReuse"
                >取消复用</el-button
              >
              <AppActionButton
                v-if="setup.onboardingPhase === 'settings'"
                :loading="setup.pending"
                :disabled="setup.saving"
                @click="setup.completeLinkedSetup()"
                >完成配置</AppActionButton
              >
            </div>
            <div v-else class="introActions">
              <el-button
                data-reuse-open
                :title="setup.reuseSources.length ? undefined : '暂无可复用的其他店铺'"
                :disabled="setup.loading || setup.saving || !setup.reuseSources.length"
                @click="setup.openReuse()"
              >
                复用其他店铺配置
              </el-button>
              <AppActionButton data-start :disabled="setup.loading" @click="setup.step = 1">
                开始配置
              </AppActionButton>
            </div>
          </template>
          <template v-else-if="setup.step === 1">
            <el-button
              v-if="setup.onboardingPhase === 'settings' && setup.reuseSources.length"
              @click="setup.openReuse()"
              >复用其他店铺配置</el-button
            >
            <h2>客服回复风格</h2>
            <div class="styleColumns">
              <div class="styleOptions" role="group" aria-label="客服风格">
                <button
                  v-for="style in styles"
                  :key="style.id"
                  type="button"
                  :data-style="style.id"
                  :aria-pressed="selectedStyle.id === style.id"
                  @click="chooseReplyStyle(style.id)"
                >
                  <span class="styleIcon" :class="style.id"
                    ><component :is="style.icon" aria-hidden="true"
                  /></span>
                  <span
                    ><strong>{{ style.name }}</strong
                    ><small>{{ style.description }}</small></span
                  >
                  <span class="styleCheck" v-if="selectedStyle.id === style.id" aria-hidden="true"
                    >✓</span
                  >
                </button>
              </div>
              <aside class="conversationPreview">
                <h3>
                  <ChatDotRound aria-hidden="true" />对话预览
                  <small>{{ selectedStyle.name }}</small>
                </h3>
                <div class="conversationBody">
                  <div class="buyerMessage"><span>这款有几个尺寸？</span><b>客</b></div>
                  <div class="aiMessage">
                    <b>AI</b><span>{{ selectedStyle.sample }}</span>
                  </div>
                </div>
              </aside>
            </div>
            <label class="styleRuleField"
              >客服回复要求
              <el-input
                v-model="setup.draft.customPrompt"
                type="textarea"
                aria-label="客服回复要求"
                :rows="3"
                :maxlength="8000"
                placeholder="例如：先回答买家的问题，日常咨询尽量在 80 字以内，安装步骤可分点说明。"
              />
            </label>
            <ReplyPacingSettings
              :key="setup.storeId"
              compact
              :store-id="setup.storeId"
              :deferred="setup.reuseApplied?.pacing?.value"
              :deferred-baseline="setup.reuseApplied?.pacing?.baseline"
              @confirmed="setup.confirmManualPacing"
              @busy="pacingBusy = $event"
            />
          </template>
          <template v-else-if="setup.step === 2">
            <div
              class="fieldSection"
              v-if="!setup.focusTopic || setup.focusTopic === 'origin'"
              data-policy-topic="origin"
              tabindex="-1"
              :class="{ targeted: setup.focusTopic === 'origin' }"
            >
              <SetupFaqFieldGroup
                :key="setup.storeId"
                heading="从哪里发货呢？"
                hint="可多选，支持输入详细地址（至少选 1 个）"
                :question="setup.faq.rows.origin?.draft.question ?? ''"
                :keywords="setup.faq.rows.origin?.draft.keywords ?? ''"
                :editable="!setup.focusTopic && Boolean(setup.faq.rows.origin)"
                @update:keywords="
                  setup.faq.rows.origin && (setup.faq.rows.origin.draft.keywords = $event)
                "
              />
              <el-select
                :teleported="false"
                v-model="setup.draft.origins"
                multiple
                filterable
                allow-create
                default-first-option
                placeholder="请选择或输入发货地"
                aria-label="发货地"
                ><el-option v-for="origin in origins" :key="origin" :label="origin" :value="origin"
              /></el-select>
            </div>
            <div
              class="fieldSection"
              v-if="!setup.focusTopic || setup.focusTopic === 'carrier'"
              data-policy-topic="carrier"
              tabindex="-1"
              :class="{ targeted: setup.focusTopic === 'carrier' }"
            >
              <SetupFaqFieldGroup
                :key="setup.storeId"
                heading="常用哪些快递呢？"
                hint="可多选，支持输入其他快递公司（至少选 1 个）"
                :question="setup.faq.rows.carrier?.draft.question ?? ''"
                :keywords="setup.faq.rows.carrier?.draft.keywords ?? ''"
                :editable="!setup.focusTopic && Boolean(setup.faq.rows.carrier)"
                @update:keywords="
                  setup.faq.rows.carrier && (setup.faq.rows.carrier.draft.keywords = $event)
                "
              />
              <el-select
                :teleported="false"
                v-model="setup.draft.carriers"
                multiple
                filterable
                allow-create
                default-first-option
                placeholder="请选择或输入快递公司"
                aria-label="常用快递"
                ><el-option
                  v-for="carrier in carriers"
                  :key="carrier"
                  :label="carrier"
                  :value="carrier"
              /></el-select>
            </div>
            <div
              class="fieldSection"
              v-if="!setup.focusTopic || setup.focusTopic === 'courier'"
              data-policy-topic="courier"
              tabindex="-1"
              :class="{ targeted: setup.focusTopic === 'courier' }"
            >
              <SetupFaqFieldGroup
                :key="setup.storeId"
                heading="支持客户指定快递吗？"
                :question="setup.faq.rows.courier?.draft.question ?? ''"
                :keywords="setup.faq.rows.courier?.draft.keywords ?? ''"
                :editable="!setup.focusTopic && Boolean(setup.faq.rows.courier)"
                @update:keywords="
                  setup.faq.rows.courier && (setup.faq.rows.courier.draft.keywords = $event)
                "
              />
              <el-radio-group v-model="setup.draft.designatedCourier" aria-label="支持指定快递"
                ><el-radio :value="true" border>是</el-radio
                ><el-radio :value="false" border>否</el-radio></el-radio-group
              >
            </div>
            <div
              class="fieldSection"
              v-if="!setup.focusTopic || setup.focusTopic === 'dispatch'"
              data-policy-topic="dispatch"
              tabindex="-1"
              :class="{ targeted: setup.focusTopic === 'dispatch' }"
            >
              <SetupFaqFieldGroup
                :key="setup.storeId"
                heading="一般多久发货呢？"
                hint="请选择通常的发货时间"
                :question="setup.faq.rows.dispatch?.draft.question ?? ''"
                :keywords="setup.faq.rows.dispatch?.draft.keywords ?? ''"
                :editable="!setup.focusTopic && Boolean(setup.faq.rows.dispatch)"
                @update:keywords="
                  setup.faq.rows.dispatch && (setup.faq.rows.dispatch.draft.keywords = $event)
                "
              />
              <el-radio-group v-model="dispatchChoice" class="dispatchOptions" aria-label="发货时效"
                ><el-radio
                  v-for="option in [...dispatchOptions, '其他']"
                  :key="option"
                  :value="option"
                  border
                  >{{ option }}</el-radio
                ></el-radio-group
              ><el-input
                v-if="dispatchChoice === '其他'"
                v-model="setup.draft.dispatchTime"
                class="conditionalField"
                placeholder="请填写本店实际发货时效"
                aria-label="其他发货时效"
                maxlength="2000"
              />
            </div>
            <div
              class="fieldSection"
              v-if="!setup.focusTopic || setup.focusTopic === 'insurance'"
              data-policy-topic="insurance"
              tabindex="-1"
              :class="{ targeted: setup.focusTopic === 'insurance' }"
            >
              <SetupFaqFieldGroup
                :key="setup.storeId"
                heading="提供运费险吗？"
                :question="setup.faq.rows.insurance?.draft.question ?? ''"
                :keywords="setup.faq.rows.insurance?.draft.keywords ?? ''"
                :editable="!setup.focusTopic && Boolean(setup.faq.rows.insurance)"
                @update:keywords="
                  setup.faq.rows.insurance && (setup.faq.rows.insurance.draft.keywords = $event)
                "
              />
              <el-radio-group v-model="setup.draft.freightInsurance" aria-label="提供运费险"
                ><el-radio :value="true" border>是</el-radio
                ><el-radio :value="false" border>否</el-radio></el-radio-group
              >
              <div v-if="setup.draft.freightInsurance" class="conditionalField">
                <label class="fieldLabel">运费险超额部分由谁承担？</label
                ><el-radio-group
                  v-model="setup.draft.insuranceExcessPayer"
                  aria-label="运费险超额承担方"
                  ><el-radio value="merchant" border>商家承担</el-radio
                  ><el-radio value="buyer" border>买家承担</el-radio
                  ><el-radio value="negotiate" border>双方协商</el-radio></el-radio-group
                ><el-input
                  v-model="setup.draft.insuranceNotes"
                  class="conditionalField"
                  type="textarea"
                  :rows="2"
                  maxlength="2000"
                  placeholder="请补充运费险的其他说明（选填）"
                  aria-label="运费险说明"
                />
              </div>
            </div>
            <div v-if="!setup.focusTopic || setup.focusTopic === 'dispatch'" class="shippingExtras">
              <label class="fieldLabel">其他发货说明（选填）</label
              ><el-input
                v-model="setup.draft.shippingNotes"
                type="textarea"
                :rows="2"
                maxlength="2000"
                placeholder="如特殊地区、预售商品或节假日安排"
                aria-label="其他发货说明"
              />
            </div>
          </template>
          <template v-else-if="setup.step === 3">
            <h2 class="receptionStepTitle">接待设置</h2>
            <div class="receptionSettings">
              <section
                ref="welcomeSection"
                data-welcome-settings
                tabindex="-1"
                aria-label="进店欢迎"
              >
                <ShopOpsPanel
                  view-key="welcome"
                  :store-id="setup.storeId"
                  embedded
                  :deferred-save="setup.receptionDeferred"
                  :setup-draft="
                    setup.receptionDeferred ? (setup.reuseApplied?.reception ?? null) : null
                  "
                  @update:welcome="setup.updateReceptionPart('welcome', $event)"
                  @update:handoff="setup.updateReceptionPart('handoff', $event)"
                  @busy="receptionPending.welcome = $event"
                />
              </section>
              <section
                ref="transferSection"
                data-transfer-settings
                tabindex="-1"
                aria-label="转人工设置"
              >
                <ShopOpsPanel
                  view-key="transfer"
                  :store-id="setup.storeId"
                  embedded
                  :deferred-save="setup.receptionDeferred"
                  :setup-draft="
                    setup.receptionDeferred ? (setup.reuseApplied?.reception ?? null) : null
                  "
                  @update:welcome="setup.updateReceptionPart('welcome', $event)"
                  @update:handoff="setup.updateReceptionPart('handoff', $event)"
                  @busy="receptionPending.transfer = $event"
                />
              </section>
            </div>
          </template>
          <template v-else-if="setup.step === 4">
            <h2 v-if="!setup.focusTopic">售后政策设置</h2>
            <div class="afterSalesForm">
              <section
                v-for="field in afterSales.filter(
                  (field) => !setup.focusTopic || field.topic === setup.focusTopic,
                )"
                :key="field.key"
                :data-policy-topic="field.topic"
                tabindex="-1"
                :class="{ targeted: setup.focusTopic === field.topic }"
                class="fieldSection"
              >
                <h3>{{ field.title }}</h3>
                <el-radio-group v-model="setup.draft[field.key]" :aria-label="field.title"
                  ><el-radio :value="true" border>是</el-radio
                  ><el-radio :value="false" border>否</el-radio></el-radio-group
                >
                <div v-if="setup.draft[field.key]" class="conditionalField">
                  <template v-if="field.key === 'cashbackSupported'"
                    ><label class="fieldLabel">返现金额（元）</label
                    ><el-input
                      v-model="setup.draft.cashbackAmount"
                      inputmode="decimal"
                      placeholder="请填写实际活动金额"
                      aria-label="返现金额"
                      maxlength="30" /></template
                  ><template v-if="field.key === 'compensationSupported'"
                    ><label class="fieldLabel">小额补偿上限（元）</label
                    ><el-input
                      v-model="setup.draft.compensationLimit"
                      inputmode="decimal"
                      placeholder="请填写本店确认的补偿上限"
                      aria-label="小额补偿上限"
                      maxlength="30" /></template
                  ><label class="fieldLabel conditionalField">{{ field.label }}</label
                  ><el-input
                    v-model="setup.draft[field.policy]"
                    type="textarea"
                    :rows="2"
                    maxlength="2000"
                    :placeholder="'请填写本店实际的' + field.label"
                    :aria-label="field.label"
                  />
                </div>
              </section>
            </div>
            <div
              class="fieldSection"
              v-if="!setup.focusTopic || setup.focusTopic === 'warranty'"
              data-policy-topic="warranty"
              tabindex="-1"
              :class="{ targeted: setup.focusTopic === 'warranty' }"
            >
              <label class="fieldLabel"
                >保修政策（选填）<el-input
                  v-model="setup.draft.warrantyPolicy"
                  type="textarea"
                  aria-label="保修政策"
                  maxlength="2000"
              /></label>
            </div>
            <p v-if="!setup.focusTopic" class="quietNote">
              请核对以上政策，保存后将写入本店客服规则；不会自动处理退款、返现或补偿。
            </p>
            <section
              v-if="setup.reuseApplied && setup.reuseSummary"
              class="reuseSummary"
              data-reuse-summary
            >
              <h3>复用来源与保存状态</h3>
              <dl>
                <dt>来源店铺</dt>
                <dd>
                  {{ setup.reuseSummary.storeName }}（{{
                    platformName(setup.reuseSummary.platform)
                  }}）
                </dd>
                <dt>复用类别</dt>
                <dd>{{ setup.reuseSummary.sections.join('、') }}</dd>
                <template v-if="setup.reuseSummary.retainedReception.length">
                  <dt>保留的接待项</dt>
                  <dd>
                    {{
                      setup.reuseSummary.retainedReception.join('、')
                    }}（本次未重新选择，沿用上次导入草稿）
                  </dd>
                </template>
                <template v-if="setup.reuseSummary.retainedReception.length">
                  <dt>保留之前草稿</dt>
                  <dd>{{ setup.reuseSummary.retainedReception.join('、') }}</dd>
                </template>
                <dt>保存状态</dt>
                <dd>
                  <span
                    v-for="part in setup.reuseParts"
                    :key="part.key"
                    class="reusePart"
                    :data-reuse-part="part.key"
                    >{{ part.label }}：{{ part.state === 'saved' ? '已保存' : '待保存' }}</span
                  >
                </dd>
              </dl>
              <p class="quietNote">
                来源店铺只读，不会被修改；最终保存只写入本店，按项目原命令逐项保存并回读。
              </p>
            </section>
          </template>
          <template v-else>
            <div v-if="!setup.onboardingPhase" class="finishHero">
              <span class="successSymbol" aria-hidden="true">✓</span>
              <h1>设置完成</h1>
              <p>本店客服设置已保存，请在训练场核对实际回复效果。</p>
            </div>
            <h2 v-if="setup.onboardingPhase" class="summaryTitle">店铺信息摘要</h2>
            <div class="summaryGrid">
              <section class="summaryGroup styleSummary">
                <h3>客服风格</h3>
                <dl>
                  <dt>AI 客服风格</dt>
                  <dd>{{ selectedStyle.name }}</dd>
                  <dt>客服回复要求</dt>
                  <dd class="customRuleSummary">{{ setup.draft.customPrompt || '未补充' }}</dd>
                </dl>
              </section>
              <section class="summaryGroup logistics-summary">
                <h3>物流设置</h3>
                <dl>
                  <dt>发货地</dt>
                  <dd>{{ setup.draft.origins.join('、') || '未填写' }}</dd>
                  <dt>常用快递</dt>
                  <dd>{{ setup.draft.carriers.join('、') || '未填写' }}</dd>
                  <dt>支持指定快递</dt>
                  <dd>{{ yesNo(setup.draft.designatedCourier) }}</dd>
                </dl>
              </section>
              <section class="summaryGroup shipping-summary">
                <h3>发货政策</h3>
                <dl>
                  <dt>发货时效</dt>
                  <dd>{{ setup.draft.dispatchTime || '未填写' }}</dd>
                  <dt>运费险</dt>
                  <dd>
                    {{ yesNo(setup.draft.freightInsurance)
                    }}<template v-if="setup.draft.freightInsurance"
                      >（超额部分：{{ payerNames[setup.draft.insuranceExcessPayer] }}）{{
                        setup.draft.insuranceNotes
                      }}</template
                    >
                  </dd>
                  <template v-if="setup.draft.shippingNotes"
                    ><dt>其他说明</dt>
                    <dd>{{ setup.draft.shippingNotes }}</dd></template
                  >
                </dl>
              </section>
              <section class="summaryGroup afterSalesSummary">
                <h3>售后政策</h3>
                <dl>
                  <template
                    v-for="field in afterSales.filter(
                      (field) => !setup.focusTopic || field.topic === setup.focusTopic,
                    )"
                    :key="field.key"
                    ><dt>{{ field.title.replace('吗？', '').replace('？', '') }}</dt>
                    <dd>
                      {{ yesNo(setup.draft[field.key])
                      }}<template v-if="setup.draft[field.key]"
                        >：<template v-if="field.key === 'cashbackSupported'"
                          >{{ setup.draft.cashbackAmount }} 元；</template
                        ><template v-if="field.key === 'compensationSupported'"
                          >上限 {{ setup.draft.compensationLimit }} 元；</template
                        >{{ setup.draft[field.policy] || '未补充说明' }}</template
                      >
                    </dd></template
                  >
                </dl>
              </section>
            </div>
            <p v-if="setup.reuseSummary" class="quietNote">
              本次从「{{ setup.reuseSummary.storeName }}」一次性复制了{{
                setup.reuseSummary.sections.join('、')
              }}，不保持关联；之后两店各自独立。
            </p>
            <p class="quietNote">完成设置不会自动开启 AI，正式发送仍需逐条批准。</p>
            <div class="finishToolbar">
              <div v-if="!setup.onboardingPhase" class="setupShortcuts">
                <button @click="configure('goods')">商品知识</button
                ><button @click="configure('training')">AI训练场</button>
              </div>
              <footer v-if="setup.onboardingPhase" class="finishActions">
                <el-button :disabled="setup.saving" @click="editAgain">返回修改</el-button>
                <AppActionButton
                  :disabled="setup.loading || navigationBusy"
                  :loading="setup.saving || setup.pending"
                  @click="setup.completeOnboarding"
                  >确认并保存</AppActionButton
                >
              </footer>
              <footer v-else class="finishActions">
                <el-button @click="editAgain">重新修改</el-button>
                <el-button @click="configure('knowledge')">继续知识库配置</el-button>
                <AppActionButton @click="setup.finish()">完成并返回</AppActionButton>
              </footer>
            </div>
          </template>
          <SetupAnswerImages
            v-if="focusedFaq"
            :key="[setup.storeId, setup.focusTopic].join()"
            :workspace-id="runtime.snapshot.workspaceId"
            v-model="focusedFaq.answerImageIds"
          />
          <el-checkbox v-if="focusedFaq" v-model="focusedFaq.matchEnabled">参与匹配</el-checkbox>
        </fieldset>
        <div v-if="setup.configSource && setup.step > 0" class="linkedStep">
          <p>本店正在复用「{{ setup.configSource.name }}」的基础设置。</p>
          <el-button @click="runtime.showShopConfigLock(setup.storeId)">修改配置</el-button>
          <el-button @click="setup.step = 0">返回开始配置</el-button>
        </div>
        <el-alert
          v-if="fieldValidation || setup.error"
          class="wizardError"
          :title="fieldValidation || setup.error"
          type="error"
          :closable="false"
          show-icon
        />
        <el-button v-if="setup.faq.conflict" :disabled="navigationBusy" @click="acceptLatestFaq"
          >载入本项最新问答</el-button
        >
        <el-button
          v-else-if="setup.error"
          class="conditionalField"
          :loading="setup.loading"
          :disabled="navigationBusy"
          @click="setup.loadRules()"
          >重新载入</el-button
        >
        <el-button
          v-if="setup.error && setup.receptionDeferred"
          class="conditionalField"
          data-reuse-refresh-baseline
          :disabled="navigationBusy"
          @click="retryReuseSave"
          >以最新接待配置为基线重试</el-button
        >
        <el-button
          v-if="setup.error && setup.reuseApplied?.pacing?.pending"
          class="conditionalField"
          :disabled="navigationBusy"
          @click="retryPacingSave"
          >核对本店最新间隔</el-button
        >
        <footer v-if="setup.focusTopic && !setup.configSource" class="wizardFooter policyActions">
          <el-button :disabled="navigationBusy" @click="setup.dismiss()">取消</el-button
          ><AppActionButton
            :loading="setup.saving"
            :disabled="
              navigationBusy ||
              !setup.loaded ||
              !focusedFaq ||
              setup.faq.loading ||
              !!setup.faq.error
            "
            @click="setup.saveFocusedTopic()"
            >确认保存</AppActionButton
          >
        </footer>
        <footer
          v-else-if="!setup.configSource && setup.step > 0 && setup.step < 5"
          class="wizardFooter"
        >
          <el-button data-back :disabled="navigationBusy" @click="setup.step--">上一步</el-button
          ><span>{{
            setup.step === 3
              ? setup.receptionDeferred
                ? '导入的接待内容将在最后统一保存'
                : '关键词与欢迎设置会自动保存'
              : '政策尚未保存'
          }}</span
          ><AppActionButton
            v-if="setup.step < 4"
            data-next
            :disabled="setup.loading || navigationBusy"
            @click="next"
            >下一步</AppActionButton
          ><AppActionButton
            v-else
            data-save
            :loading="navigationBusy"
            :disabled="setup.loading"
            @click="save"
            >{{ setup.onboardingPhase ? '下一步，确认信息' : '保存并完成' }}</AppActionButton
          >
        </footer>
      </section>
    </div>
  </component>
  <div
    v-if="setup.reuse.dialog"
    class="reuseDialog"
    role="dialog"
    aria-modal="true"
    aria-label="复用其他店铺配置"
    @keydown.esc="!setup.reuse.loading && setup.closeReuse()"
  >
    <div class="reuseCard">
      <header class="reuseHead">
        <h2>复用其他店铺配置</h2>
        <button
          type="button"
          data-reuse-cancel
          aria-label="关闭复用配置"
          :disabled="setup.reuse.loading"
          @click="setup.closeReuse()"
        >
          ×
        </button>
      </header>
      <p>选中的配置会复制到本店草稿。保存后，两家店可以分别修改。</p>
      <label class="reuseSource"
        ><span>来源店铺</span>
        <el-select
          :model-value="setup.reuse.sourceId"
          :teleported="false"
          data-reuse-source
          placeholder="请选择当前工作区的其他店铺"
          @update:model-value="chooseReuseSource"
          ><el-option
            v-for="item in setup.reuseSources"
            :key="item.id"
            :value="item.id"
            :label="`${item.storeName} · ${platformName(item.platform)}`"
        /></el-select>
      </label>
      <p v-if="setup.reuse.loading" class="reuseLoading" role="status">正在读取来源店铺设置…</p>
      <el-alert
        v-if="setup.reuse.error"
        :title="setup.reuse.error"
        type="error"
        :closable="false"
        show-icon
      />
      <el-button
        v-if="setup.reuse.error && !setup.reuse.loaded && !setup.reuse.loading"
        data-reuse-retry
        @click="chooseReuseSource(setup.reuse.sourceId)"
        >重试</el-button
      >
      <p class="reuseScope">
        本店将持续使用来源店铺的客服风格、物流与发货、接待设置和售后政策。
        接待设置包括文字欢迎和店铺关键词。平台客服账号、媒体与平台规则继续单独管理。
      </p>
      <template v-if="setup.reuse.loaded">
        <dl class="reuseMeta">
          <dt>来源店铺</dt>
          <dd data-reuse-source-name>{{ setup.reuse.loaded.storeName }}</dd>
          <dt>平台</dt>
          <dd>{{ platformName(setup.reuse.loaded.platform) }}</dd>
        </dl>
        <el-alert
          v-if="setup.reuseCrossPlatform"
          type="warning"
          :closable="false"
          show-icon
          title="来源与当前店铺平台不同，请核对物流、发货与售后承诺后再复用。"
        />
        <el-checkbox
          v-if="setup.reuseNeedsReplace"
          v-model="setup.reuse.replaceConfirm"
          data-reuse-confirm
          >当前店铺已有配置，确认改为使用来源店铺的配置</el-checkbox
        >
      </template>
      <footer class="reuseActions">
        <el-button data-reuse-cancel :disabled="setup.reuse.loading" @click="setup.closeReuse()"
          >取消</el-button
        >
        <AppActionButton
          data-reuse-apply
          :loading="setup.saving"
          :disabled="
            setup.reuse.loading ||
            !setup.reuse.loaded ||
            (setup.reuseNeedsReplace && !setup.reuse.replaceConfirm)
          "
          @click="applyReuse"
          >确认复用</AppActionButton
        >
      </footer>
    </div>
  </div>
</template>
<style scoped>
.shopSetupPage.newStoreSettings {
  top: 216px;
}
.shopSetupPage.introSettingsPage {
  top: 212px;
  background: #edf3fc;
}
.introSettingsPage .wizardScroll {
  padding: 0 clamp(14px, 3vw, 56px) 38px;
}
.introSettingsPage .introCard {
  max-width: 1440px;
}
:global(body:has(.shopSetupPage) > .el-message) {
  z-index: 4200 !important;
}
:global(.el-overlay:has(.cancelConfigReuseBox)) {
  z-index: 5300 !important;
}
:global(.el-overlay:has(.shopSetupConflictBox)) {
  /* Element Plus 2.8.8 为遮罩分配内联层级；仅此确认框需高于固定店铺助手。 */
  z-index: 4000 !important;
}
.shopSetupPage {
  position: fixed;
  inset: var(--titlebarHeight, 52px) 0 0 var(--sidebarWidth, 300px);
  z-index: 2100;
  background: #f7f8fa;
  color: #18283d;
  font-size: 14px;
  container: shop-guide / inline-size;
  display: flex;
  flex-direction: column;
}
.wizardStepRow .wizardSteps {
  max-width: 840px;
  margin: 0 auto 30px;
}
.wizardStepRow {
  position: relative;
  padding-inline: 36px;
}
.wizardDismiss {
  position: absolute;
  top: 0;
  right: 0;
  background: transparent;
  border: 0;
  border-radius: 6px;
  font-size: 24px;
  color: #637288;
  cursor: pointer;
  width: 32px;
  height: 32px;
  line-height: 1;
}
.wizardDismiss:enabled:hover {
  background: #eff3f9;
}
.wizardScroll {
  flex: 1;
  overflow: auto;
  padding: 16px 24px 48px;
}
.wizardCard {
  box-sizing: border-box;
  max-width: 840px;
  margin: 0 auto;
  padding: 18px 16px 16px;
  border-radius: 12px;
  background: white;
  box-shadow: 0 3px 5px #14233814;
}
.wizardCard h1 {
  font-size: 21px;
  margin: 16px 0 12px;
  color: #142338;
}
.wizardCard h2 {
  font-size: 17px;
  font-weight: 600;
  margin: 0 0 16px;
}
.wizardCard h3 {
  font-size: 14px;
  font-weight: 600;
  margin: 0 0 14px;
}
.introCard {
  padding: clamp(20px, 3cqw, 42px);
  border: 1px solid #dbe5f5;
  border-radius: 14px;
  box-shadow: 0 4px 14px #224a8610;
}
.introCount {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}
.introCount strong {
  color: #1766ff;
  font-size: 44px;
  font-weight: 600;
  line-height: 1.2;
}
.introCount span {
  font-size: 16px;
}
.introLayout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(164px, 0.56fr);
  align-items: center;
  gap: clamp(18px, 3cqw, 42px);
}
.introCopy h1 {
  margin: 0;
  color: #142547;
  font-size: clamp(24px, 3cqw, 39px);
  font-weight: 700;
  line-height: 1.2;
  overflow-wrap: anywhere;
  text-wrap: balance;
}
.introCopy p {
  margin: 8px 0 0;
  color: #53627a;
  font-size: clamp(13px, 1.4cqw, 17px);
  line-height: 1.5;
}
.introTopics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: clamp(14px, 2cqw, 24px);
  margin: clamp(18px, 3cqw, 36px) 0 0;
  padding: 0;
  list-style: none;
}
.introTopics li {
  display: flex;
  align-items: center;
  gap: clamp(7px, 1.3cqw, 14px);
  color: #172a48;
  font-size: clamp(13px, 1.7cqw, 19px);
  font-weight: 650;
}
.introTopicIcon {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: clamp(32px, 4.5cqw, 52px);
  aspect-ratio: 1;
  border-radius: 10px;
  color: #2252cf;
  background: #eaf1ff;
}
.introTopicIcon svg {
  width: 52%;
}
.introArt {
  display: grid;
  place-items: center;
  border-left: 1px solid #e3ebf6;
  padding-left: 18px;
}
.introArt img {
  display: block;
  width: min(100%, 250px);
  height: auto;
  aspect-ratio: 1.18;
  object-fit: contain;
}
.introActions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  margin-top: clamp(24px, 3cqw, 38px);
  padding-top: clamp(16px, 2.2cqw, 24px);
  border-top: 1px solid #e4ebf5;
}
.introActions :deep(.el-button) {
  margin-left: 0;
  min-height: 40px;
  padding-inline: clamp(16px, 2.6cqw, 34px);
  border-radius: 8px;
  font-size: 14px;
}
.introActions :deep(.appActionButton) {
  --actionButtonColor: #2456e8;
}
@container shop-guide (max-width: 540px) {
  .introLayout {
    grid-template-columns: minmax(0, 1fr);
  }
  .introArt {
    display: none;
  }
}
.setupShortcuts {
  display: flex;
  flex-wrap: wrap;
  gap: 22px;
  justify-content: center;
  margin-top: 26px;
}
.setupShortcuts button {
  padding: 0;
  color: #3678db;
  font-size: 12px;
  background: none;
  border: 0;
  cursor: pointer;
}
.quietNote {
  font-size: 12px;
  color: #8b96a6;
  line-height: 1.8;
  margin-top: 18px;
}
.styleColumns {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
  gap: 12px;
}
.styleOptions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.styleOptions button {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 82px;
  background: #fff;
  border: 1px solid #d4dbe6;
  border-radius: 11px;
  padding: 12px;
  text-align: left;
  cursor: pointer;
  color: #18283d;
  font: inherit;
}
.styleOptions button[aria-pressed='true'] {
  background: #eff4ff;
  border-color: #396bfa;
  box-shadow: inset 0 0 0 1px #396bfa;
}
.styleCheck {
  position: absolute;
  top: 5px;
  right: 5px;
  border-radius: 50%;
  width: 16px;
  height: 16px;
  display: grid;
  place-items: center;
  background: #396bfa;
  color: white;
  font-size: 11px;
}
.styleOptions small {
  display: block;
  color: #66758b;
  font-size: 12px;
  line-height: 1.45;
  margin-top: 3px;
}
.styleIcon {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 10px;
  flex: none;
}
.styleIcon svg {
  width: 22px;
  height: 22px;
}
.styleIcon.soft {
  background: #e1f5ea;
  color: #22985a;
}
.styleIcon.professional {
  background: #e7edff;
  color: #396bfa;
}
.styleIcon.practical {
  background: #efe8ff;
  color: #8345cf;
}
.styleIcon.warm {
  background: #fff1df;
  color: #db8116;
}
.styleRuleField {
  display: grid;
  gap: 10px;
  margin: 16px 0 12px;
  padding-top: 16px;
  border-top: 1px solid #e3e8f0;
  font-size: 16px;
  font-weight: 600;
}
.conversationPreview h3 {
  display: flex;
  align-items: center;
  gap: 8px;
}
.conversationPreview h3 svg {
  width: 17px;
}
.conversationPreview h3 small {
  font-size: 12px;
  font-weight: 400;
  color: #64748b;
  border-left: 1px solid #d4dbe6;
  padding-left: 8px;
}
@container shop-guide (max-width: 460px) {
  .styleOptions {
    grid-template-columns: 1fr;
  }
}
.customRuleSummary {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.conversationPreview {
  background: #f0f3fa;
  padding: 12px;
  border-radius: 8px;
}
.conversationBody {
  background: #fff;
  border-radius: 5px;
  min-height: 100px;
  padding: 12px 8px;
}
.buyerMessage,
.aiMessage {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-bottom: 20px;
  font-size: 12px;
  line-height: 1.8;
}
.buyerMessage {
  justify-content: flex-end;
}
.buyerMessage span {
  background: #f2f3f5;
  border-radius: 12px 12px 2px 12px;
  padding: 8px 10px;
}
.buyerMessage b,
.aiMessage b {
  border-radius: 50%;
  height: 25px;
  min-width: 25px;
  display: grid;
  place-items: center;
  color: white;
  background: #9aa4b3;
  font-weight: 400;
}
.aiMessage b {
  background: #218bff;
}
.aiMessage span {
  background: #e8f4ff;
  padding: 8px 10px;
  border-radius: 2px 12px 12px;
}
.fieldSection {
  margin: 0 0 26px;
}
.fieldSection p {
  color: #708199;
  margin: 0 0 16px;
  line-height: 1.7;
}
.shippingCard .fieldSection {
  padding-bottom: 18px;
  margin-bottom: 18px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.shippingCard .fieldSection h2,
.shippingCard .fieldSection h3 {
  font-size: 17px;
  line-height: 1.45;
}
.shippingFieldHeading {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 12px;
  margin-bottom: 12px;
}
.shippingFieldHeading h2,
.shippingFieldHeading p {
  margin: 0;
}
.shippingFieldHeading p {
  font-size: 13px;
}
.fieldSection :deep(.el-select) {
  width: 100%;
}
.fieldSection :deep(.el-radio-group) {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}
.fieldSection :deep(.el-radio.is-bordered) {
  margin: 0;
  height: 48px;
  min-width: 100px;
  padding: 0 20px;
  border-radius: 6px;
}
.fieldSection :deep(.el-radio.is-bordered.is-checked) {
  background: #e7f4ff;
  border-color: #238cff;
}
.dispatchOptions :deep(.el-radio.is-bordered) {
  min-width: 0;
  height: 44px;
  padding: 0 14px;
}
.shippingCard .fieldSection :deep(.el-radio.is-bordered) {
  height: 46px;
  border-radius: 11px;
  color: #202b3b;
  --el-radio-input-width: 17px;
  --el-radio-input-height: 17px;
}
.shippingCard .fieldSection :deep(.el-radio__label) {
  font-size: 16px;
  font-weight: 550;
}
.shippingCard :deep(.el-radio__inner) {
  border: 2px solid #858e9c;
}
.shippingCard .fieldSection :deep(.el-radio.is-bordered.is-checked) {
  background: #edf1ff;
  border-color: #4868ef;
}
.shippingCard :deep(.is-checked .el-radio__inner) {
  border-color: #4868ef;
  background: #4868ef;
}
.shippingCard :deep(.is-checked .el-radio__label) {
  color: #304eba;
  font-weight: 700;
}
.shippingCard .wizardFooter :deep(.el-button) {
  height: 40px;
  padding-inline: 18px;
  border-radius: 10px;
  font-size: 16px;
  font-weight: 650;
}
.conditionalField {
  margin-top: 16px;
}
.fieldLabel {
  display: block;
  margin-bottom: 9px;
  font-size: 12px;
  color: #38475b;
}
.shippingExtras {
  margin-top: 24px;
}
.fieldSection.targeted {
  outline: 2px solid #4774ec;
  outline-offset: 4px;
  border-radius: 6px;
  background: #f1f6ff;
}
.afterSalesForm .faqFields {
  grid-column: 2;
}
@container shop-guide (max-width: 600px) {
  .afterSalesForm .faqFields {
    grid-column: 1;
  }
}
.afterSalesForm {
  margin-top: 16px;
}
.afterSalesForm .fieldSection {
  display: grid;
  grid-template-columns: minmax(180px, 28%) minmax(0, 1fr);
  align-items: start;
  column-gap: 24px;
  row-gap: 8px;
  padding: 18px 0;
  margin: 0;
  border-bottom: 1px solid #e6ebf2;
}
.afterSalesForm .fieldSection h3 {
  grid-column: 1;
  margin: 0;
}
.afterSalesForm .fieldSection > :deep(.el-radio-group) {
  grid-column: 1;
  gap: 8px;
}
.afterSalesForm .fieldSection :deep(.el-radio.is-bordered) {
  min-width: 68px;
  height: 36px;
  padding: 0 12px;
}
.afterSalesForm .fieldSection > .conditionalField {
  grid-column: 2;
  grid-row: 1 / span 2;
  min-width: 0;
  margin: 0;
}
.afterSalesForm .conditionalField > .fieldLabel:first-child {
  margin-top: 0;
}
@container shop-guide (max-width: 600px) {
  .afterSalesForm .fieldSection {
    grid-template-columns: 1fr;
  }
  .afterSalesForm .fieldSection > .conditionalField {
    grid-row: auto;
    grid-column: 1;
  }
}
.wizardFooter {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  margin-top: 28px;
  padding-top: 26px;
  border-top: 1px solid #e3e7ee;
}
.wizardFooter span {
  color: #9aa4b3;
  font-size: 12px;
  margin-left: auto;
}
.wizardFooter :deep(.el-button + .el-button) {
  margin-left: 0;
}
.wizardError {
  margin-top: 18px;
}
.wizardFields {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
.wizardFields:disabled {
  pointer-events: none;
}
.loadingBanner {
  margin-bottom: 20px;
  color: #3c80df;
  font-size: 13px;
}
/* Compact receipt for the final step. Long merchant policies stay fully readable. */
.shopSetupPage .wizardScroll.finishScroll {
  padding: 12px clamp(12px, 2cqw, 28px) 16px;
}
.finishScroll .wizardStepRow .wizardSteps {
  margin-bottom: 14px;
}
.shopSetupPage .finishScroll .finishCard {
  max-width: 1120px;
  padding: 16px 20px;
}
.finishHero,
.finishToolbar,
.finishActions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.finishHero {
  padding-bottom: 12px;
  border-bottom: 1px solid #dfe5ed;
}
.successSymbol {
  display: inline-grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  color: white;
  background: #21975a;
}
.finishHero h1,
.finishHero p,
.finishCard .summaryTitle {
  margin: 0;
}
.finishHero h1 {
  font-size: 18px;
}
.finishHero p {
  font-size: 13px;
  color: #63748c;
}
.summaryGrid {
  margin-block: 12px;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.styleSummary {
  grid-column: 1 / -1;
}
.afterSalesSummary {
  grid-column: 2;
  grid-row: 2 / span 2;
}
.summaryGroup {
  min-width: 0;
  padding: 10px 14px;
  border: 1px solid #e1e6ee;
  border-radius: 8px;
}
.summaryGroup h3 {
  margin: 0 0 6px;
}
.summaryGroup dl {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 4px 14px;
  font-size: 13px;
  line-height: 1.5;
  margin: 0;
}
.summaryGroup dt {
  color: #596a81;
}
.summaryGroup dd {
  margin: 0;
  overflow-wrap: anywhere;
  white-space: pre-line;
}
.finishCard .quietNote {
  margin: 6px 0;
  text-align: left;
}
.finishToolbar {
  justify-content: space-between;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid #dfe5ed;
}
.finishToolbar .setupShortcuts {
  margin: 0;
}
.finishActions {
  justify-content: flex-end;
  margin-left: auto;
}
.finishActions :deep(.el-button) {
  margin-left: 0;
}
.shopSetupResume {
  position: fixed;
  right: 30px;
  bottom: 24px;
  z-index: 1800;
  box-shadow: 0 4px 16px #3377ff30;
}
.shopSetupPage :deep(.el-button:not(.appActionButton)) {
  min-height: 36px;
  border-radius: 3px;
}
.linkedTopic {
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  padding: 0;
  cursor: pointer;
}
.linkedStep {
  padding: 24px;
}
.reuseBanner {
  box-sizing: border-box;
  max-width: 840px;
  margin: 0 auto 12px;
  padding: 10px 14px;
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  border: 1px solid #cfe0ff;
  border-radius: 8px;
  background: #f2f7ff;
  color: #31639f;
  font-size: 12px;
  line-height: 1.6;
}
.reuseBanner button {
  flex: none;
  border: 0;
  background: none;
  color: #2d70ff;
  font-size: 12px;
  cursor: pointer;
  padding: 0;
}
.reuseDialog {
  position: fixed;
  inset: 0;
  z-index: 5100;
  display: grid;
  place-items: center;
  padding: 24px;
  background: #0e1c304d;
}
.reuseCard {
  box-sizing: border-box;
  width: min(560px, 100%);
  max-height: calc(100vh - 120px);
  overflow: auto;
  border-radius: 12px;
  background: white;
  padding: 20px 22px 18px;
  box-shadow: 0 18px 48px #0e1c3033;
  color: #293d59;
  font-size: 13px;
  line-height: 1.7;
}
.reuseHead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.reuseHead h2 {
  margin: 0;
  font-size: 18px;
  color: #142338;
}
.reuseHead button {
  width: 30px;
  height: 30px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: #728095;
  font-size: 22px;
  cursor: pointer;
}
.reuseSource {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 14px 0;
  color: #38475b;
}
.reuseSource :deep(.el-select) {
  width: 100%;
}
.reuseLoading {
  margin: 8px 0;
  color: #3c80df;
}
.reuseMeta {
  display: grid;
  grid-template-columns: 88px 1fr;
  gap: 4px 12px;
  margin: 12px 0;
  font-size: 12px;
}
.reuseMeta dt {
  color: #7c899b;
}
.reuseMeta dd {
  margin: 0;
  font-weight: 600;
}
.reuseOptions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
  margin: 14px 0 10px;
  padding: 12px;
  border: 1px solid #e3e8f0;
  border-radius: 8px;
}
.reuseOptions legend {
  padding: 0 6px;
  color: #50647f;
  font-size: 12px;
}
.reuseOptions :deep(.el-checkbox) {
  margin-right: 0;
}
.reuseScope {
  margin: 8px 0;
  color: #7c899b;
  font-size: 12px;
}
.reuseHints {
  margin: 8px 0;
  padding: 8px 12px 8px 26px;
  border-radius: 6px;
  background: #fdf6e8;
  color: #8a6416;
  font-size: 12px;
}
.reuseActions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 16px;
}
.reuseSummary {
  margin-top: 22px;
  padding: 14px 16px;
  border: 1px solid #e3e8f0;
  border-radius: 8px;
  background: #f8fafd;
}
.reuseSummary h3 {
  margin: 0 0 10px;
}
.reuseSummary dl {
  display: grid;
  grid-template-columns: 88px 1fr;
  gap: 6px 12px;
  margin: 0;
  font-size: 12px;
}
.reuseSummary dt {
  color: #7c899b;
}
.reuseSummary dd {
  margin: 0;
}
.reusePart {
  display: inline-block;
  margin-right: 14px;
}
/* Adapt to the wizard's pane, excluding the store sidebar. */
@container shop-guide (min-width: 1200px) {
  .shopSetupPage:not(.newStoreSettings) .wizardScroll {
    padding: 26px clamp(32px, 4cqw, 88px) 56px;
    font-size: 16px;
  }
  .shopSetupPage:not(.newStoreSettings) :is(.wizardStepRow .wizardSteps, .wizardCard) {
    max-width: clamp(960px, 66cqw, 1360px);
  }
  .shopSetupPage:not(.newStoreSettings) .wizardCard {
    padding: 32px clamp(28px, 4cqw, 68px);
  }
  .shopSetupPage:not(.newStoreSettings) .introCard h1 {
    font-size: clamp(25px, 1.65cqw, 32px);
  }
  .shopSetupPage:not(.newStoreSettings) .wizardCard h2 {
    font-size: 22px;
  }
  .shopSetupPage:not(.newStoreSettings) .introCount strong {
    font-size: clamp(54px, 3.6cqw, 72px);
  }
  .shopSetupPage:not(.newStoreSettings) .introCount span {
    font-size: 18px;
  }
  .shopSetupPage:not(.newStoreSettings) .introActions :deep(.el-button) {
    min-height: 44px;
    font-size: 15px;
  }
  .shopSetupPage:not(.newStoreSettings) :is(.setupShortcuts button, .quietNote) {
    font-size: 14px;
  }
}
@container shop-guide (max-width: 700px) {
  .wizardScroll {
    padding: 16px 12px 32px;
  }
  .wizardStepRow .wizardSteps {
    margin-bottom: 24px;
  }
  .styleColumns {
    grid-template-columns: 1fr;
  }
  .introCard {
    padding-left: 16px;
    padding-right: 16px;
  }
  .conversationBody {
    min-height: 150px;
  }
  .summaryGrid {
    grid-template-columns: minmax(0, 1fr);
  }
  .afterSalesSummary {
    grid-column: auto;
    grid-row: auto;
  }
  .finishScroll .wizardStepRow .wizardSteps {
    margin-bottom: 10px;
  }
  .shopSetupPage .finishScroll .finishCard {
    padding: 12px;
  }
}

.shopSetupPage.policyDialog {
  inset: 0;
  margin: auto;
  padding: 0;
  border: 0;
  border-radius: 16px;
  width: min(660px, 94vw);
  height: min(720px, 88vh);
  max-height: 88vh;
  background: white;
  box-shadow: 0 16px 60px #17253c30;
}
.policyDialog::backdrop {
  background: rgb(20 30 45 / 40%);
}
.policyDialogHead {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 22px;
  border-bottom: 1px solid #e4e8ef;
  font-size: 18px;
}
.policyDialogHead .policyCategory {
  display: flex;
  align-items: center;
  gap: 8px;
  width: min(260px, 100%);
  min-width: 0;
  margin: 0;
  white-space: nowrap;
}
.policyDialogHead .policyCategory :deep(.el-input) {
  min-width: 0;
}
.policyDialogHead > button {
  flex: none;
  margin-inline-start: auto;
  border: 0;
  background: transparent;
  cursor: pointer;
  font-size: 22px;
}
.shopSetupPage.policyDialog .wizardScroll {
  padding: 0;
}
.shopSetupPage.policyDialog .wizardCard {
  width: 100%;
  margin: 0;
  padding: 20px;
  box-shadow: none;
}
.policyDialog .fieldSection.targeted {
  outline: none;
  border: 0;
  background: transparent;
  padding: 0;
}
.policyDialog .afterSalesForm .fieldSection {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 10px;
}
.policyDialog .policyActions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.policyMatching {
  margin-bottom: 20px;
}
.policyHint {
  color: #65748a;
  margin: 0 0 10px;
}
</style>

<style scoped>
.shopSetupPage.receptionStepPage {
  background: #f5f4f1;
  color: #202832;
}
.receptionStepPage .wizardStepRow .wizardSteps {
  box-sizing: border-box;
  padding: 12px 10px;
  margin-bottom: 16px;
  border: 1px solid #e8e5df;
  border-radius: 12px;
  background: #fff;
}
.receptionStepPage :deep(.wizardStep.passed) {
  color: #397457;
}
.receptionStepPage :deep(.wizardStep.passed::after) {
  background: #8ebba5;
}
.receptionStepPage :deep(.wizardStep.active) {
  color: #1b49ae;
}
.receptionStepPage :deep(.wizardStep.active .stepCircle) {
  background: #2563eb;
  border-color: #2563eb;
}
.wizardCard.receptionCard {
  padding: clamp(16px, 2cqw, 24px);
  border: 1px solid #e8e5df;
  border-radius: 16px;
  box-shadow: 0 2px 8px #25334a0b;
}
.receptionCard h2.receptionStepTitle {
  margin: 0 0 16px;
  font-size: 22px;
  line-height: 1.35;
  font-weight: 650;
}
.receptionSettings {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
.receptionCard .wizardFooter {
  flex-wrap: wrap;
  gap: 8px 12px;
  margin-top: 18px;
  padding-top: 14px;
  border-color: #e8e5df;
}
.receptionCard .wizardFooter > span {
  color: #626d7a;
  font-size: 13px;
}
.receptionCard .wizardFooter :deep([data-back]) {
  min-height: 36px;
  border-radius: 6px;
}
@container shop-guide (max-width: 560px) {
  .receptionCard .wizardFooter > span {
    flex: 1 0 100%;
    order: 1;
    margin-left: 0;
  }
}
</style>
