import { createApp } from 'vue'
import { shopTagTokenKey } from '../shared/platform/shopLabels'
import { createPinia } from 'pinia'
import ElementPlus, { ElMessage } from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import App from './App.vue'
import router from './router'
import { installPaneDrag } from '../shared/platform/paneDrag'
import { installPictureSpare } from '../shared/platform/picture'
import { provideServices } from './services'
import { useEngineShop } from '../shared/state/engine'
import { getDesktop } from '@/shared/platform/desktop'
import { installExpertiseNavigation } from './expertiseNavigation'
import { buildCrewService, crewServiceTokenKey } from '@/modules/account'
import { chargingTransportTokenKey } from '@/modules/billing'
import { platformStudyTransportTokenKey } from '@/modules/knowledge'
import { platformPurchaseTransportTokenKey } from '@/modules/shops'
import { unwrapHostedBusinessReplyBack } from '../shared/platform/hostedBusiness'
import '../styles/index.css'

const discardDrag = installPaneDrag()
const discardPicture = installPictureSpare()
const app = createApp(App)
app.use(createPinia())
app.use(ElementPlus, { locale: zhCn })
app.use(router)
provideServices(app)
const runtime = useEngineShop()
app.provide(
  shopTagTokenKey,
  (id, fallback) => runtime.snapshot.stores.find((s) => s.id === id)?.note?.trim() || fallback,
)
const desktop = getDesktop()
let workbenchTicket = 0
const discardConfigurationNavigation = desktop.isConfigurationWindow
  ? undefined
  : desktop.onConfigurationWorkbench?.((request) => {
      const ticket = ++workbenchTicket
      void (async () => {
        const inWorkbench = () =>
          router.currentRoute.value.matched.some((record) => record.path === '/')
        if (!inWorkbench()) await router.push('/')
        if (ticket !== workbenchTicket) return
        if (!inWorkbench() || request.workspaceId !== runtime.snapshot.workspaceId)
          throw Error('无法切回主工作台，请完成当前操作后重试')
        runtime.configurationWorkbenchRequest = request
      })().catch(() => {
        if (ticket === workbenchTicket) ElMessage.error('无法切回主工作台，请完成当前操作后重试')
      })
    })
const discardExpertiseNavigation = installExpertiseNavigation(
  desktop.knowledge,
  router,
  runtime,
  (message) => {
    runtime.error = message
  },
)
if (desktop.isElectron && desktop.platformLearning)
  app.provide(platformStudyTransportTokenKey, desktop.platformLearning)
if (desktop.isElectron && desktop.platformOrderRequest)
  app.provide(platformPurchaseTransportTokenKey, { request: desktop.platformOrderRequest })
if (desktop.isElectron && desktop.managedBusinessRequest) {
  const request = desktop.managedBusinessRequest
  app.provide(
    crewServiceTokenKey,
    buildCrewService(async ({ path, method, body }) => {
      const workspaceId = runtime.snapshot.workspaceId
      const result = await request({ workspaceId, request: { endpoint: path, method, body } })
      if (workspaceId !== runtime.snapshot.workspaceId) throw new Error('工作区已切换，请刷新')
      return unwrapHostedBusinessReplyBack(result)
    }),
  )
  app.provide(chargingTransportTokenKey, {
    async request(method, path, body) {
      const workspaceId = runtime.snapshot.workspaceId
      const result = await request({
        workspaceId,
        request: { endpoint: path.replace('/api/client', ''), method, body },
      })
      if (workspaceId !== runtime.snapshot.workspaceId) throw new Error('工作区已切换，请刷新')
      return unwrapHostedBusinessReplyBack(result)
    },
    async openCheckout(url) {
      if (!desktop.openManagedCheckout) throw new Error('支付页面入口未接入')
      await desktop.openManagedCheckout({ workspaceId: runtime.snapshot.workspaceId, url })
    },
  })
}
runtime.start()

// 有界错误缓冲供故障定位和冒烟断言使用，避免长时间运行无限增长。
app.config.errorHandler = (error, instance, info) => {
  const err = error instanceof Error ? error : new Error(String(error))
  const errors = (window.__vueErrors ??= [])
  errors.push({
    message: err.message,
    component: instance?.$options.name ?? 'unknown',
    info,
    stack: err.stack ?? '',
  })
  if (errors.length > 50) errors.shift()
  console.error(err)
}
app.mount('#app')

if (import.meta.hot)
  import.meta.hot.dispose(() => {
    discardDrag()
    discardPicture()
    runtime.dispose()
    discardExpertiseNavigation()
    workbenchTicket++
    discardConfigurationNavigation?.()
    app.unmount()
  })
