<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import IconLightning from '../../UI/icons/GlyphLightning.vue'
import IconArrowDown from '../../UI/icons/GlyphArrowDown.vue'
import { useEngineShop } from '../../shared/state/engine'
import { capsuleStateLabel, capsuleStateTone, useSidebarBalance } from '@/app/sidebarFooter'

/**
 * 顶栏算力胶囊（工作台与配置中心共用）。
 * 只读账号快照里已有的额度字段，没有的指标（如今日消耗、套餐名称）不编造；
 * 本机 Key 模式不读取托管算力，但必须在顶栏明示「本机 Key」，不能显示成未登录。
 */
const emit = defineEmits<{ recharge: []; login: [api?: boolean] }>()
const runtime = useEngineShop()
const balance = useSidebarBalance()
const account = computed(() =>
  balance.value.state === 'ready' || balance.value.state === 'unknown'
    ? runtime.snapshot.managed.session.account
    : null,
)
const signedIn = computed(() => runtime.snapshot.managed.session.status === 'signed_in')
const open = defineModel<boolean>('open', { default: false })
watch(signedIn, () => {
  open.value = false
})
const root = ref<HTMLElement | null>(null)
const stateText = computed(() => capsuleStateLabel(balance.value.state))
const tone = computed(() => capsuleStateTone(balance.value.state))
/** 本机 Key 模式没有托管算力可展开，胶囊只承担来源说明与账号设置入口。 */
const localKey = computed(() => balance.value.state === 'local')
const triggerLabel = computed(() => {
  if (signedIn.value) return '剩余算力与账号额度'
  return localKey.value ? '当前使用本机 Key，点击打开自有 API 设置' : '未登录，点击登录'
})
const sessionStatusText = computed(() => {
  switch (runtime.snapshot.managed.session.status) {
    case 'signed_in':
      return '已登录'
    case 'authorizing':
      return '授权中'
    case 'offline':
      return '离线'
    case 'expired':
      return '已过期'
    case 'disabled':
      return '已停用'
    default:
      return '未登录'
  }
})
const expiry = computed(() => {
  const expiresAt = account.value?.trial.expiresAt
  if (typeof expiresAt !== 'number' || expiresAt <= 0) return ''
  const date = new Date(expiresAt < 1e12 ? expiresAt * 1000 : expiresAt)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('zh-CN')
})
function num(value: number | undefined): string {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value.toLocaleString('zh-CN')
    : '—'
}
function onPointer(event: Event) {
  const target = event.target
  if (!(target instanceof Node) || !root.value) return
  if (!root.value.contains(target)) open.value = false
}
function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') open.value = false
}
watch(open, (isUnlock) => {
  if (isUnlock) {
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKeydown)
  } else {
    document.removeEventListener('pointerdown', onPointer)
    document.removeEventListener('keydown', onKeydown)
  }
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointer)
  document.removeEventListener('keydown', onKeydown)
})
function openAccount(api = false) {
  open.value = false
  emit('login', api)
}
/** 本机 Key 模式点开直接落到「自有 API 设置」，避免用户再在托管登录页里找入口。 */
function onTrigger() {
  if (signedIn.value) {
    open.value = !open.value
    return
  }
  openAccount(localKey.value)
}
function openSupport() {
  open.value = false
  emit('recharge')
}
</script>

