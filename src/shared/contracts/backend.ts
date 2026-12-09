import { merchantWebEntries } from './merchantWeb'
import { qcProofSchema } from './qcProof'
import { z } from 'zod'
import { assessStillSchema, emptyAssess } from './assess'
import { hostedModeSchema, emptyHostedMode } from './hosted'
import { ledgeringStillSchema } from './ledgering'
import { shopSendModeSchema } from './assess'
import { greetingPreferenceSchema, type GreetingPreference } from './greeting'
import { fallbackDefaultSightModelStill, sightModelStillSchema } from './sight'
import { autopilotSpareSchema, fallbackDefaultAutopilotSpare } from './autopilotSpare'
export { shopSendModeSchema, type ShopSendMode } from './assess'
export type { GreetingPreference } from './greeting'

export const actions = [
  'save-model-source',
  'activate-model-source',
  'managed-login',
  'managed-cancel-login',
  'managed-refresh',
  'managed-logout',
  'open-managed-admin',
  'acknowledge-model-issue',
  'add-store',
  'open-runtime-logs',
  'clear-runtime-logs',
  'open-reply-monitor',
  'read-conversation-messages',
  'set-store-send-mode',
  'review-reply',
  'set-store-group',
  'set-store-note',
  'remove-store',
  'select-store',
  'open-store',
  'open-store-backend',
  'open-store-verification',
  'close-store',
  'restart-client',
  'set-ai',
  'pause-ai',
  'resume-ai',
  'batch',
  'refresh',
  'save-model-settings',
  'test-model-settings',
  'clear-model-key',
  'list-custom-models',
  'save-config',
  'list-products',
  'set-product-codes',
  'list-size-rules',
  'save-size-rule',
  'remove-size-rule',
  'preview-size-table',
  'export-size-table',
  'size-rule-template',
  'save-product',
  'remove-product',
  'preview-product-import',
  'import-products',
  'export-products',
  'search-product-knowledge',
  'list-intent-packs',
  'save-intent-pack',
  'remove-intent-pack',
  'preview-intent-import',
  'import-intent-packs',
  'export-intent-packs',
  'list-model-profiles',
  'save-model-profile',
  'bind-model-profile',
  'remove-model-profile',
  'start-training',
  'link-shop-config',
  'unlink-shop-config',
  'save-store-handoff',
  'save-automation-fallback',
  'save-welcome',
  'save-vision-settings',
  'get-vision-model-settings',
  'save-vision-model-settings',
  'probe-vision-model',
  'verify-vision-model',
  'clear-vision-key',
  'create-work-order',
  'set-work-order-status',
  'add-work-order-note',
  'qc-turn-details',
  'qc-change-turn',
  'mark-shop-reviewed',
  'mark-one-reviewed',
  'review-conversation',
  'learn-conversation-correction',
  'select-conversation',
  'focus-conversation',
  'send-reply',
  'accept-handoff',
  'resume-conversation',
  'save-auxiliary-draft',
] as const

type CamelAction<Name extends string> = Name extends `${infer First}-${infer Rest}`
  ? `${First}${Capitalize<CamelAction<Rest>>}`
  : Name

export function toDesktopAction<ActionLabel extends Action | CamelAction<Action>>(
  action: ActionLabel,
): CamelAction<ActionLabel> {
  return action.replace(/-([a-z])/g, (_match, letter: string) =>
    letter.toUpperCase(),
  ) as CamelAction<ActionLabel>
}

const backendActionByDesktopAction = new Map<string, Action>(
  actions.map((action) => [toDesktopAction(action), action]),
)

/** IPC 包含当前运行实例标识，旧页面不能操作重建后的本地服务。 */
export const commandSchema = z
  .object({
    workspaceId: z.string().uuid(),
    action: z.preprocess(
      (action) =>
        typeof action === 'string' ? (backendActionByDesktopAction.get(action) ?? action) : action,
      z.enum(actions),
    ),
    storeId: z.string().max(64).optional(),
    conversationId: z.string().max(200).optional(),
    screenId: z.string().max(30).optional(),
    values: z.record(z.string(), z.unknown()).default({}),
  })
  .strict()
export type BackendCommand = z.infer<typeof commandSchema>

