/**
 * 提交身份校验：本仓库的提交身份统一为 BaLong。
 *
 * 由 `scripts/git-hooks/pre-commit` 调用（`npm run hooks:install` 安装）。
 */
import { execFileSync } from 'node:child_process'

const EXPECTED_NAME = 'BaLong'
const EXPECTED_EMAIL = '133106809+yanhuoya@users.noreply.github.com'

/** 环境里优先，拿到不到再回退到仓库配置。 */
function readIdentity(variable, configKey) {
  const fromEnv = process.env[variable]
  if (fromEnv && fromEnv.trim()) return fromEnv.trim()
  try {
    return execFileSync('git', ['config', '--get', configKey], { encoding: 'utf8' }).trim()
  } catch {
    return ''
  }
}

const checked = [
  ['author name', readIdentity('GIT_AUTHOR_NAME', 'user.name'), EXPECTED_NAME],
  ['author email', readIdentity('GIT_AUTHOR_EMAIL', 'user.email'), EXPECTED_EMAIL],
  ['committer name', readIdentity('GIT_COMMITTER_NAME', 'user.name'), EXPECTED_NAME],
  ['committer email', readIdentity('GIT_COMMITTER_EMAIL', 'user.email'), EXPECTED_EMAIL],
]

const wrong = checked.filter(([, actual, expected]) => actual !== expected)

if (wrong.length > 0) {
  const lines = wrong.map(
    ([label, actual, expected]) => `  ${label}: 实际 ${actual || '(空)'}，应为 ${expected}`,
  )
  process.stderr.write(
    [
      '提交身份与本仓库约定不一致，本次提交已中止。',
      ...lines,
      '',
      '统一身份：',
      '  git config --local user.name  "BaLong"',
      `  git config --local user.email "${EXPECTED_EMAIL}"`,
      '',
    ].join('\n'),
  )
  process.exit(1)
}

process.exit(0)
