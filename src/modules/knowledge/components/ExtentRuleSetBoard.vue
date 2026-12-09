<script setup lang="ts">
import SizeRuleBindingEditor from './ExtentRuleSetTieEditor.vue'
import SizeRuleTableEditor from './ExtentRuleSetGridEditor.vue'
import { useExtentRulesDriver } from './useExtentRuleSetDriver'

const {
  rules,
  draft,
  pending,
  error,
  notice,
  tableText,
  preview,
  deleteTarget,
  catalogStore,
  catalogQuery,
  catalogOffset,
  catalog,
  catalogTotal,
  catalogLoading,
  templates,
  units,
  unitOptions,
  stores,
  loadRules,
  setCatalogStore,
  setCatalogQuery,
  pageCatalog,
  pick,
  useTemplate,
  toggleBinding,
  releaseBinding,
  persist,
  confirmRemove,
  previewTable,
  usePreview,
  requestDelete,
  exportCsv,
} = useExtentRulesDriver()
</script>

<template>
  <section class="sizeRules" data-v-5f3c24c3="" aria-label="结构化尺码规则">
    <header class="sizeRulesHead">
      <div>
        <h2>结构化尺码规则</h2>
        <p>
          绑定店铺和商品后可保存规则；同一商品只能绑定一条规则，停用也保留绑定。规则不会自动开启
          AI，也不覆盖下方自由文本知识。
        </p>
      </div>
      <button type="button" :disabled="pending" @click="loadRules">重新载入规则</button>
    </header>
    <p v-if="error" class="sizeRulesError" role="alert">{{ error }}</p>
    <p v-if="notice" class="sizeRulesNotice" role="status">{{ notice }}</p>

    <div class="sizeRulesLayout">
      <aside class="sizeRulesList" aria-label="尺码规则列表">
        <h3>规则 · {{ rules.length }}</h3>
        <button
          v-for="rule in rules"
          :key="rule.id"
          type="button"
          :disabled="pending"
          :aria-pressed="rule.id === draft.id"
          :aria-label="`选择尺码规则 ${rule.name}`"
          @click="pick(rule)"
        >
          <strong>{{ rule.name }}</strong>
          <small>
            {{ rule.enabled ? '已启用' : '草稿/停用' }} · {{ rule.bindings.length }} 个商品
          </small>
        </button>
        <p v-if="!rules.length">尚无结构化规则；可新建空白或模板草稿。</p>
        <h3>模板草稿</h3>
        <button
          v-for="template in templates"
          :key="template.kind"
          type="button"
          :disabled="pending"
          :aria-label="template.label"
          @click="useTemplate(template.kind)"
        >
          {{ template.label }}
        </button>
        <p>模板没有预置接待数值，不会自动启用、绑定商品或开启 AI。</p>
      </aside>

      <form class="sizeRulesForm" @submit.prevent="persist">
        <fieldset :disabled="pending">
          <label class="sizeRulesField">
            尺码规则名称
            <input v-model="draft.name" aria-label="尺码规则名称" maxlength="100" required />
          </label>
          <label class="sizeRulesCheck">
            <input v-model="draft.enabled" type="checkbox" />
            启用本规则供接待和训练参考
          </label>
          <p class="sizeRulesHint">
            空数值可保存为停用草稿；启用前必须填写完整表格，并为每个选码参数配置同名数字列。
          </p>

          <SizeRuleTableEditor
            v-model:columns="draft.columns"
            v-model:rows="draft.rows"
            v-model:measurements="draft.measurements"
            v-model:advice="draft.advice"
            :units="units"
            :unit-options="unitOptions"
            :disabled="pending"
          />

          <SizeRuleBindingEditor
            :bindings="draft.bindings"
            :stores="stores"
            :rules="rules"
            :draft-rule-id="draft.id"
            :products="catalog"
            :store-id="catalogStore"
            :query="catalogQuery"
            :offset="catalogOffset"
            :total="catalogTotal"
            :loading="catalogLoading"
            :disabled="pending"
            @update:store-id="setCatalogStore"
            @update:query="setCatalogQuery"
            @page="pageCatalog"
            @toggle="toggleBinding"
            @release="releaseBinding"
          />

          <details class="size-rules__paste">
            <summary>粘贴 CSV 或 TSV 表格</summary>
            <p>
              首列写“尺码”或“规格”，其他列注明单位，例如“胸围(cm)”“材质(文本)”。预览只替换草稿。
            </p>
            <textarea v-model="tableText" aria-label="尺码表格文本" maxlength="1048576" rows="4" />
            <button type="button" :disabled="!tableText" @click="previewTable">预览表格</button>
            <div v-if="preview" class="sizeRulesPreview">
              <p>预览：{{ preview.count }} 行、{{ preview.columns.length }} 列；尚未保存。</p>
              <table>
                <thead>
                  <tr>
                    <th>规格</th>
                    <th v-for="column in preview.columns" :key="column.id">
                      {{ column.name }}（{{ column.unit }}）
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="(row, index) in preview.rows.slice(0, 5)"
                    :key="`${index}-${row.label}`"
                  >
                    <td>{{ row.label }}</td>
                    <td v-for="column in preview.columns" :key="column.id">
                      {{ row.values[column.id] }}
                    </td>
                  </tr>
                </tbody>
              </table>
              <button type="button" @click="usePreview">使用预览表格</button>
            </div>
          </details>

          <div class="sizeRulesActions">
            <button type="submit">保存尺码规则</button>
            <button type="button" :disabled="!draft.id" @click="exportCsv">导出已保存 CSV</button>
            <button v-if="draft.id" type="button" @click="requestDelete">删除尺码规则</button>
          </div>
        </fieldset>
      </form>
    </div>

    <div
      v-if="deleteTarget"
      class="sizeRulesDelete"
      role="alertdialog"
      aria-label="确认删除尺码规则"
    >
      <p>删除“{{ deleteTarget.name }}”并解除其 {{ deleteTarget.bindings.length }} 个商品绑定？</p>
      <button type="button" :disabled="pending" @click="deleteTarget = null">取消删除规则</button>
      <button type="button" :disabled="pending" @click="confirmRemove">确认删除规则</button>
    </div>
  </section>
