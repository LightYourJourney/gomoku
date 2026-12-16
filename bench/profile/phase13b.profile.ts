import { writeFileSync } from 'node:fs'
import { loadavg } from 'node:os'
import { performance } from 'node:perf_hooks'
import { test } from 'vitest'
import { DIFFICULTY_PARAMS } from '../../src/ai/difficulty'
import { startAiCounters, stopAiCounters, type AiCallCounters } from '../../src/ai/metrics'
import { searchBoard, searchOptionsFor } from '../../src/ai/search'
import { findForcedWin } from '../../src/ai/threat'
import { buildPhase13bWorkloads, type Phase13bCategory, type Phase13bWorkload } from '../eval/phase13b-baseline'
import { buildMeta, metaLines, writeExperiment } from '../eval/meta'
import { pct } from '../eval/stats'
import { pointKey } from '../eval/types'
import { aggregate, startProfiling, stopProfiling, type Aggregate, type CpuProfile } from './inspector'

/**
 * Phase 13B.0 CPU 剖析（search-3，固定深度、固定时钟、关闭 VCF）。
 *
 * 为什么关闭 VCF：四三题在 hard/expert 下会被 VCF 直接命中而在 depth 0 返回，
 * 主搜索根本不会运行；要观察排序/评估/递归的热点必须把主搜索单独跑起来。
 * VCF 本身的独立成本在 `vcfProbes` 段单独记录，不与这里的份额混用。
 *
 * 每个类别（Opening/Middle/Tactical/Near-full）单独开始/停止一次 V8 Profiler，
 * 避免把不同局面的权重混在一起；计数另跑一趟（计数器关闭后才采样）。
 */

const OUT_DIR = process.env.PHASE13B_OUT_DIR ?? 'bench/profile/phase13b-results'
const SAMPLE_INTERVAL_US = 100
const FIXED_BUDGET_MS = 1_000_000_000
const FIXED_CLOCK = (): number => 0
const CATEGORIES: readonly Phase13bCategory[] = ['opening', 'middle', 'tactical', 'near-full']

interface ProfileTask {
  readonly id: string
  readonly category: Phase13bCategory
  readonly depth: number
  readonly workload: Phase13bWorkload
}

function buildTasks(workloads: readonly Phase13bWorkload[]): ProfileTask[] {
  const depth5Ids = new Set([
    'opening-diagonal',
    'quiet-midgame',
    'four-three-basic',
    'nearly-full-8-holes',
  ])
  return workloads.flatMap((workload) => {
    const tasks: ProfileTask[] = [{ id: workload.id, category: workload.category, depth: 4, workload }]
    if (depth5Ids.has(workload.id)) {
      tasks.push({ id: workload.id, category: workload.category, depth: 5, workload })
    }
    return tasks
  })
}

function optionsFor(depth: number) {
  const base = searchOptionsFor(DIFFICULTY_PARAMS.hard, { budgetMs: FIXED_BUDGET_MS })
  return {
    ...base,
    maxDepth: depth,
    threatPlies: 0,
    threatThrees: false,
    transposition: true,
  }
}

interface TaskRow {
  readonly id: string
  readonly category: Phase13bCategory
  readonly depth: number
  readonly candidates: number
  readonly nodes: number
  readonly depthReached: number
  readonly reason: string
  readonly moveKey: string | null
  readonly score: number
  readonly ttHits: number
  readonly elapsedMs: number
}

function taskOutcome(row: TaskRow): string {
  return JSON.stringify({
    id: row.id,
    depth: row.depth,
    nodes: row.nodes,
    depthReached: row.depthReached,
    reason: row.reason,
    moveKey: row.moveKey,
    score: row.score,
    ttHits: row.ttHits,
  })
}

function runTask(task: ProfileTask): TaskRow {
  const startedAt = performance.now()
  const outcome = searchBoard(task.workload.board, task.workload.player, optionsFor(task.depth), FIXED_CLOCK)
  return {
    id: task.id,
    category: task.category,
    depth: task.depth,
    candidates: task.workload.candidateCount,
    nodes: outcome.nodes,
    depthReached: outcome.depth,
    reason: outcome.reason,
    moveKey: outcome.move === null ? null : pointKey(outcome.move),
    score: outcome.score,
    ttHits: outcome.ttHits,
    elapsedMs: performance.now() - startedAt,
  }
}

