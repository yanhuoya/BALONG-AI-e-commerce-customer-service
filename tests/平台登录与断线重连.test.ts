// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AiModeReinstate, type AiReinstateShop } from '../electron/aiModeReinstate'
import { SimHub } from '../electron/simHub'
import { buildSimKeeperMaker } from '../electron/simKeeper'
import { ShopAiPreferences, type ShopAiIdentityMark } from '../electron/shopAiPreferences'
import { XianyuConnector } from '../electron/xianyu/connector'

const identity = { platform: 'pdd-web', mallId: 'mall', customerServiceId: 'agent' }
let directory: string
beforeEach(() => {
  mkdirSync('.local/test', { recursive: true })
  directory = mkdtempSync(join('.local', 'test', 'reconnect-'))
})
afterEach(() => rmSync(directory, { recursive: true, force: true }))

it('闲鱼使用已核实的卖家身份记住并恢复接待，换账号后停止旧店 AI', async () => {
  let balongPreferences = new ShopAiPreferences(directory)
  const balongShop = {
    id: 'balong-xianyu-store',
    platform: 'xianyu',
    aiEnabled: false,
    mallId: '',
    customerServiceId: '',
  }
  let balongVendor = '14725'
  const balongConnector = new XianyuConnector({
    store: balongShop,
    bridge: {
      async invoke(balongAction, balongArgs) {
        if (balongAction === 'cookieValue')
          return { found: true, value: balongArgs?.name === 'unb' ? balongVendor : '测试卖家' }
        if (balongAction === 'readiness') return { chatAreaPresent: true }
        throw Error(balongAction)
      },
    },
  })
  const balongOccasion2: Promise<void>[] = []
  const balongOnOccasion = vi.fn((balongOccasion: { type: string }) => {
    if (balongOccasion.type === 'shop:account_changed') balongShop.aiEnabled = false
    balongOccasion2.push(balongReinstate.event(balongOccasion))
  })
  const balongKeeper = buildSimKeeperMaker(
    () => ({ stateOf: () => ({ open: true, online: true }), open: async () => undefined }),
    new SimHub({ file: join(directory, 'balong-sim.json') }),
    {
      identityFor: () => balongConnector.readIdentity(),
      authenticatedFor: () => balongConnector.authenticated(),
    },
  )({
    registry: {
      get: () => balongShop,
      update: (_balongId: string, balongPatch: object) => Object.assign(balongShop, balongPatch),
    },
    onEvent: balongOnOccasion,
  })
  const balongExecute = vi.fn(async (balongCommand: { values?: Record<string, unknown> }) => {
    balongShop.aiEnabled = balongCommand.values?.enabled === true
  })
  const balongBuildReinstate = () =>
    new AiModeReinstate({
      preferences: balongPreferences,
      stores: () => [
        {
          ...balongShop,
          runtime: { open: true, online: true, authenticated: balongConnector.authenticated() },
        },
      ],
      verifyIdentity: async () => {
        const balongIdentityMark = await balongConnector.readIdentity()
        if (
          balongIdentityMark.authenticated !== true ||
          !balongIdentityMark.mallId ||
          !balongIdentityMark.customerServiceId
        )
          return undefined
        return {
          platform: balongShop.platform,
          mallId: balongIdentityMark.mallId,
          customerServiceId: balongIdentityMark.customerServiceId,
        }
      },
      allowed: () => true,
      modelBlocked: () => false,
      execute: balongExecute,
      changed() {},
    })
  let balongReinstate = balongBuildReinstate()
  await expect(balongConnector.ensure()).resolves.toMatchObject({ ok: true })
  await balongKeeper.open(balongShop.id)
  await balongReinstate.userExecute({
    action: 'set-ai',
    storeId: balongShop.id,
    values: { enabled: true },
  })
  expect(balongPreferences.read(balongShop.id)).toEqual({
    platform: 'xianyu',
    mallId: '14725',
    customerServiceId: '14725',
  })
  balongReinstate.dispose()
  balongShop.aiEnabled = false
  balongPreferences = new ShopAiPreferences(directory)
  balongReinstate = balongBuildReinstate()
  await balongReinstate.start()
  expect(balongShop.aiEnabled).toBe(true)
  balongVendor = '14726'
  await balongKeeper.open(balongShop.id)
  await Promise.all(balongOccasion2)
  expect(balongOnOccasion).toHaveBeenCalledWith({
    type: 'shop:account_changed',
    storeId: balongShop.id,
  })
  expect(balongShop).toMatchObject({
    aiEnabled: false,
    mallId: '14726',
    customerServiceId: '14726',
  })
  expect(balongPreferences.read(balongShop.id)?.mallId).toBe('14725')
  expect(balongReinstate.state(balongShop.id)?.status).toBe('failed')
})

