<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import type { OnsiteShop } from '@/shared/contracts/backend'
import { getDeveloperDebugRelay } from '@/modules/auxiliary/services/developerDebug'

const DeveloperTerminal = defineAsyncComponent(
  () => import('@/modules/auxiliary/components/DeveloperTerminal.vue'),
)
const props = defineProps<{
  expanded: boolean
  workspaceId: string
  stores: OnsiteShop[]
  selectedStoreId: string
}>()
const bridge = getDeveloperDebugRelay()
const tab = ref<'gm' | 'cmd'>('gm')
const terminalOpened = ref(false)
function showTerminal() {
  terminalOpened.value = true
  tab.value = 'cmd'
}
const presets = [
  {
    id: 'status',
    name: '运行状态',
    description: '查看当前版本、工作区和店铺数量',
    input: 'status',
  },
  {
    id: 'stores',
    name: '店铺诊断',
    description: '查看登录、在线、AI 开关和发送方式',
    input: 'stores',
  },
  { id: 'logs', name: '最近运行日志', description: '查看最近 20 条运行事件', input: 'logs 20' },
  {
    id: 'breakpoints',
    name: '流程停点',
    description: '查看所选店铺最近的拦截、失败和待确认记录',
    input: 'breakpoints',
  },
  {
    id: 'pdd-popup',
    name: '拼多多弹窗状态',
    description: '查看所选拼多多店铺的弹窗策略',
    input: 'pdd-popup status',
  },
] as const
type Command = { name: string; input: string }
const runningCommand = ref<Command>()
const commandResult = ref<{ name: string; text: string; ok: boolean }>()
const storeId = ref(props.selectedStoreId || props.stores[0]?.id || '')
// GM 注册表的固定允许值；这里只负责免手输，主进程仍做最终校验。
const simPlatforms = [
  { id: 'pdd-web', label: '拼多多（模拟）' },
  { id: 'xianyu', label: '闲鱼（模拟）' },
  { id: 'doudian-web', label: '抖店（模拟）' },
  { id: 'kuaishou', label: '快手（模拟）' },
]
const simFixtures = [
  { id: 'normal', label: '普通商品' },
  { id: 'multi-sku', label: '多SKU/问答' },
  { id: 'edge', label: '特殊字符/无图' },
]
const simPlatform = ref('pdd-web')
const simFixture = ref('normal')
let knownShopIds = new Set(props.stores.map((store) => store.id))
watch(
  () => [props.selectedStoreId, props.stores.map((store) => store.id).join('|')],
  () => {
    // 新建模拟店后自动选中它，用户不必再从长列表中寻找店铺编号。
    const added = props.stores.find(
      (store) => !knownShopIds.has(store.id) && store.platform === 'sim-local',
    )
    knownShopIds = new Set(props.stores.map((store) => store.id))
    if (added) {
      storeId.value = added.id
      return
    }
    if (props.stores.some((store) => store.id === storeId.value)) return
    storeId.value = props.selectedStoreId || props.stores[0]?.id || ''
  },
)
const selectedStore = computed(() => props.stores.find((store) => store.id === storeId.value))
watch(storeId, () => {
  commandResult.value = undefined
})
async function runCommand(command: Command) {
  const workspaceId = props.workspaceId
  const selected = storeId.value
  if (!bridge || !workspaceId || runningCommand.value) return
  runningCommand.value = command
  commandResult.value = undefined
  try {
    const result = await bridge.gm({
      workspaceId,
      storeId: selected || undefined,
      input: command.input,
    })
    if (
      props.workspaceId === workspaceId &&
      (storeId.value === selected || command.input.startsWith('onboarding create '))
    )
      commandResult.value = { name: command.name, ...result }
  } catch (cause) {
    if (
      props.workspaceId === workspaceId &&
      (storeId.value === selected || command.input.startsWith('onboarding create '))
    )
      commandResult.value = {
        name: command.name,
        ok: false,
        text: cause instanceof Error ? cause.message : String(cause),
      }
  } finally {
    runningCommand.value = undefined
  }
}
</script>

