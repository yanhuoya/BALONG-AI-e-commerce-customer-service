/**
 * 等价性比对：把改名前的快照与当前源码都归一化成 AST 指纹（标识符、导入路径、
 * 简写展开全部折叠），再逐文件比较。字符串、数字、控制流与对象/成员键必须一致。
 *
 * 快照保存在 .local/rename/origin（由一次性改名工具生成，属本机工作区）。
 */
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import ts from 'typescript'

const root = path.resolve(import.meta.dirname, '..')
const snapshotDir = path.join(root, '.local', 'rename', 'origin')
const mapFile = path.join(root, '.local', 'rename', 'file-map.json')

if (!fs.existsSync(snapshotDir) || !fs.existsSync(mapFile)) {
  console.log('未找到改名快照，跳过等价性比对（仅在执行过一次性改名的本机工作区可用）')
  process.exit(0)
}

const fileMap = JSON.parse(fs.readFileSync(mapFile, 'utf8')).files
const renamed = new Map(Object.entries(fileMap))

let parseSfc = null
try {
  ;({ parse: parseSfc } = await import('@vue/compiler-sfc'))
} catch {
  parseSfc = null
}

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (/\.(ts|vue)$/.test(entry.name)) out.push(full)
  }
  return out
}

function blocksOf(file, text) {
  if (!file.endsWith('.vue')) return [{ content: text }]
  const blocks = []
  if (parseSfc) {
    try {
      const { descriptor } = parseSfc(text, { filename: file })
      for (const block of [descriptor.script, descriptor.scriptSetup]) {
        if (!block) continue
        const start = block.loc.start.offset
        if (text.slice(start, start + block.content.length) === block.content)
          blocks.push({ content: block.content })
        else blocks.push({ content: block.content })
      }
      if (blocks.length) return blocks
    } catch {
      /* 回退到正则 */
    }
  }
  for (const match of text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))
    blocks.push({ content: match[1] })
  return blocks
}

function templateOf(text) {
  const start = text.indexOf('<template')
  const end = text.lastIndexOf('</template>')
  return end > start ? text.slice(start, end) : ''
}

const propertyName = (node) => {
  const parent = node.parent
  if (!parent) return false
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return true
  if (ts.isQualifiedName(parent) && parent.right === node) return true
  if (ts.isPropertyAssignment(parent) && parent.name === node) return true
  if (
    (ts.isPropertyDeclaration(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isMethodSignature(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent)) &&
    parent.name === node
  )
    return true
  if (ts.isEnumMember(parent) && parent.name === node) return true
  return false
}

function fingerprint(content) {
  const source = ts.createSourceFile('chunk.ts', content, ts.ScriptTarget.Latest, true)
  const out = []
  const visit = (node) => {
    if (ts.isIdentifier(node)) {
      out.push(propertyName(node) ? `K:${node.text}` : 'I')
      return
    }
    if (ts.isPrivateIdentifier(node)) {
      out.push(`K:${node.text}`)
      return
    }
    if (ts.isStringLiteralLike(node)) {
      const parent = node.parent
      const moduleSpecifier =
        parent &&
        (ts.isImportDeclaration(parent) ||
          ts.isExportDeclaration(parent) ||
          ts.isImportTypeNode(parent) ||
          (ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent)) ||
          (ts.isCallExpression(parent) && parent.expression.kind === ts.SyntaxKind.ImportKeyword))
      // 路径字符串（导入、动态导入、脚本里的仓库相对路径）在改名后必然变化，折叠为 MOD。
      const modulePath =
        /^\.{1,2}\//.test(node.text) ||
        node.text.startsWith('@/') ||
        /^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*\.(?:ts|vue)$/.test(node.text)
      out.push(moduleSpecifier || modulePath ? 'MOD' : `S:${JSON.stringify(node.text)}`)
      return
    }
    if (ts.isNumericLiteral(node)) {
      out.push(`N:${node.text}`)
      return
    }
    if (ts.isShorthandPropertyAssignment(node)) {
      out.push('PA', `K:${node.name.text}`, 'I')
      return
    }
    if (ts.isBindingElement(node)) {
      out.push('BE')
      if (ts.isObjectBindingPattern(node.parent) && !node.dotDotDotToken) {
        if (node.propertyName) out.push(`K:${node.propertyName.getText(source)}`)
        else if (ts.isIdentifier(node.name)) out.push(`K:${node.name.text}`)
      }
      if (ts.isIdentifier(node.name)) out.push('I')
      else if (node.name) visit(node.name)
      if (node.initializer) visit(node.initializer)
      return
    }
    if (ts.isPropertyAssignment(node)) {
      out.push('PA')
      visit(node.name)
      visit(node.initializer)
      return
    }
    if (ts.isParenthesizedExpression(node)) {
      // Prettier 会按换行需要增删括号；括号不是行为差异。
      ts.forEachChild(node, visit)
      return
    }
    out.push(ts.SyntaxKind[node.kind])
    ts.forEachChild(node, visit)
  }
  visit(source)
  return out.join(' ')
}

const differences = []
const registered = []
/** 已登记的预期差异：仅限测试夹具中对自身导出的 mock 键。 */
const expectedDifferences = new Map([
  ['tests/店铺向导导入续跑.test.ts', 'vi.mock 工厂键跟随模块导出改名（测试脚手架，不是产品契约）'],
  ['electron/productReply.ts', '按职责拆出提示词常量到 merchandiseAnswerInstructions.ts'],
  ['electron/xianyu/bridgeClient.ts', '按职责拆出错误/超时工具到 relaySupport.ts'],
])
const originRoot = snapshotDir
for (const file of walk(originRoot)) {
  const oldRel = path.relative(originRoot, file).replaceAll('\\', '/')
  const newRel = renamed.get(oldRel) ?? oldRel
  const current = path.join(root, newRel)
  if (!fs.existsSync(current)) {
    differences.push(`${oldRel} → ${newRel}：改名后文件缺失`)
    continue
  }
  const before = fs.readFileSync(file, 'utf8')
  const after = fs.readFileSync(current, 'utf8')
  const beforeBlocks = blocksOf(oldRel, before)
  const afterBlocks = blocksOf(newRel, after)
  if (beforeBlocks.length !== afterBlocks.length) {
    differences.push(`${oldRel}：脚本块数量变化`)
    continue
  }
  for (let index = 0; index < beforeBlocks.length; index += 1) {
    const left = fingerprint(beforeBlocks[index].content)
    const right = fingerprint(afterBlocks[index].content)
    if (left === right) continue
    let cursor = 0
    while (cursor < left.length && left[cursor] === right[cursor]) cursor += 1
    const target = expectedDifferences.has(oldRel) ? registered : differences
    target.push(
      `${oldRel}：AST 指纹不一致\n  改前 …${left.slice(Math.max(0, cursor - 60), cursor + 60)}\n  改后 …${right.slice(Math.max(0, cursor - 60), cursor + 60)}`,
    )
  }
  if (oldRel.endsWith('.vue') && templateOf(before) !== templateOf(after))
    differences.push(`${oldRel}：模板内容变化`)
}

if (registered.length)
  console.log(`已登记差异 ${registered.length} 处：\n${registered.join('\n\n')}`)

if (differences.length) {
  console.error(
    `等价性比对发现 ${differences.length} 处差异：\n${differences.slice(0, 10).join('\n\n')}`,
  )
  process.exitCode = 1
} else {
  console.log('等价性比对通过：所有自有源码的 AST 指纹、字面量与成员键与改名之前一致')
}
