import { computed, shallowRef, watch } from 'vue'
import { dialogNoticeSchema2, type Dialog, type DialogNotice } from '../contracts/backend'
import { blendDialogNotice, withDialogBirthplace } from '../contracts/dialogNotice'
import { getBackendRelay } from '../platform/backend'

/** All conversation views use the same scoped read and keep their cached transcript during reconnects. */
export function useDialogNotice(
  address: () => { workspaceId: string; storeId?: string; conversationId?: string },
  archive: () => readonly Dialog['messages'][number][],
  refreshMs = 0,
) {
  const keyOf = (workspaceId: string, storeId?: string, dialogIdent?: string) =>
    JSON.stringify([workspaceId, storeId, dialogIdent])
  const member = shallowRef<{ key: string; messages: DialogNotice[] }>()
  const offsite = computed(() => {
    const target = address()
    return member.value?.key === keyOf(target.workspaceId, target.storeId, target.conversationId)
      ? member.value.messages
      : []
  })
  watch(
    [() => address().workspaceId, () => address().storeId, () => address().conversationId] as const,
    ([workspaceId, storeId, dialogIdent], _, onCleanup) => {
      member.value = undefined
      if (!workspaceId || !storeId || !dialogIdent) return
      const bridge = getBackendRelay()
      if (!bridge) return
      const key = keyOf(workspaceId, storeId, dialogIdent)
      let current = true
      let timer: ReturnType<typeof setTimeout> | undefined
      onCleanup(() => {
        current = false
        clearTimeout(timer)
      })
      async function refresh() {
        try {
          const response = await bridge!.execute({
            action: 'read-conversation-messages',
            workspaceId,
            storeId,
            conversationId: dialogIdent,
            values: {},
          })
          const parsed = dialogNoticeSchema2.safeParse(response.data)
          if (
            current &&
            response.status === 'ok' &&
            parsed.success &&
            parsed.data.storeId === storeId &&
            parsed.data.conversationId === dialogIdent &&
            JSON.stringify(parsed.data.messages) !== JSON.stringify(member.value?.messages)
          )
            member.value = { key, messages: parsed.data.messages }
        } catch {
          // A closed or reconnecting platform does not clear the retained conversation.
        }
        if (current && refreshMs > 0) timer = setTimeout(refresh, refreshMs)
      }
      void refresh()
    },
    { immediate: true },
  )
  return {
    remote: offsite,
    messages: computed(() => blendDialogNotice(archive().map(withDialogBirthplace), offsite.value)),
  }
}
