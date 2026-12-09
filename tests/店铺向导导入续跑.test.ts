import { enableAutoUnmount, mount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import ShopOnboardingGuide from '../src/modules/shops/components/OutletOnboardingGuide.vue'

const { setup, run } = vi.hoisted(() => ({ setup: vi.fn(), run: vi.fn() }))
vi.mock('@/modules/shops/setupShop', () => ({ useOutletSetupShop: setup }))
vi.mock('@/shared/state/engine', () => ({ useEngineShop: () => ({ snapshot: {}, run }) }))
vi.mock('vue-router', () => ({ useRouter: () => ({}) }))

enableAutoUnmount(afterEach)

it.each(['collect', 'import'])('为当前店铺暂停的 %s 任务提供继续入口', async (kind) => {
  const onboarding = reactive({
    jobId: 'saved-job',
    job: {
      id: 'saved-job',
      storeId: 'shop',
      kind,
      status: 'paused',
      checkpoint: {},
      progress: { completed: 12, total: 27 },
      error: '上次导入中断，进度已保存。',
    },
    selected: [],
    percent: 44,
    resume: vi.fn(),
  })
  setup.mockReturnValue({
    storeId: 'shop',
    onboardingPhase: 'import',
    onboardingIndex: 1,
    onboarding,
  })
  const wrapper = mount(ShopOnboardingGuide, {
    global: {
      stubs: {
        InitialProductLearning: { template: '<div><slot /></div>' },
        ShopWizardSteps: true,
        LearningRateLimitWait: true,
        AppActionButton: { template: '<button><slot /></button>' },
        ElButton: { template: '<button><slot /></button>' },
        ElAlert: true,
      },
    },
  })
  const restartButton = () =>
    wrapper.findAll('button').find((button) => button.text() === '继续导入')
  expect(wrapper.get('[role="progressbar"]').attributes('aria-valuenow')).toBe('44')
  expect(wrapper.text()).toContain('已处理 12 / 27')
  expect(wrapper.text()).toContain(onboarding.job.error)
  expect(wrapper.text()).not.toContain('验证页')
  await restartButton()!.trigger('click')
  expect(onboarding.resume).toHaveBeenCalledOnce()

  onboarding.job.storeId = 'other-shop'
  await nextTick()
  expect(restartButton()).toBeUndefined()
  onboarding.job.storeId = 'shop'
  onboarding.job.status = 'running'
  await nextTick()
  expect(restartButton()).toBeUndefined()
})

it.each([
  ['xianyu', '打开闲鱼验证页', '闲鱼要求人工验证，请在店铺页面完成后重试'],
  ['pdd-web', '打开拼多多验证页', '平台需要人工验证，请在拼多多窗口完成后手动重试'],
])('为 %s 打开当前店铺的验证页，同时保留手动继续', async (platform, label, error) => {
  run.mockClear().mockResolvedValue({ status: 'ok' })
  const resume = vi.fn()
  const onboarding = reactive({
    jobId: 'paused-job',
    job: {
      id: 'paused-job',
      storeId: 'shop',
      kind: 'collect',
      status: 'paused',
      checkpoint: {},
      progress: { completed: 0, total: 12 },
      error,
    },
    selected: [],
    percent: 0,
    resume,
  })
  setup.mockReturnValue({
    shop: { platform },
    storeId: 'shop',
    onboardingPhase: 'import',
    onboardingIndex: 1,
    onboarding,
  })
  const wrapper = mount(ShopOnboardingGuide, {
    global: {
      stubs: {
        InitialProductLearning: { template: '<div><slot /></div>' },
        ShopWizardSteps: true,
        AppActionButton: { template: '<button><slot /></button>' },
        ElButton: { template: '<button><slot /></button>' },
        ElAlert: true,
      },
    },
  })
  await wrapper
    .findAll('button')
    .find((button) => button.text() === label)!
    .trigger('click')
  expect(run).toHaveBeenCalledOnce()
  expect(run).toHaveBeenCalledWith({
    action: 'open-store-verification',
    storeId: 'shop',
    values: { jobId: 'paused-job' },
  })
  expect(resume).not.toHaveBeenCalled()
  await wrapper
    .findAll('button')
    .find((button) => button.text() === '继续导入')!
    .trigger('click')
  expect(resume).toHaveBeenCalledOnce()
})
