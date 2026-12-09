import { computed, onScopeDispose, ref, watch, type Ref } from 'vue'
import type { AnswerMerchandise } from '../../shared/contracts/assess'
import { useEngineShop } from '../../shared/state/engine'
import {
  merchandiseSchema,
  bringPreviewSchema,
  type MerchandiseSketch,
} from '@/shared/contracts/backend'
import {
  merchandiseListingSheetSchema,
  setMerchandiseCodesOutcomeSchema,
  type SetMerchandiseCodesEntry,
} from '../../shared/contracts/merchandiseListing'

/** 领域服务负责响应校验和分页转换，组件不直接拼接原始 IPC。 */
export function useMerchandiseService() {
  const runtime = useEngineShop()
  return {
    async list(
      storeId: string,
      page: number,
      options: { pageSize?: number; query?: string; merchantCode?: string } = {},
    ) {
      const limit = options.pageSize ?? 20
      return merchandiseListingSheetSchema.parse(
        (
          await runtime.run({
            action: 'list-products',
            storeId,
            values: {
              offset: (page - 1) * limit,
              limit,
              query: options.query ?? '',
              merchantCode: options.merchantCode ?? '',
            },
          })
        ).data,
      )
    },
    async setCodes(storeId: string, input: SetMerchandiseCodesEntry) {
      return setMerchandiseCodesOutcomeSchema.parse(
        (await runtime.run({ action: 'set-product-codes', storeId, values: { ...input } })).data,
      )
    },
    async save(storeId: string, draft: MerchandiseSketch) {
      return merchandiseSchema.parse(
        (await runtime.run({ action: 'save-product', storeId, values: { ...draft } })).data,
      )
    },
    async preview(storeId: string, csv: string) {
      return bringPreviewSchema.parse(
        (await runtime.run({ action: 'preview-product-import', storeId, values: { csv } })).data,
      )
    },
  }
}

type ListingMerchandiseSummary = AnswerMerchandise & { price?: string }

export function useShopMerchandiseListing(shop: Ref<string>) {
  const runtime = useEngineShop(),
    service = useMerchandiseService()
  const products = ref<ListingMerchandiseSummary[]>([]),
    loading = ref(false),
    error = ref('')
  const workspace = computed(() => runtime.snapshot.workspaceId)
  let sequence = 0
  async function reload() {
    const ticket = ++sequence,
      storeId = shop.value
    products.value = []
    error.value = ''
    loading.value = !!storeId
    if (!storeId) return
    try {
      const rows: ListingMerchandiseSummary[] = []
      let revision = -1
      for (let page = 1; ; page++) {
        const result = await service.list(storeId, page, { pageSize: 200 })
        if (sequence !== ticket) return
        if (revision !== -1 && revision !== result.revision)
          throw new Error('商品目录已更新，请刷新重试')
        revision = result.revision
        for (const row of result.items) {
          if (row.storeId !== storeId || !row.productId) continue
          const prices = new Set(row.platformDetail?.skus.map((sku) => sku.price))
          const price = prices.size === 1 ? [...prices][0] : undefined
          rows.push({
            productId: row.productId,
            title: row.title,
            imageUrl: row.platformDetail?.images[0],
            price: price && /^\d+(\.\d+)?$/.test(price) ? '¥' + price : price,
          })
        }
        if (page * 200 >= result.total) break
      }
      products.value = rows
    } catch (e) {
      if (sequence === ticket) error.value = e instanceof Error ? e.message : '商品目录读取失败'
    } finally {
      if (sequence === ticket) loading.value = false
    }
  }
  watch([shop, workspace, () => runtime.snapshot.products.revision], reload, { immediate: true })
  onScopeDispose(() => {
    sequence++
  })
  return { products, loading, error, reload }
}