</template>

<style scoped>
.sizeRules {
  margin-top: 24px;
  border-top: 1px solid var(--el-border-color-light);
  padding-top: 16px;
}
.sizeRulesHead,
.sizeRulesActions {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
}
.sizeRulesLayout {
  display: grid;
  grid-template-columns: minmax(180px, 240px) minmax(0, 1fr);
  gap: 16px;
}
.sizeRulesList button {
  display: block;
  width: 100%;
  margin-bottom: 6px;
  text-align: left;
}
.sizeRulesList small {
  display: block;
  color: var(--el-text-color-secondary);
}
.sizeRulesForm fieldset {
  border: 0;
  padding: 0;
  min-width: 0;
}
:deep(.sizeRulesField),
:deep(.sizeRulesMeasurement label),
:deep(.sizeRulesColumn label) {
  display: grid;
  gap: 4px;
  margin-bottom: 8px;
}
.sizeRulesCheck {
  display: flex;
  gap: 6px;
  align-items: center;
}
.sizeRulesHint,
.sizeRulesError {
  color: var(--el-color-danger);
}
.sizeRulesNotice {
  color: var(--el-color-success);
}
:deep(.sizeRulesColumns),
:deep(.sizeRulesMeasurement) {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 8px;
  align-items: end;
}
:deep(.sizeRulesTableScroll) {
  overflow: auto;
}
:deep(.sizeRulesTableScroll table),
:deep(.sizeRulesPreview table) {
  border-collapse: collapse;
  width: 100%;
}
:deep(.sizeRulesTableScroll th),
:deep(.sizeRulesTableScroll td),
:deep(.sizeRulesPreview th),
:deep(.sizeRulesPreview td) {
  border: 1px solid var(--el-border-color-lighter);
  padding: 4px;
}
:deep(.sizeRulesCatalog) {
  max-height: 220px;
  overflow: auto;
  margin: 8px 0;
}
:deep(.sizeRulesCatalog label) {
  display: block;
  margin: 4px 0;
}
:deep(.sizeRulesBindingList) {
  list-style: none;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.sizeRulesDelete {
  margin-top: 12px;
  padding: 12px;
  border: 1px solid var(--el-color-warning);
  background: var(--el-color-warning-light-9);
}
@media (max-width: 760px) {
  .sizeRulesLayout {
    grid-template-columns: 1fr;
  }
}
</style>