const GROUP_BY_FILE: Readonly<Record<string, string>> = {
  'candidates.ts': '候选生成（candidates）',
  'patterns.ts': '棋型识别 / 方向扫描 / 排序打分（patterns）',
  'evaluate.ts': '局面评估（evaluate）',
  'incrementalEvaluate.ts': '增量局面评估（incrementalEvaluate）',
  'search.ts': '搜索递归 / 根搜索 / 叶子结算（search）',
  'transposition.ts': '置换表（transposition）',
  'threat.ts': '算杀 VCF（threat）',
  'board.ts': '棋盘辅助（board）',
  'types.ts': '棋盘辅助（types）',
  'metrics.ts': '调用计数（metrics）',
  'inspector.ts': '剖析器自身（inspector）',
}

interface SampleCounts {
  readonly total: number
  readonly gc: number
  readonly idle: number
  readonly program: number
  readonly functions: number
  readonly anonymous: number
}

function sampleCounts(profile: CpuProfile): SampleCounts {
  const byId = new Map(profile.nodes.map((node) => [node.id, node]))
  let gc = 0
  let idle = 0
  let program = 0
  let functions = 0
  let anonymous = 0
  for (const id of profile.samples) {
    const node = byId.get(id)
    const name = node?.callFrame.functionName ?? ''
    if (name === '(garbage collector)') gc++
    else if (name === '(idle)') idle++
    else if (name === '(program)' || name === '(root)') program++
    else {
      functions++
      if (name === '') anonymous++
    }
  }
  return { total: profile.samples.length, gc, idle, program, functions, anonymous }
}

interface GroupRow {
  readonly group: string
  readonly hits: number
  readonly selfUs: number
  /** 主口径：采样命中数 / 全部采样数。高负载下比 timeDeltas 稳定。 */
  readonly sampleShare: number
  /** 参考口径：自身耗时 / timeDeltas 总时长（可能被调度空档放大）。 */
  readonly timeShare: number
}

function groupShares(totals: Aggregate, sampleTotal: number): GroupRow[] {
  const map = new Map<string, { hits: number; selfUs: number }>()
  for (const row of totals.functions) {
    const file = row.url.split('/').pop() ?? row.url
    const group = GROUP_BY_FILE[file] ?? (row.name === '(匿名)' ? '匿名 / 未知' : `其他（${file || 'native'}）`)
    const entry = map.get(group) ?? { hits: 0, selfUs: 0 }
    entry.hits += row.hits
    entry.selfUs += row.selfUs
    map.set(group, entry)
  }
  return [...map.entries()]
    .map(([group, entry]) => ({
      group,
      hits: entry.hits,
      selfUs: entry.selfUs,
      sampleShare: sampleTotal === 0 ? 0 : entry.hits / sampleTotal,
      timeShare: totals.totalUs === 0 ? 0 : entry.selfUs / totals.totalUs,
    }))
    .sort((a, b) => b.sampleShare - a.sampleShare)
}

function sampleShare(row: { readonly hits: number; readonly share: number }, sampleTotal: number): number {
  return sampleTotal === 0 ? 0 : row.hits / sampleTotal
}

function combineAggregates(aggregates: readonly Aggregate[]): Aggregate {
  const totalUs = aggregates.reduce((sum, item) => sum + item.totalUs, 0)
  const byFunction = new Map<string, { name: string; url: string; selfUs: number; hits: number }>()
  let gcUs = 0
  let idleUs = 0
  let programUs = 0
  let anonymousUs = 0
  for (const item of aggregates) {
    gcUs += item.gcUs
    idleUs += item.idleUs
    programUs += item.programUs
    anonymousUs += item.anonymousUs
    for (const row of item.functions) {
      const key = `${row.name}@${row.url}`
      const entry = byFunction.get(key) ?? { name: row.name, url: row.url, selfUs: 0, hits: 0 }
      entry.selfUs += row.selfUs
      entry.hits += row.hits
      byFunction.set(key, entry)
    }
  }
  const functions = [...byFunction.values()]
    .sort((a, b) => b.hits - a.hits)
    .map((row) => ({ ...row, share: totalUs === 0 ? 0 : row.selfUs / totalUs }))
  return {
    totalUs,
    busyUs: totalUs - idleUs,
    functions,
    gcUs,
    idleUs,
    programUs,
    anonymousUs,
  }
}

