<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  merchandiseHumanAnswerSchema,
  merchandiseHumanAssessScreenSchema,
  type MerchandiseHumanAnswer,
  type MerchandiseHumanAssessScreen,
} from '../../../shared/contracts/merchandiseHumanAssess'
import KnowledgeSourceImage from './ExpertiseOriginPicture.vue'
import KnowledgeJobProgress from './ExpertiseErrandProgress.vue'
import { jobStatusLabel } from '../keeperLabels'
import type { ExpertiseErrand } from '../../../shared/contracts/expertise'
import type {
  ExpertiseAssemblyEntry,
  MerchandiseOrganizeSkim,
  MerchandiseOrganizeThinking,
} from '../../../shared/contracts/expertiseAssembly'

type AssessPersist = {
  expectedReviewRevision: number
  sourceFingerprint: string
  answers: MerchandiseHumanAnswer[]
}
type AssessWhole = Omit<AssessPersist, 'answers'> & { requestId: string }
type OrganizeWhole = AssessWhole & { thinking: MerchandiseOrganizeThinking }
type AnswerSketch = { decision: 'pending' | 'answer' | 'keep-unknown'; text: string }
const props = defineProps<{
  jobId: string
  revision: number
  mode?: 'quick' | 'standard' | 'high'
  readOnly?: boolean
  read(): Promise<MerchandiseHumanAssessScreen>
  loadAsset?(assetId: string): Promise<string>
  save(input: AssessPersist): Promise<MerchandiseHumanAssessScreen>
  complete(input: AssessWhole): Promise<{ jobId: string; parentJobId: string }>
  autoFill?(input: AssessWhole): Promise<{ jobId: string; parentJobId: string }>
  organize?(input: OrganizeWhole): Promise<{ jobId: string; parentJobId: string }>
  organizeRead?(): Promise<MerchandiseOrganizeSkim>
  jobs?: ExpertiseErrand[]
  jobAction?(input: ExpertiseAssemblyEntry): Promise<void>
}>()
const emit = defineEmits<{
  changed: []
  source: [sourceId: string]
  autoFillState: [state: { enabled: boolean; pending: boolean }]
  organizeState: [
    state: { enabled: boolean; pending: boolean; thinking: MerchandiseOrganizeThinking },
  ]
  organized: [
    payload: {
      jobId: string
      text: string
      approved: boolean
      publishedVersionId: string | null
      revision: number
    },
  ]
}>()
const view = ref<MerchandiseHumanAssessScreen>()
const drafts = ref<Record<string, AnswerSketch>>({})
const pending = ref(false)
const error = ref('')
const notice = ref('')
let persistPromise: Promise<void> | undefined
let discarded = false
let completionAskIdent = ''
let selfPopulateAskIdent = ''
let selfPopulateTimer: ReturnType<typeof setTimeout> | undefined
let skimSerial = 0
let refreshingSelfPopulate = false
let settledSelfPopulateErrandIdent = ''
let organizeAskIdent = ''
let settledOrganizeErrandIdent = ''
// 多个问题可引用同一图片；当前表单内有界复用读取，不把图片字节写入回答或持久状态。
const artifactReads = new Map<string, Promise<string>>()
function loadQuestionAsset(assetId: string): Promise<string> {
  const cached = artifactReads.get(assetId)
  if (cached) return cached
  if (!props.loadAsset) return Promise.reject(Error('图片读取服务尚未接入'))
  const request = props.loadAsset(assetId).catch((cause: unknown) => {
    if (artifactReads.get(assetId) === request) artifactReads.delete(assetId)
    throw cause
  })
  artifactReads.set(assetId, request)
  if (artifactReads.size > 64) artifactReads.delete(artifactReads.keys().next().value!)
  return request
}
const questionRows = computed(
  () =>
    view.value?.questions.map((question) => {
      const sources = new Map<
        string,
        {
          sourceId: string
          label: string
          imagePath?: string
          imageAssetId?: string
          excerpts: string[]
        }
      >()
      for (const ref of question.sourceRefs) {
        const key = JSON.stringify([ref.sourceId, ref.imagePath])
        let source = sources.get(key)
        if (!source) {
          source = { ...ref, excerpts: [] }
          sources.set(key, source)
        }
        if (ref.excerpt && !source.excerpts.includes(ref.excerpt)) source.excerpts.push(ref.excerpt)
      }
      const draft = drafts.value[question.id]
      return {
        ...question,
        sources: [...sources.values()],
        answerSaved:
          !!question.answer &&
          draft?.decision === question.answer.decision &&
          draft.text === question.answer.text,
      }
    }) ?? [],
)
function updateAnswer(questionId: string, event: Event) {
  const target = event.target
  const draft = drafts.value[questionId]
  if (!(target instanceof HTMLTextAreaElement) || !draft) return
  draft.text = target.value
  // 开始填写即选择补充回答；明确保留未知时输入的文字仍只作为备注。
  if (draft.decision === 'pending' && draft.text.trim()) draft.decision = 'answer'
}
const editable = computed(
  () =>
    !props.readOnly && view.value?.collectionComplete && view.value.phase === 'awaiting-answers',
)
function persistedSketch(next: MerchandiseHumanAssessScreen): Record<string, AnswerSketch> {
  return Object.fromEntries(
    next.questions.map((question) => [
      question.id,
      {
        decision: question.answer?.decision ?? 'pending',
        text: question.answer?.text ?? '',
      },
    ]),
  )
}
const dirty = computed(
  () =>
    !!view.value && JSON.stringify(drafts.value) !== JSON.stringify(persistedSketch(view.value)),
)
const allAnswered = computed(
  () =>
    !!view.value?.questions.length &&
    view.value.questions.every((question) => {
      const answer = drafts.value[question.id]
      return (
        answer &&
        merchandiseHumanAnswerSchema.safeParse({ questionId: question.id, ...answer }).success
      )
    }),
)
const activeAutoFill = computed(
  () =>
    !!view.value?.autoFill &&
    ['queued', 'running', 'paused', 'needs-confirmation'].includes(view.value.autoFill.status),
)
const autoFillLabel = computed(() => {
  const result = view.value?.autoFill
  if (!result) return ''
  if (result.status !== 'succeeded') return `AI建议任务 · ${jobStatusLabel(result.status)}`
  // 尝试结束不表示取得建议或知识通过；旧任务缺少分类计数时也不能补猜成功数。
  if ((result.unresolvedQuestions ?? 0) > 0) {
    if (result.answerSuggestions === 0 && result.unknownSuggestions === 0)
      return '自动补齐尝试已结束，没有取得合格建议'
    return '自动补齐尝试已结束，部分仍待人工'
  }
  return '自动补齐尝试已结束，建议待逐条确认'
})
// 只接受程序写入的父任务关联；payload 其余字段不参与判断。
function organizeHolder(job: ExpertiseErrand) {
  const owner = job.payload.organize
  return owner &&
    typeof owner === 'object' &&
    'parentJobId' in owner &&
    typeof owner.parentJobId === 'string'
    ? owner.parentJobId
    : null
}
const organizeJob = computed(
  () =>
    (props.jobs ?? [])
      .filter((job) => job.kind === 'learn' && organizeHolder(job) === props.jobId)
      .sort(
        (left, right) =>
          right.createdAt - left.createdAt ||
          (left.id < right.id ? 1 : left.id > right.id ? -1 : 0),
      )[0],
)
const organizeBusy = computed(
  () =>
    !!organizeJob.value &&
    ['queued', 'running', 'paused', 'needs-confirmation'].includes(organizeJob.value.status),
)
const organizeSubmittedCalls = computed(() => {
  const checkpoint = organizeJob.value?.checkpoint
  const calls = checkpoint && typeof checkpoint === 'object' ? checkpoint.submittedCalls : undefined
  // 未知计数不能冒充已提交；旧任务缺少该字段时显示真实的0。
  return typeof calls === 'number' ? calls : 0
})
const canOrganize = computed(
  () =>
    !!props.organize &&
    !!props.organizeRead &&
    !!editable.value &&
    !pending.value &&
    !dirty.value &&
    !activeAutoFill.value &&
    !organizeBusy.value,
)
// 已建立的整理子任务冻结了档位；旧任务缺省按关闭显示，新选择由按钮行提交。
const organizeThinking = computed<MerchandiseOrganizeThinking>(() => {
  const level = organizeJob.value?.payload.organizeThinking
  return level === 'high' || level === 'max' ? level : 'off'
})
watch(
  [canOrganize, organizeBusy, pending, organizeThinking],
  ([enabled, childLive, askWaiting, thinking]) =>
    emit('organizeState', {
      enabled,
      pending: childLive || askWaiting,
      thinking,
    }),
  { immediate: true },
)
const canTrySelfPopulate = computed(
  () =>
    !!props.autoFill &&
    !!editable.value &&
    !pending.value &&
    !dirty.value &&
    !activeAutoFill.value &&
    !organizeBusy.value &&
    !!view.value?.questions.some((question) => !question.answer),
)
watch(
  [canTrySelfPopulate, activeAutoFill, pending],
  ([enabled, childLive, askWaiting]) =>
    emit('autoFillState', { enabled, pending: childLive || askWaiting }),
  { immediate: true },
)
const autoFillJob = computed(() =>
  props.jobs?.find((job) => {
    const owner = job.payload.automaticFill
    const parent = props.jobs?.find((item) => item.id === props.jobId)
    return (
      job.id === view.value?.autoFill?.jobId &&
      (!parent || job.storeId === parent.storeId) &&
      !!owner &&
      typeof owner === 'object' &&
      'parentJobId' in owner &&
      owner.parentJobId === props.jobId
    )
  }),
)
watch(
  () => autoFillJob.value?.revision,
  () => {
    if (view.value?.autoFill) void refreshSelfPopulate()
  },
)
function watchSelfPopulateOutcome(next: MerchandiseHumanAssessScreen) {
  if (
    next.autoFill &&
    ['succeeded', 'failed', 'cancelled'].includes(next.autoFill.status) &&
    next.autoFill.jobId !== settledSelfPopulateErrandIdent
  ) {
    settledSelfPopulateErrandIdent = next.autoFill.jobId
    selfPopulateAskIdent = ''
  }
}
function apply(next: MerchandiseHumanAssessScreen) {
  view.value = merchandiseHumanAssessScreenSchema.parse(next)
  drafts.value = persistedSketch(view.value)
  completionAskIdent = ''
  watchSelfPopulateOutcome(next)
}
async function reload() {
  if (pending.value) return
  pending.value = true
  const serial = ++skimSerial
  error.value = ''
  try {
    const next = await props.read()
    if (!discarded && serial === skimSerial) apply(next)
  } catch (cause) {
    if (!discarded) error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    if (!discarded) pending.value = false
  }
}
async function refreshSelfPopulate() {
  if (discarded || pending.value || refreshingSelfPopulate) return
  refreshingSelfPopulate = true
  const serial = ++skimSerial
  try {
    const next = merchandiseHumanAssessScreenSchema.parse(await props.read())
    if (discarded || serial !== skimSerial) return
    watchSelfPopulateOutcome(next)
    const current = view.value
    if (dirty.value && current) {
      // 后台读取不覆盖正在填写的回答，也不借新修订绕过保存时的CAS保护。
      const sameOrigin =
        next.reviewRevision === current.reviewRevision &&
        next.sourceFingerprint === current.sourceFingerprint
      const latestQuestions = new Map(next.questions.map((question) => [question.id, question]))
      view.value = {
        ...current,
        autoFill: next.autoFill,
        questions: current.questions.map((question) => {
          const latest = latestQuestions.get(question.id)
          return {
            ...question,
            suggestion: sameOrigin && !latest?.answer ? latest?.suggestion : undefined,
            autoFillIssue: sameOrigin && !latest?.answer ? latest?.autoFillIssue : undefined,
          }
        }),
      }
      if (!sameOrigin) error.value = '问题或来源版本已变化，当前输入已保留；请重新核对后保存。'
    } else apply(next)
  } catch (cause) {
    if (!discarded) error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    refreshingSelfPopulate = false
  }
}
function timetableSelfPopulatePoll() {
  clearTimeout(selfPopulateTimer)
  if (!discarded && activeAutoFill.value)
    selfPopulateTimer = setTimeout(async () => {
      await refreshSelfPopulate()
      timetableSelfPopulatePoll()
    }, 1500)
}
watch(activeAutoFill, timetableSelfPopulatePoll)
async function tryAutoFill() {
  const current = view.value
  if (!current || !canTrySelfPopulate.value || !props.autoFill) return
  pending.value = true
  error.value = ''
  // 不确定的建立任务响应保留同一请求ID；刷新或关闭绝不自动再次提交模型任务。
  selfPopulateAskIdent ||= crypto.randomUUID()
  try {
    await props.autoFill({
      expectedReviewRevision: current.reviewRevision,
      sourceFingerprint: current.sourceFingerprint,
      requestId: selfPopulateAskIdent,
    })
    if (discarded) return
    notice.value =
      '已建立或复用AI建议任务；新模型请求会计费，建议需逐条确认采用，不会自动保存回答或发布。'
    emit('changed')
  } catch (cause) {
    if (!discarded) error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    if (!discarded) {
      pending.value = false
      await refreshSelfPopulate()
      timetableSelfPopulatePoll()
    }
  }
}
async function haulOrganizedWordingText() {
  if (discarded || !props.organizeRead) return
  try {
    const result = await props.organizeRead()
    // 只回传已完成的AI原文；任务ID为空表示从未整理，绝不伪造空白结果。
    if (discarded || !result.jobId || result.status !== 'succeeded' || !result.text.trim()) return
    if (result.revision === null) return
    if (settledOrganizeErrandIdent === result.jobId) return
    settledOrganizeErrandIdent = result.jobId
    emit('organized', {
      jobId: result.jobId,
      text: result.text,
      approved: result.approved,
      publishedVersionId: result.publishedVersionId,
      revision: result.revision,
    })
  } catch (cause) {
    // 读取失败只提示，不清空已显示的结果。
    if (!discarded) error.value = cause instanceof Error ? cause.message : String(cause)
  }
}
async function startOrganize(thinking: MerchandiseOrganizeThinking = 'off') {
  const current = view.value
  if (!current || pending.value || organizeBusy.value || dirty.value || !canOrganize.value) return
  if (!props.organize) return
  pending.value = true
  error.value = ''
  // 不确定的建立任务响应保留同一请求ID；刷新或关闭绝不自动再次提交付费任务。
  organizeAskIdent ||= crypto.randomUUID()
  try {
    await props.organize({
      expectedReviewRevision: current.reviewRevision,
      sourceFingerprint: current.sourceFingerprint,
      requestId: organizeAskIdent,
      thinking,
    })
    if (discarded) return
    notice.value =
      '已建立知识库整理任务；会调用模型并计费，结果只显示在输入框，不保存回答或发布知识。'
    emit('changed')
  } catch (cause) {
    if (!discarded) error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    if (!discarded) pending.value = false
  }
}
function restartOrganize() {
  // 终态任务不再阻止新任务；重新整理沿用上次冻结的档位，不隐式改思考范围。
  void startOrganize(organizeThinking.value)
}
async function organizeAction(action: 'pause' | 'resume' | 'cancel') {
  const child = organizeJob.value
  if (!child || pending.value || !props.jobAction) return
  pending.value = true
  error.value = ''
  try {
    await props.jobAction({ action, storeId: child.storeId, jobId: child.id })
  } catch (cause) {
    if (!discarded) error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    if (!discarded) {
      pending.value = false
      emit('changed')
    }
  }
}
async function organizeResolve(decision: 'retry' | 'skip') {
  const child = organizeJob.value
  if (!child || pending.value || !props.jobAction) return
  pending.value = true
  error.value = ''
  try {
    await props.jobAction({
      action: 'resolve-uncertain',
      storeId: child.storeId,
      jobId: child.id,
      decision,
    })
  } catch (cause) {
    if (!discarded) error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    if (!discarded) {
      pending.value = false
      emit('changed')
    }
  }
}
watch(
  () => organizeJob.value?.status,
  (status) => {
    // 终态后下一次点击必须创建新任务；不能沿旧请求ID复用已失败费用。
    if (status && ['succeeded', 'failed', 'cancelled'].includes(status)) organizeAskIdent = ''
  },
)
watch(
  [() => props.jobId, () => organizeJob.value?.revision],
  () => void haulOrganizedWordingText(),
  {
    immediate: true,
  },
)
function canAdopt(questionId: string) {
  const question = view.value?.questions.find((item) => item.id === questionId)
  const draft = drafts.value[questionId]
  return (
    !!editable.value &&
    !activeAutoFill.value &&
    !organizeBusy.value &&
    !pending.value &&
    !!question?.suggestion &&
    !question.answer &&
    !!draft &&
    draft.decision === 'pending' &&
    !draft.text.trim()
  )
}
function adoptSuggestion(questionId: string) {
  if (!canAdopt(questionId)) return
  const suggestion = view.value?.questions.find(
    (question) => question.id === questionId,
  )?.suggestion
  const parsed = merchandiseHumanAnswerSchema.safeParse(
    suggestion && { questionId, decision: suggestion.decision, text: suggestion.text },
  )
  if (!parsed.success) {
    error.value = 'AI建议不符合回答结构，未采用，请核对原始资料。'
    return
  }
  drafts.value[questionId] = { decision: parsed.data.decision, text: parsed.data.text }
  notice.value = '已明确采用此AI建议到回答草稿，请核对后保存；尚未发布。'
}
async function childAction(input: ExpertiseAssemblyEntry) {
  const child = autoFillJob.value
  if (
    pending.value ||
    !props.jobAction ||
    !child ||
    !('jobId' in input) ||
    input.jobId !== child.id ||
    input.storeId !== child.storeId ||
    !['pause', 'resume', 'cancel', 'retry-received', 'resolve-uncertain'].includes(input.action)
  )
    return
  pending.value = true
  error.value = ''
  try {
    await props.jobAction(input)
  } catch (cause) {
    if (!discarded) error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    if (!discarded) {
      pending.value = false
      await refreshSelfPopulate()
      timetableSelfPopulatePoll()
    }
  }
}
function persistAnswers(): Promise<void> {
  if (persistPromise) return persistPromise
  const current = view.value
  if (!dirty.value || !current) return Promise.resolve()
  if (activeAutoFill.value)
    return Promise.reject(Error('AI建议任务尚未结束，请先等待结束或取消任务，再保存回答'))
  if (organizeBusy.value)
    return Promise.reject(Error('知识库整理任务尚未结束，请等待或取消，再保存回答'))
  if (!editable.value || pending.value)
    return Promise.reject(Error('当前阶段不能保存回答，请先核对任务状态'))
  let answers: MerchandiseHumanAnswer[]
  try {
    answers = current.questions.flatMap((question) => {
      const answer = drafts.value[question.id]
      return !answer || answer.decision === 'pending'
        ? []
        : [merchandiseHumanAnswerSchema.parse({ questionId: question.id, ...answer })]
    })
  } catch {
    error.value = '补充回答不能为空；无法确认时请明确选择保留未知。'
    return Promise.reject(Error(error.value))
  }
  if (!answers.length) return Promise.reject(Error('请先填写回答，或明确选择保留未知'))
  pending.value = true
  error.value = ''
  // 切页/关闭复用此免费保存，不调用补全；失败保留输入和原修订，不静默覆盖他人回答。
  persistPromise = (async () => {
    const next = await props.save({
      expectedReviewRevision: current.reviewRevision,
      sourceFingerprint: current.sourceFingerprint,
      answers,
    })
    if (discarded) return
    apply(next)
    notice.value = '回答已保存在本机，尚未调用AI；正式商品知识未改变。'
    emit('changed')
  })()
    .catch((cause: unknown) => {
      if (!discarded) error.value = cause instanceof Error ? cause.message : String(cause)
      throw cause
    })
    .finally(() => {
      pending.value = false
      persistPromise = undefined
    })
  return persistPromise
}
async function saveClicked() {
  try {
    await persistAnswers()
  } catch {
    /* 错误已经显示，草稿继续留在页面。 */
  }
}
async function completeAnswers() {
  const current = view.value
  if (organizeBusy.value) {
    error.value = '知识库整理任务尚未结束，请等待或取消，再保存回答'
    return
  }
  if (
    !current ||
    !editable.value ||
    pending.value ||
    activeAutoFill.value ||
    dirty.value ||
    !allAnswered.value
  )
    return
  pending.value = true
  error.value = ''
  // 不确定响应后再次明确点击仍使用同一请求ID，由主进程幂等，绝不自动重试付费操作。
  completionAskIdent ||= crypto.randomUUID()
  try {
    await props.complete({
      expectedReviewRevision: current.reviewRevision,
      sourceFingerprint: current.sourceFingerprint,
      requestId: completionAskIdent,
    })
    if (!discarded) {
      view.value = { ...current, phase: 'completing' }
      notice.value = '已提交AI补全，请查看实际任务进度；完成后仍须人工审核正式发布。'
      emit('changed')
    }
  } catch (cause) {
    if (!discarded) error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    if (!discarded) pending.value = false
  }
}
watch(
  () => props.revision,
  () => {
    if (!dirty.value && !pending.value) void reload()
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  discarded = true
  skimSerial++
  clearTimeout(selfPopulateTimer)
  artifactReads.clear()
})
defineExpose({
  tryAutoFill,
  startOrganize,
  saveBeforeClose: async () => {
    if (persistPromise) await persistPromise
    else await persistAnswers()
  },
})
</script>

