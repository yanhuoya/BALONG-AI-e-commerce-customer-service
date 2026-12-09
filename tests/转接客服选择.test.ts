import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, expect, it } from 'vitest'
import ReceptionRulesPanel from '../src/modules/reception/components/ReceptionRuleSetBoard.vue'
import type { PlatformActionShopFacts } from '../src/shared/contracts/platformAction'

enableAutoUnmount(afterEach)

it('只允许保存当前店铺可转接的客服，在线状态未知仍可按平台名单选择', async () => {
  const facts: PlatformActionShopFacts = {
    storeId: 'shop',
    storeName: '测试店铺',
    accountId: 'merchant',
    observedAt: Date.now(),
    capabilities: [],
    buyers: [],
    orders: [],
    agents: [
      { agentId: 'valid', name: '客服甲', online: null, canTransfer: true },
      { agentId: 'offline', name: '客服乙', online: false },
    ],
  }
  const wrapper = mount(ReceptionRulesPanel, {
    props: {
      workspaceId: 'workspace',
      storeId: 'shop',
      trigger: 'transfer-request',
      transferDialog: true,
      snapshot: {
        workspaceId: 'workspace',
        rules: [],
        runs: [],
        error: '',
        facts: [
          facts,
          {
            ...facts,
            storeId: 'other',
            agents: [{ agentId: 'other', name: '其他店客服', online: true }],
          },
        ],
      },
    },
  })
  expect(wrapper.get('button[type="submit"]').attributes()).toHaveProperty('disabled')
  expect(wrapper.find('option[value="other"]').exists()).toBe(false)
  expect(wrapper.get('option[value="offline"]').attributes()).toHaveProperty('disabled')
  expect(wrapper.get('option[value="valid"]').text()).toContain('平台可转接')
  await wrapper.get('select').setValue('valid')
  await wrapper.get('input[type="checkbox"]').setValue(true)
  await wrapper.get('form').trigger('submit')
  expect(wrapper.emitted('command')?.[0]?.[0]).toMatchObject({
    type: 'save-rule',
    workspaceId: 'workspace',
    rule: {
      storeId: 'shop',
      trigger: 'transfer-request',
      enabled: true,
      actions: [{ kind: 'transfer', agentId: 'valid' }],
    },
  })
})
