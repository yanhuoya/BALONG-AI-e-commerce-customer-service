<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import AutomationFallbackSettings from './AutopilotSparePreference.vue'
import ImageRecognizeSettings from './PictureRecognizePreference.vue'
import RuntimePanel from '../../../shared/ui/EngineBoard.vue'
import StoreSelect from '../../../shared/ui/ShopSelect.vue'
import IconChatDotRound from '../../../UI/icons/GlyphChatDotRound.vue'
import IconService from '../../../UI/icons/GlyphService.vue'
import { useEngineShop } from '../../../shared/state/engine'
import { useChore } from '../../../shared/ui/useChore'
import { openKnowledgeManager } from '@/modules/knowledge'
import { receptionKeywordsScreen, type ReceptionKeywordKind } from '@/shared/contracts/backend'
import { useReceptionAction } from '../services/action'
import OperationApprovalPanel from './ActionApprovalBoard.vue'
import StoreKeywordFields from './ShopKeywordFields.vue'
import ReceptionRulesPanel from './ReceptionRuleSetBoard.vue'
import { useReceptionSketchCache, type ReceptionPreferenceSketch } from '../sketchCache'
import {
  tidyGreetingPreference,
  greetingPreferenceSchema,
  type TidiedGreetingPreference,
} from '../../../shared/contracts/greeting'
import type { ReceptionCommand } from '../../../shared/contracts/platformAction'
import type { ReceptionTransfer, ReceptionSetupSketch, ReceptionGreeting } from '../setup'
const props = withDefaults(
  defineProps<{
    viewKey?: string
    storeId?: string
    embedded?: boolean
    /** 复用模式下接待内容随向导统一保存，不得单独写盘。 */
    deferredSave?: boolean
    setupDraft?: ReceptionSetupSketch | null
  }>(),
  { viewKey: 'transfer', storeId: '', embedded: false, deferredSave: false, setupDraft: null },
)
const emit = defineEmits<{
  busy: [value: boolean]
  'update:welcome': [value: ReceptionGreeting]
  'update:handoff': [value: ReceptionTransfer]
}>()
const runtime = useEngineShop(),
  task = useChore()
const deferred = computed(() => props.embedded && props.deferredSave && Boolean(props.setupDraft))
const drafts = props.embedded ? useReceptionSketchCache() : undefined
const receipts = useReceptionSketchCache()
let sketchHold = {
  workspaceId: runtime.snapshot.workspaceId,
  storeId: props.storeId,
  view: props.viewKey,
}
const selectedStoreId = computed(() => props.storeId || runtime.selectedStoreId)
const linkedReception = computed(() =>
  props.viewKey !== 'auto' ? runtime.shopConfigSource(selectedStoreId.value) : null,
)
const titles: Record<string, string> = {
  transfer: '转接人工',
  welcome: '进店欢迎',
  auto: '自动操作',
  image: '图片识别',
}
const title = computed(() => titles[props.viewKey] || '接待配置')
const operations = useReceptionAction(() => runtime.snapshot.workspaceId)
const transferOpen = ref(false)
const transferError = ref('')
function openTransferDialog() {
  transferError.value = ''
  transferOpen.value = true
  void operations.refresh()
}
function refreshTransferAgents() {
  transferError.value = ''
  void operations.execute({ type: 'refresh', workspaceId: runtime.snapshot.workspaceId })
}
// 自动保存不冻结欢迎输入，但仍允许父级向导在保存期间锁定离开步骤。
const greetingSaving = ref(false)
const keywordSaving = ref(false)
watch(
  [() => task.pending.value, () => operations.busy.value, greetingSaving, keywordSaving],
  ([pending, busy, saving, keywordsBusy]) =>
    emit('busy', pending || busy || saving || keywordsBusy),
  { immediate: true },
)
const ruleTrigger = computed(() =>
  props.viewKey === 'welcome'
    ? ('visitor' as const)
    : props.viewKey === 'transfer'
      ? ('transfer-request' as const)
      : ('unpaid-order' as const),
)
const operationError = computed(() =>
  [
    ...new Set(
      [
        operations.error.value,
        operations.snapshot.value?.error,
        operations.snapshot.value?.facts.find((row) => row.storeId === selectedStoreId.value)
          ?.error,
      ].filter(
        (message) => message && message !== '读取真实平台能力失败，请打开平台并重新只读采集',
      ),
    ),
  ].join('；'),
)
async function saveTransferRule(command: ReceptionCommand) {
  if (command.type !== 'save-rule' && command.type !== 'remove-rule') return
  const hold = keywordHold()
  const previous = operations.snapshot.value?.rules.find(
    (rule) => rule.storeId === hold.storeId && rule.trigger === 'transfer-request',
  )
  transferError.value = ''
  const confirmed = await operations.executeConfirmed(command)
  if (!keywordHoldCurrent(hold) || !transferOpen.value) return
  const applied = confirmed?.rules.find(
    (rule) => rule.storeId === hold.storeId && rule.trigger === 'transfer-request',
  )
  const matches =
    command.type === 'save-rule'
      ? applied?.id === command.rule.id &&
        applied.revision > (previous?.revision ?? 0) &&
        applied.enabled === command.rule.enabled &&
        JSON.stringify(applied.actions) === JSON.stringify(command.rule.actions)
      : !applied
  if (!confirmed || !matches) {
    transferError.value = operations.error.value || '保存结果尚未确认，请刷新后核对。'
    return
  }
  transferOpen.value = false
  ElMessage.success(command.type === 'save-rule' ? '已保存转接规则' : '已删除转接规则')
}
const selectedRuns = computed(
  () =>
    operations.snapshot.value?.runs.filter((run) => run.storeId === selectedStoreId.value) ?? [],
)
const activeRuns = computed(() =>
  selectedRuns.value.filter((run) =>
    ['pending', 'uncertain', 'blocked', 'executing'].includes(run.state),
  ),
)
const historyRuns = computed(() =>
  selectedRuns.value.filter(
    (run) => !['pending', 'uncertain', 'blocked', 'executing'].includes(run.state),
  ),
)
const welcome = ref<TidiedGreetingPreference>(tidyGreetingPreference()),
  vision = ref({ enabled: true, version: 0 })