/**
 * 同一买家两次回复之间的等待节奏。随机范围只影响排队/发送时点，
 * 不是模型生成耗时保证；旧版固定秒数（config.reply.perUidMinIntervalMs）
 * 继续保留在配置文件中用于审计与回退，但不再决定新的等待时长。
 */
export const answerCadenceModeSchema = z.enum([
  'random-1-3',
  'random-2-4',
  'random-3-5',
  'random-2-3',
  'random-3-6',
  'custom',
  'fixed-1',
])
export type ReplyPacingMode = z.infer<typeof answerCadenceModeSchema>
export const answerCadenceSchema = z
  .object({
    mode: answerCadenceModeSchema,
    customMinSeconds: z.number().int().min(1).max(3600),
    customMaxSeconds: z.number().int().min(1).max(3600),
  })
  // 反序范围既不能保存也不能进入快照，避免界面显示“10～1 秒随机”。
  .superRefine((value, context) => {
    if (value.customMinSeconds > value.customMaxSeconds)
      context.addIssue({ code: 'custom', message: '随机间隔下限不能大于上限' })
  })
export type AnswerCadence = z.infer<typeof answerCadenceSchema>
export const fallbackDefaultAnswerCadence: AnswerCadence = {
  mode: 'random-2-4',
  customMinSeconds: 2,
  customMaxSeconds: 4,
}
export type Action = (typeof actions)[number]
export type DesktopBackendCommand = Omit<BackendCommand, 'action'> & {
  action: Action | CamelAction<Action>
}
export type CommandEntry = Omit<BackendCommand, 'workspaceId' | 'values'> & {
  values?: Record<string, unknown>
}
export type DesktopCommandEntry = Omit<CommandEntry, 'action'> & {
  action: DesktopBackendCommand['action']
}

export const shopSchema = z.object({
  id: z.string(),
  storeName: z.string(),
  note: z.string().max(200).optional(),
  platformStoreName: z.string().optional(),
  platform: z.string(),
  group: z.string().default(''),
  aiEnabled: z.boolean(),
  sendMode: shopSendModeSchema.optional(),
  aiRestore: z
    .object({
      desiredEnabled: z.boolean(),
      status: z.enum(['waiting', 'restoring', 'restored', 'failed']),
      message: z.string().max(200),
    })
    .optional(),
  // 仅源码 GM 创建的模拟验收店会带这个标记；真实店铺没有，也不参与登录/认证判断。
  developerSimulation: z
    .object({ platform: z.string().max(64), fixture: z.string().max(64) })
    .strict()
    .optional(),
  runtime: z.object({
    open: z.boolean().default(false),
    online: z.boolean().default(false),
    connectionRechecking: z.boolean().optional(),
    authenticated: z.boolean().nullable().optional(),
    awaitingClient: z.boolean().optional(),
    lastError: z.string().optional(),
    identityError: z.string().optional(),
    collectionError: z.string().optional(),
  }),
})
export type OnsiteShop = z.infer<typeof shopSchema>
export const merchandiseSchema = z.object({
  id: z.string(),
  version: z.number(),
  updatedAt: z.number(),
  storeId: z.string(),
  productId: z.string(),
  title: z.string(),
  description: z.string(),
  specifications: z.string(),
  price: z.string(),
  enabled: z.boolean(),
})
export type Merchandise = z.infer<typeof merchandiseSchema>
export type MerchandiseSketch = Pick<
  Merchandise,
  'productId' | 'title' | 'description' | 'specifications' | 'price' | 'enabled'
> &
  Partial<Pick<Merchandise, 'id' | 'version'>>
