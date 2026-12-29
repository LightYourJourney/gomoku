#!/usr/bin/env node
/*
 * 基线只许往严里改：自上一个正式发布标签（`vX.Y.Z` 或带 +构建号）以来的**每一个提交**（含合并进来的侧分支上的）都和它的父提交比，
 * 测试条数不许降、跳过数不许升、包体预算不许放宽、探针覆盖不许少（行、每行已有的按钮与标题、有没有棋盘；
 * 删掉或换掉一个名字都算，基线里也不许有重复项——否则全换成同一个名字、个数不变就掏空了），
 * 基准基线（`bench/baseline.json`）不许删行、删不变量、取消断言，判等的期望值（各行的 depth / nodes / budgetMs、
 * maxBudgetRatio、威胁与 VCT 不变量、evaluateCalls / analysisPoints，以及已钉住的各行 reason）**任何改动**都算——那些字段 `bench/gate.mjs`
 * 只做相等比较，改成退化后的值就等于把退化写进了基线（2026-12-08 所有者裁定）。引擎换版本、确实要重录基准时，
 * 同样在那个提交里写 `[baseline-down]` 和理由。
 *
 * 为什么要有它：三个棘轮都拿「工作区里的基线文件」当判据，基线本身被调低时没有任何检查会红——
 * 2026-12-01 审查实测，把 `unitTotal` 与测试报告同时改成 1700，`yarn gates` 照样通过。
 *
 * 为什么逐提交、从发布标签起（2026-12-01 第六次审查，所有者裁定 30）：0.7.6 的版本只拿「这次推送
 * 之前的提交」当比较点，第一次推送调低基线、CI 红了，第二次随便推一个提交就比不到那一次了——
 * 推两次就洗白。逐提交比、范围从上一个发布标签起，调低的那个提交在下次发布之前一直在范围里。
 *
 * 真要调低（删掉一批确实作废的用例）：在**那个提交**的信息里单独写一行 `[baseline-down]`，
 * **下面接着写理由**（只有标记、没有理由不算）；只放行带标记的那个提交自己的改动，理由留在 git 历史里。
 * 覆盖基线的重复项没有放行办法。
 *
 * 合并提交（2026-12-08 所有者裁定）：和**每一个父提交**分别比。相对父 P 放宽的一项，只有两种放行：
 * 合并提交自己带标记与理由；或者这次放宽是另一个父 Q 那一侧做完带进来的，即同时满足
 *   - Q 相对两者的合并基放宽了这一项（那一侧的提交都在逐个检查之列，没带标记的在那里就红了）；
 *   - 合并结果在这一项上不比 Q 更松（合并时没有再往下压）；
 *   - P 相对合并基没有收紧这一项（否则合并是把 P 那一侧的收紧丢掉了，那是合并自己做的决定）。
 * 只看第一父会错判两种：丢掉侧分支调高的值被放行；带标记的调低经 `--no-ff` 合并反而判红。
 *
 * 用法：node quality/baseline-guard.mjs [起点]
 *   起点缺省为 HEAD 之前第一父链上最近一个正式发布标签。找不到起点时**失败关闭**——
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
const BENCH = 'bench/baseline.json'

/** 覆盖基线一行的标识与行内的两份名单。 */
const coverageKey = (row) => `${row.state}|${row.size}|${row.theme}`
const COVERAGE_LISTS = [['buttons', '按钮'], ['headings', '标题']]

const git = (...args) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
/** 判等字段比较：只看值，不看对象里键的先后。 */
const same = (a, b) => {
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return a === b
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...keys].every((key) => same(a[key], b[key]))
}
const fail = (message) => {
  console.error(`✗ 基线守卫：${message}`)
  process.exit(2)
}

