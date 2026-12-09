import { z } from 'zod'
import {
  agentConfigAdoptSchema,
  agentConfigGetSchema,
  agentConfigPreviewSchema,
} from './agentPreference'

const id = z.string().trim().min(1).max(200)
const workspace = { workspaceId: id }
const store = { ...workspace, storeId: id }
const page = {
  ...store,
  search: z.string().max(1000).default(''),
  offset: z.number().int().min(0).max(100000).default(0),
  limit: z.number().int().min(1).max(100).default(20),
}
export const agentToolSchemas = {
  balongStatus: z.object({}).strict(),
  balongSimulateQuestion: z
    .object({
      ...store,
      requestId: id,
      question: z.string().trim().min(1).max(2000),
      productId: z.string().trim().min(1).max(100).optional(),
      history: z
        .array(
          z
            .object({
              from: z.enum(['buyer', 'seller']),
              content: z.string().min(1).max(2000),
            })
            .strict(),
        )
        .max(20)
        .default([]),
    })
    .strict(),
  balongListStores: z.object(workspace).strict(),
  balongOpenStore: z.object(store).strict(),
  balongSummary: z.object(store).strict(),
  balongListProducts: z.object(page).strict(),
  balongListKnowledge: z.object(page).strict(),
  balongListJobs: z.object(page).strict(),
  balongReadCatalog: z
    .object({
      ...store,
      search: z.string().max(1000).default(''),
      cursor: z.string().max(4000).default(''),
    })
    .strict(),
  balongStartCollection: z
    .object({
      ...store,
      requestId: id,
      identityVersion: id,
      scopeToken: id,
      productIds: z.array(id).min(1).max(1000),
      total: z.number().int().nonnegative().nullable(),
    })
    .strict(),
  balongSaveDraft: z
    .object({
      ...store,
      requestId: id,
      id: id.optional(),
      expectedRevision: z.number().int().positive().optional(),
      bindingId: id.optional(),
      question: z.string().min(1).max(4000),
      answer: z.string().min(1).max(30000),
      keywords: z.array(z.string().max(200)).max(100).default([]),
      field: z.enum(['fact', 'price', 'stock', 'activity']).default('fact'),
      sourceRefs: z
        .array(z.object({ sourceId: id, revision: z.number().int().positive() }).strict())
        .max(100)
        .default([]),
      expiresAt: z.number().int().positive().optional(),
    })
    .strict(),
  balongConfigSchema: z.object({}).strict(),
  balongGetConfig: agentConfigGetSchema,
  balongPreviewConfig: agentConfigPreviewSchema,
  balongApplyConfig: agentConfigAdoptSchema,
} as const
const currentAgentRingSchema = z.discriminatedUnion('tool', [
  z
    .object({
      tool: z.literal('balongSimulateQuestion'),
      args: agentToolSchemas.balongSimulateQuestion,
    })
    .strict(),
  z.object({ tool: z.literal('balongStatus'), args: agentToolSchemas.balongStatus }).strict(),
  z
    .object({ tool: z.literal('balongListStores'), args: agentToolSchemas.balongListStores })
    .strict(),
  z.object({ tool: z.literal('balongOpenStore'), args: agentToolSchemas.balongOpenStore }).strict(),
  z.object({ tool: z.literal('balongSummary'), args: agentToolSchemas.balongSummary }).strict(),
  z
    .object({
      tool: z.literal('balongListProducts'),
      args: agentToolSchemas.balongListProducts,
    })
    .strict(),
  z
    .object({
      tool: z.literal('balongListKnowledge'),
      args: agentToolSchemas.balongListKnowledge,
    })
    .strict(),
  z.object({ tool: z.literal('balongListJobs'), args: agentToolSchemas.balongListJobs }).strict(),
  z
    .object({ tool: z.literal('balongReadCatalog'), args: agentToolSchemas.balongReadCatalog })
    .strict(),
  z
    .object({
      tool: z.literal('balongStartCollection'),
      args: agentToolSchemas.balongStartCollection,
    })
    .strict(),
  z.object({ tool: z.literal('balongSaveDraft'), args: agentToolSchemas.balongSaveDraft }).strict(),
  z
    .object({
      tool: z.literal('balongConfigSchema'),
      args: agentToolSchemas.balongConfigSchema,
    })
    .strict(),
  z.object({ tool: z.literal('balongGetConfig'), args: agentToolSchemas.balongGetConfig }).strict(),
  z
    .object({
      tool: z.literal('balongPreviewConfig'),
      args: agentToolSchemas.balongPreviewConfig,
    })
    .strict(),
  z
    .object({
      tool: z.literal('balongApplyConfig'),
      args: agentToolSchemas.balongApplyConfig,
    })
    .strict(),
])
export const legacyAgentToolNames = {
  balongStatus: 'balong_status',
  balongSimulateQuestion: 'balong_simulate_question',
  balongListStores: 'balong_list_stores',
  balongOpenStore: 'balong_open_store',
  balongSummary: 'balong_summary',
  balongListProducts: 'balong_list_products',
  balongListKnowledge: 'balong_list_knowledge',
  balongListJobs: 'balong_list_jobs',
  balongReadCatalog: 'balong_read_catalog',
  balongStartCollection: 'balong_start_collection',
  balongSaveDraft: 'balong_save_draft',
  balongConfigSchema: 'balong_config_schema',
  balongGetConfig: 'balong_get_config',
  balongPreviewConfig: 'balong_preview_config',
  balongApplyConfig: 'balong_apply_config',
} as const satisfies Record<keyof typeof agentToolSchemas, string>
const agentToolLabelByLegacyLabel = new Map<string, string>(
  Object.entries(legacyAgentToolNames).map(([name, legacyLabel]) => [legacyLabel, name]),
)

