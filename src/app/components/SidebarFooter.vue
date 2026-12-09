<script setup lang="ts">
import AppVersion from '../../shared/ui/AppRevision.vue'
import UpdateStatus from '../../shared/ui/RefreshCondition.vue'
import IconMonitor from '../../UI/icons/GlyphWatch.vue'

withDefaults(
  defineProps<{
    pendingCount?: number
    monitorBusy?: boolean
    monitorError?: string
  }>(),
  { pendingCount: 0, monitorBusy: false, monitorError: '' },
)
const emit = defineEmits<{
  'reply-monitor': []
}>()
</script>

<template>
  <footer class="sidebarFooter appSidebarFooter">
    <nav class="footerActions" aria-label="侧栏功能">
      <button type="button" class="footerAction footerReserved" disabled>功能预留</button>
      <button
        type="button"
        class="footerAction"
        aria-label="回复监控"
        :disabled="monitorBusy"
        @click="emit('reply-monitor')"
      >
        <el-icon><IconMonitor /></el-icon>
        <span>回复监控</span>
        <span v-if="pendingCount" class="pendingCount" aria-label="待确认回复数">
          {{ pendingCount }}
        </span>
      </button>
    </nav>
    <p v-if="monitorError" class="monitorError" role="alert">{{ monitorError }}</p>
    <div class="footerVersion">
      <AppVersion />
      <UpdateStatus variant="footer" compact />
    </div>
  </footer>
</template>

<style scoped>
.sidebarFooter.appSidebarFooter {
  display: flex;
  flex: 0 1 auto;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  box-sizing: border-box;
  width: 100%;
  max-height: min(48vh, 360px);
  min-height: 0;
  padding: 10px;
  overflow-x: hidden;
  overflow-y: auto;
  border-top: 1px solid #e8e8eb;
  background: #fff;
  color: #606266;
  container-type: inline-size;
  scrollbar-width: thin;
  scrollbar-color: #c5ccd6 transparent;
}
.appSidebarFooter .pendingCount {
  display: inline-grid;
  min-width: 15px;
  height: 15px;
  place-items: center;
  padding: 0 3px;
  border-radius: 999px;
  background: #edf2ff;
  color: #2453e8;
  font-size: 10px;
  font-weight: 700;
}
.appSidebarFooter .monitorError {
  margin: 0;
  padding: 0 2px;
  color: #c45656;
  font-size: 11px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.appSidebarFooter .footerActions {
  display: grid;
  width: 100%;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 6px;
}
.appSidebarFooter .footerAction {
  display: flex;
  min-width: 0;
  width: 100%;
  height: 34px;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 3px;
  box-sizing: border-box;
  border: 1px solid #e4e7ed;
  border-radius: 9px;
  background: #fff;
  color: #606266;
  font: inherit;
  font-size: var(--sidebarFooterLabelSize, 12px);
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
}
.appSidebarFooter .footerAction:enabled:hover {
  border-color: #cbd6ec;
  background: #f5f7fa;
  color: #2453e8;
}
.appSidebarFooter .footerAction:disabled {
  cursor: wait;
  opacity: 0.55;
}
.appSidebarFooter .footerReserved:disabled {
  cursor: default;
}
.appSidebarFooter .footerAction .el-icon {
  flex: none;
  width: 15px;
  font-size: 15px;
}
.appSidebarFooter .footerVersion {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 6px;
  padding-top: 1px;
}
.appSidebarFooter .footerVersion :deep(.appVersion) {
  min-width: 0;
  padding: 2px 2px 0;
  color: #909399;
  font-size: 11px;
  line-height: 17px;
  overflow-wrap: anywhere;
}
.appSidebarFooter button:focus-visible {
  outline: 2px solid #8fabff;
  outline-offset: 2px;
}
@container (max-width: 200px) {
  .appSidebarFooter .footerAction {
    gap: 2px;
    padding: 0 2px;
    font-size: 11px;
  }
  .appSidebarFooter .footerAction .el-icon {
    width: 12px;
    font-size: 12px;
  }
  .appSidebarFooter .pendingCount {
    box-sizing: border-box;
    min-width: 14px;
    padding: 0 2px;
  }
}
/* 折叠后的侧栏空间不足时，避免截断按钮或待确认数量。 */
@container (max-width: 154px) {
  .appSidebarFooter .footerActions {
    grid-template-columns: minmax(0, 1fr);
  }
}
@container (max-width: 170px) {
  .appSidebarFooter .footerVersion {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