function setup() {
  const preferences = new ShopAiPreferences(directory)
  const store: AiReinstateShop = {
    ...identity,
    id: 'shop',
    aiEnabled: false,
    runtime: { open: true, online: false, authenticated: false },
  }
  preferences.enable(store.id, identity)
  const confirmIdentityMark = vi.fn<() => Promise<ShopAiIdentityMark | undefined>>(
    async () => identity,
  )
  const execute = vi.fn(async (command: { action: string; values?: Record<string, unknown> }) => {
    if (command.action === 'set-ai') store.aiEnabled = command.values?.enabled === true
    return { status: 'ok' }
  })
  const restore = new AiModeReinstate({
    preferences,
    stores: () => [store],
    verifyIdentity: confirmIdentityMark,
    allowed: () => true,
    modelBlocked: () => false,
    execute,
    changed() {},
  })
  function login(online: boolean, authenticated: boolean) {
    Object.assign(store.runtime, { online, authenticated })
    return restore.event({ type: 'shop:login_state', storeId: store.id, online, authenticated })
  }
  return { store, restore, verifyIdentity: confirmIdentityMark, execute, login }
}

it('启动不打开上次启用 AI 的店铺，手动登录后才恢复', async () => {
  const { store, restore, execute, verifyIdentity, login } = setup()
  store.runtime.open = false
  await restore.start()
  expect(restore.state(store.id)?.status).toBe('waiting')
  expect(execute).not.toHaveBeenCalled()
  expect(verifyIdentity).not.toHaveBeenCalled()

  await restore.userExecute({ action: 'open-store', storeId: store.id })
  store.runtime.open = true
  await login(true, true)
  expect(execute.mock.calls.map(([command]) => command.action)).toEqual(['open-store', 'set-ai'])
  expect(store.aiEnabled).toBe(true)
})

it('连接恢复后等待登录与新鲜身份校验，同一会话只恢复一次', async () => {
  const { store, restore, verifyIdentity: confirmIdentityMark, execute, login } = setup()
  await restore.start()
  await login(true, false)
  expect(restore.state(store.id)?.status).toBe('waiting')
  expect(confirmIdentityMark).not.toHaveBeenCalled()
  expect(execute).not.toHaveBeenCalled()

  await Promise.all([login(true, true), login(true, true)])
  expect(confirmIdentityMark).toHaveBeenCalledTimes(1)
  expect(execute).toHaveBeenCalledTimes(1)
  expect(store.aiEnabled).toBe(true)
  expect(restore.state(store.id)?.status).toBe('restored')
})

it('断线使在途身份核验失效，换账号拒绝恢复，再次用原账号登录可恢复', async () => {
  const { store, restore, verifyIdentity: confirmIdentityMark, execute, login } = setup()
  let finishVerification!: (value: ShopAiIdentityMark) => void
  confirmIdentityMark.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishVerification = resolve
      }),
  )
  await restore.start()
  const pending = login(true, true)
  expect(confirmIdentityMark).toHaveBeenCalledTimes(1)
  await login(false, false)
  finishVerification(identity)
  await pending
  expect(execute.mock.calls.some(([cmd]) => cmd.values?.enabled === true)).toBe(false)

  confirmIdentityMark.mockResolvedValueOnce({ ...identity, customerServiceId: 'other-agent' })
  await login(true, true)
  expect(store.aiEnabled).toBe(false)
  expect(restore.state(store.id)?.status).toBe('failed')
  await login(false, false)
  await login(true, true)
  expect(store.aiEnabled).toBe(true)
  expect(execute.mock.calls.filter(([cmd]) => cmd.values?.enabled === true)).toHaveLength(1)
})
