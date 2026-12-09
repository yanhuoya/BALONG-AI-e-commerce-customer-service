<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import {
  buildRoster,
  filterRoster,
  normalizeDataset,
  resolveLicenseText,
  rosterGroupLabels,
  summarizeRoster,
  type LicenseDataset,
  type RosterGroup,
} from '../licenseRoster'

/**
 * 开源许可面板：数据来自构建期生成的许可数据集，运行时不联网、不读文件系统。
 * 列表按「本项目 → 运行时 → 内嵌组件 → 依赖」分组，右侧展示所选条目原文。
 */
const dataset = ref<LicenseDataset | null>(null)
const loadError = ref('')
const query = ref('')
const selectedId = ref('')

onMounted(async () => {
  try {
    const module = await import('@/generated/licenses.json')
    const loaded = normalizeDataset(module)
    dataset.value = loaded
    selectedId.value = buildRoster(loaded)[0]?.id ?? ''
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '许可数据集加载失败'
  }
})

const entries = computed(() => (dataset.value ? buildRoster(dataset.value) : []))
const visibleEntries = computed(() => filterRoster(entries.value, query.value))
const groups = computed(() => {
  const order: RosterGroup[] = ['project', 'runtime', 'vendored', 'package']
  return order
    .map((group) => ({
      group,
      label: rosterGroupLabels[group],
      items: visibleEntries.value.filter((entry) => entry.group === group),
    }))
    .filter((item) => item.items.length > 0)
})
const selected = computed(
  () =>
    visibleEntries.value.find((entry) => entry.id === selectedId.value) ??
    entries.value.find((entry) => entry.id === selectedId.value) ??
    visibleEntries.value[0] ??
    null,
)
const licenseText = computed(() =>
  dataset.value ? resolveLicenseText(dataset.value, selected.value) : '',
)
const overview = computed(() => (dataset.value ? summarizeRoster(dataset.value) : ''))
const productLine = computed(() =>
  dataset.value
    ? `${dataset.value.product.name} ${dataset.value.product.version} · ${dataset.value.product.license}`
    : '',
)

function choose(id: string) {
  selectedId.value = id
}
</script>

