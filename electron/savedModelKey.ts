/**
 * 本机已保存模型 Key 的只读/清除入口。
 *
 * 背景：`save-model-settings` 在「同一接口地址 + 未重填 Key」时会沿用已保存密钥，
 * 但界面需要两个能力才能配合：一个是不重填也能测试连接，另一个是能主动删除旧密钥。
 * vendor SecretStore 只暴露 get/set/remove 给后端内部，不向渲染层开放；
 * 这里按它写入的同一文件格式读取，**只接受 DPAPI 密文**，明文/未知编码一律当作不可用，
 * 与"厂商底层历史明文降级不得进入业务入口"的约束一致。
 */
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

export interface SecretDepot {
  isEncryptionAvailable(): boolean
  decryptString(value: Buffer): string
}

interface StoredEntry {
  enc?: unknown
  v?: unknown
  updatedAt?: unknown
}

const secretFile = (dataDir: string) => path.join(dataDir, 'secrets.json')

function readStore(dataDir: string): Record<string, StoredEntry> {
  try {
    const raw = JSON.parse(fs.readFileSync(secretFile(dataDir), 'utf8')) as unknown
    return raw && typeof raw === 'object' ? (raw as Record<string, StoredEntry>) : {}
  } catch {
    return {}
  }
}

/**
 * 读取已保存的模型 Key；没有、加密不可用、或不是 DPAPI 密文时返回空字符串。
 * 调用方不得把返回值写进日志或回传渲染层。
 */
export function readSavedModelKey(dataDir: string, depot: SecretDepot): string {
  const entry = readStore(dataDir)['ai.apiKey']
  if (!entry || entry.enc !== 'dpapi' || typeof entry.v !== 'string' || !entry.v) return ''
  if (!depot.isEncryptionAvailable()) return ''
  try {
    return depot.decryptString(Buffer.from(entry.v, 'base64'))
  } catch {
    return ''
  }
}

/**
 * 删除已保存的模型 Key，保留其它密钥条目。写入沿用 0600 临时文件 + rename，
 * 失败时原文件保持不变，调用方据此决定是否提示用户。
 */
export function clearSavedModelKey(dataDir: string): boolean {
  const store = readStore(dataDir)
  if (!store['ai.apiKey']) return false
  delete store['ai.apiKey']
  const file = secretFile(dataDir)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = `${file}.${randomUUID()}.tmp`
  try {
    const descriptor = fs.openSync(temporary, 'wx', 0o600)
    try {
      fs.writeFileSync(descriptor, `${JSON.stringify(store, null, 2)}\n`)
      fs.fsyncSync(descriptor)
    } finally {
      fs.closeSync(descriptor)
    }
    fs.renameSync(temporary, file)
  } catch (cause) {
    try {
      fs.rmSync(temporary, { force: true })
    } catch {
      /* 清理失败不覆盖真正的写入错误 */
    }
    throw cause
  }
  return true
}

/** 是否存在可沿用的 DPAPI 密钥（不解密，只判断结构）。 */
export function hasSavedModelKey(dataDir: string): boolean {
  const entry = readStore(dataDir)['ai.apiKey']
  return Boolean(entry && entry.enc === 'dpapi' && typeof entry.v === 'string' && entry.v)
}