<template>
  <section class="developerConsole" data-panel="debug">
    <div class="debugTabs" role="tablist" aria-label="开发调试工具">
      <button
        data-debug-tab="gm"
        role="tab"
        :aria-selected="tab === 'gm'"
        :class="{ active: tab === 'gm' }"
        @click="tab = 'gm'"
      >
        GM 指令
      </button>
      <button
        data-debug-tab="cmd"
        role="tab"
        :aria-selected="tab === 'cmd'"
        :class="{ active: tab === 'cmd' }"
        @click="showTerminal"
      >
        CMD 终端
      </button>
      <span v-if="tab === 'gm'" class="scope">{{ selectedStore?.storeName || '未选择店铺' }}</span>
    </div>
    <label v-show="tab === 'gm'" class="storeSelect">
      目标店铺
      <select v-model="storeId" data-gm-store :disabled="!!runningCommand">
        <option v-if="!stores.length" value="">暂无店铺</option>
        <option v-for="store in stores" :key="store.id" :value="store.id">
          {{ store.storeName }} ({{ store.platform }})
        </option>
      </select>
    </label>
    <div v-show="tab === 'gm'" class="gmPanel" data-debug-panel="gm" :aria-busy="!!runningCommand">
      <div class="gmPresets" role="group" aria-label="预设诊断">
        <button
          v-for="preset in presets"
          :key="preset.id"
          type="button"
          :data-gm-preset="preset.id"
          :disabled="
            !!runningCommand ||
            !workspaceId ||
            (preset.id === 'pdd-popup' && selectedStore?.platform !== 'pdd-web')
          "
          :title="
            preset.id === 'pdd-popup' && selectedStore?.platform !== 'pdd-web'
              ? '请选择拼多多店铺'
              : undefined
          "
          @click="runCommand(preset)"
        >
          <strong>{{ preset.name }}</strong>
          <span>{{ preset.description }}</span>
        </button>
      </div>
      <div class="simTools" data-gm-sim-tools>
        <select
          v-model="simPlatform"
          data-gm-sim-platform
          :disabled="!!runningCommand"
          aria-label="模拟平台"
        >
          <option v-for="item in simPlatforms" :key="item.id" :value="item.id">
            {{ item.label }}
          </option>
        </select>
        <select
          v-model="simFixture"
          data-gm-sim-fixture
          :disabled="!!runningCommand"
          aria-label="模拟样例"
        >
          <option v-for="item in simFixtures" :key="item.id" :value="item.id">
            {{ item.label }}
          </option>
        </select>
        <button
          type="button"
          data-gm-sim-create
          :disabled="!!runningCommand"
          @click="
            runCommand({
              name: '新建模拟店',
              input: `onboarding create ${simPlatform} ${simFixture}`,
            })
          "
        >
          新建模拟店
        </button>
        <button
          type="button"
          data-gm-sim-seed
          :disabled="!!runningCommand"
          @click="runCommand({ name: '写入样例', input: 'onboarding seed' })"
        >
          写入样例
        </button>
        <button
          type="button"
          data-gm-sim-verify
          :disabled="!!runningCommand"
          @click="runCommand({ name: '验收', input: 'onboarding verify' })"
        >
          验收
        </button>
        <button
          type="button"
          data-gm-sim-export
          :disabled="!!runningCommand"
          @click="runCommand({ name: '导出知识库', input: 'onboarding export json' })"
        >
          导出知识库
        </button>
      </div>
      <details class="gmMore">
        <summary>更多 GM 指令</summary>
        <div class="simTools">
          <button
            type="button"
            :disabled="!!runningCommand"
            @click="runCommand({ name: '指令说明', input: 'help' })"
          >
            指令说明
          </button>
          <button
            type="button"
            :disabled="!!runningCommand"
            @click="runCommand({ name: '模拟店列表', input: 'onboarding list' })"
          >
            模拟店列表
          </button>
          <button
            type="button"
            :disabled="!!runningCommand"
            @click="runCommand({ name: '导出知识库 CSV', input: 'onboarding export csv' })"
          >
            导出知识库 CSV
          </button>
          <template v-if="selectedStore?.platform === 'pdd-web'">
            <button
              type="button"
              :disabled="!!runningCommand"
              @click="runCommand({ name: '允许店铺弹窗', input: 'pdd-popup allow' })"
            >
              允许店铺弹窗
            </button>
            <button
              type="button"
              :disabled="!!runningCommand"
              @click="runCommand({ name: '恢复弹窗默认策略', input: 'pdd-popup block' })"
            >
              恢复弹窗默认策略
            </button>
          </template>
        </div>
      </details>
      <section class="gmResult" aria-label="指令结果" aria-live="polite">
        <header>
          <strong>{{ runningCommand?.name || commandResult?.name || '执行结果' }}</strong>
          <small v-if="runningCommand">正在执行…</small>
          <small v-else-if="commandResult" :class="{ gmError: !commandResult.ok }">
            {{ commandResult.ok ? '已完成' : '执行失败' }}
          </small>
        </header>
        <pre v-if="commandResult" data-gm-preset-output>{{ commandResult.text }}</pre>
        <p v-else-if="!runningCommand">选择一条指令查看结果。</p>
      </section>
    </div>
    <div v-show="tab === 'cmd'" class="cmdPanel" data-debug-panel="cmd">
      <DeveloperTerminal
        v-if="terminalOpened"
        :expanded="expanded && tab === 'cmd'"
        :workspace-id="workspaceId"
      />
    </div>
  </section>
