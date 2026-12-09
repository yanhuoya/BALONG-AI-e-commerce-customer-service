import { getBackendRelay } from '../platform/backend'
import { getDesktop } from '../platform/desktop'
import {
  wordingLibrarySchema,
  type CustomWordingRelay,
  type WordingReach,
  type WordingPersist,
  type WordingDetach,
  type WordingBring,
} from './customWording'

function bridge(): CustomWordingRelay {
  const desktop: ReturnType<typeof getDesktop> & { customPhrases?: CustomWordingRelay } =
    getDesktop()
  if (!desktop.isElectron || !desktop.customPhrases)
    throw new Error('自定义话术需要桌面版接入；当前未加载保存能力，请更新或重启软件')
  return desktop.customPhrases
}
export async function wordingShops() {
  const backend = getBackendRelay()
  if (!backend) throw new Error('浏览器仅预览；自定义话术需要桌面版与已添加店铺')
  const snapshot = await backend.snapshot()
  if (!snapshot.workspaceId) throw new Error('工作区尚未就绪，请稍后重试')
  return {
    workspaceId: snapshot.workspaceId,
    stores: snapshot.stores.map(({ id, storeName }) => ({ id, name: storeName })),
  }
}

/** Clear previously loaded account data as soon as runtime identity changes. */
export function watchWordingWorkspace(
  ear: (workspaceId: string, storeIds: string[]) => void,
): () => void {
  const backend = getBackendRelay()
  if (!backend) return () => {}
  let discarded = false,
    request = 0
  const off = backend.subscribe(() => {
    const current = ++request
    void backend
      .snapshot()
      .then((snapshot) => {
        if (!discarded && current === request)
          ear(
            snapshot.workspaceId,
            snapshot.stores.map((row) => row.id),
          )
      })
      .catch(() => {
        if (!discarded && current === request) ear('', [])
      })
  })
  return () => {
    discarded = true
    off()
  }
}
export const customWordingPlatform = {
  list: async (scope: WordingReach) => wordingLibrarySchema.parse(await bridge().list(scope)),
  save: async (scope: WordingReach, input: WordingPersist) =>
    wordingLibrarySchema.parse(await bridge().save(scope, input)),
  remove: async (scope: WordingReach, input: WordingDetach) =>
    wordingLibrarySchema.parse(await bridge().remove(scope, input)),
  import: async (scope: WordingReach, input: WordingBring) =>
    wordingLibrarySchema.parse(await bridge().import(scope, input)),
  copy: (scope: WordingReach, id: string) => bridge().copy(scope, { id }),
}

export async function skimWordingJsonBlob(file: File): Promise<string> {
  if (file.size > 2_000_000) throw new Error('导入文件超过 2 MB 限制')
  return file.text()
}
/** Downloads only a locally generated JSON document; no arbitrary filesystem capability. */
export function downloadWordingJson(text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'balong-custom-phrases.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