interface CategoryProfile {
  readonly category: Phase13bCategory
  readonly tasks: readonly TaskRow[]
  readonly sampleCount: number
  readonly sampleCounts: SampleCounts
  readonly calls: AiCallCounters
  readonly totals: Aggregate
  readonly groups: readonly GroupRow[]
  readonly topFunctions: readonly (Aggregate['functions'][number] & { readonly sampleShare: number })[]
  readonly derived: {
    /** 主口径：采样命中占比。 */
    readonly sampleGcShare: number
    readonly sampleIdleShare: number
    readonly sampleProgramShare: number
    readonly sampleAnonymousShare: number
    readonly sampleFunctionsShare: number
    /** 参考口径：timeDeltas（高负载下可能失真）。 */
    readonly timeGcShare: number
    readonly timeAnonymousShare: number
    readonly timeDeltaPerSampleUs: number
    readonly candidatesPerOrdering: number
    readonly analyzeFastPerCandidate: number
    readonly threatScorePerCandidate: number
    readonly ttProbesPerNode: number
  }
}

function loadTriple(): [number, number, number] {
  const load = loadavg()
  return [load[0] ?? 0, load[1] ?? 0, load[2] ?? 0]
}

test('Phase 13B.0 固定深度 CPU 剖析（四类局面）', async () => {
  const startedAt = new Date()
  const loadAtStart = loadTriple()
  const workloads = buildPhase13bWorkloads()
  const tasks = buildTasks(workloads)

  // 预热：用较浅深度覆盖所有局面与搜索路径，不计入任何采样/计数。
  for (const task of tasks) {
    const base = optionsFor(Math.min(3, task.depth))
    searchBoard(task.workload.board, task.workload.player, base, FIXED_CLOCK)
  }

  const categoryProfiles: CategoryProfile[] = []
  const rawProfiles = new Map<Phase13bCategory, CpuProfile>()
  const aggregated: Aggregate[] = []
  const categorySamples: SampleCounts[] = []

  for (const category of CATEGORIES) {
    const categoryTasks = tasks.filter((task) => task.category === category)

    // 计数趟：与采样趟分开，避免 countCall 自身样本污染 profile。
    startAiCounters()
    const countedTasks = categoryTasks.map(runTask)
    const counted = stopAiCounters()
    if (counted === null) throw new Error('计数器未开启')

    const session = await startProfiling(SAMPLE_INTERVAL_US)
    const profiledTasks: TaskRow[] = []
    for (const task of categoryTasks) profiledTasks.push(runTask(task))
    const profile = await stopProfiling(session)
    rawProfiles.set(category, profile)

    if (countedTasks.some((row, index) => taskOutcome(row) !== taskOutcome(profiledTasks[index]!))) {
      throw new Error(`${category}：计数趟与采样趟的节点/深度/着法/分数/置换命中不一致`)
    }

    const totals = aggregate(profile)
    aggregated.push(totals)
    const counts = sampleCounts(profile)
    categorySamples.push(counts)
    const nodes = profiledTasks.reduce((sum, row) => sum + row.nodes, 0)
    const sampleTotal = counts.total
    categoryProfiles.push({
      category,
      tasks: profiledTasks,
      sampleCount: profile.samples.length,
      sampleCounts: counts,
      calls: counted,
      totals,
      groups: groupShares(totals, sampleTotal),
      topFunctions: totals.functions.map((row) => ({ ...row, sampleShare: sampleShare(row, sampleTotal) })),
      derived: {
        sampleGcShare: sampleTotal === 0 ? 0 : counts.gc / sampleTotal,
        sampleIdleShare: sampleTotal === 0 ? 0 : counts.idle / sampleTotal,
        sampleProgramShare: sampleTotal === 0 ? 0 : counts.program / sampleTotal,
        sampleAnonymousShare: sampleTotal === 0 ? 0 : counts.anonymous / sampleTotal,
        sampleFunctionsShare: sampleTotal === 0 ? 0 : counts.functions / sampleTotal,
        timeGcShare: totals.totalUs === 0 ? 0 : totals.gcUs / totals.totalUs,
        timeAnonymousShare: totals.totalUs === 0 ? 0 : totals.anonymousUs / totals.totalUs,
        timeDeltaPerSampleUs: sampleTotal === 0 ? 0 : totals.totalUs / sampleTotal,
        candidatesPerOrdering:
          counted.orderMoves === 0 ? 0 : counted.orderCandidates / counted.orderMoves,
        analyzeFastPerCandidate:
          counted.orderCandidates === 0 ? 0 : counted.analyzeFast / counted.orderCandidates,
        threatScorePerCandidate:
          counted.orderCandidates === 0 ? 0 : counted.threatScoreWith / counted.orderCandidates,
        ttProbesPerNode: nodes === 0 ? 0 : counted.ttProbe / nodes,
      },
    })
  }

  const combined = combineAggregates(aggregated)
  const combinedSampleCounts: SampleCounts = {
    total: categorySamples.reduce((sum, item) => sum + item.total, 0),
    gc: categorySamples.reduce((sum, item) => sum + item.gc, 0),
    idle: categorySamples.reduce((sum, item) => sum + item.idle, 0),
    program: categorySamples.reduce((sum, item) => sum + item.program, 0),
    functions: categorySamples.reduce((sum, item) => sum + item.functions, 0),
    anonymous: categorySamples.reduce((sum, item) => sum + item.anonymous, 0),
  }
  const combinedGroups = groupShares(combined, combinedSampleCounts.total)
  const combinedTopFunctions = combined.functions
    .slice(0, 25)
    .map((row) => ({ ...row, sampleShare: sampleShare(row, combinedSampleCounts.total) }))

  // VCF 独立探针：先预热一次（不计入结果），再单独记录调用次数与节点；
  // 不混入上面的主搜索 profile 份额。
  findForcedWin(workloads[0]!.board, workloads[0]!.player, {
    maxPlies: 13,
    allowThrees: false,
    deadline: Number.POSITIVE_INFINITY,
    now: () => 0,
  })
  const vcfProbes = workloads.flatMap((workload) =>
    [5, 9, 13].map((maxPlies) => {
      startAiCounters()
      const startedAtMs = performance.now()
      const result = findForcedWin(workload.board, workload.player, {
        maxPlies,
        allowThrees: false,
        deadline: Number.POSITIVE_INFINITY,
        now: () => 0,
      })
      const elapsedMs = performance.now() - startedAtMs
      const calls = stopAiCounters()
      if (calls === null) throw new Error('VCF 计数器未开启')
      return {
        positionId: workload.id,
        category: workload.category,
        maxPlies,
        found: result.move !== null,
        moveKey: result.move === null ? null : pointKey(result.move),
        plies: result.plies,
        nodes: result.nodes,
        elapsedMs,
        calls,
      }
    }),
  )

  const meta = buildMeta({
    kind: 'phase13b-cpu-profile',
    command: `PHASE13B_OUT_DIR=${OUT_DIR} yarn vitest run --config vitest.profile.config.ts bench/profile/phase13b.profile.ts`,
    config: {
      sampleIntervalUs: SAMPLE_INTERVAL_US,
      depth: 4,
      depth5Representatives: ['opening-diagonal', 'quiet-midgame', 'four-three-basic', 'nearly-full-8-holes'],
      width: DIFFICULTY_PARAMS.hard.width,
      threatPlies: 0,
      transposition: true,
      clock: 'fixed',
      separateCountPass: true,
      mainProfileRuns: tasks.length * 2,
      vcfProbes: { maxPlies: [5, 9, 13], allowThrees: false, runs: vcfProbes.length },
    },
    seed: null,
    sampleSize: tasks.length * 2 + vcfProbes.length,
    startedAt,
    loadAtStart,
    notes: [
      'V8 CPU Profiler 采样间隔 100 µs；采样命中用于估计自身时间占比，命中次数不是函数调用次数。',
      '高负载下 timeDeltas 含调度空档；主口径为采样命中占比，timeDeltas 占比仅留作参考/JSON 追溯。',
      '固定深度、固定时钟：节点数确定；主搜索关闭算杀，VCF 单独以探针记录。',
      '每类单独开关一次 Profiler；计数趟与采样趟分开，计数关闭后才采样。',
    ],
  })

  const timeDeltaValues = categoryProfiles.map((profile) => profile.derived.timeDeltaPerSampleUs)
  const minTimeDelta = Math.min(...timeDeltaValues).toFixed(0)
  const maxTimeDelta = Math.max(...timeDeltaValues).toFixed(0)
  const markdown = [
    '# Phase 13B.0 CPU 剖析（固定深度，关闭算杀）',
    '',
    ...metaLines(meta),
    '',
    '## 方法',
    '',
    '- 固定时钟 + 固定深度（全部 8 个局面深度 4，每类另加一个代表局面深度 5），关闭算杀，开启置换表，hard 宽度 12。',
    '- 每类单独开始/停止 V8 Profiler；计数阶段开启 `ai/metrics.ts` 计数器，采样阶段关闭计数器。',
    `- **主口径为采样命中占比（\`hits / samples\`）**；高负载下 \`timeDeltas\` 会包含大段调度空档（本次平均 ${minTimeDelta}–${maxTimeDelta} µs/采样，远超 100 µs 采样间隔），因此按时间差归因会把空档算到个别函数头上，仅保留在 JSON 作为参考。`,
    '- 采样命中数不是函数调用次数；精确调用次数来自计数趟。GC、idle、program 与匿名内联帧单列。',
    '',
    '## 分类任务与采样规模',
    '',
    '| 类别 | 任务（局面@深度） | 节点 | 采样数 | 平均 timeDelta µs/采样 | GC 样本 | idle | program | 匿名帧 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...categoryProfiles.map(
      (profile) =>
        `| ${profile.category} | ${profile.tasks.map((task) => `${task.id}@${task.depth}`).join('、')} | ` +
        `${profile.tasks.reduce((sum, task) => sum + task.nodes, 0)} | ${profile.sampleCount} | ` +
        `${profile.derived.timeDeltaPerSampleUs.toFixed(0)} | ${pct(profile.derived.sampleGcShare)} | ` +
        `${pct(profile.derived.sampleIdleShare)} | ${pct(profile.derived.sampleProgramShare)} | ${pct(profile.derived.sampleAnonymousShare)} |`,
    ),
    '',
    '## 采样占比按模块归属（每类）',
    '',
    '| 类别 | 归属 | 采样占比（主口径） | 时间差占比（参考） |',
    '| --- | --- | --- | --- |',
    ...categoryProfiles.flatMap((profile) =>
      profile.groups.map(
        (group) =>
          `| ${profile.category} | ${group.group} | ${pct(group.sampleShare)} | ${pct(group.timeShare)} |`,
      ),
    ),
    '',
    '## 主搜索热点函数 Top 12（每类，按采样命中排序）',
    '',
    ...categoryProfiles.flatMap((profile) => [
      `### ${profile.category}`,
      '',
      '| 函数 | 文件 | 采样占比 | 采样命中数 |',
      '| --- | --- | --- | --- |',
      ...[...profile.topFunctions]
        .sort((a, b) => b.sampleShare - a.sampleShare)
        .slice(0, 12)
        .map((row) => `| \`${row.name}\` | ${row.url} | ${pct(row.sampleShare)} | ${row.hits} |`),
      '',
    ]),
    '## 调用次数（计数趟，主搜索关闭算杀）',
    '',
    '| 类别 | 节点 | candidateMoves | orderMoves | orderCandidates | analyzeFast | threatScoreWith | ttProbe | ttStore | 候选/次排序 | analyzeFast/候选 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...categoryProfiles.map(
      (profile) =>
        `| ${profile.category} | ${profile.tasks.reduce((sum, task) => sum + task.nodes, 0)} | ` +
        `${profile.calls.candidateMoves} | ${profile.calls.orderMoves} | ${profile.calls.orderCandidates} | ` +
        `${profile.calls.analyzeFast} | ${profile.calls.threatScoreWith} | ${profile.calls.ttProbe} | ` +
        `${profile.calls.ttStore} | ${profile.derived.candidatesPerOrdering.toFixed(1)} | ` +
        `${profile.derived.analyzeFastPerCandidate.toFixed(2)} |`,
    ),
    '',
    '## 全部类别合计',
    '',
    '| 归属 | 采样占比（主口径） | 时间差占比（参考） |',
    '| --- | --- | --- |',
    ...combinedGroups.map(
      (group) => `| ${group.group} | ${pct(group.sampleShare)} | ${pct(group.timeShare)} |`,
    ),
    '',
    `全部类别合计：采样 ${combinedSampleCounts.total} 个；GC 样本 ${pct(combinedSampleCounts.total === 0 ? 0 : combinedSampleCounts.gc / combinedSampleCounts.total)}，` +
      `匿名帧样本 ${pct(combinedSampleCounts.total === 0 ? 0 : combinedSampleCounts.anonymous / combinedSampleCounts.total)}，` +
      `函数样本合计 ${pct(combinedSampleCounts.total === 0 ? 0 : combinedSampleCounts.functions / combinedSampleCounts.total)}。`,
    '',
    '合计热点 Top 20（按采样命中）：',
    '',
    '| 函数 | 文件 | 采样占比 | 采样命中数 |',
    '| --- | --- | --- | --- |',
    ...combinedTopFunctions
      .slice(0, 20)
      .map((row) => `| \`${row.name}\` | ${row.url} | ${pct(row.sampleShare)} | ${row.hits} |`),
    '',
    '## VCF 独立探针（固定时钟、墙钟计时、不参与上面的份额）',
    '',
    '| 局面 | 类别 | 上界 | 找到 | 着法 | 手数 | 节点 | 墙钟 ms | analyzeFast | threatScoreWith | candidateMoves |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...vcfProbes.map(
      (row) =>
        `| \`${row.positionId}\` | ${row.category} | ${row.maxPlies} | ${row.found ? '是' : '否'} | ` +
        `${row.moveKey === null ? '—' : `(${row.moveKey})`} | ${row.plies} | ${row.nodes} | ` +
        `${row.elapsedMs.toFixed(2)} | ${row.calls.analyzeFast} | ${row.calls.threatScoreWith} | ${row.calls.candidateMoves} |`,
    ),
    '',
    '## 局限',
    '',
    '- 采样剖析有采样噪声；本次在高负载下运行，主口径用样本命中占比降低调度空档的影响，但仍只是诊断。',
    '- 固定深度、关闭算杀测的是主搜索内部构成；真实请求在 tactical 局面可能先被 VCF 命中直接返回。',
    '- 函数名与内联帧受 V8 内联影响，匿名帧无法精确归属；模块归属仅按样本函数所在文件汇总。',
    `- 原始结果：\`${'{{OUTPUT_FILE}}'}\`；同一时间戳的 \`*-<category>.cpuprofile\` 保存了原始采样。`,
    '',
  ].join('\n')

  const payload = {
    meta,
    categoryProfiles,
    combined: { ...combined, sampleCounts: combinedSampleCounts },
    combinedGroups,
    combinedTopFunctions,
    vcfProbes,
  }
  const written = writeExperiment('phase13b-cpu-profile', payload, markdown, OUT_DIR)
  const stem = written.jsonPath.replace(/\.json$/, '')
  for (const [category, profile] of rawProfiles) {
    writeFileSync(`${stem}-${category}.cpuprofile`, `${JSON.stringify(profile)}\n`, { flag: 'wx' })
  }

  console.log('\n=== Phase 13B.0 CPU 剖析（固定深度 4/5，关闭算杀）===')
  for (const profile of categoryProfiles) {
    console.log(
      `${profile.category}: 节点 ${profile.tasks.reduce((sum, task) => sum + task.nodes, 0)}，采样 ${profile.sampleCount}，` +
        `排序/棋型 ${pct(profile.groups.find((g) => g.group.includes('patterns'))?.sampleShare ?? 0)}，` +
        `评估 ${pct(profile.groups.filter((g) => g.group.includes('评估')).reduce((sum, g) => sum + g.sampleShare, 0))}，` +
        `GC 样本 ${pct(profile.derived.sampleGcShare)}，匿名帧样本 ${pct(profile.derived.sampleAnonymousShare)}`,
    )
  }
  console.log(`结果：${written.jsonPath}\n      ${written.markdownPath}`)
}, 900_000)
