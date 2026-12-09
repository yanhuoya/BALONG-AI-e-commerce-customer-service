import { hasVerifiedPurchaseChoice } from '../src/shared/contracts/platformMerchandise'
import { currentCustomerNotice } from './currentCustomerNotice'
import { unverifiedStockAnswer } from './stockAnswerBarrier'
import { randomUUID } from 'node:crypto'
import type { ExpertiseQuotation } from '../src/shared/contracts/expertise'
import type { MerchandiseExpertiseHold } from '../src/shared/contracts/merchandiseExpertise'
import type { MerchandiseRawTrace } from '../src/shared/contracts/assess'
import {
  frameTarget,
  frameTrigger,
  guessFrameToken,
  type ShrinkEntry,
  type ModelNotice,
} from './frameShrink'
import {
  buildMerchandiseLookup,
  requestedDynamicFields,
  type MerchandiseParticular,
} from './knowledge/merchandiseLookup'
import type { ExpertiseVault } from './knowledge/vault'
import { merchandiseTrainingBlock } from './knowledge/merchandiseTrainingBlock'
import { merchandiseParticularOutcome } from './knowledge/merchandiseParticularOutcome'
import { merchandiseRawOutcome } from './knowledge/merchandiseRaw'
import { skimPlatformMerchandiseStill } from './expertisePlatformMerchandise'
import {
  bundleUseRuleSet,
  type MerchandiseBundleAnswerFrame,
} from './knowledge/merchandiseBundleFrame'
import {
  merchandiseAnswer,
  merchandiseArguments,
  merchandiseCompletion,
  merchandiseRawArguments,
  merchandiseRawTool,
  merchandiseAskQueryArguments,
  merchandiseAskQueryTool,
  merchandiseAnswerFault,
  merchandiseSkuArguments,
  merchandiseSkuTool,
  merchandiseTool,
  merchandiseStockArguments,
  merchandiseStockTool,
  type MerchandiseAsk,
  type MerchandiseToolRing,
  type MerchandiseToolOutcome,
} from './merchandiseAnswerContract'

const particularAllowance = 1800
const bundleTallyCount =
  /(?:[零一二两三四五六七八九十百千万\d]+)\s*(?:颗|枚|粒|支|只|个|件|片|套|包)/u
function asksForBundleTallyCount(question: string) {
  if (
    /(?:几|多少)\s*(?:颗|枚|粒)|(?:每[包套盒]|一[包套盒])(?:有|含|装|发)?(?:多少|几)/u.test(
      question,
    )
  )
    return true
  return (
    (bundleTallyCount.test(question) || /包装数量|默认数量/u.test(question)) &&
    /(?:包装|默认|一档|这档|商品说明|描述|列|包含|装|发几|能配|起订).{0,22}(?:吗|么|呢|多少|几|[？?])|(?:有没有|有无|是否).{0,14}(?:装|档|颗|枚|粒)/u.test(
      question,
    )
  )
}
const json = (value: string) => {
  try {
    return JSON.parse(value) as unknown
  } catch {
    return undefined
  }
}
/** 最终答复只剥掉模型偶发的Markdown围栏，正文仍由严格schema与依据白名单拒绝。 */
const answerJson = (value: string) => {
  const text = value.trim()
  const fenced = /^```(?:json)?\s*\n([\s\S]*?)\n```$/i.exec(text)
  if (!fenced) return json(text)
  return json(fenced[1]!)
}
import {
  instructions,
  rawInstructions,
  serviceInstructions,
  shippingInstructions,
  askQueryInstructions,
  skuInstructions,
} from './merchandiseAnswerInstructions'
type MerchandiseFrame = {
  storeId: string
  purpose?: 'reply' | 'training' | 'trial'
  uid?: string
  productId?: string
  skuId?: string
}
type LiveMerchandiseStock = {
  product_code: string
  product_name: string
  status: 'ok' | 'select_sku' | 'clarify' | 'unavailable'
  sku_id?: string
  specification?: string
  options?: Array<{ sku_id: string; specification: string }>
  quantity?: number
  is_onsale?: number
  checked_at?: number
  reference_id?: string
  error?: string
}
const stockMoment = (value: number) =>
  new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(value)
const tidySpec = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
const customerNamedSpecification = (question: string, specification: string) =>
  specification
    .split(/[：:/／|]+/u)
    .map((value) => tidySpec(value))
    .filter((value) => value.length >= 2)
    .some((value) => tidySpec(question).includes(value))
type MerchandiseWireNotice = (
  | ModelNotice[number]
  | { role: 'assistant'; content: null; tool_calls: MerchandiseToolRing[] }
  | ({ role: 'tool' } & MerchandiseToolOutcome)
)[]
type OnsiteWire = {
  messages: MerchandiseWireNotice
  tools?: (
    | typeof merchandiseTool
    | typeof merchandiseStockTool
    | typeof merchandiseRawTool
    | typeof merchandiseAskQueryTool
    | typeof merchandiseSkuTool
  )[]
  tool_choice?: 'auto' | 'none'
  thinking?: { type: 'disabled' }
}
export interface MerchandiseAnswerEntry {
  systemPrompt: string
  goodsTitle?: string
  orderId?: string
  thread: { from: string; content: string; type?: string; ts?: number; msgId?: number | string }[]
  reviewContext?: MerchandiseFrame
  timeoutMs?: number
  traceId?: string
  productContext?: MerchandiseBundleAnswerFrame
  isCurrent?: () => boolean
  enqueueManaged?<T>(work: () => Promise<T>): Promise<T>
  settings: { baseUrl?: string; model?: string; provider?: string }
  prepare(
    input: Omit<ShrinkEntry, 'complete'>,
  ): Promise<{ messages: ModelNotice; compression?: { triggered: boolean }; inputLimit?: number }>
  local(wire: OnsiteWire, deadlineMs: number, beacon: AbortSignal): Promise<unknown>
}

export function merchandiseToolWire(
  messages: MerchandiseWireNotice,
  calls: MerchandiseToolRing[],
  results: MerchandiseToolOutcome[],
): MerchandiseWireNotice {
  return [
    ...messages,
    { role: 'assistant', content: null, tool_calls: calls },
    ...results.map((result) => ({ role: 'tool' as const, ...result })),
  ]
}

const deepSeekFlashModels = new Set([
  'deepseek-flash',
  'deepseek-v4.1-flash', // OpenAI-compatible gateways can expose the versioned model ID.
  'deepseek-v4-flash',
  'deepseek-v4-flash-vision-exp',
])

export function onsiteMerchandiseTools(settings: MerchandiseAnswerEntry['settings']) {
  if (settings.provider !== 'openai' || !deepSeekFlashModels.has(settings.model ?? '')) return false
  try {
    const url = new URL(settings.baseUrl ?? '')
    const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    // Use the endpoint selected in settings. Some local proxies expose the same protocol on HTTP.
    return (
      (url.protocol === 'https:' || (url.protocol === 'http:' && loopback)) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    )
  } catch {
    return false
  }
}

/** 复用已核验的本机Flash协议；未知端点不增加可能不支持的thinking字段。 */
export function onsiteExpertiseThinking(
  settings: MerchandiseAnswerEntry['settings'],
  purpose?: 'reply' | 'learning',
): { type: 'disabled' } | undefined {
  return purpose === 'learning' && onsiteMerchandiseTools(settings)
    ? { type: 'disabled' }
    : undefined
}

type Options = {
  repository: ExpertiseVault
  assertStore(storeId: string): void
  resolveSku(storeId: string, productId: string, question: string): string
  mode(): 'local' | 'managed'
  managedSupported(): boolean
  managed(
    request: MerchandiseAsk,
    options: { signal?: AbortSignal; traceId?: string },
  ): Promise<unknown>
  bindManagedId(messages: ModelNotice, id: string): string
  fingerprint(storeId: string, uid: string, captured: MerchandiseAnswerEntry['thread']): string
  capture(
    traceId: string,
    citations: ExpertiseQuotation[],
    products: { id: string; revision: number }[],
  ): void
  trace(event: unknown): void
  changed(): void
  stockSupported?(storeId: string): boolean
  /** 仅本机首闭环生效；未知候选不能从旧详情绕过已启用的正式包。 */
  packageReceptionEnabled?(storeId: string): boolean
  /** Keep only a bounded callback for send-time freshness and binding checks; never retain stock values. */
  captureStockGuard?(traceId: string, invalidCause: () => string): void
  /** 工具取得的原始资料及正式包在发送前复核版本；闭包仅保留来源标识或审核租约。 */
  captureDeterministicSpec?(traceId: string): void
  captureMaterialGuard?(traceId: string, invalidCause: () => string): void
  storeLabel?(storeId: string): string
  readLiveStock?(input: { storeId: string; productId: string; skuId?: string }): Promise<{
    productName?: string
    options?: Array<{ skuId: string; specification: string }>
    quantity?: number | null
    isOnSale?: number | null
    checkedAt: number
  }>
}

