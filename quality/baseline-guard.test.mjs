// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'

// 不能把 pre-push 的 GIT_DIR 等带进临时仓库，更不能操作调用者的标签。
function fixture() {
  const cwd = mkdtempSync(join(tmpdir(), 'gomoku-baseline-'))
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }))
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')))
  env.GIT_CONFIG_NOSYSTEM = '1'
  env.GIT_CONFIG_GLOBAL = join(cwd, 'empty-config')
  const options = { cwd, env, encoding: 'utf8' }
  const git = (...args) => execFileSync('git', args, options)
  git('init', '-q', '--initial-branch=main')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.invalid')
  mkdirSync(join(cwd, 'quality'))
  const script = 'quality/baseline-guard.mjs'
  copyFileSync(join(import.meta.dirname, 'baseline-guard.mjs'), join(cwd, script))
  function commit(unitTotal) {
    writeFileSync(join(cwd, 'quality/tests.baseline.json'), JSON.stringify({ unitTotal }))
    git('add', 'quality')
    git('commit', '-qm', 'update baseline')
  }
  commit(30)
  return { git, commit, check: (...args) => spawnSync(process.execPath, [script, ...args], options) }
}

it('HEAD 上的多个发布标签不能掩盖上个正式发布后的违规提交', () => {
  const { git, commit, check } = fixture()
  git('tag', 'v1.0.0')
  commit(29)
  git('tag', 'v1.1.0-rc.1')
  git('tag', 'verify')
  commit(31)
  git('tag', '-a', 'v1.1.0', '-m', 'release')
  git('tag', 'v1.1.0+build.1')
  const result = check()
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('unitTotal：30 → 29')
})

it('正式标签后的普通提交只对比新一轮；显式给空区间也不通过', () => {
  const { git, commit, check } = fixture()
  git('tag', 'v1.0.0+build.1')
  commit(31)
  const result = check()
  expect(result.status).toBe(0)
  expect(result.stdout).toContain('自 v1.0.0+build.1 起 1 个提交')
  expect(check('HEAD').status).toBe(2)
})

it('没有上一个正式发布时失败关闭，不把首次标签当成已审计', () => {
  const { git, check } = fixture()
  git('tag', 'v1.0.0')
  expect(check().status).toBe(2)
})
