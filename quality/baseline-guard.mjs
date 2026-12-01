#!/usr/bin/env node
/*
 * 基线只许往严里改：自上一个发布标签（`v*`）以来的**每一个提交**都和它的父提交比，
 * 测试条数不许降、跳过数不许升、包体预算不许放宽、探针覆盖不许少（行数、每行按钮与标题的个数、有没有棋盘）。
 *
 * 为什么要有它：三个棘轮都拿「工作区里的基线文件」当判据，基线本身被调低时没有任何检查会红——
 * 2026-12-01 审查实测，把 `unitTotal` 与测试报告同时改成 1700，`yarn gates` 照样通过。
 *
 * 为什么逐提交、从发布标签起（2026-12-01 第六次审查，所有者裁定 30）：0.7.6 的版本只拿「这次推送
 * 之前的提交」当比较点，第一次推送调低基线、CI 红了，第二次随便推一个提交就比不到那一次了——
 * 推两次就洗白。逐提交比、范围从上一个发布标签起，调低的那个提交在下次发布之前一直在范围里。
 *
 * 真要调低（删掉一批确实作废的用例）：在**那个提交**的信息里单独写一行 `[baseline-down]`，
 * 并在正文写明理由；只放行带标记的那个提交自己的改动，理由留在 git 历史里。
 *
 * 用法：node quality/baseline-guard.mjs [起点]
 *   起点缺省为 HEAD 可达的最近一个 `v*` 标签。找不到起点时**失败关闭**——
 *   CI 的 checkout 要 `fetch-depth: 0`（连同标签）才拿得到。
 *   只查已提交的历史，不查工作区：pre-push 要求工作区干净，CI 上本来就是干净的。
 */

import { execFileSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const MARKER = '[baseline-down]'
const TESTS = 'quality/tests.baseline.json'
const BUNDLE = 'quality/bundle-budget.mjs'
const COVERAGE = 'quality/coverage.baseline.json'

const git = (...args) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const fail = (message) => {
  console.error(`✗ 基线守卫：${message}`)
  process.exit(2)
}

let since = process.argv[2] ?? ''
if (since === '') {
  try {
    since = git('describe', '--tags', '--abbrev=0', '--match', 'v*', 'HEAD').trim()
  } catch {
    fail('找不到 HEAD 可达的 v* 发布标签（CI 的 checkout 要 fetch-depth: 0 才带标签）')
  }
}
try {
  git('rev-parse', '--verify', `${since}^{commit}`)
} catch {
  fail(`本地历史里找不到起点 ${since}`)
}

/** 某个提交里的文件内容；那时还没有这个文件返回 null。 */
function at(commit, path) {
  try {
    return git('show', `${commit}:${path}`)
  } catch {
    return null
  }
}

/** 包体上限：整行必须恰好是 `const NAME = <数字字面量>`，换了写法（`1e9`、`162_000 * 10`）就失败关闭。 */
function limit(source, name, commit) {
  const match = new RegExp(`^const ${name} = ([\\d_]+)[ \\t]*(?://.*)?$`, 'm').exec(source)
  if (match === null) fail(`${commit.slice(0, 12)} 的 ${BUNDLE} 里 ${name} 不是一行纯数字字面量（改了写法就要同步改这里）`)
  return Number(match[1].replaceAll('_', ''))
}

/** 一个提交相对父提交放宽了哪些基线。 */
function loosened(parent, commit) {
  const out = []

  const testsBefore = at(parent, TESTS)
  const testsAfter = at(commit, TESTS)
  if (testsBefore !== null) {
    if (testsAfter === null) out.push(`${TESTS} 被删了`)
    else {
      const before = JSON.parse(testsBefore)
      const after = JSON.parse(testsAfter)
      for (const key of ['unitTotal', 'e2eTotal', 'e2eProdTotal', 'e2eBrowsersTotal', 'e2eBrowsersFullTotal']) {
        if (typeof before[key] === 'number' && (typeof after[key] !== 'number' || after[key] < before[key])) {
          out.push(`${TESTS} 的 ${key}：${before[key]} → ${after[key]}（只许涨）`)
        }
      }
      for (const key of ['unitPending', 'unitTodo', 'e2eSkipped']) {
        if (typeof before[key] === 'number' && (typeof after[key] !== 'number' || after[key] > before[key])) {
          out.push(`${TESTS} 的 ${key}：${before[key]} → ${after[key]}（只许降）`)
        }
      }
    }
  }

  const bundleBefore = at(parent, BUNDLE)
  const bundleAfter = at(commit, BUNDLE)
  if (bundleBefore !== null) {
    if (bundleAfter === null) out.push(`${BUNDLE} 被删了`)
    else {
      for (const name of ['ENTRY_LIMIT', 'TOTAL_LIMIT']) {
        const before = limit(bundleBefore, name, parent)
        const after = limit(bundleAfter, name, commit)
        if (after > before) out.push(`${BUNDLE} 的 ${name}：${before} → ${after}（只许收紧）`)
      }
    }
  }

  // 探针覆盖：父提交有的 (状态, 尺寸, 主题) 行一条不许少；行里按钮 / 标题的**个数**不许少（改名照常，
  // 整行清空就红），有棋盘的不许变成没有。
  const coverageBefore = at(parent, COVERAGE)
  const coverageAfter = at(commit, COVERAGE)
  if (coverageBefore !== null) {
    if (coverageAfter === null) out.push(`${COVERAGE} 被删了`)
    else {
      const rowKey = (row) => `${row.state}|${row.size}|${row.theme}`
      const now = new Map(JSON.parse(coverageAfter).rows.map((row) => [rowKey(row), row]))
      const narrowed = []
      for (const row of JSON.parse(coverageBefore).rows) {
        const key = rowKey(row)
        const current = now.get(key)
        if (current === undefined) narrowed.push(`${key} 整行没了`)
        else {
          for (const [field, label] of [['buttons', '按钮'], ['headings', '标题']]) {
            const before = (row[field] ?? []).length
            const after = (current[field] ?? []).length
            if (after < before) narrowed.push(`${key} 的${label} ${before} → ${after} 个`)
          }
          if (row.hasBoard === true && current.hasBoard !== true) narrowed.push(`${key} 不再要求有棋盘`)
        }
      }
      if (narrowed.length > 0) {
        out.push(`${COVERAGE} 收窄了 ${narrowed.length} 处：${narrowed.slice(0, 5).join('；')}${narrowed.length > 5 ? '…' : ''}`)
      }
    }
  }

  return out
}

const commits = git('rev-list', '--reverse', '--first-parent', `${since}..HEAD`).split('\n').filter(Boolean)
let blocked = 0
for (const commit of commits) {
  const problems = loosened(`${commit}^`, commit)
  if (problems.length === 0) continue
  const subject = git('log', '-1', '--format=%s', commit).trim()
  const marked = git('log', '-1', '--format=%B', commit)
    .split('\n')
    .some((line) => line.trim() === MARKER)
  const head = `${commit.slice(0, 12)}「${subject}」`
  if (marked) {
    console.log(`⚠ 基线守卫：${head} 放宽了基线，提交信息里有单独一行 ${MARKER}，放行：`)
    for (const line of problems) console.log(`  - ${line}`)
    continue
  }
  blocked += 1
  console.error(`✗ 基线守卫：${head} 放宽了 ${problems.length} 处：`)
  for (const line of problems) console.error(`  - ${line}`)
}

if (blocked > 0) {
  console.error(`  真要调低，在那个提交的信息里单独写一行 ${MARKER} 并写明理由（git commit --amend / rebase 改写那个提交）。`)
  process.exit(1)
}
console.log(`✓ 基线守卫：自 ${since} 起 ${commits.length} 个提交，测试条数、包体预算、探针覆盖都没有被悄悄放宽`)
