import type { Router } from 'vue-router'
import type { ExpertiseRelay } from '../shared/contracts/expertiseTenant'
/** 主窗口接收固定目的地；异步快照不得把旧账号导航带入新账号。 */
export function installExpertiseNavigation(
  bridge: Pick<ExpertiseRelay, 'onNavigate'> | undefined,
  router: Router,
  runtime: { snapshot: { workspaceId: string }; refresh(): Promise<void> },
  report: (message: string) => void,
) {
  let ticket = 0
  let discarded = false
  const off = bridge?.onNavigate?.((input) => {
    const current = ++ticket
    void (async () => {
      if (input.workspaceId !== runtime.snapshot.workspaceId) await runtime.refresh()
      if (discarded || current !== ticket || input.workspaceId !== runtime.snapshot.workspaceId)
        return
      if (input.target === 'home' && router.currentRoute.value.name !== 'knowledgeManager') return
      await router.push(
        input.target === 'home'
          ? { name: 'shopManage' }
          : {
              name: 'knowledgeManager',
              query: input.target === 'training' ? { view: 'training' } : {},
            },
      )
    })().catch((cause: unknown) => {
      if (!discarded && current === ticket)
        report(cause instanceof Error ? cause.message : '无法打开知识库，请重试')
    })
  })
  return () => {
    discarded = true
    ticket++
    off?.()
  }
}