export const merchandiseSheetSchema = z.object({
  revision: z.number(),
  total: z.number(),
  items: z.array(merchandiseSchema),
})
export const bringPreviewSchema = z.object({
  revision: z.number(),
  count: z.number(),
  duplicates: z.number().optional(),
  entries: z.number().optional(),
})
export const intentRecordSchema = z.object({
  question: z.string(),
  keywords: z.array(z.string()),
  answer: z.string(),
  enabled: z.boolean(),
})
export const intentSchema = z.object({
  id: z.string(),
  version: z.number(),
  name: z.string(),
  enabled: z.boolean(),
  storeIds: z.array(z.string()),
  productIds: z.array(z.string()),
  entries: z.array(intentRecordSchema),
  source: z.object({ type: z.string(), storeId: z.string(), uid: z.string() }).optional(),
})
export type IntentBundle = z.infer<typeof intentSchema>
export const intentsSchema = z.object({ packs: z.array(intentSchema), revision: z.number() })
export const recordSchema2 = z.object({
  id: z.string(),
  version: z.number(),
  name: z.string(),
  prompt: z.string(),
  maxReplyChars: z.number(),
})
export type ModelRecord = z.infer<typeof recordSchema2>
export const profilesSchema = z.object({
  revision: z.number(),
  profiles: z.array(recordSchema2),
  bindings: z.record(z.string(), z.string()),
  globalPrompt: z.string(),
  globalMaxReplyChars: z.number(),
})
export const conversationMessageOrigins = [
  'buyer',
  'platform-notice',
  'platform-robot',
  'balong',
  'human',
] as const
export const dialogNoticeBirthplaceSchema = z.enum(conversationMessageOrigins)
export type DialogNoticeBirthplace = z.infer<typeof dialogNoticeBirthplaceSchema>

/**
 * 各电商平台统一按发出者理解五类会话消息：
 * 1 买家信息；2 平台提醒；3 卖家使用的电商平台机器人；4 卖家使用的巴龙客服；
 * 5 卖家本人或人工客服发送的消息。
 *
 * 此契约保留已有存储格式。from 表示方向，replySource 只记录巴龙或人工发送证据。
 * 电商平台机器人由有来源证据的适配器单独识别，平台提醒走适配器的系统消息分支。
 * unknown 只表示第 3–5 类暂无法确认，不能据此计为人工，也不是一种消息来源。
 */
export const noticeSchema = z.object({
  qcEvidence: qcProofSchema.optional(),
  replySource: z.enum(['ai', 'human', 'unknown']).optional(),
  replyChannel: z.literal('mobile').optional(),
  from: z.string(),
  content: z.string(),
  ts: z.number(),
  type: z.string().optional(),
  msgId: z.string().optional(),
})
export const dialogSchema = z.object({
  handoffAlert: z.enum(['pending', 'replied']).optional(),
  handoffAcceptedAt: z.number().optional(),
  storeId: z.string(),
  uid: z.string(),
  name: z.string(),
  status: z.string(),
  messages: z.array(noticeSchema),
  updatedAt: z.number().optional(),
})
export type Dialog = z.infer<typeof dialogSchema>
export const dialogNoticeSchema = noticeSchema.extend({
  origin: dialogNoticeBirthplaceSchema.nullable(),
})
export type DialogNotice = z.infer<typeof dialogNoticeSchema>
export const dialogNoticeSchema2 = z.object({
  storeId: z.string().min(1),
  conversationId: z.string().min(1),
  messages: z.array(dialogNoticeSchema),
})
export const qualitySchema = z.object({
  id: z.string(),
  storeId: z.string(),
  uid: z.string(),
  name: z.string(),
  storeName: z.string(),
  platform: z.string(),
  status: z.enum(['pending', 'passed', 'problem']),
  note: z.string(),
  version: z.number(),
  updatedAt: z.number(),
  reviewedAt: z.number(),
  riskSignals: z
    .array(z.object({ kind: z.enum(['transfer', 'missed', 'holding']), ts: z.number() }))
    .optional(),
  markedReviewed: z.boolean().optional(),
  turnState: z.enum(['saved', 'edited']).optional(),
  events: z.array(
    z.object({
      code: z.string(),
      at: z.number().optional(),
      buyerMessage: z.string(),
      reply: z.string(),
      delivery: z.string(),
      resolved: z.boolean(),
    }),
  ),
})
export type QualityMemo = z.infer<typeof qualitySchema>
export const workPurchaseSchema = z.object({
  id: z.string(),
  storeId: z.string(),
  storeName: z.string(),
  type: z.string(),
  orderNo: z.string(),
  buyer: z.string(),
  priority: z.enum(['normal', 'urgent']),
  description: z.string(),
  status: z.enum(['pending', 'working', 'waiting', 'done']),
  createdAt: z.number(),
  updatedAt: z.number(),
  notes: z.array(z.object({ id: z.string(), text: z.string(), at: z.number() })),
})
export type WorkPurchase = z.infer<typeof workPurchaseSchema>
export const receptionKeywordsScreen = 'RECEPTION_KEYWORDS'
export const outletReceptionKeywordsScreen = 'SHOP_RECEPTION_KEYWORDS'
export const outletReceptionKeywordsSchema = z
  .object({
    keywordGroups: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(60),
          enabled: z.boolean(),
          words: z.array(z.string().trim().min(1).max(30)).max(100),
          reply: z.string().trim().max(2000),
        }),
      )
      .max(100)
      .optional(),
    handoffEnabled: z.boolean(),
    keywords: z.array(z.string()),
    manualEnabled: z.boolean(),
    manualKeywords: z.array(z.string()),
  })
  .strict()