<template>
  <div ref="root" :class="['topCompute', { 'is-open': open }]" data-no-drag>
    <button
      type="button"
      class="topComputeTrigger"
      aria-haspopup="dialog"
      :aria-expanded="open"
      :aria-label="triggerLabel"
      @click="onTrigger()"
    >
      <span class="topComputeBolt" aria-hidden="true"
        ><el-icon><IconLightning /></el-icon
      ></span>
      <strong v-if="!signedIn" :class="['topComputeValue', { 'is-muted': tone === 'muted' }]">{{
        stateText
      }}</strong>
      <template v-else>
        <span class="topComputeLabel">剩余算力</span>
        <strong class="topComputeValue">{{ balance.label }}</strong>
        <span v-if="balance.balance !== null" class="topComputeUnit">点</span>
        <span :class="['topComputeState', `is-${tone}`]">
          <i class="topComputeDot" aria-hidden="true"></i>
          <span class="topComputeStateText">{{ stateText }}</span>
        </span>
        <el-icon class="topComputeChevron" aria-hidden="true"><IconArrowDown /></el-icon>
      </template>
    </button>
    <div v-if="open" class="topComputePopover" role="dialog" aria-label="算力明细">
      <div class="topComputePopHead">
        <span>算力明细</span>
        <em>{{ account?.displayName || '未登录' }}</em>
      </div>
      <dl class="topComputeRows">
        <div>
          <dt>可用次数</dt>
          <dd>{{ balance.label }}</dd>
        </div>
        <div>
          <dt>周期额度</dt>
          <dd>{{ num(account?.trial.limit) }}</dd>
        </div>
        <div>
          <dt>已消耗</dt>
          <dd>{{ num(account?.trial.used) }}</dd>
        </div>
        <div v-if="(account?.trial.reserved ?? 0) > 0">
          <dt>审批冻结</dt>
          <dd>{{ num(account?.trial.reserved) }}</dd>
        </div>
        <div>
          <dt>有效期至</dt>
          <dd>{{ expiry || '—' }}</dd>
        </div>
        <div>
          <dt>账号状态</dt>
          <dd>{{ sessionStatusText }}</dd>
        </div>
      </dl>
      <p class="topComputeNote">{{ balance.detail }}</p>
      <div class="topComputeActions">
        <button type="button" class="topComputeCta account-entry" @click="openAccount()">
          {{ balance.state === 'login' ? '登录账号' : '账号设置' }}
        </button>
        <button
          v-if="balance.canRecharge"
          type="button"
          class="topComputeSupport"
          @click="openSupport"
        >
          <strong>支持我们 · 获赠算力积分</strong>
          <span>助力项目加快开发与完善</span>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.topCompute {
  position: relative;
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  padding-inline-start: 4px;
  border-inline-start: 1px solid #8395ad52;
}
.topComputeTrigger {
  display: inline-flex;
  height: 36px;
  align-items: center;
  gap: 6px;
  padding: 0 10px 0 5px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: #3b4d67;
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  transition:
    background 0.18s ease,
    color 0.18s ease;
}
.topComputeTrigger:focus-visible {
  outline: 2px solid var(--consoleBlue);
  outline-offset: -2px;
}
.topComputeTrigger:hover {
  background: #ffffff70;
  color: #214d89;
}
.topCompute.is-open .topComputeTrigger {
  background: #e3eeff;
  color: #214d89;
}
.topComputeBolt {
  display: inline-grid;
  width: 22px;
  height: 22px;
  flex: 0 0 22px;
  place-items: center;
  border-radius: 50%;
  background: #eaf2ff;
  color: #275caa;
  font-size: 13px;
}
.topComputeLabel {
  color: inherit;
}
.topComputeValue {
  color: #254e92;
  font-size: 14px;
  font-weight: 750;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.2px;
}
/* 本机 Key 是正常生效的来源，不是告警，只用中性色把「未登录」区分开。 */
.topComputeValue.is-muted {
  color: #4a5a72;
  font-weight: 650;
}
.topComputeUnit {
  margin-left: -2px;
  color: #54657c;
  font-weight: 500;
}
.topComputeState {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding-left: 2px;
  font-size: 11px;
  font-weight: 600;
}
.topComputeDot {
  width: 6px;
  height: 6px;
  flex: 0 0 6px;
  border-radius: 50%;
  background: currentColor;
}
.topComputeState.is-ok {
  color: #137452;
}
.topComputeState.is-warn {
  color: #8b4a12;
}
.topComputeState.is-idle,
.topComputeState.is-muted {
  color: #566780;
}
.topComputeState.is-idle .topComputeDot {
  animation: top-compute-pulse 1.6s ease-in-out infinite;
}
@keyframes top-compute-pulse {
  0%,
  100% {
    opacity: 0.35;
  }
  50% {
    opacity: 1;
  }
}
.topComputeChevron {
  color: #60728b;
  font-size: 12px;
  transition: transform 0.2s ease;
}
.topCompute.is-open .topComputeChevron {
  transform: rotate(180deg);
}
.topComputePopover {
  position: absolute;
  top: calc(100% + 10px);
  right: 0;
  z-index: 60;
  width: 276px;
  box-sizing: border-box;
  padding: 13px 14px 14px;
  border: 1px solid #e4e7ed;
  border-radius: 14px;
  background: #fff;
  box-shadow: 0 14px 34px #1f2a441f;
  color: #1f2a44;
  cursor: default;
  text-align: left;
  user-select: text;
  -webkit-app-region: no-drag;
}
.topComputePopHead {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  color: #1f2a44;
  font-size: 12px;
  font-weight: 700;
}
.topComputePopHead em {
  overflow: hidden;
  max-width: 58%;
  color: #2b5aed;
  font-style: normal;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.topComputeRows {
  display: grid;
  gap: 6px;
  margin: 10px 0 0;
}
.topComputeRows > div {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
.topComputeRows dt {
  color: #8b97a8;
  font-size: 12px;
}
.topComputeRows dd {
  margin: 0;
  color: #1f2a44;
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.topComputeNote {
  margin: 10px 0 0;
  padding-top: 9px;
  border-top: 1px dashed #e9edf4;
  color: #8b97a8;
  font-size: 11px;
  line-height: 1.5;
}
.topComputeActions {
  display: grid;
  gap: 8px;
  margin-top: 10px;
}
.topComputeCta {
  height: 30px;
  border: 0;
  border-radius: 8px;
  background: #2b5aed;
  color: #fff;
  cursor: pointer;
  font-size: 12px;
  font-weight: 700;
  transition: background 0.18s ease;
}
.topComputeCta:hover {
  background: #2453e8;
}
.topComputeSupport {
  display: grid;
  justify-items: center;
  gap: 4px;
  min-height: 58px;
  padding: 9px 12px;
  border: 1px solid #e5c385;
  border-radius: 10px;
  background: #fff6e3;
  color: #70480d;
  cursor: pointer;
  font: inherit;
  line-height: 1.4;
  text-align: center;
}
.topComputeSupport strong {
  font-size: 14px;
}
.topComputeSupport span {
  color: #795d32;
  font-size: 11px;
}
.topComputeSupport:hover {
  border-color: #ca9540;
  background: #ffefcc;
}
.topComputeSupport:focus-visible {
  outline: 2px solid #956119;
  outline-offset: 2px;
}
/* 窄窗口先收敛算力文字，优先保证导航与右侧操作可见。 */
@media (max-width: 1200px) {
  .topComputeStateText {
    display: none;
  }
}
@media (max-width: 1100px) {
  .topComputeUnit {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .topComputeTrigger,
  .topComputeChevron,
  .topComputeCta {
    transition: none;
  }
  .topComputeState.is-idle .topComputeDot {
    animation: none;
  }
}
</style>
