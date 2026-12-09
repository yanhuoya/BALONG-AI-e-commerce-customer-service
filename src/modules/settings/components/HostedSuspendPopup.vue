<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { managedIssueMessage, managedIssueNeedsSupport } from '../../../shared/hostedIssue'
import { copyModelIssueRequestId } from '@/shared/platform/clipboard'
import { useEngineShop } from '../../../shared/state/engine'
import { useChore } from '../../../shared/ui/useChore'

const visible = defineModel<boolean>({ required: true })
const runtime = useEngineShop()
const task = useChore()
const issue = computed(() => runtime.snapshot.modelIssue)
const requestId = computed(() => issue.value?.context?.requestId)
const confirming = ref(false)

watch(
  [
    visible,
    () => runtime.snapshot.workspaceId,
    () => issue.value?.code,
    () => issue.value?.at,
    requestId,
  ],
  () => {
    confirming.value = false
    task.error.value = ''
    if (!issue.value) visible.value = false
  },
)

async function copyRequestNumber() {
  if (!requestId.value) return
  try {
    await copyModelIssueRequestId(requestId.value)
    ElMessage.success('已复制请求编号')
  } catch {
    ElMessage.error('复制失败，请选中请求编号手动复制')
  }
}

async function acknowledge() {
  const currentIssue = issue.value
  if (!confirming.value || !currentIssue) return
  const { code, at } = currentIssue
  await task.run(async () => {
    await runtime.run({
      action: 'acknowledge-model-issue',
      values: { confirmed: true, code, at },
    })
    ElMessage.success('已清除暂停提示，AI 保持关闭')
  })
}
</script>

<template>
  <el-dialog
    v-model="visible"
    title="AI 接待已暂停"
    width="min(480px, 94vw)"
    append-to-body
    align-center
    :close-on-click-modal="false"
    :close-on-press-escape="!task.pending.value"
    :show-close="!task.pending.value"
  >
    <template v-if="issue">
      <el-alert :title="managedIssueMessage(issue)" type="warning" show-icon :closable="false" />
      <div v-if="requestId" class="pauseRequest">
        <div class="pauseRequestDetail">
          <span>请求编号</span>
          <code>{{ requestId }}</code>
        </div>
        <el-button size="small" aria-label="复制请求编号" @click="copyRequestNumber"
          >复制</el-button
        >
      </div>
      <p v-if="confirming" class="pauseConfirmation">
        请先核对原请求和处理结果。清除后，店铺 AI 仍保持关闭。如需继续接待，请手动开启。
      </p>
      <el-alert
        v-if="task.error.value"
        class="pauseConfirmation"
        :title="task.error.value"
        type="error"
        :closable="false"
      />
    </template>
    <template #footer>
      <template v-if="confirming">
        <el-button :disabled="task.pending.value" @click="confirming = false">取消</el-button>
        <el-button type="primary" :loading="task.pending.value" @click="acknowledge">
          确认清除
        </el-button>
      </template>
      <template v-else-if="issue">
        <span v-if="managedIssueNeedsSupport(issue.code)" class="pauseThirdParty"
          >该问题需由第三方托管平台处理，本项目不提供账号与额度支持。</span
        >
        <el-button :disabled="task.pending.value" @click="confirming = true"
          >清除暂停提示</el-button
        >
      </template>
    </template>
  </el-dialog>
</template>

<style scoped>
.pauseThirdParty {
  display: block;
  margin-bottom: 10px;
  color: #6b7a91;
  font-size: 12px;
  line-height: 1.6;
}
.pauseRequest {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 16px;
  padding: 10px 12px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
}
.pauseRequestDetail {
  display: grid;
  gap: 4px;
  min-width: 0;
  color: var(--el-text-color-regular);
}
.pauseRequestDetail code {
  color: var(--el-text-color-primary);
  overflow-wrap: anywhere;
  user-select: text;
}
.pauseConfirmation {
  margin: 16px 0 0;
  line-height: 1.55;
}
</style>