export type OutletReceptionKeywords = z.infer<typeof outletReceptionKeywordsSchema>
export type ReceptionKeywordKind = 'handoff' | 'manual'

/**
 * 兼容旧账号：开关字段缺失时按原行为“开启”解释；关键词原文始终单独保存，
 * 关闭只停止匹配，不会清空用户输入。
 */
const firstReplyBackSchema = z.object({
  storeId: z.string(),
  first: z.number().int().positive(),
  reply: z.number().int().positive(),
})
export type FirstReplyBackSample = z.infer<typeof firstReplyBackSchema>
export const stillSchema = z.object({
  handoffTimes: z
    .array(z.object({ storeId: z.string(), entered: z.number(), accepted: z.number().nullable() }))
    .default([]),
  firstResponses: z.array(firstReplyBackSchema).default([]),
  reporting: ledgeringStillSchema.nullable().default(null),
  managed: hostedModeSchema.default(emptyHostedMode),
  modelIssue: z
    .object({
      code: z.string(),
      message: z.string(),
      at: z.number(),
      requiresReview: z.boolean(),
      context: z
        .object({
          requestId: z.string().max(100).optional(),
          storeId: z.string().max(64).optional(),
          uid: z.string().max(200).optional(),
          storeName: z.string().max(120).optional(),
          buyerName: z.string().max(120).optional(),
        })
        .optional(),
    })
    .nullable()
    .default(null),
  review: assessStillSchema.default(emptyAssess),
  workspaceId: z.string(),
  revision: z.number(),
  stores: z.array(shopSchema),
  config: z.object({
    ai: z.object({ baseUrl: z.string(), model: z.string(), systemPrompt: z.string() }),
    reply: z.object({
      // 旧版同一买家固定间隔：只作为审计/回退依据保留，不再由设置页写入。
      perUidMinIntervalMs: z.number().int().min(0).max(3600000).default(60000),
      pacing: answerCadenceSchema.default(fallbackDefaultAnswerCadence),
      enabled: z.boolean(),
      maxReplyChars: z.number(),
      fallbackAfterMs: z.number(),
      fallbackText: z.string(),
      automationFallback: autopilotSpareSchema.default(fallbackDefaultAutopilotSpare),
    }),
    safety: z.object({
      handoffKeywords: z.array(z.string()),
      handoffKeywordsEnabled: z.boolean().default(true),
      // 旧账号快照没有该字段，按未配置客服接管关键词处理。
      manualReplyKeywords: z.array(z.string()).default([]),
      manualReplyKeywordsEnabled: z.boolean().default(true),
    }),
  }),
  capabilities: z.object({
    sourcePlatformDevelopment: z.boolean().optional(),
    apiKeyConfigured: z.boolean(),
    modelMode: z.enum(['local', 'managed']),
    platforms: z.array(
      z.object({
        id: z.string(),
        label: z.string(),
        // 未设置时按"已就绪"处理，兼容既有平台与旧快照。
        availability: z.enum(['ready', 'addon-missing', 'not-ready']).optional(),
        reason: z.string().optional(),
      }),
    ),
    vision: z.object({
      supported: z.boolean(),
      model: z.string(),
      maxImages: z.number(),
      reason: z.string(),
    }),
    visionModel: sightModelStillSchema.default(fallbackDefaultSightModelStill()),
  }),
  selection: z.object({ storeId: z.string(), conversationId: z.string() }),
  conversations: z.array(dialogSchema),
  quality: z.array(qualitySchema),
  workOrders: z.array(workPurchaseSchema),
  engine: z.record(
    z.string(),
    z.object({
      running: z.boolean().optional(),
      paused: z.boolean().optional(),
      replied: z.number().optional(),
      failed: z.number().optional(),
    }),
  ),
  receptionKeywordsByStore: z.record(z.string(), outletReceptionKeywordsSchema).default({}),
  configSourceByStore: z.record(z.string(), z.string()).default({}),
  pacingByStore: z.record(z.string(), answerCadenceSchema).default({}),
  handoffByStore: z.record(z.string(), z.object({ keywords: z.array(z.string()) })),
  welcomeByStore: z.record(z.string(), greetingPreferenceSchema),
  visionByStore: z.record(z.string(), z.object({ enabled: z.boolean(), version: z.number() })),
  products: z.object({
    revision: z.number(),
    total: z.number(),
    byStore: z.record(z.string(), z.number()),
  }),
  auxiliary: z.object({
    drafts: z
      .array(z.object({ storeId: z.string(), uid: z.string(), text: z.string() }))
      .default([]),
  }),
})
export type DecodedBackendStill = z.infer<typeof stillSchema>
/**
 * 解析后的快照一定带欢迎延迟默认值；类型上仍允许旧夹具省略两个字段，
 * 界面和存储边界统一用 normalizeWelcomeSetting 补齐，避免旧数据编译失败或被误读为 0 秒。
 */
