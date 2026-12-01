#!/usr/bin/env node
/*
 * 基线只许往严里改：与比较点（CI 里是这次推送之前的提交 / PR 的目标分支）比，
 * 测试条数不许降、跳过数不许升、包体预算不许放宽、探针覆盖的行不许少。
 *
 * 为什么要有它：三个棘轮都拿「工作区里的基线文件」当判据，基线本身被调低时没有任何检查会红——
 * 2026-12-01 审查实测，把 `unitTotal` 与测试报告同时改成 1700，`yarn gates` 照样通过。
 * 真要调低（删掉一批确实作废的用例），在比较点之后任一条提交信息里写上 `[baseline-down]`，
 * 并在正文写明理由；这道检查就放行，理由留在 git 历史里。
 *
 * 用法：node quality/baseline-guard.mjs <比较点>
 *   比较点为空、全零（新分支的第一次推送）或在本地历史里找不到时**失败关闭**——
 *   CI 的 checkout 需要 `fetch-depth: 0` 才拿得到比较点。
 */

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const MARKER = '[baseline-down]'

const base = process.argv[2] ?? ''
if (base === '' || /^0+$/.test(base)) {
  console.error(`✗ 基线守卫：没有比较点（收到「${base}」）。新分支第一次推送请以 PR 的形式比较目标分支。`)
  process.exit(2)
}

const git = (...args) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

try {
  git('rev-parse', '--verify', `${base}^{commit}`)
} catch {
  console.error(`✗ 基线守卫：本地历史里找不到比较点 ${base}（CI 的 checkout 要 fetch-depth: 0）`)
  process.exit(2)
}

const atBase = (path) => git('show', `${base}:${path}`)
const now = (path) => readFileSync(resolve(REPO, path), 'utf8')

const problems = []

// 测试条数：总数只许涨，跳过 / 待办只许降。
const TESTS = 'quality/tests.baseline.json'
const testsBefore = JSON.parse(atBase(TESTS))
const testsNow = JSON.parse(now(TESTS))
for (const key of ['unitTotal', 'e2eTotal', 'e2eProdTotal', 'e2eBrowsersTotal', 'e2eBrowsersFullTotal']) {
  if (typeof testsNow[key] !== 'number' || testsNow[key] < testsBefore[key]) {
    problems.push(`${TESTS} 的 ${key}：${testsBefore[key]} → ${testsNow[key]}（只许涨）`)
  }
}
for (const key of ['unitPending', 'unitTodo', 'e2eSkipped']) {
  if (typeof testsNow[key] !== 'number' || testsNow[key] > testsBefore[key]) {
    problems.push(`${TESTS} 的 ${key}：${testsBefore[key]} → ${testsNow[key]}（只许降）`)
  }
}

// 包体预算：上限只许收紧。
const BUNDLE = 'quality/bundle-budget.mjs'
const limit = (source, name) => {
  const match = new RegExp(`const ${name} = ([\\d_]+)`).exec(source)
  if (match === null) {
    console.error(`✗ 基线守卫：${BUNDLE} 里找不到 ${name}（改了写法就要同步改这里）`)
    process.exit(2)
  }
  return Number(match[1].replaceAll('_', ''))
}
for (const name of ['ENTRY_LIMIT', 'TOTAL_LIMIT']) {
  const before = limit(atBase(BUNDLE), name)
  const after = limit(now(BUNDLE), name)
  if (after > before) problems.push(`${BUNDLE} 的 ${name}：${before} → ${after}（只许收紧）`)
}

// 探针覆盖：比较点有的 (状态, 尺寸, 主题) 行一条都不许少（与 coverage.ratchet 同一个键）。
const COVERAGE = 'quality/coverage.baseline.json'
const rowKey = (row) => `${row.state}|${row.size}|${row.theme}`
const rowsNow = new Set(JSON.parse(now(COVERAGE)).rows.map(rowKey))
const dropped = JSON.parse(atBase(COVERAGE)).rows.map(rowKey).filter((key) => !rowsNow.has(key))
if (dropped.length > 0) problems.push(`${COVERAGE} 少了 ${dropped.length} 行：${dropped.slice(0, 5).join('、')}${dropped.length > 5 ? '…' : ''}`)

if (problems.length === 0) {
  console.log(`✓ 基线守卫：相对 ${base.slice(0, 12)}，测试条数、包体预算、探针覆盖都没有放宽`)
  process.exit(0)
}

const messages = git('log', '--format=%B', `${base}..HEAD`)
if (messages.includes(MARKER)) {
  console.log(`⚠ 基线守卫：基线放宽了，提交信息里有 ${MARKER}，放行：`)
  for (const line of problems) console.log(`  - ${line}`)
  process.exit(0)
}
console.error(`✗ 基线守卫：相对 ${base.slice(0, 12)} 基线放宽了 ${problems.length} 处：`)
for (const line of problems) console.error(`  - ${line}`)
console.error(`  真要调低，在提交信息里写上 ${MARKER} 并写明理由。`)
process.exit(1)
