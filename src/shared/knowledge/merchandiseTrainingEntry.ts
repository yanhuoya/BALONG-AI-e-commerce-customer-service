import { z } from 'zod'
import {
  fallbackDefaultMerchandiseTrainingBlock,
  type MerchandiseTrainingBlock2,
} from '../contracts/expertiseAssembly'
import { productImageName } from './merchandiseReferencePicture'

/**
 * 整件商品训练的只读资料投影：把已采集的多份平台来源（静态资料、服务与配送、
 * 单图说明、SKU 动态价格）合并成一份可核对的训练输入 JSON。
 * 只读取已有来源文本，不发模型、不落库；缺失字段保持空数组/空串/null，不补造。
 */
const pairSchema = z.object({ name: z.string(), value: z.string() }).passthrough()
const skuSchema = z
  .object({
    skuId: z.string(),
    specs: z.array(pairSchema).optional(),
    merchantCode: z.string().optional(),
    barcode: z.string().optional(),
  })
  .passthrough()
const shippingSchema = z
  .object({
    templateName: z.string().nullable().optional(),
    freeRegions: z.array(z.string()).nullable().optional(),
    paidRules: z
      .array(z.object({ regions: z.array(z.string()), ruleText: z.string() }).passthrough())
      .nullable()
      .optional(),
    excludedRegions: z.array(z.string()).nullable().optional(),
  })
  .passthrough()
const staticSchema = z
  .object({
    productId: z.string(),
    title: z.string(),
    merchantCode: z.string().optional(),
    description: z.string().optional(),
    attributes: z.array(pairSchema).optional(),
    categoryPath: z.array(z.string()).optional(),
    skus: z.array(skuSchema).optional(),
  })
  .passthrough()
const servicesSchema = z
  .object({
    serviceCommitments: z.array(pairSchema).optional(),
    shipping: shippingSchema.nullable().optional(),
  })
  .passthrough()
const pictureSchema = z
  .object({
    image: z
      .object({
        group: z.string().optional(),
        position: z.number().optional(),
        skuId: z.string().optional(),
        assetId: z.string().optional(),
        image_path: z.string().nullable().optional(),
        description: z.string().optional(),
      })
      .passthrough(),
  })
  .passthrough()
const dynamicSchema = z.object({ skuId: z.string(), price: z.string().optional() }).passthrough()
const captureSchema = z.object({ detailNote: z.string().optional() }).passthrough()

const PLACEHOLDER = '暂未进行AI训练'

/** 关闭某个资料区时，同时移除整理提示词中依赖该资料的要求。 */
function merchandiseTrainingCue({ services, shipping }: MerchandiseTrainingBlock2) {
  const intro = [
    '基础属性',
    services && '服务承诺',
    shipping && '运费模板',
    'SKU 列表',
    '主图、详情页图片和 SKU 图片的文字说明及补充说明',
  ]
    .filter(Boolean)
    .join('、')
  const restricted = [
    '型号',
    '尺寸',
    '材质',
    '价格',
    services && '发货时效',
    shipping && '运费规则',
    '标配清单',
  ]
    .filter(Boolean)
    .join('、')
  const topics = [services && '发货与退换', shipping && '配送'].filter(Boolean)
  return `你是一名资深电商 AI 客服知识库架构师。请根据我提供的【商品 JSON 数据】（含${intro}），将其提炼并编写为一份可直接用于 AI 客服检索与回复的《商品客服知识库（实战版）》。

### 核心编写原则
1. **100% 忠于原始数据**：所有${restricted}必须严格提取自 JSON，严禁凭空编造未提及的参数、兼容型号或安装步骤。
2. **结构化便于检索**：规格选型区必须逐条列出全部 SKU，明确 SKU ID、适配范围与核心结构特征，方便 AI 客服精准匹配、防止发错货。
3. **图片引用**：引用图片时使用 JSON 的 imageName，SKU 关联同时核对 skuId。
4. **实战化客服话术**：FAQ 回复需自然、简洁、口语化（如称呼“亲”），直击买家最常问的${['选型', '通用性', '配件', '尺寸', ...topics].join('、')}问题。
5. **主动排雷与风控意识**：
   - 自动排查数据中的风险点或矛盾点（例如：属性写“无品牌”但图片宣称“原装/品牌”、涉及切割/改装/专业安装但缺少教程、部分 SKU 名称高度相似容易拍错等）。
   - 将高风险场景写入【客服红线与转人工触发条件】，明确“严禁行为”和“安全转人工话术”。
   - 将缺失、模糊或存在口径冲突的信息，汇总到【商家待补充核实清单】。

### 严格按以下格式与六个板块输出（保留分隔线，不要输出多余开场白或解释）：

==================================================
{商品简称} 客服知识库（实战版）
==================================================

【一、商品核心档案】
- 商品名称：{提炼清晰的商品全称及包含的主要类型}
- 商品 ID：{productId}
- {核心属性1}：{提炼自 attributes / 图文}
- {核心属性2}：{材质、工艺、等级等}
- 标配清单：{提炼自图文/说明，如无明确标注则写“以实际规格为准”并在第六部分提醒核实}${services ? '\n- 发货与售后：{提炼自 serviceCommitments}' : ''}${shipping ? '\n- 运费规则：{精简汇总 shipping 中的包邮区、收费区规则、不发货区}' : ''}

--------------------------------------------------

【二、规格与选型对照表（核心检索区）】
选型总原则：{一句话总结防拍错核心原则}

1. 规格：{spec}
  - SKU ID：{skuId}
  - 参考价格：{price}元
  - 适配范围/对象：{提取适配型号或适用场景}
  - 结构特征/要点：{提取尺寸、接口、版本差异等关键识别点}
（按此格式完整列出全部 SKU，不可遗漏）

--------------------------------------------------

【三、核心卖点与实用参数】
- {卖点/参数标题}：{提炼自 attributes、carousel、detail 的客观事实与实用参数，去掉空洞营销词}
（列出 3~6 条）

--------------------------------------------------

【四、高频问答（FAQ 实战话术）】
（结合商品特性，编写 5~8 组买家最高频的 Q&A，覆盖${['选型指导', '是否通用', '配件清单', '尺寸/使用注意', ...topics].join('、')}等）

Q：{买家常见提问}
A：{可直接发送给买家的标准客服话术}

--------------------------------------------------

【五、客服红线与转人工触发条件】
（列出 3~5 个易引发客诉、违规或 AI 易产生幻觉的高危场景）

1. 触发场景：{如：品牌/正品口径、复杂安装指导${services ? '、改装后退换纠纷' : ''}等}
  - 严禁行为：{明确禁止 AI 做的事}
  - 安全话术：{温和且合规的转人工话术}（转人工）

--------------------------------------------------

【六、商家待补充核实清单（内部专用，不对外回复）】
（列出 3~5 条发现的数据缺口、口径矛盾或建议商家补充的资料，如品牌话术${services ? '、质保期' : ''}、易混 SKU 区分、安装视频等）
1. {问题分类}：{具体问题描述与建议}

### 待处理的商品 JSON 如下：
`
}

