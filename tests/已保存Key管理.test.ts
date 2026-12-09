// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { clearSavedModelKey, hasSavedModelKey, readSavedModelKey } from '../electron/savedModelKey'

const dirs: string[] = []

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'balong-saved-key-'))
  dirs.push(dir)
  return dir
}

/** 与 Electron safeStorage 相同的端口；测试用恒等实现，只验证读写与格式判断。 */
const depot = {
  isEncryptionAvailable: () => true,
  decryptString: (buffer: Buffer) => buffer.toString('utf8'),
}

function writeSecrets(dir: string, value: unknown) {
  fs.writeFileSync(path.join(dir, 'secrets.json'), JSON.stringify(value, null, 2))
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe('已保存模型 Key 的读取与清除', () => {
  it('只接受 DPAPI 密文，明文或未知编码一律视为不可用', () => {
    const dir = tempDir()
    writeSecrets(dir, { 'ai.apiKey': { enc: 'b64', v: 'c2stcGxhaW4=' } })
    expect(readSavedModelKey(dir, depot)).toBe('')
    expect(hasSavedModelKey(dir)).toBe(false)

    writeSecrets(dir, {
      'ai.apiKey': { enc: 'dpapi', v: Buffer.from('sk-saved').toString('base64') },
    })
    expect(readSavedModelKey(dir, depot)).toBe('sk-saved')
    expect(hasSavedModelKey(dir)).toBe(true)
  })

  it('系统加密不可用时不解密，只报告结构存在', () => {
    const dir = tempDir()
    writeSecrets(dir, {
      'ai.apiKey': { enc: 'dpapi', v: Buffer.from('sk-saved').toString('base64') },
    })
    expect(
      readSavedModelKey(dir, {
        isEncryptionAvailable: () => false,
        decryptString: depot.decryptString,
      }),
    ).toBe('')
    expect(hasSavedModelKey(dir)).toBe(true)
  })

  it('文件缺失或格式损坏时不抛错，按未保存处理', () => {
    const dir = tempDir()
    expect(readSavedModelKey(dir, depot)).toBe('')
    fs.writeFileSync(path.join(dir, 'secrets.json'), '{ 坏掉的 json')
    expect(readSavedModelKey(dir, depot)).toBe('')
    expect(hasSavedModelKey(dir)).toBe(false)
    expect(clearSavedModelKey(dir)).toBe(false)
  })

  it('清除只删模型 Key，保留其它密钥条目', () => {
    const dir = tempDir()
    writeSecrets(dir, {
      'ai.apiKey': { enc: 'dpapi', v: Buffer.from('sk-saved').toString('base64'), updatedAt: 1 },
      'other.secret': { enc: 'dpapi', v: 'keep-me', updatedAt: 2 },
    })
    expect(clearSavedModelKey(dir)).toBe(true)
    const stored = JSON.parse(fs.readFileSync(path.join(dir, 'secrets.json'), 'utf8')) as Record<
      string,
      unknown
    >
    expect(stored['ai.apiKey']).toBeUndefined()
    expect(stored['other.secret']).toEqual({ enc: 'dpapi', v: 'keep-me', updatedAt: 2 })
    expect(hasSavedModelKey(dir)).toBe(false)
  })
})
