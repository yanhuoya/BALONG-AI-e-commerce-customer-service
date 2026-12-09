import { createRouter, createWebHashHistory } from 'vue-router'
import type { RouteRecordRaw } from 'vue-router'
import { alertTicketsName, conversationRecordsName, productName } from '../shared/label'

/**
 * 路由表按原始应用还原使用 hash 模式，便于 Electron file:// 直接加载。
 * 页面路由本身不做登录守卫；真实能力由主进程的受信窗口、工作区租约、
 * 业务命令白名单和平台适配器校验，未接通能力必须明确提示。
 */
export const routes: RouteRecordRaw[] = [
  { path: '/storeSync', alias: '/store-sync', redirect: '/shop/manage?panel=shops' },
  {
    path: '/replyMonitor',
    alias: '/reply-monitor',
    name: 'replyMonitor',
    component: () => import('@/modules/auxiliary').then((m) => m.ReplyMonitorView),
    meta: { title: '回复监控', float: true },
  },
  {
    path: '/logs',
    name: 'runtimeLogs',
    component: () => import('@/modules/auxiliary').then((m) => m.RuntimeLogsView),
    meta: { title: '实时日志', float: true },
  },
  {
    // 开源许可清单：数据来自构建期生成的许可数据集，可离线查阅。
    path: '/licenses',
    name: 'openSourceLicenses',
    component: () => import('@/modules/legal').then((m) => m.OpenSourceLicensesPanel),
    meta: { title: '开源许可' },
  },
  { path: '/float/messages', redirect: { name: 'floatAssist' } },
  {
    path: '/float/assist',
    name: 'floatAssist',
    component: /* lazy module entry */ () =>
      import('@/modules/auxiliary').then((m) => m.AiAssistCenterView),
    props: { visible: true, standalone: true },
    meta: { title: alertTicketsName, float: true },
  },
  {
    path: '/sim',
    name: 'simConsole',
    component: /* lazy module entry */ () =>
      import('@/modules/simulation').then((m) => m.SimConsoleView),
    meta: { title: '模拟客服台' },
  },
  {
    // 旧营销首页已废弃；保留 URL 兼容，数据看板由配置中心 home 面板提供。
    path: '/shop/home',
    redirect: '/shop/manage?panel=home',
  },
  {
    path: '/',
    component: () => import('./layouts/PrimaryArrangement.vue'),
    children: [
      {
        path: 'shop/recharge',
        name: 'shopRecharge',
        component: /* lazy module entry */ () =>
          import('@/modules/billing').then((m) => m.ShopRechargeView),
        meta: { public: true, title: '充值选购', shop: true },
      },
      {
        path: 'shop/manage',
        name: 'shopManage',
        component: () => import('./layouts/OutletManageScreen.vue'),
        meta: { public: true, title: '配置中心', shop: true },
        children: [
          {
            path: '/knowledge',
            name: 'knowledgeManager',
            component: () => import('@/modules/knowledge').then((m) => m.KnowledgeManagerView),
            props: (route) => ({
              embedded: true,
              problemEntry: route.query.view === 'problems',
              trainingEntry: route.query.view === 'training',
            }),
            meta: { public: false, title: '知识库' },
          },
        ],
      },

      {
        path: '',
        name: 'dashboard',
        component: /* lazy module entry */ () =>
          import('@/modules/workbench').then((m) => m.DashboardView),
        meta: { title: '工作台' },
      },
      {
        path: 'settings',
        name: 'settings',
        redirect: '/shop/manage',
        meta: { title: '设置' },
      },
    ],
  },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

const router = createRouter({
  history: createWebHashHistory(),
  routes,
})

router.afterEach((to) => {
  const title =
    to.name === 'knowledgeManager' && to.query.view === 'problems'
      ? conversationRecordsName
      : to.meta?.title
  if (title) document.title = `${title} · ${productName}`
})

export default router