<template>
  <section class="licenseBoard" aria-label="开源许可">
    <header class="licenseHead">
      <div>
        <h1>开源许可</h1>
        <p>
          本软件按 Apache-2.0
          提供；随包分发的第三方组件保留各自许可。此处列出随包分发的组件、内嵌源码与原文，供查阅与核对。
        </p>
      </div>
      <p v-if="productLine" class="licenseProduct">{{ productLine }}</p>
    </header>

    <p v-if="loadError" class="licenseError" role="alert">
      许可数据集不可用：{{ loadError }}。请重新构建后再打开本页。
    </p>

    <div v-else-if="!dataset" class="licenseLoading">正在载入许可清单…</div>

    <div v-else class="licenseWorkspace">
      <div class="licenseList">
        <div class="licenseListHead">
          <el-input
            v-model="query"
            size="small"
            clearable
            placeholder="搜索组件名、版本或许可证"
            aria-label="搜索许可条目"
          />
          <p class="licenseOverview">{{ overview }}</p>
        </div>
        <div class="licenseScroll">
          <div v-for="group in groups" :key="group.group" class="licenseGroup">
            <p class="licenseGroupLabel">
              {{ group.label }}
              <span>{{ group.items.length }}</span>
            </p>
            <button
              v-for="entry in group.items"
              :key="entry.id"
              type="button"
              class="licenseItem"
              :class="{ active: entry.id === selected?.id }"
              @click="choose(entry.id)"
            >
              <span class="licenseItemTitle">{{ entry.title }}</span>
              <span class="licenseItemMeta">{{ entry.subtitle }}</span>
              <span class="licenseItemLicense">{{ entry.license }}</span>
            </button>
          </div>
          <p v-if="!groups.length" class="licenseEmpty">没有匹配的组件，换个关键词试试。</p>
        </div>
      </div>

      <div class="licenseDetail">
        <template v-if="selected">
          <div class="licenseDetailHead">
            <div>
              <h2>{{ selected.title }}</h2>
              <p>{{ selected.subtitle }}</p>
            </div>
            <span class="licenseDetailLicense">{{ selected.license }}</span>
          </div>
          <pre class="licenseText">{{ licenseText }}</pre>
        </template>
        <p v-else class="licenseEmpty">选择左侧条目查看许可原文。</p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.licenseBoard {
  display: flex;
  flex-direction: column;
  gap: 12px;
  box-sizing: border-box;
  height: 100%;
  min-height: 0;
  padding: 16px 18px;
  color: #303133;
}
.licenseHead {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.licenseHead h1 {
  margin: 0 0 4px;
  font-size: 16px;
  font-weight: 600;
}
.licenseHead p {
  margin: 0;
  max-width: 720px;
  color: #606266;
  font-size: 12px;
  line-height: 1.6;
}
.licenseProduct {
  padding: 4px 10px;
  border-radius: 999px;
  background: #f2f6ff;
  color: #2453e8;
  font-size: 12px;
  white-space: nowrap;
}
.licenseError {
  margin: 0;
  padding: 10px 12px;
  border: 1px solid #f3d3d3;
  border-radius: 8px;
  background: #fef2f2;
  color: #c45656;
  font-size: 12px;
  line-height: 1.6;
}
.licenseLoading,
.licenseEmpty {
  margin: 0;
  padding: 24px 0;
  color: #909399;
  font-size: 12px;
  text-align: center;
}
.licenseWorkspace {
  display: grid;
  flex: 1 1 auto;
  grid-template-columns: minmax(240px, 320px) minmax(0, 1fr);
  gap: 12px;
  min-height: 0;
}
.licenseList,
.licenseDetail {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border: 1px solid #e8e8eb;
  border-radius: 10px;
  background: #fff;
}
.licenseListHead {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  border-bottom: 1px solid #f0f0f2;
}
.licenseOverview {
  margin: 0;
  color: #909399;
  font-size: 11px;
  line-height: 1.5;
}
.licenseScroll {
  flex: 1 1 auto;
  padding: 6px;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: #c5ccd6 transparent;
}
.licenseGroup + .licenseGroup {
  margin-top: 6px;
}
.licenseGroupLabel {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 0;
  padding: 6px 8px 4px;
  color: #909399;
  font-size: 11px;
  letter-spacing: 0.02em;
}
.licenseItem {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  padding: 7px 8px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.licenseItem:hover {
  background: #f5f7fa;
}
.licenseItem.active {
  border-color: #d6e0f7;
  background: #f2f6ff;
}
.licenseItemTitle {
  font-size: 12px;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.licenseItemMeta,
.licenseItemLicense {
  color: #909399;
  font-size: 11px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.licenseDetailHead {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-bottom: 1px solid #f0f0f2;
}
.licenseDetailHead h2 {
  margin: 0 0 3px;
  font-size: 13px;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.licenseDetailHead p {
  margin: 0;
  color: #909399;
  font-size: 11px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.licenseDetailLicense {
  flex: none;
  padding: 2px 8px;
  border-radius: 999px;
  background: #f4f4f5;
  color: #606266;
  font-size: 11px;
  line-height: 1.6;
  white-space: nowrap;
}
.licenseText {
  flex: 1 1 auto;
  margin: 0;
  padding: 12px 14px 16px;
  overflow: auto;
  color: #4b4f57;
  font-family: ui-monospace, SFMono-Regular, Consolas, 'Liberation Mono', monospace;
  font-size: 11.5px;
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  scrollbar-width: thin;
  scrollbar-color: #c5ccd6 transparent;
}
@container (max-width: 720px) {
  .licenseWorkspace {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(160px, 220px) minmax(0, 1fr);
  }
}
</style>
