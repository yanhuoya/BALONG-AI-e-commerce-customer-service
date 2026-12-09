// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  dumpReachedReserveBlob,
  inspectExpertiseReserve,
  reinstateExpertiseReserve,
  unpackReachedReserveBlob,
} from '../electron/knowledge/reserve'
import {
  merchandiseTrainingBlock,
  merchandiseTrainingBlockPrefix,
} from '../electron/knowledge/merchandiseTrainingBlock'
import { buildExpertiseVault } from '../electron/knowledge/vault'
import { buildHostedStudyPort } from '../electron/hostedStudy'
import type { ExpertiseRevision } from '../src/shared/contracts/expertise'

let root: string
let vault: ReturnType<typeof buildExpertiseVault>
beforeEach(() => {
  mkdirSync('.local/test', { recursive: true })
  root = mkdtempSync(join('.local', 'test', 'knowledge-regression-'))
  reopen()
})
afterEach(() => {
  vault.dispose()
  rmSync(root, { recursive: true, force: true })
})

function reopen() {
  vault = buildExpertiseVault({
    directory: join(root, 'live'),
    workspaceId: 'isolated-knowledge',
  })
}

function save(storeId: string, answer: string, previous?: ExpertiseRevision) {
  return vault.saveDraft({
    ...(previous ? { id: previous.id, expectedRevision: previous.revision } : {}),
    scope: { kind: 'store', storeId },
    question: '何时发货？',
    answer,
  })
}

it('草稿重开后保留，发布快照与后续草稿独立，旧版本不能覆盖新草稿', () => {
  const first = save('shop-a', '今天发货')
  vault.dispose()
  reopen()
  expect(vault.getEntry(first.id)?.draft.answer).toBe('今天发货')
  expect(vault.getEntry(first.id)?.approved).toBeNull()
  vault.publish({
    entryId: first.id,
    expectedDraftRevision: first.revision,
    expectedSourceRevisions: {},
  })
  save('shop-a', '明天发货', vault.getEntry(first.id)!.draft)
  expect(() => save('shop-a', '覆盖新草稿', first)).toThrow()
  expect(vault.getEntry(first.id)).toMatchObject({
    draft: { answer: '明天发货' },
    approved: { answer: '今天发货' },
  })
})

it('恢复甲店备份保留乙店之后保存的同名问答', () => {
  const a = save('shop-a', '甲店旧答案')
  const b = save('shop-b', '乙店旧答案')
  const backup = vault.createBackup(join(root, 'backup'), { storeId: 'shop-a' })
  save('shop-a', '甲店新答案', a)
  save('shop-b', '乙店新答案', b)
  vault.dispose()
  try {
    reinstateExpertiseReserve({ directory: join(root, 'live'), backupDirectory: backup.directory })
  } finally {
    reopen()
  }
  expect(vault.listEntries({ storeId: 'shop-a' }).items.map((entry) => entry.draft.answer)).toEqual(
    ['甲店旧答案'],
  )
  expect(vault.listEntries({ storeId: 'shop-b' }).items.map((entry) => entry.draft.answer)).toEqual(
    ['乙店新答案'],
  )
})

it('相似问法须发布后才能命中，旧审核版继续参与检索', () => {
  const details = {
    scope: { kind: 'store' as const, storeId: 'shop-a' },
    question: '发货安排',
    answer: '周一处理',
  }
  const original = vault.saveDraft(details)
  function publish(version: ExpertiseRevision) {
    vault.publish({
      entryId: version.id,
      expectedDraftRevision: version.revision,
      expectedSourceRevisions: {},
    })
  }
  const hits = (query: string) =>
    vault
      .resolveKnowledge({ storeId: 'shop-a', query })
      .citations.some((citation) => citation.entryId === original.id)

  publish(original)
  const variant = '几号邮寄'
  const edited = vault.saveDraft({
    ...details,
    id: original.id,
    expectedRevision: original.revision,
    keywords: [variant],
  })
  expect(hits(details.question)).toBe(true)
  expect(hits(variant)).toBe(false)
  publish(edited)
  expect(hits(variant)).toBe(true)
})

it('商品发送开关默认关闭，旧商品设置与本店备份均不覆盖全局选择', () => {
  save('shop-a', '甲店答案')
  vault.setMetadata(
    merchandiseTrainingBlockPrefix + 'old-binding',
    JSON.stringify({ services: true, shipping: true }),
  )
  expect(merchandiseTrainingBlock(vault)).toEqual({ services: false, shipping: false })
  merchandiseTrainingBlock(vault, { section: 'shipping', enabled: true })
  expect(merchandiseTrainingBlock(vault)).toEqual({ services: false, shipping: true })
  const full = vault.createBackup(join(root, 'full'))
  const scoped = vault.createBackup(join(root, 'scoped'), { storeId: 'shop-a' })
  merchandiseTrainingBlock(vault, { section: 'services', enabled: true })
  merchandiseTrainingBlock(vault, { section: 'shipping', enabled: false })
  const restore = (reserveFolder: string) => {
    vault.dispose()
    try {
      reinstateExpertiseReserve({ directory: join(root, 'live'), backupDirectory: reserveFolder })
    } finally {
      reopen()
    }
  }
  restore(scoped.directory)
  expect(merchandiseTrainingBlock(vault)).toEqual({ services: true, shipping: false })
  restore(full.directory)
  expect(merchandiseTrainingBlock(vault)).toEqual({ services: false, shipping: true })
})

