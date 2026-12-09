import { enableAutoUnmount, mount } from '@vue/test-utils'
import { ElDropdownItem } from 'element-plus'
import { afterEach, expect, it } from 'vitest'
import StoreSidebarCard from '../src/modules/shops/components/ShopSidebarCard.vue'
import { shopSchema } from '@/shared/contracts/backend'
import { simPlatformId } from '@/shared/contracts/simulation'

enableAutoUnmount(afterEach)

const shop = shopSchema.parse({
  id: 'shop-1',
  storeName: '测试店铺',
  platform: 'pdd-web',
  aiEnabled: false,
  runtime: { open: true, online: true },
})

it('在线但身份未确认时仍提示点击登录，认证后显示已登录', async () => {
  const wrapper = mount(StoreSidebarCard, { props: { shop } })
  const card = wrapper.get('.storeSidebarCard')
  expect(card.attributes('title')).toBe('点击登录')
  expect(card.attributes('aria-label')).toBe('点击登录测试店铺')
  expect(wrapper.get('.storeStatus').text()).toBe('在线')
  expect(wrapper.find('.storeStatusRow img').exists()).toBe(false)
  expect(wrapper.get('.platformLogo').attributes('alt')).toBe('拼多多')
  expect(wrapper.get('.storeLogin').text()).toBe('点击登录')
  await wrapper.get('.storeLogin').trigger('click')
  expect(wrapper.emitted('open')).toHaveLength(1)

  await wrapper.setProps({ shop: { ...shop, runtime: { ...shop.runtime, authenticated: true } } })
  expect(card.attributes('title')).toBeUndefined()
  expect(card.attributes('aria-label')).toBe('打开测试店铺工作台')
  expect(wrapper.get('.storeStatus + .storeLogin').text()).toBe('已登录')
  expect(wrapper.get('.platformLogo').attributes('alt')).toBe('拼多多')

  await wrapper.setProps({ shop })
  expect(wrapper.get('.storeLogin').text()).toBe('点击登录')
  expect(wrapper.find('.storeStatusRow img').exists()).toBe(false)
})

it('本机模拟店铺可以打开工作台', () => {
  const wrapper = mount(StoreSidebarCard, {
    props: { shop: { ...shop, platform: simPlatformId } },
  })
  expect(wrapper.get('.storeSidebarCard').attributes('aria-label')).toBe('打开测试店铺工作台')
  expect(wrapper.find('.storeLogin').exists()).toBe(false)
})

it('闲鱼店铺退出后禁用后台入口，重新认证后恢复', async () => {
  const xianyu = { ...shop, platform: 'xianyu' }
  const loggedOut = { open: false, online: false, authenticated: false }
  const wrapper = mount(StoreSidebarCard, { props: { shop: { ...xianyu, runtime: loggedOut } } })
  const menuItem = (command: string) =>
    wrapper.findAllComponents(ElDropdownItem).find((item) => item.props('command') === command)!
  expect(menuItem('close').text()).toBe('关闭并退出登录')
  expect(menuItem('backend').props('disabled')).toBe(true)
  await wrapper.setProps({ shop: { ...xianyu, runtime: { ...shop.runtime, authenticated: true } } })
  expect(menuItem('backend').props('disabled')).toBe(false)
})