let since = process.argv[2] ?? ''
let ref = since
if (since === '') {
  // 只认正式版本（包括 v0.6.0+build.3 这样的构建号），不认草稿、预发布及旁支标签。
  // 从 HEAD^1 回溯，不论 HEAD 上有几个标签，发布提交本身都必须接受审计。
  const release = /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/
  const tags = git('tag', '--list', 'v*').split('\n').filter((tag) => release.test(tag))
  if (tags.length === 0) fail('找不到正式发布标签（CI 的 checkout 要 fetch-depth: 0 才带标签）')
  try {
    since = git('describe', '--first-parent', '--tags', '--abbrev=0', ...tags.flatMap((tag) => ['--match', tag]), 'HEAD^1').trim()
    ref = `refs/tags/${since}`
  } catch {
    fail('HEAD 之前没有可用的正式发布标签；检查历史及标签，首次发布需显式给出审计起点')
  }
}
let base
try {
  base = git('rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`).trim()
  git('merge-base', '--is-ancestor', base, 'HEAD')
} catch {
  fail(`起点 ${since} 不存在或不是 HEAD 的祖先`)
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

/**
 * `commit` 相对 `parent` 放宽了哪些基线。返回 Map：项的标识（不含数值，合并提交靠它跨父对照）→ 说明。
 */
function loosened(parent, commit) {
  const out = new Map()
  const add = (key, message) => out.set(key, message)

  const testsBefore = at(parent, TESTS)
  const testsAfter = at(commit, TESTS)
  if (testsBefore !== null) {
    if (testsAfter === null) add(TESTS, `${TESTS} 被删了`)
    else {
      const before = JSON.parse(testsBefore)
      const after = JSON.parse(testsAfter)
      for (const key of ['unitTotal', 'e2eTotal', 'e2eProdTotal', 'e2eBrowsersTotal', 'e2eBrowsersFullTotal']) {
        if (typeof before[key] === 'number' && (typeof after[key] !== 'number' || after[key] < before[key])) {
          add(`${TESTS}|${key}`, `${TESTS} 的 ${key}：${before[key]} → ${after[key]}（只许涨）`)
        }
      }
      for (const key of ['unitPending', 'unitTodo', 'e2eSkipped']) {
        if (typeof before[key] === 'number' && (typeof after[key] !== 'number' || after[key] > before[key])) {
          add(`${TESTS}|${key}`, `${TESTS} 的 ${key}：${before[key]} → ${after[key]}（只许降）`)
        }
      }
    }
  }

  const bundleBefore = at(parent, BUNDLE)
  const bundleAfter = at(commit, BUNDLE)
  if (bundleBefore !== null) {
    if (bundleAfter === null) add(BUNDLE, `${BUNDLE} 被删了`)
    else {
      for (const name of ['ENTRY_LIMIT', 'TOTAL_LIMIT']) {
        const before = limit(bundleBefore, name, parent)
        const after = limit(bundleAfter, name, commit)
        if (after > before) add(`${BUNDLE}|${name}`, `${BUNDLE} 的 ${name}：${before} → ${after}（只许收紧）`)
      }
    }
  }

  // 探针覆盖：父提交有的 (状态, 尺寸, 主题) 行一条不许少；行里已有的按钮 / 标题一个不许删或换掉
  // （按名字当集合比，换顺序、新增照常），有棋盘的不许变成没有。
  const coverageBefore = at(parent, COVERAGE)
  const coverageAfter = at(commit, COVERAGE)
  if (coverageBefore !== null) {
    if (coverageAfter === null) add(COVERAGE, `${COVERAGE} 被删了`)
    else {
      const now = new Map(JSON.parse(coverageAfter).rows.map((row) => [coverageKey(row), row]))
      for (const row of JSON.parse(coverageBefore).rows) {
        const key = coverageKey(row)
        const current = now.get(key)
        if (current === undefined) add(`${COVERAGE}|${key}`, `${COVERAGE}：${key} 整行没了`)
        else {
          for (const [field, label] of COVERAGE_LISTS) {
            const kept = new Set(current[field] ?? [])
            for (const item of row[field] ?? []) {
              if (!kept.has(item)) add(`${COVERAGE}|${key}|${field}|${item}`, `${COVERAGE}：${key} 少了${label}「${item}」`)
            }
          }
          if (row.hasBoard === true && current.hasBoard !== true) {
            add(`${COVERAGE}|${key}|hasBoard`, `${COVERAGE}：${key} 不再要求有棋盘`)
          }
        }
      }
    }
  }

  const benchBefore = at(parent, BENCH)
  const benchAfter = at(commit, BENCH)
  if (benchBefore !== null) {
    if (benchAfter === null) add(BENCH, `${BENCH} 被删了`)
    else {
      const parse = (text, rev) => {
        try {
          return JSON.parse(text)
        } catch (error) {
          fail(`${rev.slice(0, 7)} 的 ${BENCH} 不是合法 JSON：${error.message}`)
        }
      }
      const before = parse(benchBefore, parent)
      const after = parse(benchAfter, commit)
      const rowKey = (row) => `${row.difficulty}|${row.position}`
      const afterRows = new Map((after.rows ?? []).map((row) => [rowKey(row), row]))
      for (const row of before.rows ?? []) {
        const key = rowKey(row)
        const current = afterRows.get(key)
        if (current === undefined) add(`${BENCH}|${key}`, `${BENCH} 删掉了行 ${key}`)
        else {
          if (row.gated === true && current.gated !== true) {
            add(`${BENCH}|${key}|gated`, `${BENCH} 的 ${key} 取消了断言（gated: true → ${JSON.stringify(current.gated)}）`)
          }
          // gate.mjs 对这几项做判等：把期望值改成退化后的结果，闸门就把退化当成了基线。
          for (const field of ['depth', 'nodes', 'budgetMs', 'reason']) {
            // reason 是后加的字段：原来没有、这次补上是收紧；原来有的改掉或删掉才算。
            if (field === 'reason' && row.reason === undefined) continue
            if (!same(row[field], current[field])) {
              add(
                `${BENCH}|${key}|${field}`,
                `${BENCH} 的 ${key} 改了 ${field}（${JSON.stringify(row[field])} → ${JSON.stringify(current[field])}）`,
              )
            }
          }
        }
      }
      if (!same(before.maxBudgetRatio, after.maxBudgetRatio)) {
        add(`${BENCH}|maxBudgetRatio`, `${BENCH} 改了 maxBudgetRatio（${before.maxBudgetRatio} → ${JSON.stringify(after.maxBudgetRatio)}）`)
      }
      for (const group of ['threat', 'vct']) {
        const afterItems = new Map((after.invariants?.[group] ?? []).map((item) => [item.name, item]))
        for (const item of before.invariants?.[group] ?? []) {
          const current = afterItems.get(item.name)
          const key = `${BENCH}|${group}|${item.name}`
          if (current === undefined) add(key, `${BENCH} 删掉了 invariants.${group}「${item.name}」`)
          else if (!same(item, current)) add(key, `${BENCH} 改了 invariants.${group}「${item.name}」的期望值`)
        }
      }
      for (const field of ['evaluateCalls', 'analysisPoints']) {
        if (!same(before.invariants?.[field], after.invariants?.[field])) {
          add(
            `${BENCH}|${field}`,
            `${BENCH} 改了 invariants.${field}（${JSON.stringify(before.invariants?.[field])} → ${JSON.stringify(after.invariants?.[field])}）`,
          )
        }
      }
    }
  }

  return out
}

/** 合并提交相对某个父的一项放宽，是不是另一个父那一侧做完带进来的（判据见文件头）。 */
function broughtIn(key, merge, parent, parents) {
  return parents.some((other) => {
    if (other === parent || loosened(other, merge).has(key)) return false
    let bases
    try {
      bases = git('merge-base', '--all', parent, other).split('\n').filter(Boolean)
    } catch {
      return false // 两段不相干的历史：没有合并基可对照，按合并自己放宽算
    }
    return bases.every((base) => loosened(base, other).has(key) && !loosened(parent, base).has(key))
  })
}

/** 标记单独成行，且后面有理由文字（署名类的尾注不算理由）。 */
function markedWithReason(commit) {
  const lines = git('log', '-1', '--format=%B', commit)
    .split('\n')
    .map((line) => line.trim())
  const at = lines.indexOf(MARKER)
  return at !== -1 && lines.slice(at + 1).some((line) => line !== '' && line !== MARKER && !/^[\w-]+-by:/i.test(line))
}

/** 当前覆盖基线里的重复项：个数在、名字没了，棘轮实际比到的控件就少了。 */
function coverageDuplicates() {
  const source = at('HEAD', COVERAGE)
  if (source === null) return []
  const out = []
  const rows = new Set()
  for (const row of JSON.parse(source).rows) {
    const key = coverageKey(row)
    if (rows.has(key)) out.push(`行 ${key} 出现了两次`)
    rows.add(key)
    for (const [field, label] of COVERAGE_LISTS) {
      const items = row[field] ?? []
      const extra = items.length - new Set(items).size
      if (extra > 0) out.push(`${key} 的${label}里有 ${extra} 个重复项`)
    }
  }
  return out
}

const report = (log, lines) => {
  for (const line of lines.slice(0, 10)) log(`  - ${line}`)
  if (lines.length > 10) log(`  ……还有 ${lines.length - 10} 处`)
}

const commits = git('rev-list', '--reverse', '--topo-order', '--parents', `${base}..HEAD`)
  .split('\n')
  .filter(Boolean)
  .map((line) => line.split(' '))
if (commits.length === 0) fail(`起点 ${since} 与 HEAD 之间没有待审计的提交`)
let blocked = 0
for (const [commit, ...parents] of commits) {
  const found = new Map()
  for (const parent of parents) {
    for (const [key, message] of loosened(parent, commit)) {
      if (parents.length > 1 && broughtIn(key, commit, parent, parents)) continue
      found.set(key, parents.length > 1 ? `${message}（相对父提交 ${parent.slice(0, 12)}）` : message)
    }
  }
  if (found.size === 0) continue
  const problems = [...found.values()]
  const subject = git('log', '-1', '--format=%s', commit).trim()
  const head = `${commit.slice(0, 12)}「${subject}」`
  if (markedWithReason(commit)) {
    console.log(`⚠ 基线守卫：${head} 放宽了基线，提交信息里有 ${MARKER} 与理由，放行：`)
    report(console.log, problems)
    continue
  }
  blocked += 1
  console.error(`✗ 基线守卫：${head} 放宽了 ${problems.length} 处：`)
  report(console.error, problems)
}

const duplicates = coverageDuplicates()
if (duplicates.length > 0) {
  console.error(`✗ 基线守卫：${COVERAGE} 里有重复项（${duplicates.length} 处，标记也不放行，去掉重复）：`)
  report(console.error, duplicates)
}

if (blocked > 0) {
  console.error(`  真要调低，在那个提交的信息里单独写一行 ${MARKER}、下面写明理由（git commit --amend / rebase 改写那个提交）。`)
}
if (blocked > 0 || duplicates.length > 0) process.exit(1)
console.log(`✓ 基线守卫：自 ${since} 起 ${commits.length} 个提交，测试条数、包体预算、探针覆盖、基准基线都没有被悄悄放宽`)
