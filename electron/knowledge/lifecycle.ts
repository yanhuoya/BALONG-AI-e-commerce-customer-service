import { realpathSync } from 'node:fs'
import { resolve } from 'node:path'
const liveDirectories = new Set<string>()
const key = (directory: string) => {
  let path = resolve(directory)
  try {
    path = realpathSync(path)
  } catch {
    /* New restore destination. */
  }
  return process.platform === 'win32' ? path.toLowerCase() : path
}
export function assertExpertiseInscriberHalted(directory: string) {
  if (liveDirectories.has(key(directory))) throw Error('知识库writer仍打开，请先停止任务并关闭仓储')
}
export function enlistExpertiseInscriber(directory: string) {
  assertExpertiseInscriberHalted(directory)
  liveDirectories.add(key(directory))
}
export function unregisterExpertiseInscriber(directory: string) {
  liveDirectories.delete(key(directory))
}