it('备份数据库校验失败时保留现有资料', () => {
  const original = save('shop-a', '备份前答案')
  const backup = vault.createBackup(join(root, 'backup'))
  save('shop-a', '需要保留的当前答案', original)
  vault.dispose()
  writeFileSync(join(backup.directory, 'knowledge.sqlite'), 'damaged fixture')
  try {
    expect(() =>
      reinstateExpertiseReserve({
        directory: join(root, 'live'),
        backupDirectory: backup.directory,
      }),
    ).toThrow(/校验|备份/)
  } finally {
    reopen()
  }
  expect(vault.getEntry(original.id)?.draft.answer).toBe('需要保留的当前答案')
})

it('全库恢复能重新读取备份时的附件并回滚后续草稿', () => {
  const original = save('shop-a', '备份时的答案')
  const image = vault.addAsset(Buffer.from('模拟附件'), {
    name: 'fixture.png',
    mimeType: 'image/png',
  })
  const backup = vault.createBackup(join(root, 'backup'))
  save('shop-a', '备份后的草稿', original)
  const extra = vault.addAsset(Buffer.from('备份后的附件'), {
    name: 'extra.png',
    mimeType: 'image/png',
  })
  vault.dispose()
  try {
    reinstateExpertiseReserve({ directory: join(root, 'live'), backupDirectory: backup.directory })
  } finally {
    reopen()
  }

  expect(vault.getEntry(original.id)?.draft.answer).toBe('备份时的答案')
  expect(Buffer.from(vault.readAsset(image.id)).toString()).toBe('模拟附件')
  expect(() => vault.readAsset(extra.id)).toThrow()
})

it('托管相似问法穿过知识学习适配器，商品学习预检仍拒绝直接声明的字段', async () => {
  const content = JSON.stringify({ questions: ['几天能寄出？'] })
  const complete = vi.fn(async () => content)
  const policy = vi.fn(async () => {
    throw new Error('不应读取学习策略')
  })
  const port = buildHostedStudyPort({
    base: { complete, vision: () => ({ supported: false, reason: 'fixture', maxImages: 0 }) },
    repository: vault,
    platformForStore: () => 'pdd-web',
    policy,
  })
  const input = { messages: [{ role: 'user' as const, content: '何时发货？' }], maxTokens: 120 }
  await expect(port.complete({ ...input, purpose: 'question_suggest' })).resolves.toBe(content)
  expect(complete).toHaveBeenCalledWith({ ...input, purpose: 'question_suggest' })
  await expect(port.complete({ ...input, purpose: 'learning' })).rejects.toThrow('适配器预检')
  await expect(
    port.complete({ ...input, purpose: 'question_suggest', policyVersion: 1 }),
  ).rejects.toThrow('适配器预检')
  expect(complete).toHaveBeenCalledTimes(1)
  expect(policy).not.toHaveBeenCalled()
})

it('导出的是通用 ZIP 备份，能原样解回并识别重名文件', () => {
  save('shop-a', '今天发货')
  const backup = vault.createBackup(join(root, 'backup'), { storeId: 'shop-a' })
  const folder = join(root, 'export')
  mkdirSync(folder, { recursive: true })
  const file = dumpReachedReserveBlob(backup.directory, join(folder, '本店备份-甲店.zip'))
  // ZIP 本地文件头，任何解压软件都能打开这份备份
  expect(readFileSync(file).subarray(0, 4).toString('hex')).toBe('504b0304')
  const again = unpackReachedReserveBlob(file, join(root, 'restored'))
  expect(inspectExpertiseReserve(again).scope).toMatchObject({ kind: 'store', storeId: 'shop-a' })
  const duplicate = dumpReachedReserveBlob(backup.directory, join(folder, '本店备份-甲店.zip'))
  expect(duplicate).toContain('(2).zip')
  expect(
    inspectExpertiseReserve(unpackReachedReserveBlob(duplicate, join(root, 'again'))).scope,
  ).toBeTruthy()
})

it('损坏的备份文件报错，不留下半个解包目录', () => {
  const broken = join(root, 'broken.zip')
  writeFileSync(broken, Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(64)]))
  expect(() => unpackReachedReserveBlob(broken, join(root, 'restored'))).toThrow()
})