</template>

<style scoped>
.developerConsole {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  background: #f8fafc;
}
.debugTabs {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
  padding: 6px 8px;
  border-bottom: 1px solid #e3e9f0;
  background: #fff;
}
.debugTabs button {
  border: 1px solid transparent;
  border-radius: 5px;
  padding: 4px 9px;
  background: transparent;
  color: #64748b;
  font: inherit;
  cursor: pointer;
}
.debugTabs button.active {
  border-color: #d7e4f7;
  background: #eef5ff;
  color: #2563b8;
}
.scope {
  margin-left: auto;
  overflow: hidden;
  max-width: 220px;
  color: #8a96a8;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gmPanel,
.cmdPanel {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  padding: 8px;
}
.storeSelect {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
  color: #64748b;
  font-size: 11px;
  padding: 8px 8px 0;
}
.storeSelect select {
  min-width: 0;
  max-width: 260px;
  border: 1px solid #dbe3ed;
  border-radius: 5px;
  padding: 3px 6px;
  background: #fff;
  color: #334155;
  font: inherit;
}
.simTools {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 6px;
  flex: 0 0 auto;
}
.simTools select {
  max-width: 116px;
  border: 1px solid #dbe3ed;
  border-radius: 5px;
  padding: 3px 4px;
  background: #fff;
  color: #334155;
  font: inherit;
  font-size: 11px;
}
.simTools button {
  border: 1px solid #c9d9f2;
  border-radius: 5px;
  padding: 3px 7px;
  background: #f2f7ff;
  color: #2563b8;
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.simTools button:disabled {
  opacity: 0.5;
  cursor: wait;
}
.gmMore {
  flex: none;
  font-size: 12px;
  color: #475569;
}
.gmMore summary {
  cursor: pointer;
}
.gmPanel {
  gap: 8px;
  overflow: auto;
}
.cmdPanel {
  padding: 0;
}
.gmPresets {
  display: grid;
  flex: none;
  grid-template-columns: repeat(auto-fit, minmax(min(145px, 100%), 1fr));
  gap: 6px;
}
.gmPresets button {
  display: grid;
  align-content: start;
  gap: 2px;
  padding: 8px 10px;
  text-align: start;
  color: #24354c;
  background: #fff;
  border: 1px solid #dbe3ed;
  border-radius: 8px;
  font: inherit;
  cursor: pointer;
}
.gmPresets button:enabled:hover {
  background: #eef5ff;
  border-color: #a8c9f4;
}
.gmPresets button:disabled {
  cursor: default;
}
.gmPresets span,
.gmResult p,
.gmResult small {
  color: #5a687b;
  font-size: 11px;
}
.gmResult {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 90px;
  overflow: hidden;
  background: #fff;
  border: 1px solid #dbe3ed;
  border-radius: 8px;
}
.gmResult header {
  display: flex;
  justify-content: space-between;
  padding: 7px 10px;
  border-bottom: 1px solid #e8edf4;
}
.gmResult pre,
.gmResult p {
  overflow: auto;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  margin: 0;
  padding: 8px 10px;
}
.gmResult .gmError {
  color: #b42318;
}
.gmResult pre {
  font:
    12px/1.5 Consolas,
    monospace;
}
@media (max-width: 719px) {
  .gmResult {
    min-height: 120px;
  }
}
</style>