export const agentRingSchema = z.preprocess((raw) => {
  if (!raw || typeof raw !== 'object' || !('tool' in raw) || typeof raw.tool !== 'string')
    return raw
  const name = agentToolLabelByLegacyLabel.get(raw.tool)
  return name ? { ...raw, tool: name } : raw
}, currentAgentRingSchema)

export const agentConnectionSchema = z
  .object({
    version: z.literal(1),
    port: z.number().int().min(1).max(65535),
    url: z.string().url(),
    token: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict()
  .refine((v) => v.url === `http://127.0.0.1:${v.port}/v1/tools/call`, '连接必须使用本机受限入口')
export type AgentToolLabel = keyof typeof agentToolSchemas
export const agentToolDescriptions: Record<AgentToolLabel, string> = {
  balongSimulateQuestion:
    '只在本机模拟店铺提交一个训练问题，使用当前店铺模型，托管调用会消耗算力。返回模拟答复，不发送给买家。仅在用户要求模拟测试时使用。',
  balongStatus: '读取巴龙AI版本、当前工作区和登录状态。先调用此工具获取workspaceId；不返回凭据。',
  balongListStores: '列出当前账号已登记的店铺及连接状态，不读取其他账号。',
  balongOpenStore: '打开已登记店铺的平台窗口；登录/验证码由用户完成，不开启AI。',
  balongSummary: '读取指定店铺知识库摘要。',
  balongListProducts: '分页查询指定店铺已有商品知识，最多100项。',
  balongListKnowledge: '分页查询指定店铺知识及草稿，不发布知识。',
  balongListJobs: '分页查看指定店铺采集/学习任务状态，不返回任务内部路径或原始载荷。',
  balongReadCatalog:
    '读取已登录店铺的在售商品目录；返回identityVersion、scopeToken及商品ID供显式选择。不会自动采集、学习或发布。',
  balongStartCollection:
    '按read_catalog给出的同一目录范围，采集明确选择的商品ID。立即返回jobId；不会学习或发布。requestId必须唯一，网络结果未知时先查任务，不自动重试。',
  balongSaveDraft:
    '保存本店知识草稿，来源标记为模型生成，保持待人工审核；不允许修改共享或其他店条目。编辑需id和expectedRevision。requestId防重复，不自动发布。',
  balongConfigSchema:
    '列出可修改的配置分组、作用域、字段类型和范围；不含凭据、模型参数或任意命令，先调用此工具了解字段。',
  balongGetConfig:
    '读取一个配置分组及version。回复间隔为全局；欢迎语和识图开关必须指定当前店铺storeId。不返回密钥。',
  balongPreviewConfig:
    '预览一个严格的部分配置补丁，返回当前值、修改后值和差异；不写盘、不改变任何设置。',
  balongApplyConfig:
    '提交一个配置分组的部分修改，将get/preview返回的version原样填入expectedVersion，并提供唯一requestId。复用现有保存与版本CAS；不修改AI开关、发送审批、凭据或模型参数。结果未知时先重新读取，不自动重试。',
}