/** 调用方从原始资料视图投影出的最小来源；removed/updatedAt 只用于挑选当前版本。 */
export interface MerchandiseTrainingOrigin {
  json: string
  removed: boolean
  updatedAt: number
}

/**
 * 已审核的图片训练说明：imagePath → 描述。
 * 说明单独存在知识条目（entries）里，不写回原始图片来源，因此训练输入需要显式合并。
 */
export type MerchandiseTrainingDescriptions = Record<string, string>

export interface MerchandiseTrainingEntry {
  productId: string
  title: string
  merchantCode: string
  description: string
  attributes: { name: string; value: string }[]
  categoryPath: string[]
  serviceCommitments?: { name: string; value: string }[]
  shipping?: {
    templateName: string | null
    freeRegions: string[] | null
    paidRules: { regions: string[]; ruleText: string }[] | null
    excludedRegions: string[] | null
  } | null
  carousel: MerchandiseTrainingPicture[]
  detail: MerchandiseTrainingPicture[]
  unclassifiedImages?: MerchandiseTrainingPicture[]
  sku: (MerchandiseTrainingPicture & { skuId: string; spec: string; price: string })[]
  notes: string
}

interface MerchandiseTrainingPicture {
  image: string
  imageName: string
  assetId?: string
  text: string
}

type DecodedOrigin = MerchandiseTrainingOrigin & { obj: Record<string, unknown> }
type Shipping = z.infer<typeof shippingSchema>

function decodeObject(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text)
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

/** 占位或空描述不进入训练文本，避免把「暂未进行AI训练」当成图片说明。 */
function descriptionWordingText(value: string | undefined): string {
  const text = value?.trim() ?? ''
  return text && text !== PLACEHOLDER ? text : ''
}

function tidyShipping(shipping: Shipping | null | undefined) {
  if (!shipping) return null
  return {
    templateName: shipping.templateName ?? null,
    freeRegions: shipping.freeRegions ?? null,
    paidRules: shipping.paidRules ?? null,
    excludedRegions: shipping.excludedRegions ?? null,
  }
}

/**
 * 从多份平台来源构建训练输入 JSON 字符串；没有可用的静态资料时返回 null，
 * 由界面明确提示「暂无可用原始资料」，而不是显示空壳 JSON。
 */