const inherited = ref(true),
  keywords = ref(''),
  globalKeywords = ref(''),
  manualKeywords = ref(''),
  manualExpected = ref<string[]>([]),
  worldwideExpected = ref<string[]>([]),
  globalEnabled = ref(true),
  manualEnabled = ref(true)
const cached = new Map<string, TidiedGreetingPreference>()
const cacheKey = (workspaceId: string, storeId: string) => JSON.stringify([workspaceId, storeId])
watch(
  () => runtime.snapshot.workspaceId,
  () => cached.clear(),
  { flush: 'sync' },
)
watch(
  welcome,
  (value) => {
    if (selectedStoreId.value)
      cached.set(cacheKey(runtime.snapshot.workspaceId, selectedStoreId.value), { ...value })
  },
  { deep: true },
)
let baseline: ReceptionPreferenceSketch = {}
let haulRevisionNo = 0
let unmounted = false
type KeywordField = ReceptionKeywordKind
interface KeywordWordingTextLineup {
  generation: number
  running: boolean
  queued: string | null
}
interface KeywordSwitchLineup {
  generation: number
  running: boolean
  queued: boolean | null
}
interface TransferPersist {
  inherited: boolean
  keywords: string[]
}
interface TransferLineup {
  generation: number
  running: boolean
  queued: TransferPersist | null
}
/** 欢迎自动保存只排队最新一份有效意图；版本在真正发送时读取，避免回执后仍用旧 CAS。 */
type GreetingIntent = Pick<TidiedGreetingPreference, 'text' | 'enabled'>
interface GreetingLineup {
  generation: number
  running: boolean
  queued: GreetingIntent | null
  inFlight: GreetingIntent | null
}
const wordingTextQueues: Record<KeywordField, KeywordWordingTextLineup> = {
  handoff: { generation: 0, running: false, queued: null },
  manual: { generation: 0, running: false, queued: null },
}
const switchQueues: Record<KeywordField, KeywordSwitchLineup> = {
  handoff: { generation: 0, running: false, queued: null },
  manual: { generation: 0, running: false, queued: null },
}
const wordingTextConfirmed: Record<KeywordField, { text: string; expected: string[] }> = {
  handoff: { text: '', expected: [] },
  manual: { text: '', expected: [] },
}
const switchConfirmed: Record<KeywordField, boolean> = { handoff: true, manual: true }
const transferLineup: TransferLineup = { generation: 0, running: false, queued: null }
let transferConfirmed: TransferPersist = { inherited: true, keywords: [] }
const greetingLineup: GreetingLineup = {
  generation: 0,
  running: false,
  queued: null,
  inFlight: null,
}
let greetingConfirmed = tidyGreetingPreference()
function resetKeywordAutosave(input: {
  globalKeywords: string[]
  globalExpected?: string[]
  manualKeywords: string[]
  manualExpected?: string[]
  handoffKeywords: string[]
  handoffInherited: boolean
  globalEnabled: boolean
  manualEnabled: boolean
}) {
  for (const kind of ['handoff', 'manual'] as const) {
    const wordingTextLineup = wordingTextQueues[kind]
    wordingTextLineup.generation += 1
    wordingTextLineup.running = false
    wordingTextLineup.queued = null
    const words = kind === 'handoff' ? input.globalKeywords : input.manualKeywords
    wordingTextConfirmed[kind] = {
      text: words.join('\n'),
      // 重挂的未保存草稿保留其载入时 CAS 基线，不能被新快照悄悄抬成“已确认”。
      expected:
        kind === 'manual'
          ? [...(input.manualExpected ?? words)]
          : [...(input.globalExpected ?? words)],
    }
    const switchLineup = switchQueues[kind]
    switchLineup.generation += 1
    switchLineup.running = false
    switchLineup.queued = null
    switchConfirmed[kind] = kind === 'handoff' ? input.globalEnabled : input.manualEnabled
  }
  transferLineup.generation += 1
  transferLineup.running = false
  transferLineup.queued = null
  transferConfirmed = {
    inherited: input.handoffInherited,
    keywords: [...input.handoffKeywords],
  }
}
const keywordHold = () => ({
  workspaceId: runtime.snapshot.workspaceId,
  storeId: selectedStoreId.value,
  view: props.viewKey,
  revision: haulRevisionNo,
})
function keywordHoldCurrent(hold: ReturnType<typeof keywordHold>) {
  return (
    !unmounted &&
    runtime.snapshot.workspaceId === hold.workspaceId &&
    selectedStoreId.value === hold.storeId &&
    props.viewKey === hold.view &&
    haulRevisionNo === hold.revision
  )
}
function keywordFault(cause: unknown) {
  return (cause instanceof Error ? cause.message : String(cause)).replace(
    /^Error invoking remote method '[^']+': (?:Error: )?/,
    '',
  )
}
function tidiedKeywordWordingText(kind: KeywordField) {
  return lines(kind === 'handoff' ? globalKeywords.value : manualKeywords.value).join('\n')
}
function keywordWords(text: string) {
  return text ? text.split('\n') : []
}
function keywordSwitchWorth(kind: KeywordField) {
  return kind === 'handoff' ? globalEnabled.value : manualEnabled.value
}
function setKeywordSwitchWorth(kind: KeywordField, value: boolean) {
  if (kind === 'handoff') globalEnabled.value = value
  else manualEnabled.value = value
}
async function pumpKeywordWordingText(kind: KeywordField) {
  const lineup = wordingTextQueues[kind]
  if (lineup.running) return
  lineup.running = true
  const generation = lineup.generation
  try {
    while (generation === lineup.generation && lineup.queued !== null && !unmounted) {
      const submittedText = lineup.queued
      lineup.queued = null
      if (submittedText === wordingTextConfirmed[kind].text) continue
      const submitted = keywordWords(submittedText)
      const hold = keywordHold()
      const expected = [...wordingTextConfirmed[kind].expected]
      task.error.value = ''
      let result
      try {
        result = await runtime.run({
          action: 'save-config',
          screenId: receptionKeywordsScreen,
          values: {
            kind,
            mode: 'keywords',
            keywords: submitted,
            expectedKeywords: expected,
          },
        })
      } catch (cause) {
        if (generation === lineup.generation) {
          lineup.queued = null
          if (keywordHoldCurrent(hold)) task.error.value = keywordFault(cause)
        }
        return
      }
      if (result.status !== 'ok') {
        if (generation === lineup.generation && keywordHoldCurrent(hold))
          task.error.value = '无法确认保存结果，当前草稿仍保留；请稍后重试。'
        return
      }
      if (generation !== lineup.generation || !keywordHoldCurrent(hold)) return
      wordingTextConfirmed[kind] = { text: submittedText, expected: [...submitted] }
      if (kind === 'handoff') {
        worldwideExpected.value = [...submitted]
        baseline.globalKeywords = submittedText
      } else {
        manualExpected.value = [...submitted]
        baseline.manualKeywords = submittedText
      }
      ElMessage.success('保存成功')
    }
  } finally {
    if (generation === lineup.generation) lineup.running = false
  }
}
function requestKeywordTextSave(kind: KeywordField) {
  if (!runtime.available) return
  const lineup = wordingTextQueues[kind]
  const text = tidiedKeywordWordingText(kind)
  if (!lineup.running && text === wordingTextConfirmed[kind].text && lineup.queued === null) return
  if (lineup.queued === text) return
  lineup.queued = text
  void pumpKeywordWordingText(kind)
}
async function pumpKeywordSwitch(kind: KeywordField) {
  const lineup = switchQueues[kind]
  if (lineup.running) return
  lineup.running = true
  const generation = lineup.generation
  try {
    while (generation === lineup.generation && lineup.queued !== null && !unmounted) {
      const enabled = lineup.queued
      lineup.queued = null
      if (enabled === switchConfirmed[kind]) continue
      const hold = keywordHold()
      const expectedActivated = switchConfirmed[kind]
      task.error.value = ''
      let result
      try {
        result = await runtime.run({
          action: 'save-config',
          screenId: receptionKeywordsScreen,
          values: { kind, mode: 'enabled', enabled, expectedEnabled: expectedActivated },
        })
      } catch (cause) {
        if (generation === lineup.generation) {
          lineup.queued = null
          if (keywordHoldCurrent(hold)) {
            setKeywordSwitchWorth(kind, switchConfirmed[kind])
            task.error.value = keywordFault(cause)
          }
        }
        return
      }
      if (result.status !== 'ok') {
        if (generation === lineup.generation && keywordHoldCurrent(hold)) {
          setKeywordSwitchWorth(kind, switchConfirmed[kind])
          task.error.value = '无法确认保存结果，关键词开关未更改。'
        }
        return
      }
      if (generation !== lineup.generation || !keywordHoldCurrent(hold)) return
      switchConfirmed[kind] = enabled
      ElMessage.success('保存成功')
    }
  } finally {
    if (generation === lineup.generation) lineup.running = false
  }
}
function requestKeywordSwitch(kind: KeywordField) {
  const value = keywordSwitchWorth(kind)
  if (!runtime.available) {
    setKeywordSwitchWorth(kind, switchConfirmed[kind])
    return
  }
  const lineup = switchQueues[kind]
  if (!lineup.running && value === switchConfirmed[kind] && lineup.queued === null) return
  if (lineup.queued === value) return
  lineup.queued = value
  void pumpKeywordSwitch(kind)
}
function tidiedTransferPersist(): TransferPersist {
  return {
    inherited: inherited.value,
    keywords: inherited.value ? [] : lines(keywords.value),
  }
}
function sameTransfer(left: TransferPersist, right: TransferPersist) {
  return (
    left.inherited === right.inherited &&
    (left.inherited ||
      (left.keywords.length === right.keywords.length &&
        left.keywords.every((word, index) => word === right.keywords[index])))
  )
}
async function pumpShopTransfer() {
  if (deferred.value) return
  if (transferLineup.running) return
  transferLineup.running = true
  const generation = transferLineup.generation
  try {
    while (
      generation === transferLineup.generation &&
      transferLineup.queued !== null &&
      !unmounted
    ) {
      const submitted = transferLineup.queued
      transferLineup.queued = null
      if (sameTransfer(submitted, transferConfirmed)) continue
      const changedMode = submitted.inherited !== transferConfirmed.inherited
      const hold = keywordHold()
      task.error.value = ''
      let result
      try {
        result = await runtime.run({
          action: 'save-store-handoff',
          storeId: hold.storeId,
          values: submitted.inherited
            ? { mode: 'inherit' }
            : { mode: 'custom', keywords: submitted.keywords },
        })
      } catch (cause) {
        if (generation === transferLineup.generation) {
          transferLineup.queued = null
          if (keywordHoldCurrent(hold)) {
            if (changedMode && inherited.value === submitted.inherited)
              inherited.value = transferConfirmed.inherited
            task.error.value = keywordFault(cause)
          }
        }
        return
      }
      if (result.status !== 'ok') {
        if (generation === transferLineup.generation && keywordHoldCurrent(hold))
          task.error.value = '无法确认本店关键词保存结果，当前草稿仍保留。'
        return
      }
      if (generation !== transferLineup.generation || !keywordHoldCurrent(hold)) return
      transferConfirmed = {
        inherited: submitted.inherited,
        keywords: [...submitted.keywords],
      }
      baseline.inherited = submitted.inherited
      baseline.keywords = submitted.inherited ? '' : submitted.keywords.join('\n')
      if (submitted.inherited && inherited.value && transferLineup.queued === null) {
        keywords.value = ''
      }
      ElMessage.success('保存成功')
    }
  } finally {
    if (generation === transferLineup.generation) transferLineup.running = false
  }
}
function requestStoreHandoffSave() {
  if (deferred.value || !runtime.available) return
  const submitted = tidiedTransferPersist()
  if (
    !transferLineup.running &&
    sameTransfer(submitted, transferConfirmed) &&
    transferLineup.queued === null
  )
    return
  if (transferLineup.queued && sameTransfer(submitted, transferLineup.queued)) return
  transferLineup.queued = submitted
  void pumpShopTransfer()
}
function greetingIntent(): GreetingIntent {
  return {
    text: welcome.value.text,
    enabled: welcome.value.enabled,
  }
}
function sameGreetingIntent(left: GreetingIntent, right: GreetingIntent) {
  return left.text === right.text && left.enabled === right.enabled
}
function resetGreetingAutosave(confirmed: TidiedGreetingPreference) {
  greetingConfirmed = { ...confirmed }
  greetingLineup.generation += 1
  greetingLineup.running = false
  greetingLineup.queued = null
  greetingLineup.inFlight = null
}
async function pumpGreeting() {
  if (deferred.value || greetingLineup.running) return
  greetingLineup.running = true
  greetingSaving.value = true
  const generation = greetingLineup.generation
  try {
    while (generation === greetingLineup.generation && greetingLineup.queued && !unmounted) {
      const submitted = greetingLineup.queued
      greetingLineup.queued = null
      if (sameGreetingIntent(submitted, greetingConfirmed)) continue
      if (welcomeConflict.value) {
        if (keywordHoldCurrent(keywordHold()))
          task.error.value = '配置已更新，当前草稿仍保留；请重新载入后再保存。'
        return
      }
      const hold = keywordHold()
      const expectedVersion = welcome.value.version
      task.error.value = ''
      task.message.value = ''
      greetingLineup.inFlight = submitted
      let result
      try {
        result = await runtime.run({
          action: 'save-welcome',
          storeId: hold.storeId,
          values: { ...submitted, version: expectedVersion },
        })
      } catch (cause) {
        if (generation === greetingLineup.generation && keywordHoldCurrent(hold))
          task.error.value = keywordFault(cause)
        return
      } finally {
        if (greetingLineup.inFlight === submitted) greetingLineup.inFlight = null
      }
      if (generation !== greetingLineup.generation || !keywordHoldCurrent(hold)) return
      if (!result || result.status !== 'ok') {
        task.error.value = '无法确认保存结果，当前草稿仍保留；请稍后重试。'
        return
      }
      // save-welcome 的 result.data 是后端 CAS 后实际落库的权威记录；
      // 仅接受通过欢迎契约和版本前进校验的回执，不能用提交值代替。
      const receipt = greetingPreferenceSchema.safeParse(result?.data)
      if (!receipt.success || tidyGreetingPreference(receipt.data).version <= expectedVersion) {
        task.error.value = '无法确认保存结果，当前草稿仍保留；请重新载入后再保存。'
        return
      }
      const stored = tidyGreetingPreference(receipt.data)
      greetingConfirmed = { ...stored }
      receipts.putWelcomeReceipt(hold.workspaceId, hold.storeId, stored)
      baseline.welcome = { ...stored }
      if (sameGreetingIntent(greetingIntent(), submitted)) {
        welcome.value = { ...stored }
        cached.set(cacheKey(hold.workspaceId, hold.storeId), { ...stored })
      } else {
        // 保存期间的新编辑保留；CAS 基线推进到后端实际提交的版本。
        welcome.value.version = stored.version
      }
      task.message.value = result.message
      ElMessage.success('保存成功')
    }
  } finally {
    if (generation === greetingLineup.generation) greetingLineup.running = false
    greetingSaving.value = false
  }
}
function requestWelcomeSave() {
  if (deferred.value || !runtime.available) return
  const intent = greetingIntent()
  if (!greetingLineup.running && sameGreetingIntent(intent, greetingConfirmed)) return
  if (
    greetingLineup.running &&
    greetingLineup.queued &&
    sameGreetingIntent(intent, greetingLineup.queued)
  )
    return
  // Element Plus 在测试环境会同时从 wrapper/focus controller 触发 blur；
  // 同一份在途意图不得重复提交，但 A->B->A 的最终 A 仍会在 B 完成后重存。
  if (greetingLineup.inFlight && sameGreetingIntent(intent, greetingLineup.inFlight)) return
  if (welcomeConflict.value) {
    task.error.value = '配置已更新，当前草稿仍保留；请重新载入后再保存。'
    return
  }
  greetingLineup.queued = intent
  void pumpGreeting()
}
async function saveWelcomeMedia(command: ReceptionCommand) {
  return operations.executeConfirmed(command)
}
function submitForm() {
  if (props.viewKey === 'welcome') {
    requestWelcomeSave()
    return
  }
  if (props.viewKey === 'transfer') {
    requestStoreHandoffSave()
    return
  }
  void save()
}
function load(reinstateSketch = false) {
  haulRevisionNo += 1
  const id = selectedStoreId.value,
    snap = runtime.snapshot
  const stillGreeting = tidyGreetingPreference(
    snap.welcomeByStore[id] || { text: '', enabled: false, version: 0 },
  )
  const receipt = receipts.getWelcomeReceipt(snap.workspaceId, id)
  let confirmed = stillGreeting
  if (receipt) {
    if (stillGreeting.version >= receipt.version)
      receipts.deleteWelcomeReceipt(snap.workspaceId, id)
    else confirmed = tidyGreetingPreference(receipt)
  }
  resetGreetingAutosave(confirmed)
  const latestManualKeywords = [...snap.config.safety.manualReplyKeywords]
  const latestWorldwideKeywords = [...snap.config.safety.handoffKeywords]
  const latestTransferKeywords = [...(snap.handoffByStore[id]?.keywords ?? [])]
  const latestInherited = !snap.handoffByStore[id]
  welcome.value = tidyGreetingPreference(cached.get(cacheKey(snap.workspaceId, id)) || confirmed)
  vision.value = { ...(snap.visionByStore[id] || { enabled: true, version: 0 }) }
  inherited.value = latestInherited
  keywords.value = latestTransferKeywords.join('\n')
  globalKeywords.value = latestWorldwideKeywords.join('\n')
  manualKeywords.value = latestManualKeywords.join('\n')
  worldwideExpected.value = latestWorldwideKeywords
  manualExpected.value = latestManualKeywords
  globalEnabled.value = snap.config.safety.handoffKeywordsEnabled
  manualEnabled.value = snap.config.safety.manualReplyKeywordsEnabled
  sketchHold = { workspaceId: snap.workspaceId, storeId: id, view: props.viewKey }
  baseline = {
    welcome: { ...welcome.value },
    inherited: inherited.value,
    keywords: keywords.value,
    globalKeywords: globalKeywords.value,
    manualKeywords: manualKeywords.value,
  }
  const previous = reinstateSketch
    ? drafts?.getSettings(snap.workspaceId, id, props.viewKey)
    : undefined
  if (previous) {
    if (previous.welcome) welcome.value = tidyGreetingPreference(previous.welcome)
    if (previous.inherited !== undefined) inherited.value = previous.inherited
    if (previous.keywords !== undefined) keywords.value = previous.keywords
    if (previous.globalKeywords !== undefined) {
      globalKeywords.value = previous.globalKeywords
      worldwideExpected.value = [...(previous.globalExpectedKeywords ?? latestWorldwideKeywords)]
    }
    if (previous.manualKeywords !== undefined) {
      manualKeywords.value = previous.manualKeywords
      manualExpected.value = [...(previous.manualExpectedKeywords ?? latestManualKeywords)]
    }
  }
  // 复用草稿以向导状态为准；平台规则、全局及客服接管关键词仍读真实配置。
  if (deferred.value && props.setupDraft) {
    welcome.value = {
      ...tidyGreetingPreference(props.setupDraft.welcome),
      // A cleared input is an invalid draft, not a request to restore a legacy default.
      ...props.setupDraft.welcome,
      version: snap.welcomeByStore[id]?.version || 0,
    }
    inherited.value = props.setupDraft.handoff.inherited
    keywords.value = props.setupDraft.handoff.keywords.join('\n')
  }
  resetKeywordAutosave({
    globalKeywords: latestWorldwideKeywords,
    globalExpected: worldwideExpected.value,
    manualKeywords: latestManualKeywords,
    manualExpected: manualExpected.value,
    handoffKeywords: latestTransferKeywords,
    handoffInherited: latestInherited,
    globalEnabled: snap.config.safety.handoffKeywordsEnabled,
    manualEnabled: snap.config.safety.manualReplyKeywordsEnabled,
  })
}
onBeforeUnmount(() => {
  unmounted = true
  greetingLineup.generation += 1
  greetingLineup.queued = null
  greetingLineup.inFlight = null
  if (deferred.value) return
  drafts?.putSettings(sketchHold.workspaceId, sketchHold.storeId, sketchHold.view, {
    ...(JSON.stringify(welcome.value) !== JSON.stringify(baseline.welcome)
      ? { welcome: { ...welcome.value } }
      : {}),
    ...(inherited.value !== baseline.inherited ? { inherited: inherited.value } : {}),
    ...(keywords.value !== baseline.keywords ? { keywords: keywords.value } : {}),
    ...(globalKeywords.value !== baseline.globalKeywords
      ? {
          globalKeywords: globalKeywords.value,
          globalExpectedKeywords: [...worldwideExpected.value],
        }
      : {}),
    ...(manualKeywords.value !== baseline.manualKeywords
      ? {
          manualKeywords: manualKeywords.value,
          manualExpectedKeywords: [...manualExpected.value],
        }
      : {}),
  })
})
watch(
  [() => selectedStoreId.value, () => props.viewKey, () => runtime.snapshot.workspaceId],
  () => {
    transferOpen.value = false
    transferError.value = ''
    load(true)
  },
  { immediate: true },
)
const welcomeConflict = computed(() => {
  if (deferred.value) return false
  const stillRevision = runtime.snapshot.welcomeByStore[selectedStoreId.value]?.version || 0
  // The draft's version is its CAS baseline. A delayed snapshot below it is
  // stale; a truly higher snapshot is another edit and must block this draft.
  return stillRevision > welcome.value.version
})
function reloadWelcome() {
  cached.delete(cacheKey(runtime.snapshot.workspaceId, selectedStoreId.value))
  load()
  task.error.value = ''
  task.message.value = ''
}
async function openTraining() {
  await task.run(async () => {
    const storeId = selectedStoreId.value
    if (!storeId) throw Error('请先选择店铺，再打开 AI训练场')
    await openKnowledgeManager(storeId, { tab: 'training' })
  })
}
const visionConflict = computed(
  () =>
    vision.value.version !== (runtime.snapshot.visionByStore[selectedStoreId.value]?.version || 0),
)
const manualConflict = computed(() => {
  const latest = runtime.snapshot.config.safety.manualReplyKeywords
  return (
    manualExpected.value.length !== latest.length ||
    manualExpected.value.some((word, index) => word !== latest[index])
  )
})
const globalConflict = computed(() => {
  const latest = runtime.snapshot.config.safety.handoffKeywords
  return (
    worldwideExpected.value.length !== latest.length ||
    worldwideExpected.value.some((word, index) => word !== latest[index])
  )
})
function loadLatestGlobalKeywords() {
  const latest = [...runtime.snapshot.config.safety.handoffKeywords]
  globalKeywords.value = latest.join('\n')
  worldwideExpected.value = latest
  baseline.globalKeywords = globalKeywords.value
  const lineup = wordingTextQueues.handoff
  lineup.generation += 1
  lineup.running = false
  lineup.queued = null
  wordingTextConfirmed.handoff = { text: globalKeywords.value, expected: [...latest] }
  task.error.value = ''
  task.message.value = ''
}
function loadLatestManualKeywords() {
  const latest = [...runtime.snapshot.config.safety.manualReplyKeywords]
  manualKeywords.value = latest.join('\n')
  manualExpected.value = latest
  baseline.manualKeywords = manualKeywords.value
  const lineup = wordingTextQueues.manual
  lineup.generation += 1
  lineup.running = false
  lineup.queued = null
  wordingTextConfirmed.manual = { text: manualKeywords.value, expected: [...latest] }
  task.error.value = ''
  task.message.value = ''
}
const lines = (text: string) => [
  ...new Set(
    text
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean),
  ),
]
watch([() => props.setupDraft, () => props.deferredSave], () => load(true))
// 统一保存模式下只把本组件负责的接待字段向上同步，避免两个面板互相覆盖。
watch(
  [welcome, inherited, keywords],
  () => {
    if (!deferred.value || !props.setupDraft) return
    if (props.viewKey === 'welcome') {
      const value = greetingIntent()
      if (!sameGreetingIntent(value, props.setupDraft.welcome)) emit('update:welcome', value)
      return
    }
    if (props.embedded || props.viewKey !== 'transfer') return
    const value = { inherited: inherited.value, keywords: lines(keywords.value) }
    if (
      value.inherited !== props.setupDraft.handoff.inherited ||
      JSON.stringify(value.keywords) !== JSON.stringify(props.setupDraft.handoff.keywords)
    )
      emit('update:handoff', value)
  },
  { deep: true },
)
async function save() {
  if (deferred.value) return
  const storeId = selectedStoreId.value,
    key = props.viewKey
  const hold = {
    workspaceId: runtime.snapshot.workspaceId,
    storeId,
    view: props.viewKey,
  }
  await task.run(async () => {
    let result
    if (key === 'image')
      result = await runtime.run({
        action: 'save-vision-settings',
        storeId,
        values: { ...vision.value },
      })
    else
      result = await runtime.run({
        action: 'save-store-handoff',
        storeId,
        values: inherited.value
          ? { mode: 'inherit' }
          : { mode: 'custom', keywords: lines(keywords.value) },
      })
    if (storeId === selectedStoreId.value && key === props.viewKey) {
      cached.delete(cacheKey(hold.workspaceId, storeId))
      load()
      task.message.value = result.message
    }
  })
}
</script>
<template>
  <RuntimePanel v-if="linkedReception" :title="title">
    <StoreSelect v-if="!embedded" />
    <p>本店正在复用「{{ linkedReception.name }}」的接待设置。</p>
    <el-button @click="runtime.showShopConfigLock(selectedStoreId)">修改接待设置</el-button>
  </RuntimePanel>
  <RuntimePanel
    v-else
    :title="viewKey === 'transfer' ? (embedded ? '转人工设置' : '') : title"
    :aria-label="title"
    :class="{
      embeddedReception: embedded,
      welcomePanel: viewKey === 'welcome',
      automationPanel: viewKey === 'auto',
    }"
    :description="viewKey === 'auto' ? '管理回复超时兜底和店铺催付规则。' : ''"
    :error="task.error.value"
    :message="task.message.value"
  >
    <template v-if="embedded" #heading-icon>
      <span class="receptionHeadingIcon" aria-hidden="true">
        <IconChatDotRound v-if="viewKey === 'welcome'" />
        <IconService v-else />
      </span>
    </template>
    <template v-if="viewKey === 'welcome'" #actions>
      <span class="welcomeToggle" data-no-drag>
        <el-switch
          v-model="welcome.enabled"
          active-text="启用"
          aria-label="启用本店新会话欢迎"
          :disabled="welcomeConflict"
          @change="requestWelcomeSave"
        />
      </span>
    </template>
    <StoreSelect v-if="!embedded && viewKey !== 'auto'" :disabled="task.pending.value" />
    <p v-if="viewKey !== 'auto' && !selectedStoreId">请先在店铺与商品中添加店铺。</p>
    <div v-if="viewKey === 'welcome' && selectedStoreId" class="welcomeLayout">
      <form class="runtimeForm welcomeTextForm" @submit.prevent="requestWelcomeSave">
        <el-alert
          v-if="welcomeConflict"
          title="配置已更新，当前草稿仍保留；请重新载入最新配置后再保存。"
          type="warning"
          :closable="false"
        >
          <template #default>
            <el-button native-type="button" :disabled="task.pending.value" @click="reloadWelcome"
              >重新载入</el-button
            >
          </template></el-alert
        ><label
          >文字欢迎语<el-input
            v-model="welcome.text"
            type="textarea"
            :rows="embedded ? 3 : 2"
            maxlength="200"
            show-word-limit
            aria-label="文字欢迎语"
            @blur="requestWelcomeSave"
        /></label>
      </form>
      <p v-if="deferred" class="receptionDeferred" role="status">
        导入内容将在最后统一保存；这里仍可修改，不会单独写入本店配置。
      </p>
      <details class="receptionDisclosure welcome-media">
        <summary>欢迎图片与视频</summary>
        <ReceptionRulesPanel
          :workspace-id="runtime.snapshot.workspaceId"
          :store-id="selectedStoreId"
          trigger="visitor"
          :preserve-draft="embedded"
          media-only
          :media-autosave="Boolean(operations.service.value)"
          :save-media-rule="saveWelcomeMedia"
          :snapshot="operations.snapshot.value"
          :busy="operations.busy.value"
          @command="operations.execute"
          @refresh="
            operations.execute({ type: 'refresh', workspaceId: runtime.snapshot.workspaceId })
          "
        />
      </details>
    </div>
    <StoreKeywordFields
      v-else-if="viewKey === 'transfer' && selectedStoreId && embedded"
      :key="JSON.stringify([runtime.snapshot.workspaceId, selectedStoreId])"
      :store-id="selectedStoreId"
      :deferred="deferred ? setupDraft?.handoff : null"
      @update="emit('update:handoff', $event)"
      @busy="keywordSaving = $event"
    >
      <template #actions>
        <el-button
          class="libraryEntry"
          :disabled="operations.busy.value"
          @click="openTransferDialog"
        >
          选择转接客服 <span class="entryChevron" aria-hidden="true">›</span>
        </el-button>
      </template>
    </StoreKeywordFields>
    <ImageRecognizeSettings
      v-else-if="viewKey === 'image'"
      v-model:enabled="vision.enabled"
      :store-id="selectedStoreId"
      :busy="task.pending.value"
      :conflict="visionConflict"
      @save="submitForm"
      @reload="load()"
      @training="openTraining"
    />
    <AutomationFallbackSettings v-else-if="viewKey === 'auto'" />
    <form v-else-if="selectedStoreId" class="runtimeForm" @submit.prevent="submitForm">
      <el-switch
        v-model="inherited"
        class="store-inherit-switch"
        active-text="继承全局关键词"
        :disabled="task.pending.value"
        @change="requestStoreHandoffSave"
      /><label v-if="!inherited"
        >本店关键词（每行一个）<el-input
          v-model="keywords"
          type="textarea"
          aria-label="本店关键词"
          :rows="embedded ? 3 : 6"
          @blur="requestStoreHandoffSave"
      /></label>
      <div v-if="!deferred && viewKey !== 'transfer'" class="runtimeActions">
        <el-button
          type="primary"
          native-type="submit"
          :loading="task.pending.value"
          :disabled="!runtime.available"
          >保存配置</el-button
        ><el-button
          :disabled="task.pending.value"
          @click="
            () => {
              cached.delete(cacheKey(runtime.snapshot.workspaceId, selectedStoreId))
              load()
            }
          "
          >载入最新配置</el-button
        >
      </div>
      <p v-else-if="deferred" class="receptionDeferred" role="status">
        导入内容将在最后统一保存；这里仍可修改，不会单独写入本店配置。
      </p>
    </form>
    <section v-if="viewKey === 'transfer' && !embedded" class="receptionKeywordSettings">
      <form
        class="runtimeForm keywordSettingCard"
        @submit.prevent="requestKeywordTextSave('handoff')"
      >
        <div class="keywordSettingCardHead">
          <h3>
            全局人工关键词
            <span>仅影响继承全局配置的店铺</span>
          </h3>
          <el-switch
            v-model="globalEnabled"
            class="keyword-switch-handoff"
            aria-label="启用全局人工关键词"
            active-text="开"
            inactive-text="关"
            inline-prompt
            @change="requestKeywordSwitch('handoff')"
          />
        </div>
        <el-input
          v-model="globalKeywords"
          type="textarea"
          :rows="3"
          aria-label="全局人工处理关键词"
          @blur="requestKeywordTextSave('handoff')"
        />
        <div v-if="globalConflict" class="keywordConflict" role="status">
          <span>全局关键词已更新，当前草稿仍保留。</span>
          <el-button native-type="button" @click="loadLatestGlobalKeywords"
            >载入最新全局关键词</el-button
          >
        </div>
      </form>
      <form
        class="runtimeForm keywordSettingCard receptionManual"
        @submit.prevent="requestKeywordTextSave('manual')"
      >
        <div class="keywordSettingCardHead">
          <h3>
            客服接管关键词
            <span>全局 · 客服发出后暂停当前会话 AI</span>
          </h3>
          <el-switch
            v-model="manualEnabled"
            class="keyword-switch-manual"
            aria-label="启用客服接管关键词"
            active-text="开"
            inactive-text="关"
            inline-prompt
            @change="requestKeywordSwitch('manual')"
          />
        </div>
        <el-input
          v-model="manualKeywords"
          type="textarea"
          :rows="3"
          aria-label="客服接管关键词"
          @blur="requestKeywordTextSave('manual')"
        />
        <div v-if="manualConflict" class="keywordConflict" role="status">
          <span>客服接管关键词已更新，当前草稿仍保留。</span>
          <el-button native-type="button" @click="loadLatestManualKeywords"
            >载入最新关键词</el-button
          >
        </div>
      </form>
    </section>
    <el-dialog
      v-if="embedded && viewKey === 'transfer' && selectedStoreId"
      :key="JSON.stringify([runtime.snapshot.workspaceId, selectedStoreId])"
      v-model="transferOpen"
      title="选择转接客服"
      width="min(460px, 94vw)"
      class="transferRuleDialog"
      align-center
      append-to-body
      destroy-on-close
      :z-index="6100"
      :close-on-click-modal="false"
      :close-on-press-escape="!operations.busy.value"
      :show-close="!operations.busy.value"
    >
      <ReceptionRulesPanel
        v-if="transferOpen"
        :workspace-id="runtime.snapshot.workspaceId"
        :store-id="selectedStoreId"
        trigger="transfer-request"
        transfer-dialog
        :snapshot="operations.snapshot.value"
        :busy="operations.busy.value"
        :command-error="transferError || operationError"
        @command="saveTransferRule"
        @refresh="refreshTransferAgents"
        @cancel="transferOpen = false"
      />
    </el-dialog>
    <p
      v-if="embedded && !transferOpen && operationError"
      class="receptionVisibleError"
      role="alert"
    >
      {{ operationError }}
    </p>
    <section
      v-if="
        viewKey === 'auto' ||
        (!embedded && viewKey !== 'image' && viewKey !== 'welcome' && selectedStoreId)
      "
      class="receptionAdvanced"
      :class="{ automationCard: viewKey === 'auto' }"
    >
      <header v-if="viewKey === 'auto'" class="automationCardHeading">
        <div>
          <h2>店铺催付</h2>
          <p>按店铺保存。启用后仅生成待批准事项。</p>
        </div>
        <StoreSelect :disabled="operations.busy.value" />
      </header>
      <ReceptionRulesPanel
        v-if="selectedStoreId"
        :workspace-id="runtime.snapshot.workspaceId"
        :store-id="selectedStoreId"
        :trigger="ruleTrigger"
        :preserve-draft="embedded"
        :snapshot="operations.snapshot.value"
        :busy="operations.busy.value"
        @command="operations.execute"
        @refresh="
          operations.execute({ type: 'refresh', workspaceId: runtime.snapshot.workspaceId })
        "
      />
    </section>
    <p v-if="!embedded && operations.error.value" role="alert">{{ operations.error.value }}</p>
    <OperationApprovalPanel
      v-if="viewKey !== 'image' && operations.snapshot.value && (!embedded || activeRuns.length)"
      :workspace-id="runtime.snapshot.workspaceId"
      :store-id="selectedStoreId"
      :runs="embedded ? activeRuns : operations.snapshot.value.runs"
      :busy="operations.busy.value"
      @command="operations.execute"
    />
    <details v-if="embedded && viewKey !== 'image' && historyRuns.length" class="receptionAdvanced">
      <summary>
        历史平台操作 <span>{{ historyRuns.length }} 项</span>
      </summary>
      <OperationApprovalPanel
        :workspace-id="runtime.snapshot.workspaceId"
        :store-id="selectedStoreId"
        :runs="historyRuns"
        :busy="operations.busy.value"
        @command="operations.execute"
      />
    </details>
  </RuntimePanel>
