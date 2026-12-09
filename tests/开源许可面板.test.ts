import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import LicenseRosterBoard from '../src/modules/legal/components/LicenseRosterBoard.vue'

enableAutoUnmount(afterEach)

/** 组件在 onMounted 里动态 import 许可数据集，挂载后要等 chunk 落位才能断言。 */
async function mountBoard() {
  const wrapper = mount(LicenseRosterBoard, { global: { plugins: [ElementPlus] } })
  await vi.waitFor(
    () => {
      if (!wrapper.find('.licenseItem').exists()) throw new Error('许可数据集尚未载入')
    },
    { timeout: 15_000, interval: 50 },
  )
  return wrapper
}

describe('开源许可面板', () => {
  it('载入真实数据集后按分组列出条目并默认展示本项目许可', async () => {
    const wrapper = await mountBoard()
    const overview = wrapper.find('.licenseOverview').text()
    expect(overview).toContain('个 npm 依赖')
    expect(overview).toContain('类许可')
    const groups = wrapper.findAll('.licenseGroupLabel').map((node) => node.text())
    expect(groups.length).toBeGreaterThanOrEqual(3)
    expect(groups[0]).toContain('本项目')
    expect(wrapper.find('.licenseDetail h2').text()).toBe('LICENSE')
    expect(wrapper.find('.licenseText').text()).toContain('Apache License')
  })

  it('选中依赖后右侧切换到该组件的许可原文', async () => {
    const wrapper = await mountBoard()
    const target = wrapper
      .findAll('.licenseItem')
      .find((node) => node.find('.licenseItemTitle').text() === 'zod')
    expect(target).toBeTruthy()
    await target!.trigger('click')
    expect(wrapper.find('.licenseDetail h2').text()).toBe('zod')
    expect(wrapper.find('.licenseText').text()).toContain('MIT License')
  })

  it('搜索只保留命中的组件，清空后恢复既有条目', async () => {
    const wrapper = await mountBoard()
    const total = wrapper.findAll('.licenseItem').length
    await wrapper.find('input').setValue('zod')
    const titles = wrapper.findAll('.licenseItemTitle').map((node) => node.text())
    expect(titles).toContain('zod')
    expect(titles.length).toBeLessThan(total)
    await wrapper.find('input').setValue('')
    expect(wrapper.findAll('.licenseItem')).toHaveLength(total)
  })

  it('搜不到结果时给出空态提示而不是空白面板', async () => {
    const wrapper = await mountBoard()
    await wrapper.find('input').setValue('这个组件不存在')
    expect(wrapper.find('.licenseEmpty').exists()).toBe(true)
  })
})
