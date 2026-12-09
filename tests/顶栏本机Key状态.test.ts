import { mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { createPinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { capsuleStateLabel, capsuleStateTone, deriveSidebarBalance } from '../src/app/sidebarFooter'
import type { HostedMode } from '../src/shared/contracts/hosted'

// 快照由本机桥提供；这里只给一个空实现，让运行时快照处于「本机 Key」默认来源。
vi.mock('@/shared/platform/backend', () => ({ getBackendRelay: () => ({}) }))

const origin = {
  apiOrigin: 'https://api.example.com',
  portalOrigin: 'https://account.example.com',
}

function hosted(overrides: Partial<HostedMode> = {}): HostedMode {
  return {
    active: { mode: 'local', ...origin },
    configured: { mode: 'local', ...origin },
    restartRequired: false,
    session: { status: 'signed_out', account: null, expiresAt: null, login: null, message: null },
    ...overrides,
  }
}

function stateOf(managed: HostedMode) {
  return deriveSidebarBalance({ available: true, workspaceId: 'ws-1', loading: false, managed })
}

it('本机 Key 生效时顶栏显示「本机 Key」，不能退化成未登录', () => {
  const balance = stateOf(hosted())
  expect(balance.state).toBe('local')
  expect(capsuleStateLabel(balance.state)).toBe('本机 Key')
  expect(capsuleStateTone(balance.state)).toBe('muted')
  expect(capsuleStateLabel(balance.state)).not.toBe('未登录')
})

it('托管账号未登录仍显示未登录，与重启提示分开', () => {
  const loggedOut = stateOf(
    hosted({ active: { mode: 'managed', ...origin }, configured: { mode: 'managed', ...origin } }),
  )
  expect(capsuleStateLabel(loggedOut.state)).toBe('未登录')
  expect(capsuleStateTone(loggedOut.state)).toBe('warn')

  const restarting = stateOf(hosted({ restartRequired: true }))
  expect(capsuleStateLabel(restarting.state)).toBe('待重启')
})

it('托管已登录时胶囊显示已连接，其余状态各有明确文案', () => {
  const ready = stateOf(
    hosted({
      active: { mode: 'managed', ...origin },
      configured: { mode: 'managed', ...origin },
      session: {
        status: 'signed_in',
        account: {
          userId: 1,
          displayName: '测试账号',
          trial: { limit: 100, used: 10, reserved: 0, remaining: 90, expiresAt: 0 },
        },
        expiresAt: null,
        login: null,
        message: null,
      },
    }),
  )
  expect(capsuleStateLabel(ready.state)).toBe('已连接')
  expect(capsuleStateTone(ready.state)).toBe('ok')
  expect(capsuleStateLabel('loading')).toBe('读取中')
  expect(capsuleStateLabel('unknown')).toBe('待核对')
})

it('胶囊按钮在本机 Key 模式下显示来源，点击后请求打开自有 API 设置', async () => {
  const TopComputeCapsule = (await import('../src/app/components/TopComputeCapsule.vue')).default
  const wrapper = mount(TopComputeCapsule, {
    props: { open: false },
    global: { plugins: [createPinia(), ElementPlus] },
  })
  const trigger = wrapper.get('.topComputeTrigger')
  expect(trigger.text()).toBe('本机 Key')
  expect(trigger.attributes('aria-label')).toBe('当前使用本机 Key，点击打开自有 API 设置')
  await trigger.trigger('click')
  expect(wrapper.emitted('login')).toEqual([[true]])
})