</template>

<style scoped>
:global(.el-dialog.transferRuleDialog) {
  --el-dialog-padding-primary: 20px;
  border-radius: 14px;
}
:global(.transferRuleDialog .el-dialog__title) {
  font-weight: 700;
}
.automationPanel .automationCard {
  width: 100%;
  max-width: 880px;
  min-width: 0;
  box-sizing: border-box;
  margin: 0 0 16px;
  padding: 18px 20px;
  border: 1px solid #e0e7f0;
  border-radius: 12px;
  background: #fff;
}
.automationCardHeading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 20px;
}
.automationCardHeading h2 {
  margin: 0;
  font-size: 17px;
}
.automationCardHeading p {
  margin: 4px 0 0;
  color: #55657c;
  font-size: 13px;
}
.embeddedReception {
  box-sizing: border-box;
  padding: clamp(12px, 2cqw, 18px);
  min-height: 0;
  height: auto;
  overflow: visible;
  border: 1px solid #e8e5df;
  border-radius: 12px;
  background: #fcfbf9;
}
.embeddedReception :deep(.runtimePageHead) {
  margin-bottom: 12px;
}
.embeddedReception :deep(.runtimePageHead > div:first-child) {
  display: flex;
  align-items: center;
  gap: 10px;
}
.receptionHeadingIcon {
  display: grid;
  width: 32px;
  height: 32px;
  flex: 0 0 32px;
  place-items: center;
  border-radius: 9px;
  background: #ebf1fd;
  color: #2456d8;
}
.receptionHeadingIcon :deep(svg) {
  width: 17px;
  height: 17px;
}
.embeddedReception :deep(.el-switch) {
  --el-switch-on-color: #2563eb;
  --el-switch-off-color: #c9d1dc;
}
/* 标题、文字区和启用开关在同一行基线上垂直居中。 */
.welcomePanel :deep(.runtimePageHead) {
  align-items: center;
  gap: 12px;
}
/* 标题右侧的启用开关作为一个不换行的操作单元；header 内保持 12px 间距。 */
.welcomeToggle {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  flex-shrink: 0;
}
.welcomeLayout {
  display: grid;
  gap: 10px;
  min-width: 0;
}
.welcomeTextForm {
  max-width: none;
  margin: 0;
}
.receptionDisclosure {
  border-top: 1px solid #e6ebf2;
  padding-top: 10px;
}
.receptionDisclosure > summary {
  cursor: pointer;
  color: #445775;
  font-size: 13px;
  font-weight: 600;
  padding: 6px 0;
}
.receptionDisclosure[open] > summary {
  margin-bottom: 8px;
}
.embeddedReception :deep(.runtimePageHead h1) {
  margin: 0;
  font-size: 16px;
  line-height: 1.4;
  color: #202832;
}
.embeddedReception .runtimeForm {
  max-width: none;
  gap: 12px;
  margin: 0;
}
.embeddedReception .welcomeTextForm :deep(.el-textarea__inner) {
  border-radius: 8px;
  font-size: 14px;
  --el-input-border-color: #dce2eb;
  --el-input-focus-border-color: #2563eb;
}
/* 两个关键词区始终各占一半；输入框行数相同，窄容器也不互相挤压。 */
.receptionKeywordSettings {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid #edf0f5;
}
.keywordSettingCard {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 10px;
  border: 1px solid #e8edf4;
  border-radius: 6px;
  background: #fbfcfe;
}
.keywordSettingCardHead {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  min-height: 38px;
}
.keywordSettingCardHead h3 {
  margin: 0;
  color: #4a5d76;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.5;
}
.keywordSettingCardHead h3 span {
  display: block;
  margin: 2px 0 0;
  color: #94a0b1;
  font-size: 12px;
  font-weight: 400;
  line-height: 1.5;
}
.keywordSettingCard :deep(.el-switch) {
  flex: 0 0 auto;
}
.keywordSettingCard :deep(.el-textarea) {
  flex: 1;
}
.keywordSettingCard :deep(.el-textarea__inner) {
  min-height: 72px;
}
.keywordConflict {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  color: #a26b00;
  font-size: 12px;
}
.embeddedReception .runtimeForm > p {
  margin: 0;
  color: #78869a;
  font-size: 12px;
  line-height: 1.6;
}
.embeddedReception .runtimeActions {
  gap: 8px;
  flex-wrap: wrap;
}
.embeddedReception .receptionAdvanced {
  margin-top: 12px;
  border-top: 1px solid #edf0f5;
}
.embeddedReception .receptionManual h3 {
  margin: 0;
  color: #4a5d76;
  font-size: 13px;
  line-height: 1.5;
  font-weight: 600;
}
.embeddedReception .receptionManual h3 span {
  margin-left: 8px;
  color: #94a0b1;
  font-size: 12px;
  font-weight: 400;
}
.embeddedReception .receptionManual .manualConflict {
  display: flex;
  align-items: center;
  gap: 8px;
  color: #a26b00;
  font-size: 12px;
}
.embeddedReception summary {
  box-sizing: border-box;
  min-height: 38px;
  padding: 9px 0;
  color: #4a5d76;
  font-size: 13px;
  cursor: pointer;
}
.embeddedReception .receptionDisclosure > summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 38px;
  padding: 8px 10px;
  border: 1px solid #e8e5df;
  border-radius: 8px;
  background: #fff;
  color: #344760;
  list-style: none;
}
.embeddedReception .receptionDisclosure > summary::-webkit-details-marker {
  display: none;
}
.embeddedReception .receptionDisclosure > summary::after {
  content: '';
  width: 6px;
  height: 6px;
  flex: 0 0 6px;
  margin-right: 3px;
  border-right: 1.5px solid currentColor;
  border-bottom: 1.5px solid currentColor;
  transform: rotate(-45deg);
}
.embeddedReception .receptionDisclosure[open] > summary::after {
  transform: rotate(45deg) translateY(-2px);
}
.embeddedReception .receptionDisclosure > summary:hover,
.embeddedReception .receptionDisclosure[open] > summary {
  border-color: #d6e2fa;
  background: #ebf1fd;
  color: #1b49ae;
}
.embeddedReception summary span {
  margin-left: 8px;
  color: #94a0b1;
  font-size: 12px;
}
.embeddedReception summary:focus-visible {
  outline: 2px solid #3779ed;
  outline-offset: 2px;
}
.embeddedReception :deep(.receptionRules:not(.mediaOnly)) {
  margin-top: 0;
  padding-top: 8px;
  border-top: 0;
}
.embeddedReception :deep(.receptionRules h2),
.embeddedReception :deep(.approvalHead h2) {
  font-size: 16px;
}
.embeddedReception .receptionDeferred {
  margin: 0;
  padding: 8px 10px;
  border-radius: 4px;
  background: #f2f7ff;
  color: #3678db;
  font-size: 12px;
  line-height: 1.6;
}
.embeddedReception .receptionVisibleError {
  margin: 12px 0 0;
  font-size: 13px;
  color: #c45656;
  overflow-wrap: anywhere;
}
</style>
