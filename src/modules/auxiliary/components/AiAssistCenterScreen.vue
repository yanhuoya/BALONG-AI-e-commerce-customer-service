<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AssistStoreFilter from './AssistShopSift.vue'
import GlassSelection from '@/shared/ui/GlassSelection.vue'
import { Delete } from '@element-plus/icons-vue'
import IconMonitor from '../../../UI/icons/GlyphWatch.vue'
import AlertTicketIcon from '../../../UI/icons/AlertTicketGlyph.vue'
import { alertTicketsName } from '../../../shared/label'
import IconSetting from '../../../UI/icons/GlyphPreference.vue'
import IconLink from '../../../UI/icons/GlyphLink.vue'
import IconPushpin from '../../../UI/icons/GlyphPushpin.vue'
import IconMinus from '../../../UI/icons/GlyphMinus.vue'
import IconClose from '../../../UI/icons/GlyphShut.vue'
import IconWarning from '../../../UI/icons/GlyphWarning.vue'
import { platformBrand } from '../../../shared/ui/platformLabel'
import type { DialogNoticeBirthplace } from '@/shared/contracts/backend'
import {
  conversationOriginLabel,
  isPlatformConversationMessage,
} from '../../../shared/contracts/dialogNotice'
import ConversationOriginSelect from '../../../shared/ui/DialogBirthplaceSelect.vue'
import { useDialogNotice } from '../../../shared/ui/useDialogNotice'
import { useAssistCenter } from '../useAssistCenter'
import { conversationKey, conversationTime, relativeTime, type AssistLeaf } from '../assistModel'
const {
  runtime,
  task,
  tab,
  consultStatus,
  ticketMode,
  storeFilter,
  chosen,
  text,
  preferences,
  settingsOpen,
  correctionOpen,
  correctionMessageTs,
  correctionAnswer,
  correctionConfirmed,
  buyerMessages,
  qualityRecord,
  workOrder,
  orderNote,
  platformBusy,
  platformError,
  platformStores,
  platformCount,
  ticketCount,
  pending,
  replied,
  rows,
  current,
  canSend,
  orders,
  storeName,
  storePlatform,
  receptionState,
  markDraftEdited,
  select,
  send,
  clearReplied,
  selectTab,
  focusCurrent,
  acceptHandoff,
  canResume,
  resume,
  updatePreferences,
  soundTest,
  openCorrection,
  correct,
  setOrderStatus,
  addOrderNote,
  syncPlatform,
  openPlatform,
  closeAssist,
  minimize,
} = useAssistCenter()
const originFilter = ref<DialogNoticeBirthplace | ''>('')
const { messages } = useDialogNotice(
  () => ({
    workspaceId: runtime.snapshot.workspaceId,
    storeId: current.value?.storeId,
    conversationId: current.value?.uid,
  }),
  () => current.value?.messages ?? [],
  4000,
)
watch(
  () => [runtime.snapshot.workspaceId, current.value?.storeId, current.value?.uid].join('/'),
  () => {
    originFilter.value = ''
  },
)
const visibleMessages = computed(() =>
  messages.value.filter((message) => !originFilter.value || message.origin === originFilter.value),
)
const latestSeller = computed(() =>
  messages.value.findLast(
    (message) => message.from === 'seller' && !isPlatformConversationMessage(message),
  ),
)
const volumePercent = ref(Math.round(preferences.value.volume * 100))
watch(
  () => preferences.value.volume,
  (level) => {
    volumePercent.value = Math.round(level * 100)
  },
)
const alertTypes = [
  { id: 'handoff', label: '转人工提醒', voice: '转人工' },
  { id: 'ticket', label: '工单提醒', voice: '新工单' },
  { id: 'aftersale', label: '售后提醒', voice: '新售后' },
] as const
const tabs: { id: AssistLeaf; label: string }[] = [
  { id: 'handoff', label: '预警' },
  { id: 'ticket', label: '工单' },
  { id: 'aftersale', label: '售后' },
]
const replyStatuses = [
  { id: 'pending', label: '待回复' },
  { id: 'replied', label: '已回复' },
] as const
const storeBrand = (storeId: string) => platformBrand(storePlatform(storeId))
const orderLabels = { pending: '待处理', working: '处理中', waiting: '等待跟进', done: '已完成' }
</script>
<template>
  <section class="assistCenter" :aria-label="alertTicketsName" tabindex="-1">
    <header class="assistTitlebar" :class="{ assistWindowTitlebar: preferences.isAssistWindow }">
      <span class="assistBrand"
        ><AlertTicketIcon /><b>{{ alertTicketsName }}</b></span
      >
      <div class="assistWindowActions" role="group" aria-label="浮窗控制" data-no-drag>
        <button
          type="button"
          aria-label="预警工单设置"
          title="预警工单设置"
          @click="settingsOpen = true"
        >
          <IconSetting />
        </button>
        <button
          type="button"
          aria-label="吸附主窗口"
          title="吸附主窗口"
          :aria-pressed="preferences.docked"
          :class="{ active: preferences.docked }"
          @click="updatePreferences({ docked: !preferences.docked })"
        >
          <IconLink />
        </button>
        <button
          type="button"
          aria-label="浮窗置顶"
          title="浮窗置顶"
          :aria-pressed="preferences.pinned"
          :class="{ active: preferences.pinned }"
          @click="updatePreferences({ pinned: !preferences.pinned })"
        >
          <IconPushpin />
        </button>
        <button type="button" aria-label="最小化预警工单" title="最小化预警工单" @click="minimize">
          <IconMinus />
        </button>
        <button
          type="button"
          aria-label="关闭预警工单"
          title="关闭预警工单"
          :disabled="task.pending.value"
          @click="closeAssist"
        >
          <IconClose />
        </button>
      </div>
    </header>
    <nav class="assistTabs workbenchGlassMaterial workbenchGlassTrack" aria-label="工单分类">
      <GlassSelection :active-key="tab" />
      <button
        v-for="item in tabs"
        :key="item.id"
        type="button"
        :data-assist-tab="item.id"
        :class="{ active: tab === item.id }"
        :aria-pressed="tab === item.id"
        @click="selectTab(item.id)"
      >
        <span>{{ item.label }}</span>
        <small>{{
          item.id === 'handoff'
            ? pending.length
            : item.id === 'ticket'
              ? ticketCount
              : platformCount('aftersale')
        }}</small>
      </button>
    </nav>
    <div v-if="!runtime.available" class="assistPreviewNotice">浏览器只读预览</div>
    <div v-if="task.error.value || platformError" class="assistFeedback error" role="alert">
      {{ task.error.value || platformError }}
    </div>
    <div v-else-if="task.message.value" class="assistFeedback" role="status">
      {{ task.message.value }}
    </div>
    <template v-if="tab === 'handoff'">
      <div class="assistHandoffBar">
        <div class="assistReplyStatus" role="group" aria-label="回复状态">
          <button
            v-for="status in replyStatuses"
            :key="status.id"
            type="button"
            :data-consult-status="status.id"
            :class="{ active: consultStatus === status.id }"
            :aria-pressed="consultStatus === status.id"
            @click="consultStatus = status.id"
          >
            {{ status.label }}
            <small>{{ status.id === 'pending' ? pending.length : replied.length }}</small>
          </button>
        </div>
        <AssistStoreFilter
          v-model="storeFilter"
          :stores="runtime.snapshot.stores"
          :disabled="task.pending.value"
        />
        <button
          v-if="consultStatus === 'replied'"
          type="button"
          class="assistClearReplies"
          aria-label="清除已回复显示"
          title="清除已回复显示"
          @click="clearReplied"
        >
          <Delete aria-hidden="true" />
        </button>
      </div>
      <div class="assistFeed">
        <div v-for="row in rows" :key="conversationKey(row)" class="assistRow">
          <button
            :data-conversation="conversationKey(row)"
            :class="['assistConversation', { selected: chosen === conversationKey(row) }]"
            :disabled="task.pending.value"
            @click="select(row)"
          >
            <img
              v-if="storeBrand(row.storeId).icon"
              :src="storeBrand(row.storeId).icon"
              :alt="storeBrand(row.storeId).label"
            /><span v-else class="assistPlatformFallback">店</span
            ><span class="assistConversationMain"
              ><span class="assistConversationTop"
                ><b>{{ row.name || row.uid }}</b
                ><span class="assistShop">{{ storeName(row.storeId) }}</span
                ><span :class="['assistState', { warning: consultStatus === 'pending' }]">{{
                  receptionState(row)
                }}</span></span
              ><span class="assistPreview">{{
                row.messages.at(-1)?.content || '暂无保留消息'
              }}</span></span
            ><span class="assistConversationSide"
              ><time>{{ relativeTime(conversationTime(row)) }}</time
              ><span v-if="consultStatus === 'replied'" class="assistCheck">✓</span></span
            >
          </button>
          <button
            v-if="canResume(row)"
            class="assistResume"
            :disabled="task.pending.value"
            @click="resume(row)"
          >
            转回 AI
          </button>
        </div>
        <div v-if="!rows.length" class="assistEmpty">
          <div class="assistEmptyCard">
            <span class="assistEmptyIcon soft"><IconWarning /></span
            ><strong>{{
              consultStatus === 'replied' ? '暂无已回复的转人工会话' : '暂无待回复的转人工会话'
            }}</strong>
          </div>
        </div>
      </div>
      <div v-if="current" class="assistCurrent">
        <div class="assistCurrentHeading">
          <b>{{ current.name || current.uid }}</b
          ><span>{{ storeName(current.storeId) }}</span
          ><button @click="focusCurrent">定位</button
          ><button
            v-if="current.status === 'handoff'"
            :disabled="!!current.handoffAcceptedAt"
            @click="acceptHandoff"
          >
            {{ current.handoffAcceptedAt ? '已接手' : '接手' }}</button
          ><button
            v-if="canResume(current)"
            :disabled="task.pending.value"
            @click="resume(current)"
          >
            转回 AI
          </button>
        </div>
        <div class="assistCurrentMessage">
          <span>最新</span
          >{{
            current.messages.filter((message) => message.from === 'buyer').at(-1)?.content ||
            '无保留的买家消息'
          }}
        </div>
        <div class="assistCurrentMessage">
          <span>{{ latestSeller ? conversationOriginLabel(latestSeller) : '客服' }}</span
          >{{ latestSeller?.content || '尚无客服回复'
          }}<button @click="openCorrection">纠错</button>
        </div>
        <details>
          <summary>查看已采集会话</summary>
          <ConversationOriginSelect v-model="originFilter" />
          <div role="log" aria-label="真实会话" class="assistMessageHistory">
            <p
              v-for="(message, index) in visibleMessages"
              :key="message.msgId || index"
              :data-origin="message.origin || undefined"
            >
              <b>{{ conversationOriginLabel(message) }}</b
              >{{ message.type === 'image' ? '[图片] ' : '' }}{{ message.content }}
            </p>
            <p v-if="originFilter && !visibleMessages.length">暂无这类消息</p>
          </div>
        </details>
      </div>
      <footer class="assistComposer">
        <div class="assistComposerInput">
          <textarea
            v-model="text"
            maxlength="2000"
            rows="2"
            aria-label="人工回复内容"
            @input="markDraftEdited"
            :disabled="!current || task.pending.value"
            :placeholder="current ? '输入回复' : '选择会话后可输入回复'"
          ></textarea
          ><button
            class="assistPrimary"
            aria-label="发送给当前顾客"
            :disabled="!canSend"
            @click="send"
          >
            {{ task.pending.value ? '处理中' : '发送' }}
          </button>
        </div>
      </footer>
    </template>
    <template v-else>
      <div v-if="tab === 'ticket'" class="assistTicketModes">
        <button :class="{ active: ticketMode === 'platform' }" @click="ticketMode = 'platform'">
          平台工单 {{ platformCount('ticket') }}</button
        ><button :class="{ active: ticketMode === 'local' }" @click="ticketMode = 'local'">
          客服工单 {{ orders.length }}
        </button>
      </div>
      <template v-if="tab === 'ticket' && ticketMode === 'local'"
        ><div class="assistToolbar">
          <span>未完结客服工单</span><span class="assistSpacer"></span>
        </div>
        <div class="assistFeed">
          <button
            v-for="order in orders"
            :key="order.id"
            class="assistWorkorder"
            @click="workOrder = order"
          >
            <b>{{ order.type }} · {{ orderLabels[order.status] }}</b>
            <p>{{ order.description }}</p>
            <small>{{ order.storeName }} · {{ order.orderNo || '未填写订单号' }}</small>
          </button>
          <div v-if="!orders.length" class="assistEmpty">
            <div class="assistEmptyCard">
              <span class="assistEmptyIcon soft"><IconMonitor /></span
              ><strong>暂无未完结客服工单</strong>
            </div>
          </div>
        </div></template
      >
      <template v-else
        ><div class="assistToolbar">
          <span>{{ tab === 'aftersale' ? '售后聚合' : '待处理工单' }}</span
          ><span class="assistSpacer"></span
          ><button :disabled="platformBusy" @click="syncPlatform(true)">
            {{ platformBusy ? '同步中' : '刷新' }}</button
          ><AssistStoreFilter
            v-model="storeFilter"
            :stores="runtime.snapshot.stores"
            :disabled="task.pending.value"
          />
        </div>
        <div class="assistFeed assist-platform-feed">
          <article
            v-for="record in platformStores"
            :key="`${record.storeId}:${record.kind}`"
            class="assistSyncStore"
          >
            <header>
              <b>{{ storeName(record.storeId, record.storeName || '待识别店铺') }}</b
              ><button :disabled="task.pending.value" @click="openPlatform(record)">
                {{ record.status === 'login_required' ? '登录后台' : '打开后台' }}
              </button>
            </header>
            <p :class="['assistSyncStatus', record.status]">
              {{
                record.message ||
                (record.status === 'success' ? `已同步 ${record.total ?? '未知'} 条` : '等待同步')
              }}
            </p>
            <small v-if="record.lastSyncedAt"
              >上次同步 {{ relativeTime(record.lastSyncedAt)
              }}{{ record.complete ? '' : ' · 数据未完整读取' }}</small
            ><button
              v-for="item in record.items"
              :key="item.id"
              class="assistPlatformItem"
              @click="openPlatform(record, item)"
            >
              <b>{{ item.title }}</b
              ><span
                >{{ item.status }}<template v-if="item.amount"> · {{ item.amount }}</template></span
              ><small v-if="item.orderNo">订单 {{ item.orderNo }}</small
              ><small v-if="item.deadline">时限 {{ item.deadline }}</small
              ><span class="assistPlatformOpen">到平台处理 →</span>
            </button>
            <p v-if="record.status === 'success' && record.total === 0">
              暂无{{ tab === 'aftersale' ? '待处理售后' : '待处理工单' }}
            </p>
          </article>
          <div v-if="!platformStores.length" class="assistEmpty">
            <div class="assistEmptyCard">
              <span class="assistEmptyIcon soft"><IconMonitor /></span
              ><strong>{{ platformBusy ? '正在同步' : '等待平台同步' }}</strong>
              <p>
                {{
                  runtime.snapshot.stores.length
                    ? '点击刷新读取已登录后台；未登录时需先完成登录。'
                    : '请先添加拼多多店铺，再同步真实平台事项。'
                }}
              </p>
            </div>
          </div>
        </div></template
      >
    </template>
    <el-dialog
      v-model="settingsOpen"
      title="预警工单设置"
      class="assistModal"
      width="calc(100% - 16px)"
      align-center
      append-to-body
      ><div class="assistSettings">
        <p v-if="task.error.value" class="assistDialogError" role="alert">
          {{ task.error.value }}
        </p>
        <label
          >会话排序<select
            :value="preferences.sort"
            aria-label="辅助中心排序"
            @change="
              updatePreferences({
                sort: ($event.target as HTMLSelectElement).value as 'newest' | 'oldest',
              })
            "
          >
            <option value="newest">最新优先</option>
            <option value="oldest">最早优先</option>
          </select></label
        >
        <label
          ><input
            type="checkbox"
            :checked="preferences.soundEnabled"
            @change="
              updatePreferences({ soundEnabled: ($event.target as HTMLInputElement).checked })
            "
          />声音提醒</label
        >
        <label class="assistVolume"
          >音量
          <input
            type="range"
            aria-label="提示音音量"
            min="0"
            max="100"
            step="1"
            v-model.number="volumePercent"
            @change="
              updatePreferences({ volume: Number(($event.target as HTMLInputElement).value) / 100 })
            "
          />
          <output>{{ volumePercent }}%</output>
        </label>
        <div v-for="kind in alertTypes" :key="kind.id" class="assistAlertRow">
          <label
            ><input
              type="checkbox"
              :checked="preferences.alertKinds.includes(kind.id)"
              @change="
                updatePreferences({
                  alertKinds: ($event.target as HTMLInputElement).checked
                    ? [...preferences.alertKinds.filter((value) => value !== kind.id), kind.id]
                    : preferences.alertKinds.filter((value) => value !== kind.id),
                })
              "
            />
            {{ kind.label }}</label
          >
          <select
            :aria-label="kind.label + '方式'"
            :value="preferences[`${kind.id}Sound`]"
            @change="
              updatePreferences({
                [`${kind.id}Sound`]:
                  ($event.target as HTMLSelectElement).value === 'effect' ? 'effect' : 'voice',
              })
            "
          >
            <option value="voice">语音「{{ kind.voice }}」</option>
            <option value="effect">音效</option>
          </select>
          <button type="button" :aria-label="'试听' + kind.label" @click="soundTest(kind.id)">
            试听
          </button>
        </div>
      </div></el-dialog
    >
    <el-dialog
      v-model="correctionOpen"
      title="回复纠错"
      class="assistModal"
      width="calc(100% - 16px)"
      align-center
      append-to-body
      ><div class="assistSettings">
        <p v-if="task.error.value" class="assistDialogError" role="alert">
          {{ task.error.value }}
        </p>
        <p v-if="!qualityRecord" role="alert">
          当前会话没有可用的质检记录，请同步会话后再保存纠错。
        </p>
        <label
          >买家原始问题<select v-model="correctionMessageTs" aria-label="纠错买家原始问题">
            <option v-for="message in buyerMessages" :key="message.ts" :value="message.ts">
              {{ message.content }}
            </option>
          </select></label
        ><label
          >标准答案<textarea
            v-model="correctionAnswer"
            rows="4"
            maxlength="4000"
            aria-label="纠错标准答案"
          ></textarea></label
        ><label
          ><input
            v-model="correctionConfirmed"
            type="checkbox"
          />确认保存为本店知识，不发送消息</label
        >
      </div>
      <template #footer
        ><el-button @click="correctionOpen = false">取消</el-button
        ><el-button
          type="primary"
          :disabled="!qualityRecord || !correctionConfirmed || !correctionAnswer.trim()"
          :loading="task.pending.value"
          @click="correct"
          >保存</el-button
        ></template
      ></el-dialog
    >
    <el-dialog
      :model-value="Boolean(workOrder)"
      title="客服工单"
      class="assistModal"
      width="calc(100% - 16px)"
      align-center
      append-to-body
      @update:model-value="workOrder = undefined"
      ><div v-if="workOrder" class="assistSettings">
        <p v-if="task.error.value" class="assistDialogError" role="alert">
          {{ task.error.value }}
        </p>
        <b>{{ workOrder.type }} · {{ workOrder.storeName }}</b>
        <p>{{ workOrder.description }}</p>
        <small>订单：{{ workOrder.orderNo || '未填写' }}</small
        ><label
          >状态<select
            :value="workOrder.status"
            :disabled="task.pending.value"
            @change="
              setOrderStatus(($event.target as HTMLSelectElement).value as typeof workOrder.status)
            "
          >
            <option v-for="(label, value) in orderLabels" :key="value" :value="value">
              {{ label }}
            </option>
          </select></label
        >
        <p v-for="note in workOrder.notes" :key="note.id">{{ note.text }}</p>
        <textarea v-model="orderNote" rows="3" maxlength="2000" aria-label="工单跟进备注"></textarea
        ><button :disabled="!orderNote.trim() || task.pending.value" @click="addOrderNote">
          保存跟进
        </button>
      </div></el-dialog
    >
  </section>
</template>
<style src="../assistCenter.css"></style>