<template>
  <section class="productQuestions" aria-label="集中人工补充">
    <header>
      <h3>集中人工补充</h3>
      <button :disabled="pending" @click="reload">
        {{ dirty ? '放弃未保存回答并重新载入' : '刷新问题' }}
      </button>
    </header>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <section
      v-if="organizeJob && organizeJob.status !== 'succeeded'"
      class="organizeProgress"
      aria-label="知识库整理任务"
      role="status"
    >
      <strong>知识库整理 · {{ jobStatusLabel(organizeJob.status) }}</strong>
      <p v-if="organizeJob.error" role="alert">{{ organizeJob.error }}</p>
      <p v-else>已提交 {{ organizeSubmittedCalls }} 次模型请求。</p>
      <div class="organizeActions">
        <button
          v-if="organizeJob.status === 'paused'"
          :disabled="pending || !jobAction"
          @click="organizeAction('resume')"
        >
          继续整理
        </button>
        <button
          v-if="['queued', 'running'].includes(organizeJob.status)"
          :disabled="pending || !jobAction"
          @click="organizeAction('cancel')"
        >
          取消整理
        </button>
        <button
          v-if="organizeJob.status === 'failed'"
          :disabled="pending || !jobAction"
          @click="restartOrganize"
        >
          重新整理（计费）
        </button>
        <template v-if="organizeJob.status === 'needs-confirmation'">
          <button :disabled="pending || !jobAction" @click="organizeResolve('retry')">
            明确重试（会计费）
          </button>
          <button :disabled="pending || !jobAction" @click="organizeResolve('skip')">
            放弃本次结果
          </button>
        </template>
      </div>
      <p>整理结果只显示在输入框，不保存回答、不改变或发布知识。</p>
    </section>
    <template v-if="view">
      <section
        v-if="view.autoFill"
        class="autoFillProgress"
        aria-label="AI建议任务进度"
        role="status"
      >
        <strong>{{ autoFillLabel }}</strong>
        <p>
          已处理 {{ view.autoFill.completedBatches }} / {{ view.autoFill.totalBatches }} 批 ·
          自动补齐累计提交 {{ view.autoFill.submittedCalls }} 次请求
        </p>
        <p class="auto-fill-result-counts">
          有效补齐建议 {{ view.autoFill.answerSuggestions ?? '未记录' }} 项 · 建议保留未知
          {{ view.autoFill.unknownSuggestions ?? '未记录' }} 项 · 未取得合格建议
          {{ view.autoFill.unresolvedQuestions ?? '未记录' }} 项
        </p>
        <p v-if="view.autoFill.error" role="alert">{{ view.autoFill.error }}</p>
        <p>
          结果仅为AI建议草稿，未经逐条采用不会变成人工回答；仍待人工的项目可在下方填写或明确保留未知。
        </p>
        <KnowledgeJobProgress
          v-if="autoFillJob"
          :job="autoFillJob"
          :pending="pending || !jobAction"
          suggestions-only
          compact
          @action="childAction"
        />
      </section>
      <p>
        资料已处理 {{ view.processedBatches }} / {{ view.totalBatches }} 批，<template
          v-if="mode === 'quick'"
          >快速模式未作独立校验</template
        ><template v-else>已通过独立校验 {{ view.passedBatches }} 批</template
        >。处理结束不代表知识已通过。
      </p>
      <p v-if="!view.collectionComplete">仍在处理资料；全部处理后再统一回答。</p>
      <p v-else-if="view.phase === 'completing'">
        AI补全已提交；保存回答不会发布，补全结果仍须审核。
      </p>
      <p v-else-if="view.phase === 'ready-for-review'">
        补全结果已生成，请人工核对草稿后正式发布。
      </p>
      <p>
        对照左侧图片和原文，在右侧逐项补充；无法确认可保留未知。保存不调用AI，提交后按问题、图片来源及SKU范围交给AI补全。
      </p>
      <article
        v-for="(question, index) in questionRows"
        :key="question.id"
        :data-question-id="question.id"
        class="productQuestion"
      >
        <h4>{{ index + 1 }}. {{ question.text }}</h4>
        <p>
          适用范围：{{
            question.skuIds.length ? `SKU ${question.skuIds.join('、')}` : '本商品通用'
          }}
        </p>
        <div class="questionWorkspace">
          <div class="questionEvidence">
            <ul class="questionSources">
              <li
                v-for="(source, sourceIndex) in question.sources"
                :key="`${source.sourceId}:${sourceIndex}`"
                class="questionSource"
              >
                <KnowledgeSourceImage
                  v-if="source.imageAssetId && loadAsset"
                  :asset-id="source.imageAssetId"
                  :load="loadQuestionAsset"
                  :label="source.imagePath || source.label"
                  inline
                />
                <p v-else-if="source.imagePath" class="questionImageUnavailable">
                  原图片暂不可用，请查看来源核对。
                </p>
                <p class="questionSourceLabel">{{ source.label || '原始资料' }}</p>
                <p v-if="source.imagePath" class="questionImagePath">{{ source.imagePath }}</p>
                <button :disabled="pending" @click="emit('source', source.sourceId)">
                  查看来源
                </button>
                <p v-for="excerpt in source.excerpts" :key="excerpt" class="questionExcerpt">
                  原文：{{ excerpt }}
                </p>
              </li>
            </ul>
            <details v-if="question.details.length">
              <summary>查看校验细节</summary>
              <p v-for="(detail, detailIndex) in question.details" :key="detailIndex">
                {{ detail }}
              </p>
            </details>
          </div>
          <div class="questionAnswer">
            <h5>第 {{ index + 1 }} 项人工补充</h5>
            <aside
              v-if="question.autoFillIssue && !question.answer"
              class="aiAnswerSuggestion"
              aria-label="自动补齐待人工问题"
            >
              <strong>未取得合格建议，待人工补充</strong>
              <p>{{ question.autoFillIssue.reason }}</p>
              <p>请核对来源后自行填写或明确保留未知；此结果未替你确认答案。</p>
            </aside>
            <aside v-if="question.suggestion" class="aiAnswerSuggestion" aria-label="AI建议草稿">
              <strong>AI建议草稿（未人工确认）</strong>
              <p v-if="question.suggestion.decision === 'keep-unknown'">
                现有资料仍不足，建议保留未知。
              </p>
              <p>{{ question.suggestion.text || '无法从现有资料确认，不能据此补成肯定事实。' }}</p>
              <p v-if="question.answer">已有已保存的人工回答，不会覆盖。</p>
              <button :disabled="!canAdopt(question.id)" @click="adoptSuggestion(question.id)">
                采用此建议
              </button>
            </aside>
            <p>回答会关联本项全部来源；不同图片或规格的差异请分别写明。</p>
            <label
              >处理方式<select
                v-if="drafts[question.id]"
                v-model="drafts[question.id]!.decision"
                :disabled="pending || !editable"
              >
                <option v-if="!question.answer" value="pending">请选择</option>
                <option value="answer">填写补充回答</option>
                <option value="keep-unknown">无法确认，保留未知</option>
              </select></label
            >
            <label
              >{{ drafts[question.id]?.decision === 'keep-unknown' ? '备注（可选）' : '补充回答'
              }}<textarea
                v-if="drafts[question.id]"
                :value="drafts[question.id]!.text"
                :disabled="pending || !editable"
                :aria-label="`第${index + 1}项${drafts[question.id]!.decision === 'keep-unknown' ? '未知备注' : '补充回答'}`"
                :placeholder="
                  drafts[question.id]!.decision === 'keep-unknown'
                    ? '可说明无法确认的原因，AI仍会保留未知'
                    : '填写图片对应的真实信息、适用条件或需要纠正的描述…'
                "
                @input="updateAnswer(question.id, $event)"
                maxlength="10000"
                rows="7"
              />
            </label>
            <span class="questionAnswerState">{{
              question.answerSaved ? '已保存到本机' : '尚未保存'
            }}</span>
          </div>
        </div>
      </article>
      <p v-if="!view.questions.length">当前没有集中待答问题。</p>
      <div class="questionActions">
        <button :disabled="pending || activeAutoFill || !editable || !dirty" @click="saveClicked">
          保存回答（不调用AI）</button
        ><button
          :disabled="pending || activeAutoFill || !editable || dirty || !allAnswered"
          @click="completeAnswers"
        >
          提交已保存回答并AI补全（会计费）
        </button>
      </div>
      <p>AI补全及后续校验可能产生多次模型请求和费用；不保证一次通过，不会自动发布。</p>
    </template>
    <p v-else-if="pending">正在读取集中待答问题…</p>
  </section>