export type BackendStill = Omit<DecodedBackendStill, 'welcomeByStore'> & {
  welcomeByStore: Record<string, GreetingPreference>
}
export const outcomeSchema = z.object({
  status: z.literal('ok'),
  message: z.string(),
  data: z.record(z.string(), z.unknown()),
})
export type BackendOutcome = z.infer<typeof outcomeSchema>
export interface BackendOccasion {
  type: string
  revision?: number
}
export interface BackendRelay {
  onboardingPresentation?: boolean
  snapshot(): Promise<BackendStill>
  execute(command: DesktopBackendCommand): Promise<BackendOutcome>
  subscribe(ear: (event: BackendOccasion) => void): () => void
  presentStore(
    storeId: string,
    visible: boolean,
    layout?: 'default' | 'onboarding-login',
  ): Promise<void>
}

export function emptyStill(): BackendStill {
  return {
    handoffTimes: [],
    firstResponses: [],
    reporting: null,
    managed: emptyHostedMode(),
    modelIssue: null,
    review: emptyAssess(),
    workspaceId: '',
    revision: 0,
    stores: [],
    conversations: [],
    quality: [],
    workOrders: [],
    engine: {},
    config: {
      ai: { baseUrl: '', model: '', systemPrompt: '' },
      reply: {
        enabled: false,
        maxReplyChars: 200,
        fallbackAfterMs: 0,
        fallbackText: '',
        automationFallback: { ...fallbackDefaultAutopilotSpare },
        perUidMinIntervalMs: 60000,
        pacing: { ...fallbackDefaultAnswerCadence },
      },
      safety: {
        handoffKeywords: [],
        handoffKeywordsEnabled: true,
        manualReplyKeywords: [],
        manualReplyKeywordsEnabled: true,
      },
    },
    selection: { storeId: '', conversationId: '' },
    capabilities: {
      apiKeyConfigured: false,
      modelMode: 'local',
      platforms: [{ id: 'pdd-web', label: '拼多多' }, ...merchantWebEntries],
      vision: {
        supported: false,
        model: '',
        maxImages: 4,
        reason: '请先在桌面中配置支持识图的模型',
      },
      visionModel: fallbackDefaultSightModelStill(),
    },
    receptionKeywordsByStore: {},
    configSourceByStore: {},
    pacingByStore: {},
    handoffByStore: {},
    welcomeByStore: {},
    visionByStore: {},
    products: { revision: 0, total: 0, byStore: {} },
    auxiliary: { drafts: [] },
  }
}
