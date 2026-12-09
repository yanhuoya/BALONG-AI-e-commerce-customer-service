import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus, { ElOption, ElSelect } from 'element-plus'
import { createPinia } from 'pinia'
import { nextTick } from 'vue'
import { expect, it, vi } from 'vitest'
import SigninPopup from '../src/modules/settings/components/SigninPopup.vue'
import { modelPresets } from '../src/modules/settings/modelPresets'

vi.mock('@/shared/platform/backend', () => ({ getBackendRelay: () => ({}) }))

/**
 * 弹窗强制 `:z-index="6200"`，Element Plus 下拉默认只到 2000 级，会被遮罩盖住。
 * 这里守住两条：预设必须全部列出；弹窗内每个下拉都带专用 popper class（配 6300 层级）。
 */
async function mountApiPage() {
  const wrapper = mount(SigninPopup, {
    props: { modelValue: true, initialApi: true },
    attachTo: document.body,
    global: { plugins: [createPinia(), ElementPlus] },
  })
  await flushPromises()
  await nextTick()
  return wrapper
}

it('自有 API 页的接口预设列出全部预设与自定义入口', async () => {
  const wrapper = await mountApiPage()
  const selects = wrapper.findAllComponents(ElSelect)
  expect(selects).toHaveLength(2)
  const labels = selects[0]
    .findAllComponents(ElOption)
    .map((option) => String(option.props('label')))
  expect(labels).toEqual([
    ...Object.values(modelPresets).map((preset) => preset.label),
    '自定义 API（任意 OpenAI 兼容）',
  ])
})

it('弹窗内每个下拉都带专用 popper class', async () => {
  const wrapper = await mountApiPage()
  for (const select of wrapper.findAllComponents(ElSelect))
    expect(select.props('popperClass')).toBe('loginDialogSelectPopper')
  // 弹窗内容 teleport 到 body，测试工具的选择器取不到，直接点 DOM 上的「返回 TOK 登录」。
  const back = document.body.querySelector<HTMLElement>('.loginOption.key-option .el-button')
  expect(back).not.toBeNull()
  back!.click()
  await flushPromises()
  await nextTick()
  const hosted = wrapper.findAllComponents(ElSelect)
  expect(hosted.length).toBeGreaterThan(0)
  for (const select of hosted) expect(select.props('popperClass')).toBe('loginDialogSelectPopper')
})