</template>

<style scoped>
.productQuestions {
  margin-top: 18px;
  padding: 14px;
  border: 1px solid #dce5ff;
  border-radius: 8px;
  overflow-wrap: anywhere;
}
header,
.questionActions {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  align-items: center;
}
h3,
h4 {
  margin: 8px 0;
}
p,
li,
details {
  font-size: 13px;
  line-height: 1.6;
}
.productQuestion {
  padding: 12px 0;
  border-top: 1px solid #e0e7f2;
}
.questionWorkspace {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(280px, 34%);
  gap: 20px;
  align-items: start;
}
.autoFillProgress,
.organizeProgress,
.aiAnswerSuggestion {
  margin: 12px 0;
  padding: 12px;
  border: 1px solid #dce5ff;
  border-radius: 8px;
  background: #f7f9ff;
}
.organizeActions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 8px;
}
.questionEvidence,
.questionAnswer {
  min-width: 0;
}
.questionSources {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr));
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.questionSource {
  min-width: 0;
  padding: 12px;
  border: 1px solid #e0e7f2;
  border-radius: 8px;
  background: #fff;
}
.questionSourceLabel {
  margin-bottom: 4px;
  font-weight: 600;
}
.questionImagePath {
  margin: 4px 0 8px;
  color: #62728b;
  font-size: 12px;
}
.questionExcerpt {
  white-space: pre-wrap;
}
.questionImageUnavailable {
  padding: 20px 8px;
  background: #f5f7fb;
  color: #62728b;
  text-align: center;
}
.questionAnswer {
  position: sticky;
  top: 12px;
  padding: 16px;
  border: 1px solid #dce5ff;
  border-radius: 8px;
  background: #f7f9ff;
}
.questionAnswer h5 {
  margin: 0;
  font-size: 15px;
}
.questionAnswer p,
.questionAnswerState {
  color: #62728b;
  font-size: 12px;
}
.questionAnswerState {
  display: block;
  margin-top: 8px;
}
@media (max-width: 760px) {
  .questionWorkspace {
    grid-template-columns: minmax(0, 1fr);
  }
  .questionAnswer {
    position: static;
  }
}
label {
  display: flex;
  gap: 8px;
  flex-direction: column;
  margin-top: 10px;
  font-size: 13px;
}
textarea {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  resize: vertical;
}
select {
  max-width: 100%;
  align-self: flex-start;
}
[role='alert'] {
  color: #a23424;
}
</style>