export function assembleMerchandiseTrainingEntry(
  sources: MerchandiseTrainingOrigin[],
  descriptions: MerchandiseTrainingDescriptions = {},
  sections: MerchandiseTrainingBlock2 = fallbackDefaultMerchandiseTrainingBlock,
): string | null {
  // 当前版本优先（未移除在前），同一资料按更新时间取最新，历史版本仅在缺少当前版本时兜底。
  const parsed: DecodedOrigin[] = sources
    .flatMap((source) => {
      const obj = decodeObject(source.json)
      return obj ? [{ ...source, obj }] : []
    })
    .sort((a, b) => Number(a.removed) - Number(b.removed) || b.updatedAt - a.updatedAt)

  let staticPayload: z.infer<typeof staticSchema> | null = null
  let services: z.infer<typeof servicesSchema> | null = null
  let notes = ''
  const pictureChart = new Map<string, NonNullable<z.infer<typeof pictureSchema>['image']>>()
  const prices = new Map<string, string>()

  for (const item of parsed) {
    if ('image' in item.obj) {
      const decodedPicture = pictureSchema.safeParse(item.obj)
      if (decodedPicture.success) {
        const image = decodedPicture.data.image
        const key = `${image.group ?? ''}:${image.skuId ?? ''}:${image.position ?? 0}`
        if (!pictureChart.has(key)) pictureChart.set(key, image)
      }
      continue
    }
    if ('serviceCommitments' in item.obj || 'shipping' in item.obj) {
      if (!services) {
        const decodedServices = servicesSchema.safeParse(item.obj)
        if (decodedServices.success) services = decodedServices.data
      }
      continue
    }
    if ('skuId' in item.obj && 'price' in item.obj) {
      const decodedDynamic = dynamicSchema.safeParse(item.obj)
      if (decodedDynamic.success && !prices.has(decodedDynamic.data.skuId))
        prices.set(decodedDynamic.data.skuId, decodedDynamic.data.price ?? '')
      continue
    }
    if ('title' in item.obj && 'productId' in item.obj) {
      if (!staticPayload) {
        const decodedStatic = staticSchema.safeParse(item.obj)
        if (decodedStatic.success) staticPayload = decodedStatic.data
      }
      continue
    }
    if ('detailNote' in item.obj) {
      const decodedCapture = captureSchema.safeParse(item.obj)
      if (decodedCapture.success && !notes) notes = decodedCapture.data.detailNote ?? ''
    }
  }

  if (!staticPayload) return null

  const images = [...pictureChart.values()]
  // 优先用数据库里已审核的图片说明补全 text；来源自带的 description 作为兜底。
  const wordingTextFor = (imagePath: string | null | undefined, fallback: string | undefined) =>
    descriptionWordingText(imagePath ? descriptions[imagePath] : undefined) ||
    descriptionWordingText(fallback)
  const groupPicture = (group: string) =>
    images
      .flatMap((image) =>
        image.group === group && image.image_path
          ? [
              {
                image: image.image_path,
                imageName: productImageName(group, image.position),
                ...(image.assetId ? { assetId: image.assetId } : {}),
                position: image.position ?? 0,
                skuId: image.skuId ?? '',
                text: wordingTextFor(image.image_path, image.description),
              },
            ]
          : [],
      )
      .sort((a, b) => a.position - b.position)

  const trainingPictures = (group: string): MerchandiseTrainingPicture[] =>
    groupPicture(group).map(({ image, imageName, assetId, text }) => ({
      image,
      imageName,
      ...(assetId ? { assetId } : {}),
      text,
    }))
  const carousel = trainingPictures('carousel')
  const detail = trainingPictures('detail')
  const unclassifiedImages = trainingPictures('unknown')

  const skuPicture = images
    .filter((image) => image.group === 'sku' && image.image_path)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
  const skuOrigin = staticPayload.skus?.length
    ? staticPayload.skus.map((sku) => ({
        skuId: sku.skuId,
        specs: sku.specs ?? [],
      }))
    : [...new Set(skuPicture.flatMap((image) => (image.skuId ? [image.skuId] : [])))].map(
        (skuId) => ({ skuId, specs: [] as { name: string; value: string }[] }),
      )
  const sku = skuOrigin.map((row) => {
    const match = skuPicture.find((image) => image.skuId === row.skuId && image.image_path)
    const spec = row.specs
      .map((item) => item.value.trim())
      .filter(Boolean)
      .join('/')
    return {
      skuId: row.skuId,
      image: match?.image_path ?? '',
      imageName: match ? productImageName('sku', match.position) : '',
      ...(match?.assetId ? { assetId: match.assetId } : {}),
      spec,
      price: prices.get(row.skuId) ?? '',
      text: wordingTextFor(match?.image_path, match?.description),
    }
  })

  const input: MerchandiseTrainingEntry = {
    productId: staticPayload.productId,
    title: staticPayload.title,
    merchantCode: staticPayload.merchantCode ?? '',
    description: staticPayload.description ?? '',
    attributes: staticPayload.attributes ?? [],
    categoryPath: staticPayload.categoryPath ?? [],
    ...(sections.services && { serviceCommitments: services?.serviceCommitments ?? [] }),
    ...(sections.shipping && { shipping: tidyShipping(services?.shipping) }),
    carousel,
    detail,
    ...(unclassifiedImages.length ? { unclassifiedImages } : {}),
    sku,
    notes,
  }
  return JSON.stringify(input, null, 2)
}

export function assembleMerchandiseTrainingFrame(
  sources: MerchandiseTrainingOrigin[],
  descriptions: MerchandiseTrainingDescriptions,
  sections: MerchandiseTrainingBlock2,
) {
  const json = assembleMerchandiseTrainingEntry(sources, descriptions, sections)
  return json ? `${merchandiseTrainingCue(sections)}\n${json}` : ''
}
