<script setup lang="ts">
import { onMounted, ref } from 'vue'
import Xlian from './xlian/xlian.vue'
import type { MerchandiseOrganizeSkim } from '../../../shared/contracts/expertiseAssembly'
const props = defineProps<{
  readOnly?: boolean
  trainingReview(): Promise<MerchandiseOrganizeSkim>
  trainingSave(input: {
    expectedJobRevision: number
    text: string
  }): Promise<{ jobId: string; revision: number }>
  trainingApprove(): Promise<{
    jobId: string
    publishedVersionId: string
    previousPublishedVersionId: string | null
  }>
  trainingWithdraw(): Promise<{ jobId: string; withdrawn: true }>
}>()
const emit = defineEmits<{ changed: [] }>()
const showReview = ref(false)
function hideTrainingReview() {
  prepareShut()
  showReview.value = false
}
function faultWordingText(error: unknown) {
  return (error instanceof Error ? error.message : String(error))
    .replace(/^Error invoking remote method '[^']*':\s*/, '')
    .replace(/^Error:\s*/, '')
}
// 训练稿审核：AI原文保存后由 xlian 展示，保存修改/通过审核/撤回均写回主进程。
const trainingHasResult = ref(false)
const trainingText = ref('')
const trainingApproved = ref(false)
const trainingRevisionNo = ref(0)
const trainingSaving = ref(false)
const trainingApproving = ref(false)
const trainingDirty = ref(false)
const trainingNotice = ref('')
const trainingError = ref('')
function prepareShut() {
  if (trainingSaving.value || trainingApproving.value) throw Error('正在保存商品训练稿，请稍候。')
  if (trainingDirty.value && !window.confirm('训练稿有未保存的修改。放弃修改并离开？'))
    throw Error('请先保存商品训练稿。')
}
defineExpose({ prepareClose: prepareShut })
onMounted(haulTrainingAssess)
function resetTrainingAssess() {
  trainingHasResult.value = false
  trainingText.value = ''
  trainingApproved.value = false
  trainingRevisionNo.value = 0
  trainingSaving.value = false
  trainingApproving.value = false
  trainingDirty.value = false
  trainingNotice.value = ''
  trainingError.value = ''
}
/** 打开预览时先读已保存训练稿；读取失败只提示，不伪造空正文。 */
async function haulTrainingAssess() {
  try {
    const result = await props.trainingReview()
    if (
      !result.jobId ||
      result.status !== 'succeeded' ||
      !result.text.trim() ||
      result.revision === null
    ) {
      resetTrainingAssess()
      return
    }
    trainingText.value = result.text
    trainingApproved.value = result.approved
    trainingRevisionNo.value = result.revision
    trainingHasResult.value = true
    trainingDirty.value = false
  } catch (error) {
    trainingError.value = faultWordingText(error)
  }
}
async function saveTrainingText() {
  if (
    !trainingDirty.value ||
    trainingSaving.value ||
    trainingApproving.value ||
    trainingApproved.value ||
    props.readOnly
  )
    return
  if (!trainingRevisionNo.value) {
    trainingError.value = '训练稿版本未知，请重新打开训练结果后再保存'
    return
  }
  trainingSaving.value = true
  trainingError.value = ''
  try {
    const result = await props.trainingSave({
      expectedJobRevision: trainingRevisionNo.value,
      text: trainingText.value,
    })
    trainingRevisionNo.value = result.revision
    trainingDirty.value = false
    trainingNotice.value = '已保存修改；尚未发布，点击“通过审核”后按当前正文发布。'
    emit('changed')
  } catch (error) {
    trainingError.value = faultWordingText(error)
  } finally {
    trainingSaving.value = false
  }
}
async function toggleTrainingApproval() {
  if (props.readOnly || trainingApproving.value || trainingSaving.value || trainingDirty.value)
    return
  if (!trainingHasResult.value) return
  trainingApproving.value = true
  trainingError.value = ''
  try {
    if (trainingApproved.value) {
      await props.trainingWithdraw()
      trainingApproved.value = false
      trainingNotice.value = '已撤回本次训练正式包；该商品不会回退使用旧商品知识。'
    } else {
      const result = await props.trainingApprove()
      trainingApproved.value = true
      trainingNotice.value = result.previousPublishedVersionId
        ? '已通过审核并发布为正式商品知识，替换了上一正式包；撤回只撤回本次正式包。'
        : '已通过审核并发布为正式商品知识；接待与试问将按该正式包回答。'
    }
    if (props.trainingReview) {
      try {
        const next = await props.trainingReview()
        if (next.jobId && next.status === 'succeeded' && next.revision !== null)
          trainingRevisionNo.value = next.revision
      } catch {
        // 审核/撤回本身已成功；版本刷新失败只让下一次保存报冲突。
      }
    }
    emit('changed')
  } catch (error) {
    trainingError.value = faultWordingText(error)
  } finally {
    trainingApproving.value = false
  }
}
</script>
<template>
  <section
    v-if="trainingHasResult || trainingError"
    class="productTrainingContext"
    aria-label="商品训练稿"
  >
    <section v-if="trainingHasResult" aria-label="已有商品训练稿">
      <button v-if="!showReview" type="button" @click="showReview = true">展开已有训练稿</button>
      <template v-else>
        <Xlian
          v-if="trainingHasResult"
          :text="trainingText"
          :approved="trainingApproved"
          :has-result="trainingHasResult"
          :saving="trainingSaving"
          :approving="trainingApproving"
          :dirty="trainingDirty"
          :read-only="readOnly"
          close-label="收起训练结果"
          :error="trainingError"
          :notice="trainingNotice"
          @update:text="trainingText = $event"
          @dirty="trainingDirty = true"
          @save="saveTrainingText"
          @toggle-approval="toggleTrainingApproval"
          @close="hideTrainingReview"
        />
      </template>
    </section>
    <p v-if="!trainingHasResult && trainingError" role="alert">{{ trainingError }}</p>
  </section>
</template>
<style scoped>
.productTrainingContext {
  margin-top: 12px;
}
</style>