export function buildMerchandiseAnswer(options: Options) {
  const repo = options.repository
  const retrieval = buildMerchandiseLookup(repo)
  return async (input: MerchandiseAnswerEntry) => {
    const ctx = input.reviewContext
    const latest = input.thread
      .slice()
      .reverse()
      .find((row) => row.from === 'buyer')
    const managed = options.mode() === 'managed'
    const bundleFrame = !managed ? input.productContext : undefined
    const modelToolsAvailable = managed
      ? options.managedSupported()
      : onsiteMerchandiseTools(input.settings)
    if (
      !ctx ||
      !['reply', 'training'].includes(ctx.purpose ?? '') ||
      !latest ||
      (latest.type && latest.type !== 'text')
    )
      return undefined
    options.assertStore(ctx.storeId)
    if (repo.readOnly) throw merchandiseAnswerFault('ai_product_knowledge_unavailable')
    const question = currentCustomerNotice(ctx) ?? latest.content.trim()
    if (/^(?:请|麻烦)?(?:转|找|接)?人工(?:客服|服务)?[。！？!?\s]*$/u.test(question)) {
      return {
        reply: '收到，您需要人工客服。',
        handoff: ctx.purpose === 'reply',
        productReply: true,
      }
    }
    const modelSelection =
      /^(小米\s*)?([a-z]{1,5}\d+[a-z0-9-]*)\s*(?:型号\s*)?(?:买|拍|选)(?:哪[个款]|哪一[个款])[,，。?？!！\s]*$/i.exec(
        question,
      )
    // A buyer may answer a model question with the lock name alone.
    const lockLabel =
      /^(?:小米\s*)?(全自动|半自动)(?:智能)?(?:门锁|锁)(?:\s*(Pro))?(?:\s*(?:买|拍|选)哪(?:一)?[个款])?[。？?！!\s]*$/i.exec(
        question,
      )
    if (modelSelection || lockLabel) {
      const productId = ctx.productId
      const binding = productId ? repo.replyBinding(ctx.storeId, productId, '') : null
      const snapshot =
        binding && productId
          ? skimPlatformMerchandiseStill(repo, ctx.storeId, binding.id, productId)
          : null
      const detail = snapshot?.detail
      const model = modelSelection
        ? modelSelection[2]!.toUpperCase()
        : lockLabel![1]! + (lockLabel![2] ? 'Pro' : '')
      const matches =
        detail && hasVerifiedPurchaseChoice(detail)
          ? detail.skus.filter(({ specs }) =>
              specs.some(({ value }) =>
                lockLabel
                  ? value
                      .split(/[/／]/)
                      .some((label) => label.trim().toLowerCase() === model.toLowerCase())
                  : value
                      .toUpperCase()
                      .match(/[A-Z]+\d+(?:PRO|PLUS|MAX)?/g)
                      ?.includes(model),
              ),
            )
          : []
      if (input.isCurrent?.() === false) throw merchandiseAnswerFault('queued_canceled')
      if (matches.length === 1 && snapshot && binding && productId) {
        if (input.traceId) {
          options.capture(input.traceId, [], [{ id: binding.id, revision: binding.revision }])
          options.captureDeterministicSpec?.(input.traceId)
          options.captureMaterialGuard?.(input.traceId, () => {
            const currentTie = repo.replyBinding(ctx.storeId, productId, '')
            const currentOrigin =
              currentTie?.id === binding.id
                ? skimPlatformMerchandiseStill(repo, ctx.storeId, binding.id, productId)?.source
                : undefined
            return currentOrigin?.id === snapshot.source.id &&
              currentOrigin.revision === snapshot.source.revision
              ? ''
              : '商品规格已更新，请重新生成回复。'
          })
        }
        const name = matches[0]!.specs.map(({ value }) => value).join(' / ')
        const brand = /^小米/.test(question) || /小米/.test(detail!.title) ? '小米 ' : ''
        return {
          reply: `亲，您这款是${brand}${model}，下单时选「${name}」就可以。`,
          productReply: true,
        }
      }
      if (lockLabel)
        return {
          reply: '亲，麻烦发一下您要买的锁芯商品链接，我帮您核对门锁型号对应的下单规格。',
          productReply: true,
        }
      return {
        reply: `亲，${model} 对应的具体选项需要核对一下，我帮您确认后再选。`,
        productReply: true,
        handoff: ctx.purpose === 'reply',
      }
    }

    const liveStockQuestion = requestedDynamicFields(question).includes('stock')
    const asksBundleQuantity = asksForBundleTallyCount(question)
    const stockUnavailable =
      liveStockQuestion &&
      (!modelToolsAvailable ||
        options.stockSupported?.(ctx.storeId) !== true ||
        typeof options.readLiveStock !== 'function')
    const missingBundleExpertise =
      !modelToolsAvailable &&
      !bundleFrame &&
      asksBundleQuantity &&
      !!ctx.productId &&
      !repo
        .resolveKnowledge(
          {
            storeId: ctx.storeId,
            productId: ctx.productId,
            skuId: ctx.skuId || options.resolveSku(ctx.storeId, ctx.productId, question),
            query: question,
          },
          { productOnly: true },
        )
        .citations.some(
          (ref) =>
            ref.field === 'fact' &&
            (asksForBundleTallyCount(ref.question) || bundleTallyCount.test(ref.answer)) &&
            repo.validateCitations([ref]).valid,
        )
    // A quantity printed on an ordering option is evidence for selecting that option.
    // It does not establish a default shipment size or a minimum order quantity.
    let hasQuantityChoice = false
    if (
      missingBundleExpertise &&
      ctx.productId &&
      /选项|规格|套装|一档|哪一?款|怎么选|改选|该拍|只装|颗装/u.test(question) &&
      !/默认|起订|实际发|商品说明/u.test(question)
    ) {
      const binding = repo.replyBinding(ctx.storeId, ctx.productId, '')
      const detail =
        binding &&
        skimPlatformMerchandiseStill(repo, ctx.storeId, binding.id, ctx.productId)?.detail
      hasQuantityChoice =
        !!detail &&
        hasVerifiedPurchaseChoice(detail) &&
        detail.skus.some((sku) => sku.specs.some((spec) => bundleTallyCount.test(spec.value)))
    }
    if (stockUnavailable || (missingBundleExpertise && !hasQuantityChoice)) {
      const soughtNominee = retrieval.candidates(
        ctx.storeId,
        question,
        ctx.productId,
        input.goodsTitle,
      )
      const candidates = bundleFrame
        ? {
            ambiguous: false,
            selected: soughtNominee.selected
              .filter(({ row }) => bundleFrame.resolvedProductIds.includes(row.productId))
              .map((item) => ({
                ...item,
                citation: undefined,
                card: {
                  product_code: item.row.productId,
                  title: item.row.title.slice(0, 150),
                  merchant_code: item.row.merchantCode,
                },
              })),
          }
        : soughtNominee
      if (
        ctx.uid &&
        ctx.purpose === 'reply' &&
        question &&
        !/^(你好|您好|在吗|谢谢|谢谢你|好的|好|嗯|哦|收到|辛苦了|再见|hello|hi|thanks)[\s！!。，,.？?~～]*$/iu.test(
          question,
        )
      ) {
        repo.recordMiss({
          storeId: ctx.storeId,
          productId:
            candidates.selected.length === 1
              ? candidates.selected[0]!.row.productId
              : ctx.productId,
          skuId: ctx.skuId,
          question,
          conversationId: ctx.uid,
          reason: stockUnavailable ? 'live-stock-unavailable' : 'no-eligible-knowledge',
          context: input.thread.slice(-6).map(({ from, content }) => ({
            from: from.slice(0, 20),
            content: content.slice(0, 600),
          })),
        })
        options.changed()
      }
      if (input.traceId)
        options.capture(
          input.traceId,
          candidates.selected.flatMap(({ citation }) => (citation ? [citation] : [])),
          candidates.selected.map(({ row }) => row),
        )
      return {
        reply: stockUnavailable ? unverifiedStockAnswer : '这项商品信息需要人工核实。',
        handoff: ctx.purpose === 'reply',
        productReply: true,
      }
    }
    if (!modelToolsAvailable) return undefined
    // 工具按本店候选读取正式包，无需先把搜索排名升级为买家商品身份；租约跟随本次回复。
    const queriedBundleLeases = new Map<string, MerchandiseExpertiseHold>()
    const baseline = ctx.uid ? options.fingerprint(ctx.storeId, ctx.uid, input.thread) : ''
    const isCurrent = () => {
      try {
        options.assertStore(ctx.storeId)
        return (
          input.isCurrent?.() !== false &&
          [...queriedBundleLeases.values()].every(
            (hold) => repo.productPacks.validateLease(hold).valid,
          ) &&
          (!ctx.uid || options.fingerprint(ctx.storeId, ctx.uid, input.thread) === baseline)
        )
      } catch {
        return false
      }
    }
    const guard = () => {
      if (!isCurrent()) throw merchandiseAnswerFault('queued_canceled')
    }
    const abort = new AbortController()
    const poll = setInterval(() => {
      if (!isCurrent()) abort.abort()
    }, 100)
    poll.unref()
    const timeout = input.timeoutMs ?? 60_000
    const deadline = performance.now() + timeout
    const timer = setTimeout(() => abort.abort(), timeout)
    timer.unref()
    let waiting = false
    let id: string = randomUUID()
    let traceRound = 1
    const trace = (event: Record<string, unknown>) =>
      options.trace({
        ...event,
        traceId: input.traceId,
        reviewContext: ctx,
        round: traceRound,
      })
    const execute = async () => {
      guard()
      if (abort.signal.aborted) throw merchandiseAnswerFault('ai_product_timeout')
      const soughtNominee = retrieval.candidates(
        ctx.storeId,
        question,
        ctx.productId,
        input.goodsTitle,
      )
      // 已明确商品的包独占静态事实；候选摘要不能带回旧问答或图片说明。
      const candidates = bundleFrame
        ? {
            ambiguous: false,
            selected: soughtNominee.selected
              .filter(({ row }) => bundleFrame.resolvedProductIds.includes(row.productId))
              .map((item) => ({
                ...item,
                citation: undefined,
                card: {
                  product_code: item.row.productId,
                  title: item.row.title.slice(0, 150),
                  merchant_code: item.row.merchantCode,
                },
              })),
          }
        : soughtNominee
      const merchandiseCodes = candidates.ambiguous
        ? []
        : candidates.selected.map(({ row }) => row.productId)
      const dynamicQuestion = requestedDynamicFields(question)
      const bundleQuantityQuestion = candidates.selected.length > 0 && asksBundleQuantity
      const identityMarkQuestion =
        /规格|多[长宽高厚重]|包装尺寸|适配|适用|型号|尺寸|螺距|兼容|能用|配哪|材质|直径|参数|螺纹/u.test(
          question,
        ) ||
        (candidates.selected.length > 0 && /有没[有]?|哪[些个款种]|区别|适合|能装/u.test(question))
      const tieQuestion =
        dynamicQuestion.length > 0 ||
        bundleQuantityQuestion ||
        identityMarkQuestion ||
        (candidates.selected.length > 0 &&
          /发货|配送|包邮|运费|承诺|售后|预售|定制|二手/u.test(question)) ||
        candidates.selected.some(
          ({ row }) => question.includes(row.title) || question.includes(row.productId),
        )
      const generic = repo
        .resolveKnowledge({ storeId: ctx.storeId, query: question, limit: 5, maxCharacters: 4000 })
        .citations.filter((item) => item.field === 'fact' && repo.validateCitations([item]).valid)
      const summaryQuotation = candidates.selected.flatMap(({ citation }) =>
        citation ? [citation] : [],
      )
      const references: ExpertiseQuotation[] = [...generic, ...summaryQuotation]
      const protectedNotice: ModelNotice = [
        {
          role: 'user',
          content:
            '本店商品候选及通用已审核资料，仅供参考。\n' +
            JSON.stringify({
              candidates: candidates.selected.map(({ card }) => card),
              ambiguous: candidates.ambiguous,
              knowledge: generic.map(({ entryId, question: prompt, answer }) => ({
                id: entryId,
                question: prompt,
                answer,
              })),
            }),
        },
      ]
      const stockToolAvailable =
        (!!bundleFrame || dynamicQuestion.includes('stock')) &&
        options.stockSupported?.(ctx.storeId) === true &&
        typeof options.readLiveStock === 'function'
      // 原始资料读取只在本机模型工具协议内启用；托管通道由服务端固定工具，暂不下发。
      // 商品列表只在本地模型协议启用；托管服务端固定工具集，不发送未知工具。
      const askQueryToolAvailable = !managed
      // SKU规格对照同为本机协议固定工具；托管服务端未含该工具时保持原协议，不强制调用。
      const skuToolAvailable = !managed
      const rawToolAvailable = !managed && merchandiseCodes.length > 0
      const sections = merchandiseTrainingBlock(repo)
      const tools = [
        ...(skuToolAvailable ? [merchandiseSkuTool] : []),
        ...(askQueryToolAvailable ? [merchandiseAskQueryTool] : []),
        ...(merchandiseCodes.length
          ? [
              merchandiseTool,
              ...(rawToolAvailable ? [merchandiseRawTool] : []),
              ...(stockToolAvailable ? [merchandiseStockTool] : []),
            ]
          : []),
      ]
      const toolToken = tools.length
        ? guessFrameToken([{ role: 'user', content: JSON.stringify(tools) }])
        : 0
      const messages: ModelNotice = [
        {
          role: 'system',
          content:
            input.systemPrompt +
            '\n\n' +
            (bundleFrame
              ? bundleUseRuleSet +
                '\n价格核验使用get_product_detail，实时库存使用get_product_stock。工具参数必须来自本轮候选。静态事实可直接引用已注入的package_商品编号；普通问候可不引用。仅输出JSON {"reply":"中文回复","outcome":"reply|clarify|manual","references":["本轮使用的引用"]}。'
              : instructions) +
            (rawToolAvailable ? '\n' + rawInstructions : '') +
            (merchandiseCodes.length && sections.services ? '\n' + serviceInstructions : '') +
            (merchandiseCodes.length && sections.shipping ? '\n' + shippingInstructions : '') +
            (askQueryToolAvailable ? '\n' + askQueryInstructions : '') +
            (skuToolAvailable ? '\n' + skuInstructions : '') +
            '\n回答型号追问时优先核对本轮买家所说型号与 current_product.specifications，斜线分隔的型号可属于同一规格。唯一匹配时引用完整选项名；多个匹配或未匹配时请澄清。只说明商品列出的适用型号，不从上一条客服回复推断兼容性。',
        },
        {
          role: 'user',
          content: [
            input.goodsTitle && `会话商品：${input.goodsTitle}`,
            input.orderId && `相关订单：${input.orderId}`,
            ...input.thread.map(
              ({ from, content, type }) =>
                `${from === 'seller' ? '客服' : from === 'buyer' ? '买家' : '系统消息'}：${type === 'image' ? '[图片]' : content}`,
            ),
          ]
            .filter(Boolean)
            .join('\n'),
        },
      ]
      const prepared = await input.prepare({
        messages,
        thread: input.thread,
        goodsTitle: input.goodsTitle,
        orderId: input.orderId,
        reviewContext: ctx,
        timeoutMs: timeout,
        isCurrent,
        productContext: bundleFrame,
        protectedMessages: protectedNotice,
        additionalTokens: toolToken,
        // SKU 选择会额外产生规格列表和库存两轮；商品列表还会连续翻页。压缩前先预留，后面逐轮复核。
        continuationTokens:
          (stockToolAvailable
            ? particularAllowance * 2 + 1200
            : rawToolAvailable
              ? particularAllowance * 2 + 800
              : tools.length
                ? particularAllowance + 600
                : 0) + (askQueryToolAvailable ? particularAllowance * 2 + 800 : 0),
      })
      guard()
      if (managed) id = options.bindManagedId(prepared.messages, id)
      trace({
        type: 'prepared',
        messages: prepared.messages,
        thread: input.thread,
        compression: prepared.compression,
        model: input.settings.model,
      })
      const allowanceCap =
        prepared.inputLimit ?? (prepared.compression?.triggered ? frameTarget : frameTrigger - 1)
      const base = guessFrameToken(prepared.messages)
      const productMaterials: MerchandiseRawTrace[] = []
      const run = async (payload: MerchandiseAsk, wire: OnsiteWire) => {
        guard()
        const left = Math.floor(deadline - performance.now())
        if (abort.signal.aborted || left <= 0) throw merchandiseAnswerFault('ai_product_timeout')
        // DeepSeek 工具轮禁用 thinking，保证续轮只处理标准工具调用协议。
        const request: OnsiteWire =
          !managed && wire.tools?.length ? { ...wire, thinking: { type: 'disabled' } } : wire
        trace({
          type: 'product-round',
          status: 'prepared',
          wire: request,
          ...(productMaterials.length ? { productMaterials } : {}),
        })
        try {
          const result = managed
            ? await options.managed(payload, { signal: abort.signal, traceId: input.traceId })
            : await input.local(request, left, abort.signal)
          guard()
          return merchandiseCompletion.parse(result).choices[0]
        } catch (error) {
          guard()
          if (error instanceof Error && 'code' in error && typeof error.code === 'string')
            throw error
          if (error instanceof Error && /^ai_http_\d+/.test(error.message))
            throw merchandiseAnswerFault(
              error.message.match(/^ai_http_\d+/)?.[0] ?? 'ai_product_model_failed',
            )
          if (abort.signal.aborted) throw merchandiseAnswerFault('ai_product_timeout')
          throw merchandiseAnswerFault('ai_product_model_failed')
        }
      }
      let choice = await run(
        {
          stage: 'start',
          client_request_id: id,
          messages: prepared.messages,
          product_codes: merchandiseCodes,
          requires_details: tieQuestion,
        },
        { messages: prepared.messages, ...(tools.length && { tools, tool_choice: 'auto' }) },
      )
      // 用户2026-11-29强制规则：每次回复必须调用 get_product_skus 取本店商品与SKU规格对照。
      // 首个合规批次未含该工具时不执行其调用，回推一次提示；仍不调用由最终协议校验拒绝并转人工。
      let wire: MerchandiseWireNotice = prepared.messages
      let skuRung = false
      let skuReminded = false
      const skuToolOutcome = (
        call: MerchandiseToolRing,
        outcomeAllowance: number,
      ): MerchandiseToolOutcome => {
        if (!skuToolAvailable || call.function.name !== 'get_product_skus')
          throw merchandiseAnswerFault('ai_product_invalid_tool_call')
        const parsed = merchandiseSkuArguments.safeParse(json(call.function.arguments) ?? {})
        if (!parsed.success) throw merchandiseAnswerFault('ai_product_invalid_tool_call')
        const content = JSON.stringify(
          repo.replyProducts(ctx.storeId).map((row) => ({
            title: row.title,
            sku: repo
              .replySkus(ctx.storeId, row.productId)
              .map(({ skuId, specification }) => ({ skuId, spec: specification })),
          })),
        )
        // 整份SKU对照参与续轮预算；超限停止该次生成，不静默裁剪。
        if (guessFrameToken([{ role: 'user', content }]) > outcomeAllowance)
          throw merchandiseAnswerFault('ai_product_context_budget')
        skuRung = true
        return { tool_call_id: call.id, content }
      }
      if (skuToolAvailable) {
        let skuPreRounds = 0
        for (;;) {
          const batch =
            choice.finish_reason === 'tool_calls' ? (choice.message.tool_calls ?? []) : []
          const skuCalls = batch.filter((call) => call.function.name === 'get_product_skus')
          const otherCalls = batch.filter((call) => call.function.name !== 'get_product_skus')
          if (skuCalls.length && otherCalls.length) {
            skuRung = true
            break
          }
          if (skuRung && (otherCalls.length || !batch.length)) break
          if (skuCalls.length && !otherCalls.length) {
            // 仅取SKU规格的批次续一轮，让模型按需再调详情/库存/资料/列表或直接回答。
            if (skuPreRounds >= 2) {
              skuRung = true
              break
            }
            skuPreRounds++
            const ringToken = guessFrameToken([
              { role: 'assistant', content: JSON.stringify(batch) },
            ])
            const skuOutcome = skuCalls.map((call) =>
              skuToolOutcome(call, allowanceCap - base - ringToken - toolToken - 100),
            )
            wire = [
              ...wire,
              { role: 'assistant', content: null, tool_calls: batch },
              ...skuOutcome.map((result) => ({ role: 'tool' as const, ...result })),
            ]
            traceRound += 1
            choice = await run(
              {
                stage: 'start',
                client_request_id: id,
                messages: prepared.messages,
                product_codes: merchandiseCodes,
                requires_details: tieQuestion,
              },
              { messages: wire, tools, tool_choice: 'auto' },
            )
            continue
          }
          if (skuReminded) break
          skuReminded = true
          const turns: MerchandiseWireNotice = batch.length
            ? [
                { role: 'assistant', content: null, tool_calls: batch },
                ...batch.map((call) => ({
                  role: 'tool' as const,
                  tool_call_id: call.id,
                  content: JSON.stringify({
                    status: 'not_executed',
                    error: '必须先调用 get_product_skus 获取商品SKU规格对照后再调用其他工具',
                  }),
                })),
              ]
            : [{ role: 'assistant', content: choice.message.content ?? '' }]
          wire = [
            ...wire,
            ...turns,
            {
              role: 'user',
              content:
                '尚未调用 get_product_skus。每次回复必须先调用 get_product_skus 获取商品SKU规格对照；请现在调用它（如需其他工具，可同批一并发出）。',
            },
          ]
          traceRound += 1
          choice = await run(
            {
              stage: 'start',
              client_request_id: id,
              messages: prepared.messages,
              product_codes: merchandiseCodes,
              requires_details: tieQuestion,
            },
            { messages: wire, tools, tool_choice: 'auto' },
          )
        }
      }
      const skuMissing = skuToolAvailable && !skuRung
      const results: MerchandiseParticular[] = []
      const auditedMerchandiseIds = new Set<string>()
      const stockOutcome: LiveMerchandiseStock[] = []
      const rawOutcome: {
        productId: string
        referenceId: string
        sourceId: string
        revision: number
      }[] = []
      const liveStockReferences = new Map<
        string,
        { productId: string; skuId: string; expiresAt: number; bindingRevision: number }
      >()
      const issued = new Set<string>()
      let queriedMerchandise = false
      if (!skuMissing && choice.finish_reason === 'tool_calls') {
        waiting = true
        const calls = choice.message.tool_calls
        if (!calls?.length || new Set(calls.map(({ id: call }) => call)).size !== calls.length)
          throw merchandiseAnswerFault('ai_product_invalid_tool_call')
        const ringToken = guessFrameToken([{ role: 'assistant', content: JSON.stringify(calls) }])
        const eachAllowance = Math.min(
          Math.floor(
            particularAllowance /
              Math.max(1, calls.filter((call) => call.function.name !== 'get_product_skus').length),
          ),
          Math.floor((allowanceCap - base - ringToken - toolToken - 100) / calls.length),
        )
        if (eachAllowance <= 100) throw merchandiseAnswerFault('ai_product_context_budget')
        let stockToolCalls = 0
        let rawToolCalls = 0
        const rawIssued = new Set<string>()
        const askQueryToolOutcome = (call: MerchandiseToolRing) => {
          if (!askQueryToolAvailable || call.function.name !== 'query_products')
            throw merchandiseAnswerFault('ai_product_invalid_tool_call')
          const parsed = merchandiseAskQueryArguments.safeParse(json(call.function.arguments))
          if (!parsed.success) throw merchandiseAnswerFault('ai_product_invalid_tool_call')
          const result = retrieval.query(ctx.storeId, parsed.data)
          if (result.total > 0) queriedMerchandise = true
          return { tool_call_id: call.id, content: JSON.stringify(result) }
        }
        /** 调用方已核对本店候选；只返回当前正式投影，不从草稿、旧图片或旧问答补正文。 */
        const bundleToolOutcome = (
          call: MerchandiseToolRing,
          productCode: string,
          fields: Parameters<typeof retrieval.detail>[0]['fields'],
        ): MerchandiseToolOutcome | undefined => {
          const binding = repo.replyBinding(ctx.storeId, productCode, '')
          if (!binding || !repo.productPacks.authoritative(binding.id)) return
          if (managed || !options.packageReceptionEnabled?.(ctx.storeId)) {
            const out: MerchandiseParticular = {
              product_code: productCode,
              status: 'missing',
              evidence: [],
            }
            results.push(out)
            return {
              tool_call_id: call.id,
              content: JSON.stringify(
                managed ? out : { ...out, note: '当前通道尚未支持商品正式包，请人工核实。' },
              ),
            }
          }
          const resolvedSku = options.resolveSku(ctx.storeId, productCode, question)
          const mentionsVariant = /[a-z]+\d|\d+\s*(?:mm|cm|毫米|厘米)|规格|型号/iu.test(question)
          const skuId =
            resolvedSku && resolvedSku !== '__unresolved__'
              ? resolvedSku
              : ctx.productId === productCode && !mentionsVariant && ctx.skuId
                ? ctx.skuId
                : ''
          const affixed = bundleFrame?.packages.find((item) => item.productId === productCode)
          const projection = affixed?.projection ?? repo.productPacks.project(binding.id, skuId)
          if (projection.compactText && projection.lease) {
            if (!repo.productPacks.validateLease(projection.lease).valid)
              throw merchandiseAnswerFault('queued_canceled')
            queriedBundleLeases.set(`package_${productCode}`, projection.lease)
          }
          // 静态正文来自正式包；仅买家确实询价时读取同SKU动态价格，不因模型多填price强制追问。
          const { out, references: refs } =
            fields.includes('price') && dynamicQuestion.includes('price')
              ? retrieval.detail({
                  storeId: ctx.storeId,
                  productId: productCode,
                  skuId,
                  question,
                  fields: ['price'],
                  tokenBudget: eachAllowance,
                })
              : {
                  out: {
                    product_code: productCode,
                    status: projection.compactText ? ('found' as const) : ('missing' as const),
                    evidence: [],
                  },
                  references: [],
                }
          results.push(out)
          references.push(...refs)
          const content = JSON.stringify({
            ...out,
            productId: productCode,
            title: binding.title,
            reference_id: `package_${productCode}`,
            isAudited: !!projection.compactText && !!projection.lease,
            knowledge: projection.compactText || null,
            knowledgeStatus: projection.status,
            note: projection.compactText
              ? 'knowledge为当前已审核的商品知识库整理结果，仅用于本商品静态事实；保留SKU差异与未知限制，价格和库存须独立核实。'
              : '当前正式商品知识已撤回、受限或不可用，请人工核实；不可回退旧静态资料。',
          })
          // 整份正式正文参与实际续轮预算，不能沿用旧问答1800 token上限截掉知识库。
          const bundleAllowance = Math.floor(
            (allowanceCap - base - ringToken - toolToken - 100) / calls.length,
          )
          if (guessFrameToken([{ role: 'user', content }]) > bundleAllowance)
            throw merchandiseAnswerFault('ai_product_context_budget')
          return { tool_call_id: call.id, content }
        }
        const toolOutcome = await Promise.all(
          calls.map(async (call) => {
            if (call.function.name === 'get_product_skus')
              return skuToolOutcome(call, allowanceCap - base - ringToken - toolToken - 100)
            if (call.function.name === 'query_products') return askQueryToolOutcome(call)
            if (call.function.name === 'get_product_material') {
              rawToolCalls++
              if (!rawToolAvailable || rawToolCalls > 2)
                throw merchandiseAnswerFault('ai_product_invalid_tool_call')
              const parsed = merchandiseRawArguments.safeParse(json(call.function.arguments))
              if (!parsed.success) throw merchandiseAnswerFault('ai_product_invalid_tool_call')
              const product_code = parsed.data.product_code
              if (!merchandiseCodes.includes(product_code) || rawIssued.has(product_code))
                throw merchandiseAnswerFault('ai_product_invalid_tool_call')
              rawIssued.add(product_code)
              const formal = bundleToolOutcome(call, product_code, ['fact'])
              if (formal) return formal
              const material = merchandiseRawOutcome(repo, ctx.storeId, product_code, {
                storeLabel: options.storeLabel?.(ctx.storeId) ?? '',
                tokenBudget: eachAllowance,
              })
              if (material.overBudget) throw merchandiseAnswerFault('ai_product_context_budget')
              if (material.out.status === 'ok' && material.out.reference_id)
                rawOutcome.push({
                  productId: product_code,
                  referenceId: material.out.reference_id,
                  sourceId: material.sourceId,
                  revision: material.out.sourceRevision ?? 0,
                })
              if (input.traceId)
                productMaterials.push({
                  callId: call.id,
                  productId: product_code,
                  snapshot: retrieval.material(ctx.storeId, product_code),
                })
              return { tool_call_id: call.id, content: material.content }
            }
            if (call.function.name === 'get_product_stock') {
              stockToolCalls++
              if (
                !stockToolAvailable ||
                calls.filter((row) => row.function.name !== 'get_product_skus').length !== 1 ||
                stockToolCalls > 1
              )
                throw merchandiseAnswerFault('ai_product_invalid_tool_call')
              const parsed = merchandiseStockArguments.safeParse(json(call.function.arguments))
              if (!parsed.success || !merchandiseCodes.includes(parsed.data.product_code))
                throw merchandiseAnswerFault('ai_product_invalid_tool_call')
              const { product_code, sku_id, specification } = parsed.data
              const candidate = candidates.selected.find(
                ({ row }) => row.productId === product_code,
              )
              const productName = candidate?.row.title ?? product_code
              const skuRows = repo.replySkus(ctx.storeId, product_code)
              const choiceForAnswer = skuRows.map((row) => ({
                sku_id: row.skuId,
                specification: row.specification,
              }))
              const unresolved: LiveMerchandiseStock = {
                product_code,
                product_name: productName,
                status: 'unavailable',
                error: '本店没有可核对的商品规格资料',
              }
              let selected: { skuId: string; specification: string; values: string[] } | undefined
              const resolvedSku = options.resolveSku(ctx.storeId, product_code, question)
              const questionFits = skuRows.filter((row) =>
                row.values.some(
                  (value) => value.length >= 2 && tidySpec(question).includes(tidySpec(value)),
                ),
              )
              let freshChoice: Array<{ skuId: string; specification: string }> = []
              let liveMerchandiseLabel = productName
              // If reviewed SKU coverage is absent or ambiguous, read the current native SKU list from PDD.
              // It remains transient; the list is neither learned nor written into the product export.
              if (
                (!skuRows.length || (!sku_id && !specification && skuRows.length > 1)) &&
                options.readLiveStock
              ) {
                try {
                  const liveRoster = await options.readLiveStock({
                    storeId: ctx.storeId,
                    productId: product_code,
                  })
                  guard()
                  if (
                    !Array.isArray(liveRoster.options) ||
                    !liveRoster.options.length ||
                    liveRoster.options.some(
                      ({ skuId, specification: spec }) => !skuId || !spec.trim(),
                    ) ||
                    new Set(liveRoster.options.map(({ skuId }) => skuId)).size !==
                      liveRoster.options.length
                  )
                    throw Error('实时规格列表缺失或重复')
                  freshChoice = liveRoster.options
                  liveMerchandiseLabel = liveRoster.productName?.trim() || productName
                } catch {
                  stockOutcome.push({
                    ...unresolved,
                    error: '当前拼多多SKU规格列表暂不可读取，请人工核实',
                  })
                  return { tool_call_id: call.id, content: JSON.stringify(stockOutcome.at(-1)) }
                }
              }
              const freshQuestionFits = freshChoice.filter(
                ({ specification: spec }) =>
                  tidySpec(spec).length >= 2 && tidySpec(question).includes(tidySpec(spec)),
              )
              const allChoice = freshChoice.length
                ? freshChoice.map(({ skuId, specification: spec }) => ({
                    sku_id: skuId,
                    specification: spec,
                  }))
                : choiceForAnswer
              const freshSelectionRows = freshChoice.map((row) => ({
                ...row,
                values: [row.specification],
              }))
              if (!sku_id && !specification && allChoice.length > 1) {
                const out: LiveMerchandiseStock = {
                  product_code,
                  product_name: liveMerchandiseLabel,
                  status: 'select_sku',
                  options: allChoice,
                }
                stockOutcome.push(out)
                return { tool_call_id: call.id, content: JSON.stringify(out) }
              }
              if (sku_id) {
                selected =
                  skuRows.find((row) => row.skuId === sku_id) ??
                  freshSelectionRows.find((row) => row.skuId === sku_id)
                if (
                  !selected ||
                  (resolvedSku !== sku_id &&
                    questionFits.length !== 1 &&
                    freshQuestionFits.length !== 1) ||
                  (resolvedSku !== sku_id &&
                    questionFits[0]?.skuId !== sku_id &&
                    freshQuestionFits[0]?.skuId !== sku_id)
                ) {
                  const out: LiveMerchandiseStock = {
                    product_code,
                    product_name: productName,
                    status: 'clarify',
                    options: choiceForAnswer,
                  }
                  stockOutcome.push(out)
                  return { tool_call_id: call.id, content: JSON.stringify(out) }
                }
              } else if (specification) {
                const matches = [...skuRows, ...freshSelectionRows].filter(
                  (row) => tidySpec(row.specification) === tidySpec(specification),
                )
                selected = matches.length === 1 ? matches[0] : undefined
                if (
                  !selected ||
                  (resolvedSku !== selected.skuId &&
                    questionFits.length !== 1 &&
                    freshQuestionFits.length !== 1) ||
                  (resolvedSku !== selected.skuId &&
                    questionFits[0]?.skuId !== selected.skuId &&
                    freshQuestionFits[0]?.skuId !== selected.skuId)
                ) {
                  const out: LiveMerchandiseStock = {
                    product_code,
                    product_name: productName,
                    status: 'clarify',
                    options: choiceForAnswer,
                  }
                  stockOutcome.push(out)
                  return { tool_call_id: call.id, content: JSON.stringify(out) }
                }
              } else if (resolvedSku && resolvedSku !== '__unresolved__') {
                selected = skuRows.find((row) => row.skuId === resolvedSku)
              } else if (questionFits.length === 1) {
                selected = questionFits[0]
              } else if (freshQuestionFits.length === 1) {
                selected = {
                  skuId: freshQuestionFits[0]!.skuId,
                  specification: freshQuestionFits[0]!.specification,
                  values: [freshQuestionFits[0]!.specification],
                }
              } else if (skuRows.length === 1) {
                selected = skuRows[0]
              } else if (freshChoice.length === 1) {
                selected = {
                  skuId: freshChoice[0]!.skuId,
                  specification: freshChoice[0]!.specification,
                  values: [freshChoice[0]!.specification],
                }
              }
              if (!skuRows.length && !freshChoice.length) {
                stockOutcome.push(unresolved)
                return { tool_call_id: call.id, content: JSON.stringify(unresolved) }
              }
              if (!selected) {
                const out: LiveMerchandiseStock = {
                  product_code,
                  product_name: liveMerchandiseLabel,
                  status: questionFits.length > 1 ? 'clarify' : 'select_sku',
                  options: allChoice,
                }
                stockOutcome.push(out)
                return { tool_call_id: call.id, content: JSON.stringify(out) }
              }
              const binding =
                repo.replyBinding(ctx.storeId, product_code, selected.skuId) ??
                repo.replyBinding(ctx.storeId, product_code, '')
              if (!options.readLiveStock) {
                stockOutcome.push(unresolved)
                return { tool_call_id: call.id, content: JSON.stringify(unresolved) }
              }
              try {
                const live = await options.readLiveStock({
                  storeId: ctx.storeId,
                  productId: product_code,
                  skuId: selected.skuId,
                })
                guard()
                if (
                  typeof live.quantity !== 'number' ||
                  !Number.isSafeInteger(live.quantity) ||
                  live.quantity < 0 ||
                  (live.isOnSale !== 0 && live.isOnSale !== 1) ||
                  !Number.isSafeInteger(live.checkedAt) ||
                  live.checkedAt > Date.now() ||
                  Date.now() - live.checkedAt > 60_000
                )
                  throw Error('库存字段缺失或时间无效')
                const referenceIdent = randomUUID()
                const out: LiveMerchandiseStock = {
                  product_code,
                  product_name: liveMerchandiseLabel,
                  status: 'ok',
                  sku_id: selected.skuId,
                  specification: selected.specification,
                  quantity: live.quantity,
                  is_onsale: live.isOnSale,
                  checked_at: live.checkedAt,
                  reference_id: referenceIdent,
                }
                stockOutcome.push(out)
                liveStockReferences.set(referenceIdent, {
                  productId: product_code,
                  skuId: selected.skuId,
                  expiresAt: live.checkedAt + 60_000,
                  bindingRevision: binding?.revision ?? 0,
                })
                return { tool_call_id: call.id, content: JSON.stringify(out) }
              } catch {
                const out = { ...unresolved, error: '拼多多实时库存暂不可读取，请人工核实' }
                stockOutcome.push(out)
                return { tool_call_id: call.id, content: JSON.stringify(out) }
              }
            }
            const parsed = merchandiseArguments.safeParse(json(call.function.arguments))
            if (
              !parsed.success ||
              !merchandiseCodes.includes(parsed.data.product_code) ||
              issued.has(parsed.data.product_code)
            )
              throw merchandiseAnswerFault('ai_product_invalid_tool_call')
            const { product_code, fields } = parsed.data
            issued.add(product_code)
            const formal = bundleToolOutcome(call, product_code, fields)
            if (formal) return formal
            const lookUpFields: typeof fields = dynamicQuestion.filter((field) => field !== 'stock')
            if (bundleFrame && fields.includes('price') && !lookUpFields.includes('price'))
              lookUpFields.push('price')
            if ((fields.includes('fact') || !lookUpFields.length) && !lookUpFields.includes('fact'))
              lookUpFields.unshift('fact')
            const resolvedSku = options.resolveSku(ctx.storeId, product_code, question)
            const mentionsVariant = /[a-z]+\d|\d+\s*(?:mm|cm|毫米|厘米)|规格|型号/iu.test(question)
            const skuId =
              resolvedSku && resolvedSku !== '__unresolved__'
                ? resolvedSku
                : ctx.productId === product_code && !mentionsVariant && ctx.skuId
                  ? ctx.skuId
                  : resolvedSku
            const { out, references: refs } = retrieval.detail({
              storeId: ctx.storeId,
              productId: product_code,
              skuId,
              question,
              fields: lookUpFields,
              tokenBudget: eachAllowance,
            })
            results.push(out)
            references.push(...refs)
            const structured = merchandiseParticularOutcome(repo, ctx.storeId, out, eachAllowance)
            if (structured.overBudget) throw merchandiseAnswerFault('ai_product_context_budget')
            if (structured.out.isAudited) {
              auditedMerchandiseIds.add(structured.out.reference_id)
              references.push(...structured.auditReferences)
            }
            // 日志文字沿用原有投影，实际工具结果使用结构化商品契约。
            if (input.traceId)
              productMaterials.push({
                callId: call.id,
                productId: product_code,
                snapshot: retrieval.material(ctx.storeId, product_code),
              })
            return { tool_call_id: call.id, content: structured.content }
          }),
        )
        if (results.some(({ status }) => status === 'budget'))
          throw merchandiseAnswerFault('ai_product_context_budget')
        wire = merchandiseToolWire(wire, calls, toolOutcome)
        const count =
          base +
          guessFrameToken(
            wire
              .slice(prepared.messages.length)
              .map((row) => ({ role: 'user', content: JSON.stringify(row) })),
          ) +
          toolToken
        if (count > allowanceCap) throw merchandiseAnswerFault('ai_product_context_budget')
        traceRound += 1
        const firstStock = stockOutcome.at(-1)
        const needsSkuSelection =
          calls.filter((call) => call.function.name !== 'get_product_skus').length === 1 &&
          firstStock?.status === 'select_sku' &&
          tools.some((tool) => tool.function.name === 'get_product_stock')
        if (needsSkuSelection) {
          // The managed service reconstructs this first tool exchange; its second model call may
          // choose one SKU from these fresh options or produce a clarification without querying stock.
          choice = await run(
            {
              stage: 'continue',
              client_request_id: id,
              messages: prepared.messages,
              results: toolOutcome,
            },
            { messages: wire, tools, tool_choice: 'auto' },
          )
          if (choice.finish_reason === 'tool_calls') {
            const nextCalls = choice.message.tool_calls ?? []
            if (nextCalls.length !== 1 || nextCalls[0]?.function.name !== 'get_product_stock')
              throw merchandiseAnswerFault('ai_product_invalid_tool_call')
            const call = nextCalls[0]!
            const parsed = merchandiseStockArguments.safeParse(json(call.function.arguments))
            const prior = stockOutcome.at(-1)
            if (
              !parsed.success ||
              !prior ||
              parsed.data.product_code !== prior.product_code ||
              (!parsed.data.sku_id && !parsed.data.specification)
            )
              throw merchandiseAnswerFault('ai_product_invalid_tool_call')
            const selectedChoice = prior.options ?? []
            const selected = parsed.data.sku_id
              ? selectedChoice.filter(({ sku_id }) => sku_id === parsed.data.sku_id)
              : selectedChoice.filter(
                  ({ specification }) =>
                    tidySpec(specification) === tidySpec(parsed.data.specification ?? ''),
                )
            if (selected.length !== 1) throw merchandiseAnswerFault('ai_product_invalid_tool_call')
            const selectedSku = selected[0]!
            const customerExplicitlySelected =
              customerNamedSpecification(question, selectedSku.specification) ||
              options.resolveSku(ctx.storeId, prior.product_code, question) === selectedSku.sku_id
            let out: LiveMerchandiseStock
            if (!customerExplicitlySelected || !options.readLiveStock) {
              out = {
                product_code: prior.product_code,
                product_name: prior.product_name,
                status: 'clarify',
                options: selectedChoice,
              }
            } else {
              const binding =
                repo.replyBinding(ctx.storeId, prior.product_code, selectedSku.sku_id) ??
                repo.replyBinding(ctx.storeId, prior.product_code, '')
              if (!binding) throw merchandiseAnswerFault('ai_product_invalid_tool_call')
              try {
                const live = await options.readLiveStock({
                  storeId: ctx.storeId,
                  productId: prior.product_code,
                  skuId: selectedSku.sku_id,
                })
                guard()
                if (
                  typeof live.quantity !== 'number' ||
                  !Number.isSafeInteger(live.quantity) ||
                  live.quantity < 0 ||
                  (live.isOnSale !== 0 && live.isOnSale !== 1) ||
                  !Number.isSafeInteger(live.checkedAt) ||
                  live.checkedAt > Date.now() ||
                  Date.now() - live.checkedAt > 60_000
                )
                  throw Error('库存字段缺失或时间无效')
                out = {
                  product_code: prior.product_code,
                  product_name: prior.product_name,
                  status: 'ok',
                  sku_id: selectedSku.sku_id,
                  specification: selectedSku.specification,
                  quantity: live.quantity,
                  is_onsale: live.isOnSale,
                  checked_at: live.checkedAt,
                  reference_id: randomUUID(),
                }
                liveStockReferences.set(out.reference_id!, {
                  productId: prior.product_code,
                  skuId: selectedSku.sku_id,
                  expiresAt: live.checkedAt + 60_000,
                  bindingRevision: binding.revision,
                })
              } catch {
                out = {
                  product_code: prior.product_code,
                  product_name: prior.product_name,
                  status: 'unavailable',
                  error: '拼多多实时库存暂不可读取，请人工核实',
                }
              }
            }
            stockOutcome.push(out)
            const clockSecondOutcome = [{ tool_call_id: call.id, content: JSON.stringify(out) }]
            wire = [
              ...wire,
              { role: 'assistant', content: null, tool_calls: nextCalls },
              ...clockSecondOutcome.map((result) => ({ role: 'tool' as const, ...result })),
            ]
            const continuedTallyCount =
              base +
              guessFrameToken(
                wire
                  .slice(prepared.messages.length)
                  .map((row) => ({ role: 'user', content: JSON.stringify(row) })),
              ) +
              toolToken
            if (continuedTallyCount > allowanceCap)
              throw merchandiseAnswerFault('ai_product_context_budget')
            traceRound += 1
            choice = await run(
              {
                stage: 'finish',
                client_request_id: id,
                messages: prepared.messages,
                results: clockSecondOutcome,
              },
              { messages: wire, tools, tool_choice: 'none' },
            )
          }
          waiting = false
        } else if (
          !managed &&
          askQueryToolAvailable &&
          calls.every(
            (call) =>
              call.function.name === 'query_products' || call.function.name === 'get_product_skus',
          )
        ) {
          // 关键词无结果时允许模型继续按页查看；只接受列表与必调SKU工具，避免一次回复无限调用其他工具。
          let askQueryRounds = 0
          while (choice.finish_reason === 'tool_calls' && askQueryRounds < 4) {
            const nextCalls = choice.message.tool_calls ?? []
            if (
              !nextCalls.length ||
              nextCalls.length > 2 ||
              new Set(nextCalls.map(({ id: call }) => call)).size !== nextCalls.length ||
              nextCalls.some(
                ({ function: fn }) =>
                  fn.name !== 'query_products' && fn.name !== 'get_product_skus',
              )
            )
              throw merchandiseAnswerFault('ai_product_invalid_tool_call')
            const nextRingToken = guessFrameToken([
              { role: 'assistant', content: JSON.stringify(nextCalls) },
            ])
            const nextOutcome = nextCalls.map((call) =>
              call.function.name === 'get_product_skus'
                ? skuToolOutcome(call, allowanceCap - base - nextRingToken - toolToken - 100)
                : askQueryToolOutcome(call),
            )
            wire = [
              ...wire,
              { role: 'assistant', content: null, tool_calls: nextCalls },
              ...nextOutcome.map((result) => ({ role: 'tool' as const, ...result })),
            ]
            const count =
              base +
              guessFrameToken(
                wire
                  .slice(prepared.messages.length)
                  .map((row) => ({ role: 'user', content: JSON.stringify(row) })),
              ) +
              toolToken
            if (count > allowanceCap) throw merchandiseAnswerFault('ai_product_context_budget')
            askQueryRounds++
            traceRound += 1
            choice = await run(
              {
                stage: 'finish',
                client_request_id: id,
                messages: prepared.messages,
                results: nextOutcome,
              },
              { messages: wire, tools, tool_choice: 'auto' },
            )
          }
          if (choice.finish_reason === 'tool_calls')
            throw merchandiseAnswerFault('ai_product_invalid_tool_call')
          waiting = false
        } else {
          choice = await run(
            {
              stage: 'finish',
              client_request_id: id,
              messages: prepared.messages,
              results: toolOutcome,
            },
            { messages: wire, tools, tool_choice: 'none' },
          )
          waiting = false
        }
      }
      guard()
      let final = merchandiseAnswer.safeParse(answerJson(choice.message.content ?? ''))
      if (
        skuMissing ||
        choice.finish_reason !== 'stop' ||
        choice.message.tool_calls?.length ||
        !final.success
      ) {
        // 未按协议回包时绝不采用未校验正文；保留轮次诊断，买家只收到人工核实。
        const reason = skuMissing
          ? 'sku_tool_missing'
          : choice.finish_reason !== 'stop'
            ? `finish:${choice.finish_reason}`
            : choice.message.tool_calls?.length
              ? 'unexpected_tool_calls'
              : 'invalid_json'
        trace({
          type: 'product-round',
          status: 'failed',
          error: `ai_product_invalid_answer（${reason}）`,
          answer: (choice.message.content ?? '').slice(0, 2000),
        })
        final = {
          success: true,
          data: merchandiseAnswer.parse({
            reply: '这项商品信息需要人工核实。',
            outcome: 'manual',
            references: [],
          }),
        }
      }
      const evidence = results.flatMap((row) => row.evidence)
      const validIds = new Set(
        [
          ...generic,
          ...references.filter((ref) => evidence.some((row) => row.id === ref.entryId)),
        ].map((row) => row.entryId),
      )
      for (const id of auditedMerchandiseIds) validIds.add(id)
      for (const id of queriedBundleLeases.keys()) validIds.add(id)
      for (const item of bundleFrame?.packages ?? [])
        if (item.projection.lease && item.projection.compactText) validIds.add(item.referenceId)
      for (const stock of stockOutcome)
        if (stock.status === 'ok' && stock.reference_id) validIds.add(stock.reference_id)
      const rawReferences = new Map(rawOutcome.map((item) => [item.referenceId, item] as const))
      for (const id of rawReferences.keys()) validIds.add(id)
      const cited =
        final.data.references.length > 0 && final.data.references.every((ref) => validIds.has(ref))
      const citesParticular =
        (bundleFrame?.packages.some(
          (item) =>
            !!item.projection.compactText && final.data.references.includes(item.referenceId),
        ) ??
          false) ||
        evidence.some(({ id }) => final.data.references.includes(id)) ||
        final.data.references.some((id) => auditedMerchandiseIds.has(id)) ||
        final.data.references.some((id) => queriedBundleLeases.has(id)) ||
        final.data.references.some((id) => rawReferences.has(id)) ||
        stockOutcome.some(
          (stock) =>
            stock.status === 'ok' &&
            !!stock.reference_id &&
            final.data.references.includes(stock.reference_id),
        )
      const stock = stockOutcome.at(-1)
      const stockReference = stock?.reference_id
        ? liveStockReferences.get(stock.reference_id)
        : undefined
      const currentTie =
        stock?.status === 'ok' && stock.sku_id
          ? (repo.replyBinding(ctx.storeId, stock.product_code, stock.sku_id) ??
            repo.replyBinding(ctx.storeId, stock.product_code, ''))
          : null
      const stockFresh =
        stock?.status === 'ok' &&
        !!stockReference &&
        !!currentTie &&
        currentTie.revision === stockReference.bindingRevision &&
        Date.now() <= stockReference.expiresAt &&
        final.data.references.includes(stock.reference_id ?? '')
      if (stockFresh && input.traceId && options.captureStockGuard) {
        const referenceIdent = stock.reference_id!
        const expected = liveStockReferences.get(referenceIdent)!
        options.captureStockGuard(input.traceId, () => {
          if (!isCurrent()) return '店铺或会话已变化，实时库存回复已失效'
          if (Date.now() > expected.expiresAt) return '实时库存核对已超过60秒，请重新查询'
          const binding =
            repo.replyBinding(ctx.storeId, expected.productId, expected.skuId) ??
            repo.replyBinding(ctx.storeId, expected.productId, '')
          if (
            expected.bindingRevision > 0 &&
            (!binding || binding.revision !== expected.bindingRevision)
          )
            return '商品或SKU关联已变化，请重新查询实时库存'
          return ''
        })
      }
      if (
        input.traceId &&
        options.captureMaterialGuard &&
        (rawOutcome.length || queriedBundleLeases.size)
      ) {
        const expected = rawOutcome.filter((item) =>
          final.data.references.includes(item.referenceId),
        )
        const bundleLeases = [...queriedBundleLeases.entries()]
          .filter(([referenceIdent]) => final.data.references.includes(referenceIdent))
          .map(([, hold]) => hold)
        if (expected.length || bundleLeases.length)
          options.captureMaterialGuard(input.traceId, () => {
            for (const hold of bundleLeases)
              if (!repo.productPacks.validateLease(hold).valid)
                return '商品正式知识已撤回、更新或失效，请重新生成回复'
            if (!isCurrent()) return '店铺、会话或商品知识已变化，请重新生成回复'
            for (const item of expected) {
              const binding = repo.replyBinding(ctx.storeId, item.productId, '')
              const raw =
                binding &&
                skimPlatformMerchandiseStill(repo, ctx.storeId, binding.id, item.productId)
              if (!raw || raw.source.id !== item.sourceId || raw.source.revision !== item.revision)
                return '商品原始资料已更新，请重新生成回复'
            }
            return ''
          })
      }
      const dynamic = [
        ...new Set([
          ...dynamicQuestion,
          ...requestedDynamicFields(final.data.reply),
          ...evidence.flatMap(({ field }) => (field === 'fact' ? [] : [field])),
        ]),
      ]
      const missingProof = results.some(
        ({ status }) => status === 'missing' || status === 'expired',
      )
      const stockQuestion = dynamicQuestion.includes('stock')
      const stockClarification =
        stockQuestion && (stock?.status === 'select_sku' || stock?.status === 'clarify')
      const stockMissing =
        stockQuestion &&
        (stock?.status === 'unavailable' || (stock?.status === 'ok' && !stockFresh))
      const stockChoice = stock?.options?.length
        ? stock.options
        : stock?.status === 'select_sku' || stock?.status === 'clarify'
          ? repo.replySkus(ctx.storeId, stock.product_code).map((row) => ({
              sku_id: row.skuId,
              specification: row.specification,
            }))
          : []
      const merchandiseClarification =
        candidates.ambiguous ||
        results.some(({ status }) => status === 'clarify') ||
        stockClarification
      const clarify =
        merchandiseClarification || (!missingProof && final.data.outcome === 'clarify')
      // 商品列表只能证明名称和是否存在；真实详情、价格和库存仍必须有对应审核或实时证据。
      const answerNeedsProof =
        bundleQuantityQuestion ||
        (!queriedMerchandise && tieQuestion) ||
        results.length > 0 ||
        dynamic.length > 0
      const dynamicAvailable = dynamic.every((field) =>
        field === 'stock' ? stockFresh : evidence.some((item) => item.field === field),
      )
      const manual =
        !clarify &&
        (missingProof ||
          stockMissing ||
          (stockQuestion && !stockFresh) ||
          (answerNeedsProof && (!cited || !citesParticular || !dynamicAvailable)) ||
          final.data.outcome === 'manual')
      // 商品或规格需核对时保留固定提示。普通咨询直接采用模型生成的澄清正文。
      const clarificationWordingText = stockClarification
        ? `请确认要查询哪种规格：${stockChoice.map((row) => row.specification).join('；') || '当前没有可核对的规格列表'}。`
        : merchandiseClarification || answerNeedsProof
          ? '请发一下具体商品编号或所需规格，我帮您确认。'
          : final.data.reply
      const reply = clarify
        ? clarificationWordingText
        : manual
          ? stockQuestion
            ? '这款商品的实时库存暂时无法核实，我为您转人工确认。'
            : '这项商品信息需要人工核实。'
          : stockQuestion &&
              stockFresh &&
              stock?.quantity !== undefined &&
              stock.is_onsale !== undefined
            ? `${stock.product_name}${stock.specification ? `（${stock.specification}）` : ''}目前${stock.is_onsale !== 1 ? '已下架，暂不可购买' : stock.quantity === 0 ? '缺货' : '有货'}；核对时间 ${stockMoment(stock.checked_at!)}。${/数量|多少|几件|几把|几只|库存数/u.test(question) ? `当前平台显示 ${stock.quantity} 件。` : ''}`
            : dynamic.length
              ? evidence
                  .filter(({ field }) => field !== 'fact')
                  .map(({ answer }) => answer)
                  .join('。') + '。实时信息请以平台为准。'
              : final.data.reply
      if (
        manual &&
        (missingProof ||
          stockMissing ||
          (!citesParticular && !generic.length) ||
          (tieQuestion && !citesParticular)) &&
        ctx.uid &&
        ctx.purpose === 'reply' &&
        question &&
        !/^(你好|您好|在吗|谢谢|谢谢你|好的|好|嗯|哦|收到|辛苦了|再见|hello|hi|thanks)[\s！!。，,.？?~～]*$/iu.test(
          question,
        )
      ) {
        repo.recordMiss({
          storeId: ctx.storeId,
          productId: results.length === 1 ? results[0].product_code : ctx.productId,
          skuId: results.length === 1 ? results[0].sku_id : ctx.skuId,
          question,
          conversationId: ctx.uid,
          reason: results.some(({ status }) => status === 'expired')
            ? 'expired-field'
            : stockMissing
              ? 'live-stock-unavailable'
              : !candidates.selected.length && tieQuestion
                ? 'unknown-product'
                : 'no-eligible-knowledge',
          context: input.thread.slice(-6).map(({ from, content }) => ({
            from: from.slice(0, 20),
            content: content.slice(0, 600),
          })),
        })
        options.changed()
      }
      if (input.traceId)
        options.capture(
          input.traceId,
          references,
          candidates.selected.map(({ row }) => row),
        )
      return { reply, handoff: manual, productReply: true }
    }
    try {
      return await (managed && input.enqueueManaged ? input.enqueueManaged(execute) : execute())
    } catch (error) {
      trace({
        type: 'product-round',
        status: 'failed',
        error: error instanceof Error && 'code' in error ? error.code : 'ai_product_failed',
      })
      throw error
    } finally {
      clearInterval(poll)
      clearTimeout(timer)
      // Cancel only an established continuation. The service refuses to release an in-flight/uncertain charge.
      if (managed && waiting)
        await options
          .managed(
            { stage: 'cancel', client_request_id: id },
            { signal: AbortSignal.timeout(2000) },
          )
          .catch(() => {})
    }
  }
}
