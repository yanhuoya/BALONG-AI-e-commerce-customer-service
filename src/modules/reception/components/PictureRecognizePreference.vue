<script setup lang="ts">
import { computed, ref } from 'vue'
import { Picture, ChatDotRound } from '@element-plus/icons-vue'
import { buildSightModelService, LoginDialog, VisionModelSettings } from '@/modules/settings'
import { useEngineShop } from '../../../shared/state/engine'

const props = defineProps<{
  storeId: string
  enabled: boolean
  busy: boolean
  conflict: boolean
}>()
const emit = defineEmits<{
  'update:enabled': [value: boolean]
  save: []
  reload: []
  training: []
}>()
const runtime = useEngineShop()
const editReplyModel = ref(false)
const capability = computed(() => runtime.snapshot.capabilities.vision)
const local = computed(() => runtime.snapshot.managed.active.mode === 'local')
const visionService = computed(() =>
  runtime.available && local.value ? buildSightModelService((cmd) => runtime.run(cmd)) : undefined,
)
const changed = computed(
  () => props.enabled !== (runtime.snapshot.visionByStore[props.storeId]?.enabled ?? true),
)
</script>

<template>
  <div class="imageSettings">
    <section v-if="storeId" class="visionCard" aria-label="买家发图">
      <header class="cardHead">
        <div class="cardIcon">
          <el-icon><Picture /></el-icon>
        </div>
        <div>
          <h2>买家发图</h2>
          <p>开启后，AI 回复时会参考买家发来的图片。</p>
        </div>
        <el-switch
          class="storeSwitch"
          :model-value="enabled"
          aria-label="启用本店图片识别"
          :disabled="busy || conflict || (!capability.supported && !enabled)"
          @update:model-value="emit('update:enabled', Boolean($event))"
        />
      </header>
      <dl class="modelFacts">
        <div>
          <dt>接待模型</dt>
          <dd>{{ local ? capability.model || '待配置' : '官方托管' }}</dd>
          <el-button
            v-if="local && runtime.snapshot.managed.session.status !== 'signed_in'"
            link
            type="primary"
            @click="editReplyModel = true"
            >配置共用接待模型</el-button
          >
        </div>
        <div v-if="capability.maxImages > 0">
          <dt>每轮识别上限</dt>
          <dd>{{ capability.maxImages }} 张图片</dd>
        </div>
      </dl>
      <el-alert
        v-if="!capability.supported"
        type="info"
        :closable="false"
        :title="capability.reason"
      />
      <el-alert
        v-if="conflict"
        type="warning"
        :closable="false"
        title="识图配置已更新，请载入最新配置后再保存。"
      />
      <footer class="cardActions">
        <el-button
          type="primary"
          :loading="busy"
          :disabled="!runtime.available || conflict || !changed"
          @click="emit('save')"
          >保存店铺设置</el-button
        >
        <el-button :disabled="busy" @click="emit('reload')">载入最新配置</el-button>
        <span v-if="changed && !conflict" role="status">有未保存修改</span>
      </footer>
    </section>

    <LoginDialog v-if="local && editReplyModel" v-model="editReplyModel" initial-api />
    <VisionModelSettings
      v-if="local"
      :key="
        JSON.stringify([runtime.snapshot.workspaceId, runtime.snapshot.managed.active.apiOrigin])
      "
      :service="visionService"
    />
    <section v-if="storeId" class="trainingRow" aria-label="试用图片识别">
      <div class="cardIcon trainingIcon">
        <el-icon><ChatDotRound /></el-icon>
      </div>
      <div>
        <h3>试用图片识别</h3>
        <p>在本店训练场用一张图片模拟买家提问，查看实际回复。</p>
      </div>
      <el-button :disabled="busy" @click="emit('training')">到知识库训练场测试识图</el-button>
    </section>
  </div>
</template>

<style scoped>
.imageSettings {
  display: grid;
  gap: 14px;
  width: 100%;
  max-width: 900px;
}
.visionCard,
.trainingRow {
  box-sizing: border-box;
  border: 1px solid var(--el-border-color-light);
  border-radius: 12px;
  padding: 20px;
  background: var(--el-bg-color);
}
.cardHead,
.trainingRow {
  display: flex;
  align-items: center;
  gap: 14px;
}
.cardIcon {
  display: grid;
  place-items: center;
  flex: 0 0 40px;
  height: 40px;
  border-radius: 10px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  font-size: 21px;
}
.imageSettings h2,
.imageSettings h3 {
  margin: 0;
  font-size: 16px;
  line-height: 1.5;
}
.imageSettings p {
  margin: 3px 0 0;
  font-size: 13px;
  line-height: 1.5;
}
.storeSwitch,
.trainingRow > button {
  margin-left: auto;
  flex-shrink: 0;
}
.modelFacts {
  display: flex;
  flex-wrap: wrap;
  gap: 14px 44px;
  padding: 12px 16px;
  margin: 16px 0;
  background: var(--el-fill-color-light);
  border-radius: 8px;
}
.modelFacts dt,
.cardActions span {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.modelFacts dd {
  margin: 3px 0 0;
  font-size: 14px;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.cardActions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.cardActions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.trainingIcon {
  background: var(--el-color-success-light-9);
  color: var(--el-color-success-dark-2);
}
@media (max-width: 700px) {
  .visionCard,
  .trainingRow {
    padding: 14px;
  }
  .trainingRow {
    flex-wrap: wrap;
  }
  .trainingRow > div:nth-child(2) {
    flex: 1;
    min-width: 140px;
  }
  .trainingRow > button {
    margin-left: 0;
  }
}
</style>
