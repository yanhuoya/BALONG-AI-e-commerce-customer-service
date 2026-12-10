/**
 * 把仓库的 Git 钩子目录指向 scripts/git-hooks，让提交身份校验在每次提交时生效。
 * 不在 Git 工作区（如打包产物目录）时静默跳过。
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
if (!existsSync(join(root, '.git'))) process.exit(0)

execFileSync('git', ['config', '--local', 'core.hooksPath', 'scripts/git-hooks'], {
  cwd: root,
  stdio: 'inherit',
})
process.stdout.write('Git 钩子已指向 scripts/git-hooks（提交身份校验已启用）\n')
