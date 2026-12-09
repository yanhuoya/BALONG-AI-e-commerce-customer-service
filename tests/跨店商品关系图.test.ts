// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import ExpertiseHeadingPairs from '../src/modules/knowledge/components/ExpertiseHeadingPairs.vue'
import type { buildExpertiseTenant } from '../src/modules/knowledge/keeperService'
import type { ExpertiseMerchandiseCard } from '../src/shared/contracts/expertise'
import type { ExpertiseAskQuery } from '../src/shared/contracts/expertiseTenant'

type TenantQuery = ReturnType<typeof buildExpertiseTenant>['query']

const stores = [
  { id: 'source', storeName: '来源店' },
  { id: 'target', storeName: '目标店' },
]

function card(storeId: string, id: string, canonicalId: string, title: string) {
  return {
    displayTitle: title,
    binding: { storeId, id, productId: id, canonicalId, revision: 1, title },
    canonical: { id: canonicalId, revision: 1, title },
    sourceSummary: {},
  } as ExpertiseMerchandiseCard
}

it('展示已关联和待关联商品，只提交勾选的待关联商品及其 SKU', async () => {
  const shared = card('source', 'shared-source', 'shared', '通用螺丝')
  const source = card('source', 'source-product', 'original', '红色手机支架')
  const target = card('target', 'target-product', 'destination', '红色手机支架')
  const sku = { ...source.binding, id: 'source-sku', revision: 3 }
  const query = vi.fn((request: ExpertiseAskQuery) =>
    request.type === 'detail'
      ? Promise.resolve({ bindings: [source.binding, sku] })
      : Promise.resolve({
          total: 2,
          items:
            request.type !== 'products'
              ? []
              : request.page.storeId === 'source'
                ? [shared, source]
                : [card('target', 'shared-target', 'shared', '螺丝'), target],
        }),
  )
  const associateTitlePairs = vi.fn().mockResolvedValue(undefined)
  const wrapper = mount(ExpertiseHeadingPairs, {
    props: {
      storeId: 'source',
      storeName: '来源店',
      stores,
      client: () => ({ query: query as unknown as TenantQuery, associateTitlePairs }),
      loadAsset: vi.fn(),
    },
    global: { stubs: { ProductChoice: true } },
  })
  await flushPromises()
  expect(wrapper.get('.linked .edge').text()).toBe('已关联')
  expect(wrapper.findAll('input[type=checkbox]')).toHaveLength(1)
  expect(associateTitlePairs).not.toHaveBeenCalled()
  await wrapper.get('input[type=checkbox]').setValue(true)
  await wrapper.get('button.primary').trigger('click')
  await flushPromises()
  expect(associateTitlePairs).toHaveBeenCalledWith('source', 'target', [
    {
      rootBindingId: 'source-product',
      canonicalId: 'destination',
      expectedCanonicalRevision: 1,
      targetBindingId: 'target-product',
      targetBindingRevision: 1,
      bindings: [
        { id: 'source-product', expectedRevision: 1 },
        { id: 'source-sku', expectedRevision: 3 },
      ],
    },
  ])
  expect(wrapper.emitted('linked')).toHaveLength(1)
  wrapper.unmount()
})

it('从商品卡打开时只重读本店当前商品，并跳过并列的标题候选', async () => {
  const product = card('source', 'focus', 'original', '红色手机支架')
  const query = vi.fn((request: Extract<ExpertiseAskQuery, { type: 'products' }>) =>
    Promise.resolve(
      request.page.storeId === 'source'
        ? { total: 1, items: [product] }
        : {
            total: 2,
            items: [
              card('target', 'first', 'first', '红色手机支架'),
              card('target', 'second', 'second', '红色手机支架'),
            ],
          },
    ),
  )
  const wrapper = mount(ExpertiseHeadingPairs, {
    props: {
      storeId: 'source',
      storeName: '来源店',
      product,
      stores,
      client: () => ({ query: query as unknown as TenantQuery, associateTitlePairs: vi.fn() }),
      loadAsset: vi.fn(),
    },
    global: { stubs: { ProductChoice: true, ProductGraph: true } },
  })
  await wrapper.get('.graphToMatches').trigger('click')
  await flushPromises()
  expect(query).toHaveBeenCalledTimes(2)
  expect(query).toHaveBeenCalledWith({
    type: 'products',
    page: { storeId: 'source', productId: 'focus', limit: 1 },
  })
  expect(query).toHaveBeenCalledWith({
    type: 'products',
    page: { storeId: 'target', offset: 0, limit: 100 },
  })
  expect(wrapper.text()).toContain('未找到唯一的相近标题')
  expect(wrapper.find('input[type=checkbox]').exists()).toBe(false)
  wrapper.unmount()
})
