import { loadavg } from 'node:os'
import { test } from 'vitest'
import { DIFFICULTIES, DIFFICULTY_LABELS, DIFFICULTY_PARAMS, isDifficulty } from '../../src/ai/difficulty'
import type { Difficulty } from '../../src/ai/types'
import { hasFive } from './prover'
import { buildMeta, writeExperiment, type RunMeta } from './meta'
import { EVAL_OPENINGS, randomOpenings, type EvalOpening } from './openings'
import {
  buildPerfWorkloads,
  renderPerformanceMarkdown,
  runPerformanceExperiment,
  type PerformancePayload,
} from './performance'
import {
  renderSearchQualityMarkdown,
  runBudgetSweep,
  runRankingProbes,
  runDepthLadder,
  runThreatEffect,
  runTtEffect,
  runWidthSweep,
  SEARCH_QUALITY_IDS,
  type SearchQualityPayload,
} from './search-quality'
import {
  buildPhase13bWorkloads,
  renderPhase13bMarkdown,
  runPhase13bBaseline,
  type Phase13bBaselinePayload,
} from './phase13b-baseline'
import { buildSuite, renderTacticsMarkdown, runAllTiers, summarizeSuite, type TacticsPayload } from './tactics-run'
import {
  renderPhase13b1AbMarkdown,
  renderPhase13b1SpecialMarkdown,
  runPhase13b1Ab,
  runPhase13b1Special,
  type AbPayload,
  type SpecialPayload,
} from './phase13b1'
import {
  PHASE13B2_EXTRA_TACTICS,
  loadAtStart as load13b2Start,
  phase13b2Meta,
  renderPhase13b2MatchesMarkdown,
  renderPhase13b2MatrixMarkdown,
  renderPhase13b2PerfMarkdown,
  renderPhase13b2TiersMarkdown,
  renderMetaHeader,
  runPhase13b2Matches,
  runPhase13b2Matrix,
  runPhase13b2Perf,
  runPhase13b2Tiers,
  validateExtraTactics,
} from './phase13b2'
import {
  PHASE13C_HARD_TACTICS,
  phase13cLoadAtStart,
  renderPhase13cH1Markdown,
  renderPhase13cHardTacticsMarkdown,
  runPhase13cH1,
  runPhase13cHardTactics,
  validateHardTactics,
} from './phase13c'
import { renderMatchMarkdown, runEvalMatch, type MatchEngineConfig, type MatchPayload } from './match'
import { pct } from './stats'

/**
 * Phase 13A 评测入口：`yarn eval`。
 *
 * `EVAL_MODE`：`tactics`（默认）/ `search` / `perf` / `matches` / `baseline13b` / `phase13b1` / `phase13b1ab` / `all`。
 * 所有模式都会把原始 JSON 与 Markdown 写到 `bench/eval/results/`（不覆盖旧文件），
 * 并把提交、引擎版本、规则、环境、负载、种子与样本量写入 `meta`。
 */

const RESULT_PREFIX: Record<string, string> = {
  tactics: 'tactics-v2',
  search: 'search-quality',
  perf: 'performance',
  matches: 'match',
  baseline13b: 'phase13b-baseline',
  phase13b1: 'phase13b1-special',
  phase13b1ab: 'phase13b1-ab',
  phase13b2matrix: 'phase13b2-matrix',
  phase13b2tiers: 'phase13b2-tiers',
  phase13b2perf: 'phase13b2-perf',
  phase13b2matches: 'phase13b2-match',
  phase13chard: 'phase13c-hard-tactics',
  phase13ch1: 'phase13c-h1',
}

function env(name: string): string | undefined {
  const value = process.env[name]
  return value === undefined || value === '' ? undefined : value
}

function difficultyEnv(name: string, fallback: Difficulty): Difficulty {
  const value = env(name) ?? fallback
  if (!isDifficulty(value)) {
    throw new Error(`${name}=${value} 不是合法难度`)
  }
  return value
}

function positiveInt(name: string, fallback: number): number {
  const value = env(name)
  if (value === undefined) return fallback
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed <= 0) throw new Error(`${name}=${value} 必须是正整数`)
  return parsed
}

function envInt(name: string, min: number): number | undefined {
  const value = env(name)
  if (value === undefined) return undefined
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < min) {
    throw new Error(`${name}=${value} 必须是不小于 ${min} 的整数`)
  }
  return parsed
}

function startLoad(): [number, number, number] {
  const load = loadavg()
  return [load[0] ?? 0, load[1] ?? 0, load[2] ?? 0]
}

function prepareSuite() {
  const suite = buildSuite()
  for (const entry of suite) {
    const { position, board, derived } = entry
    if (hasFive(board, 1) || hasFive(board, 2)) {
      throw new Error(`${position.id}：初始棋盘已经存在五连`)
    }
    if (derived.limited) throw new Error(`${position.id}：独立证明触及节点上限，不得用于正式评测`)
    if (derived.formal && derived.accepted.length === 0) {
      throw new Error(`${position.id}：正式题的可接受答案集合为空`)
    }
    if (!derived.formal && position.goal.kind !== 'lost-diagnostic' && position.goal.kind !== 'quiet-diagnostic') {
      throw new Error(`${position.id}：诊断题的目标类型不一致`)
    }
  }
  return suite
}

function runTacticsMode(): void {
  const startedAt = new Date()
  const loadAtStart = startLoad()
  const suite = prepareSuite()
  const tiers = runAllTiers(suite)
  const sampleSize = tiers.reduce((sum, tier) => sum + tier.cases.length, 0)
  const meta: RunMeta = buildMeta({
    kind: 'tactics',
    command: env('EVAL_COMMAND') ?? 'EVAL_MODE=tactics yarn eval',
    config: {
      clock: 'real',
      tiers: DIFFICULTIES,
      budgetsMs: Object.fromEntries(DIFFICULTIES.map((d) => [d, DIFFICULTY_PARAMS[d].budgetMs])),
      positions: suite.length,
      formal: suite.filter((entry) => entry.derived.formal).length,
      diagnostic: suite.filter((entry) => !entry.derived.formal).length,
      budgetOverrides: Object.fromEntries(
        suite
          .filter((entry) => entry.position.budgetMs !== undefined)
          .map((entry) => [entry.position.id, entry.position.budgetMs]),
      ),
    },
    seed: null,
    sampleSize,
    startedAt,
    loadAtStart,
    notes: [
      '战术判定只使用 core/rules 与独立证明器；诊断题不计入正式正确率。',
      '真实时钟 + 正式难度预算；耗时与超时分类与负载相关；高负载时报告顶部给出警告。',
    ],
  })
  const payload: TacticsPayload = { meta, suite: summarizeSuite(suite), tiers }
  const written = writeExperiment(RESULT_PREFIX.tactics!, payload, renderTacticsMarkdown(payload))
  console.log('\n=== Phase 13A 战术评测（正式预算）===')
  for (const tier of tiers) {
    console.log(
      `${tier.label}\t通过 ${tier.passed}/${tier.formal}\t失败 ${tier.failed}\t诊断 ${tier.diagnostic}\t` +
        `合法 ${tier.legal}/${tier.cases.length}\t超时 ${tier.timeouts}（完成层 ${tier.timeoutCompletedDepth} / 兜底 ${tier.timeoutFallbackDepth0}）`,
    )
  }
  console.log(`结果：${written.jsonPath}\n      ${written.markdownPath}`)
}

function runSearchMode(): void {
  const startedAt = new Date()
  const loadAtStart = startLoad()
  const suite = prepareSuite()
  const depthLadder = runDepthLadder(suite)
  const formalSuite = suite.filter((entry) => entry.derived.formal)
  const widthSweeps = [
    ...runWidthSweep(formalSuite, { depths: [2], widths: [4, 6, 8, 10, 12, 14, 20, 30] }),
    ...runWidthSweep(suite, { depths: [4], widths: [6, 10, 14], ids: SEARCH_QUALITY_IDS }),
  ]
  const ttEffect = runTtEffect(suite)
  const threatEffect = runThreatEffect(suite)
  const budgetSweep = runBudgetSweep(suite)
  const rankingProbes = runRankingProbes(suite)
  const sampleSize =
    depthLadder.rows.length +
    widthSweeps.reduce((sum, sweep) => sum + sweep.rows.length, 0) +
    ttEffect.rows.length +
    threatEffect.rows.length +
    budgetSweep.rows.length +
    rankingProbes.length
  const meta: RunMeta = buildMeta({
    kind: 'search-quality',
    command: env('EVAL_COMMAND') ?? 'EVAL_MODE=search yarn eval',
    config: {
      depthLadder: { ids: depthLadder.ids, depths: depthLadder.depths, ...depthLadder.config },
      widthSweeps: widthSweeps.map((sweep) => ({ depth: sweep.depth, widths: sweep.widths, ids: sweep.ids })),
      ttEffect: { depth: ttEffect.depth, width: ttEffect.width },
      threatEffect: threatEffect.configs,
      budgetSweep: { difficulties: ['expert'], ids: budgetSweep.ids, budgetsMs: budgetSweep.budgets },
      rankingProbes: rankingProbes.map((probe) => ({ id: probe.positionId, target: probe.targetKey })),
    },
    seed: null,
    sampleSize,
    startedAt,
    loadAtStart,
    notes: [
      '固定深度/宽度实验使用确定性时钟；真实时钟部分只有时间预算扫描。',
      '唯一随机性来自真实时钟；没有随机数抽样。',
    ],
  })
  const payload: SearchQualityPayload = {
    meta,
    depthLadder,
    widthSweeps,
    ttEffect,
    threatEffect,
    budgetSweep,
    rankingProbes,
  }
  const written = writeExperiment(RESULT_PREFIX.search!, payload, renderSearchQualityMarkdown(payload))
  console.log('\n=== Phase 13A 搜索质量实验 ===')
  for (const row of depthLadder.summary) {
    console.log(
      `深度 ${row.depth}: 正确 ${row.correct}/${row.formal} (${pct(row.accuracy)})，` +
        `与最深一致 ${row.sameAsFinal}/${row.cases}，平均节点 ${row.meanNodes.toFixed(1)}`,
    )
  }
  console.log(`结果：${written.jsonPath}\n      ${written.markdownPath}`)
}

function runPerfMode(): void {
  const startedAt = new Date()
  const loadAtStart = startLoad()
  const workloads = buildPerfWorkloads()
  const repeats = positiveInt('EVAL_PERF_REPEATS', 3)
  const result = runPerformanceExperiment({ repeats, workloads })
  const meta: RunMeta = buildMeta({
    kind: 'performance',
    command: env('EVAL_COMMAND') ?? `EVAL_MODE=perf EVAL_PERF_REPEATS=${repeats} yarn eval`,
    config: {
      repeats,
      difficulties: DIFFICULTIES,
      workloads: workloads.map((workload) => ({ id: workload.id, phase: workload.phase })),
      threatShare: 0.35,
      mainSamples: result.rows.length,
      threatProbeSamples: result.threatProbe.length,
    },
    seed: null,
    sampleSize: result.rows.length + result.threatProbe.length,
    startedAt,
    loadAtStart,
    notes: [
      '所有移动使用真实时钟与正式难度预算；P50/P90/P95 基于引擎返回的 elapsedMs（Date.now 口径）。',
      '算杀耗时来自独立探针（findForcedWin），与主搜索非同一次调用，占比只作量级参考。',
    ],
  })
  const payload: PerformancePayload = { meta, ...result }
  const written = writeExperiment(RESULT_PREFIX.perf!, payload, renderPerformanceMarkdown(payload))
  console.log('\n=== Phase 13A 性能基准 ===')
  for (const row of result.summary) {
    console.log(
      `${row.label}\t合法率 ${pct(row.legalRate)}\tP50 ${row.elapsed?.p50 ?? '—'} ms\tP90 ${row.elapsed?.p90 ?? '—'} ms\t` +
        `P95 ${row.elapsed?.p95 ?? '—'} ms\t超时率 ${pct(row.timeoutRate)}`,
    )
  }
  console.log(`结果：${written.jsonPath}\n      ${written.markdownPath}`)
}

function runBaseline13bMode(): void {
  const startedAt = new Date()
  const loadAtStart = startLoad()
  const workloads = buildPhase13bWorkloads()
  const repeats = positiveInt('EVAL_PERF_REPEATS', 3)
  const result = runPhase13bBaseline({ repeats, workloads })
  const enabledProbes = result.threatProbe.filter((row) => row.enabled).length
  const searchRuns = result.summary.reduce((sum, row) => sum + row.searchOnly.runs, 0)
  const perDifficulty = result.summary[0]?.runs ?? 0
  const perCategory = result.categories[0]?.runs ?? 0
  const outDirEnv = env('EVAL_OUT_DIR')
  const meta: RunMeta = buildMeta({
    kind: 'phase13b-baseline',
    command:
      env('EVAL_COMMAND') ??
      `${outDirEnv === undefined ? '' : `EVAL_OUT_DIR=${outDirEnv} `}` +
        `EVAL_MODE=baseline13b EVAL_PERF_REPEATS=${repeats} yarn eval`,
    config: {
      repeats,
      difficulties: DIFFICULTIES,
      workloads: result.workloads.map((workload) => ({
        id: workload.id,
        category: workload.category,
        candidateCount: workload.candidateCount,
      })),
      threatShare: 0.35,
      runSamples: result.rows.length,
      searchSamples: searchRuns,
      threatProbeRows: result.threatProbe.length,
      enabledThreatProbes: enabledProbes,
      sampleAllocation:
        `${workloads.length} workloads × ${DIFFICULTIES.length} difficulties × ${repeats} repeats = ${result.rows.length} run samples ` +
        `(search/timeout ${searchRuns}, VCF hits ${result.rows.length - searchRuns}); ` +
        `${workloads.length} workloads × ${DIFFICULTIES.length} difficulties = ${result.threatProbe.length} threat probe rows ` +
        `(${enabledProbes} enabled, ${result.threatProbe.length - enabledProbes} placeholders)`,
    },
    seed: null,
    sampleSize: result.rows.length + enabledProbes,
    startedAt,
    loadAtStart,
    notes: [
      '八个局面四类（Opening/Middle/Tactical/Near-full）各两个棋盘；独立规则扫描确认无五连且双方无立即成五点。',
      '全部样本使用真实时钟与正式难度预算；延迟/节点/深度统计含算杀命中，主搜索（search/timeout）单独列出。',
      '算杀耗时来自独立探针（findForcedWin），与主搜索非同一次调用；相对均值仅作量级参考。',
      `P90/P95 基于每档 ${perDifficulty} / 每类别 ${perCategory} 个样本（按棋盘×重复计，属伪重复），仅作描述性读数；高负载时只作诊断。`,
    ],
  })
  const payload: Phase13bBaselinePayload = {
    meta,
    environmentQuality: meta.overloaded ? 'diagnostic-high-load' : 'clean',
    ...result,
  }
  const written = writeExperiment(
    RESULT_PREFIX.baseline13b!,
    payload,
    renderPhase13bMarkdown(payload),
  )
  console.log(`\n=== Phase 13B.0 ${payload.meta.engineVersion} 性能基线 ===`)
  console.log(
    `环境判定：${payload.environmentQuality}（1/5/15 分钟负载 开始 ${meta.loadStartAverage
      .map((n) => n.toFixed(1))
      .join('/')} → 结束 ${meta.loadAverage.map((n) => n.toFixed(1)).join('/')}，${meta.cpuCount} 核）`,
  )
  for (const row of result.summary) {
    console.log(
      `${row.label}\t样本 ${row.runs}\t合法率 ${pct(row.legalRate)}\tP50 ${row.elapsed?.p50 ?? '—'} ms\t` +
        `P90 ${row.elapsed?.p90 ?? '—'} ms\tP95 ${row.elapsed?.p95 ?? '—'} ms\t` +
        `最大 ${row.elapsed?.max ?? '—'} ms\t超时 ${row.timeouts}（完成层 ${row.timeoutCompletedDepth} / 兜底 ${row.timeoutFallbackDepth0}）\tVCF ${row.vcfHits}`,
    )
  }
  console.log(`结果：${written.jsonPath}\n      ${written.markdownPath}`)
}

function runPhase13b1Mode(): void {
  const startedAt = new Date()
  const loadAtStart = startLoad()
  const result = runPhase13b1Special()
  const meta: RunMeta = buildMeta({
    kind: 'phase13b1-special',
    command: env('EVAL_COMMAND') ?? 'EVAL_MODE=phase13b1 yarn eval',
    config: {
      specialIds: ['four-three-truncation', 'four-three-basic'],
      depths: [1, 2, 3],
      widths: [6, 10, 14, 20],
      threatPlies: 0,
      realRunBudgetMs: 500,
      vcfOffPositions: [...new Set(result.fourThreeVcfOff.map((row) => row.positionId))],
      counterConfigs: [...new Set(result.counters.map((row) => row.configId))],
    },
    seed: null,
    sampleSize: result.matrix.length + result.fourThreeVcfOff.length + result.counters.length,
    startedAt,
    loadAtStart,
    notes: [
      '四三专项矩阵全部关闭 VCF（threatPlies=0）；固定深度（无限预算）与真实时钟 500 ms 分行记录。',
      '排序探针按 orderMoves 同口径复算根候选，与实际 searchBoard 决策分开记录。',
      '关闭 VCF 的真实预算四三相关题回归单独列出；正式 22 题仍由 EVAL_MODE=tactics 另行运行。',
    ],
  })
  const payload: SpecialPayload = { meta, ...result }
  const written = writeExperiment(RESULT_PREFIX.phase13b1!, payload, renderPhase13b1SpecialMarkdown(payload))
  console.log('\n=== Phase 13B.1 四三候选保护专项验收 ===')
  for (const row of result.matrix.filter((item) => item.clock === 'fixed' && item.depth === 2)) {
    console.log(
      `${row.positionId}\td${row.depth} w${row.width} ${row.clock}: 候选=${row.enteredCandidates ? '是' : '否'} 名次=${row.rankBeforeTruncation ?? '—'} 保留=${
        row.retainedAfterTruncation ? '是' : '否'
      } 选中=${row.selectedAccepted ? '是' : '否'} 完成深度=${row.completedDepth} 超时=${row.timedOut ? '是' : '否'} 兜底=${row.fallbackDepth0 ? '是' : '否'}`,
    )
  }
  console.log(`结果：${written.jsonPath}\n      ${written.markdownPath}`)
}

async function runPhase13b1AbMode(): Promise<void> {
  const startedAt = new Date()
  const loadAtStart = startLoad()
  const repeats = positiveInt('EVAL_PERF_REPEATS', 4)
  const fixedRepeats = positiveInt('EVAL_PHASE13B1_FIXED_REPEATS', 6)
  const kindEnv = env('EVAL_PHASE13B1_KIND') ?? 'all'
  if (kindEnv !== 'all' && kindEnv !== 'fixed' && kindEnv !== 'real') {
    throw new Error(`EVAL_PHASE13B1_KIND=${kindEnv} 必须是 all / fixed / real`)
  }
  const kinds = kindEnv === 'all' ? (['fixed', 'real'] as const) : kindEnv === 'fixed' ? (['fixed'] as const) : (['real'] as const)
  const result = await runPhase13b1Ab({ repeats, fixedRepeats, kinds })
  const meta: RunMeta = buildMeta({
    kind: 'phase13b1-ab',
    command:
      env('EVAL_COMMAND') ??
      `${kindEnv === 'all' ? '' : `EVAL_PHASE13B1_KIND=${kindEnv} `}EVAL_MODE=phase13b1ab EVAL_PERF_REPEATS=${repeats} EVAL_PHASE13B1_FIXED_REPEATS=${fixedRepeats} yarn eval`,
    config: {
      repeats,
      fixedRepeats,
      kinds,
      engines: result.engines,
      workloads: result.workloads.map((workload) => ({ id: workload.id, category: workload.category, candidateCount: workload.candidateCount })),
      fixedConfigs: result.fixedConfigs,
      realDifficulties: DIFFICULTIES,
    },
    seed: null,
    sampleSize: result.rows.length,
    startedAt,
    loadAtStart,
    notes: [
      '基线引擎包由提交 13e6680 的源码独立打包；候选引擎包由当前源码独立打包，两者模块图零共享。',
      '同一局面两引擎紧邻运行，先后顺序按 repeat+workload 索引交替；固定深度关闭 VCF，正式预算使用各档参数。',
      '真实预算受负载影响；固定深度墙钟只作排序成本参考，节点变化不自动等于性能退化。',
    ],
  })
  const payload: AbPayload = { meta, ...result }
  const written = writeExperiment(RESULT_PREFIX.phase13b1ab!, payload, renderPhase13b1AbMarkdown(payload))
  console.log('\n=== Phase 13B.1 性能 A/B ===')
  for (const row of result.summary.filter((item) => item.kind === 'real' && item.difficulty === 'expert')) {
    console.log(
      `expert ${row.engine}: P50 ${row.wall?.p50.toFixed(1) ?? '—'} ms, P95 ${row.wall?.p95.toFixed(1) ?? '—'} ms, 超时 ${row.timeouts}/${row.runs}`,
    )
  }
  console.log(`结果：${written.jsonPath}\n      ${written.markdownPath}`)
}


function runPhase13b2MatrixMode(): void {
  const startedAt = new Date()
  const loadStart = load13b2Start()
  validateExtraTactics()
  const rows = runPhase13b2Matrix()
  const meta = phase13b2Meta(
    'phase13b2-matrix',
    env('EVAL_COMMAND') ?? 'EVAL_MODE=phase13b2matrix yarn eval',
    { ids: [...new Set(rows.map((row) => row.positionId))], variants: [...new Set(rows.map((row) => row.variant))], depths: [1, 2, 3], widths: [6, 10, 14], threatPlies: 0 },
    rows.length,
    startedAt,
    loadStart,
    [
      '固定时钟、关闭 VCF；与生产同一 searchBoard，仅通过实验开关启用 A/B。',
      '补充题由独立证明器现算答案；不替换 22 题标准集。',
    ],
  )
  const markdown = [renderMetaHeader(meta), '', renderPhase13b2MatrixMarkdown(rows), ''].join('\n')
  const payload = { meta, rows }
  const written = writeExperiment(RESULT_PREFIX.phase13b2matrix!, payload, markdown)
  console.log(`Phase 13B.2 矩阵行数 ${rows.length}：${written.jsonPath}`)
}

function runPhase13b2TiersMode(): void {
  const startedAt = new Date()
  const loadStart = load13b2Start()
  validateExtraTactics()
  const rows = runPhase13b2Tiers()
  const meta = phase13b2Meta(
    'phase13b2-tiers',
    env('EVAL_COMMAND') ?? 'EVAL_MODE=phase13b2tiers yarn eval',
    { variants: [...new Set(rows.map((row) => row.variant))], standardPositions: 22, extraPositions: PHASE13B2_EXTRA_TACTICS.map((p) => p.id) },
    rows.length,
    startedAt,
    loadStart,
    [
      '真实时钟、各档正式参数；标准 22 题按默认 VCF，补充 3 题关闭 VCF。',
      '同一次运行内各变体紧邻执行，负载对四者同向；高负载时仍只作行为诊断。',
    ],
  )
  const markdown = [renderMetaHeader(meta), '', renderPhase13b2TiersMarkdown(rows), ''].join('\n')
  const payload = { meta, rows }
  const written = writeExperiment(RESULT_PREFIX.phase13b2tiers!, payload, markdown)
  console.log(`Phase 13B.2 五档评测样本 ${rows.length}：${written.jsonPath}`)
}

function runPhase13b2PerfMode(): void {
  const startedAt = new Date()
  const loadStart = load13b2Start()
  const realRepeats = positiveInt('EVAL_PERF_REPEATS', 3)
  const result = runPhase13b2Perf({ realRepeats })
  const meta = phase13b2Meta(
    'phase13b2-perf',
    env('EVAL_COMMAND') ?? `EVAL_MODE=phase13b2perf EVAL_PERF_REPEATS=${realRepeats} yarn eval`,
    { fixedConfigs: result.fixedConfigs, realRepeats, variants: ['control', 'A2', 'B', 'C2'], workloads: result.workloads.map((w) => w.id) },
    result.fixedRows.length + result.realRows.length,
    startedAt,
    loadStart,
    [
      '固定深度部分为确定性时钟，节点/分值/着法不受负载影响；真实预算部分受负载影响。',
      '计数器行仅控制组、B 与 A2；C2 与 B+A 可能交互，未展开深搜计数。',
    ],
  )
  const markdown = [renderMetaHeader(meta), '', renderPhase13b2PerfMarkdown(result), ''].join('\n')
  const payload = { meta, ...result }
  const written = writeExperiment(RESULT_PREFIX.phase13b2perf!, payload, markdown)
  console.log(`Phase 13B.2 性能对照：${written.jsonPath}`)
}

function runPhase13b2MatchesMode(): void {
  const startedAt = new Date()
  const loadStart = load13b2Start()
  const clock = (env('EVAL_PHASE13B2_CLOCK') ?? 'fixed') as 'fixed' | 'real'
  if (clock !== 'fixed' && clock !== 'real') throw new Error(`EVAL_PHASE13B2_CLOCK=${clock} 必须是 fixed 或 real`)
  const maxDepth = positiveInt('EVAL_PHASE13B2_DEPTH', 2)
  const difficulty = difficultyEnv('EVAL_PHASE13B2_DIFFICULTY', 'easy')
  const repeats = positiveInt('EVAL_PHASE13B2_REPEATS', 1)
  const randomCount = envInt('EVAL_PHASE13B2_RANDOM_COUNT', 0) ?? 0
  const randomSeed = envInt('EVAL_PHASE13B2_RANDOM_SEED', 0) ?? 0x51ed270b
  const randomPlies = positiveInt('EVAL_PHASE13B2_RANDOM_PLIES', 4)
  const seed = envInt('EVAL_PHASE13B2_SEED', 0) ?? 0x9e3779b9
  const openings = randomCount === 0
    ? EVAL_OPENINGS
    : [...EVAL_OPENINGS, ...randomOpenings(randomSeed, randomCount, randomPlies, EVAL_OPENINGS)]
  const abortAfterMs = envInt('EVAL_MATCH_ABORT_MS', 1)
  const rows = runPhase13b2Matches({ clock, maxDepth, difficulty, repeats, openings, seed, abortAfterMs })
  const capArg = abortAfterMs === undefined ? '' : ` EVAL_MATCH_ABORT_MS=${abortAfterMs}`
  const meta = phase13b2Meta(
    'phase13b2-match',
    env('EVAL_COMMAND') ?? `EVAL_MODE=phase13b2matches EVAL_PHASE13B2_CLOCK=${clock} EVAL_PHASE13B2_DEPTH=${maxDepth} EVAL_PHASE13B2_DIFFICULTY=${difficulty} EVAL_PHASE13B2_REPEATS=${repeats} EVAL_PHASE13B2_RANDOM_COUNT=${randomCount} EVAL_PHASE13B2_RANDOM_SEED=${randomSeed} EVAL_PHASE13B2_RANDOM_PLIES=${randomPlies} EVAL_PHASE13B2_SEED=${seed}${capArg} yarn eval`,
    {
      clock,
      maxDepth: clock === 'fixed' ? maxDepth : null,
      difficulty,
      repeats,
      abortAfterMs: abortAfterMs ?? null,
      openings: rows[0]?.openings ?? [],
      randomOpenings: randomCount === 0 ? null : { seed: randomSeed, count: randomCount, plies: randomPlies },
      seed,
      bootstrapSamples: 2000,
    },
    rows.reduce((sum, row) => sum + row.summary.tally.games, 0),
    startedAt,
    loadStart,
    [
      '配对赛复用 Phase 13A 的先后手对称编排与开局簇 Bootstrap 2,000 次，固定种子。',
      '固定深度模式仅用于确定性算法对照（clock=fixed）；真实预算模式受负载影响。',
      '每对只与 Control（当前引擎关闭 threatEval 与 retainPartialRoot）对比，均为关闭 VCF 下的实验配置。',
    ],
  )
  const markdown = [renderMetaHeader(meta), '', renderPhase13b2MatchesMarkdown(rows), ''].join('\n')
  const payload = { meta, rows }
  const written = writeExperiment(RESULT_PREFIX.phase13b2matches!, payload, markdown)
  console.log(`Phase 13B.2 配对赛：${written.jsonPath}`)
  for (const row of rows) {
    const tally = row.summary.tally
    console.log(`${row.id}：完成 ${tally.scored}/${row.expectedGames}，中止 ${tally.aborted}，${row.comparable ? '完成配对' : '不可比较'}`)
  }
  if (rows.some(({ summary: { tally: t } }) => t.games !== t.scored + t.moveLimit)) {
    throw new Error('配对赛发生中止或异常；诊断结果已保存，请核对总预算与引擎状态')
  }
}

function runPhase13cHardTacticsMode(): void {
  const startedAt = new Date()
  const loadStart = phase13cLoadAtStart()
  validateHardTactics()
  const rows = runPhase13cHardTactics()
  const meta = phase13b2Meta(
    'phase13c-hard-tactics',
    env('EVAL_COMMAND') ?? 'EVAL_MODE=phase13chard yarn eval',
    {
      ids: PHASE13C_HARD_TACTICS.map((position) => position.id),
      goals: PHASE13C_HARD_TACTICS.map((position) => ({ id: position.id, goal: position.goal })),
      difficulties: DIFFICULTIES,
      budgetMs: Object.fromEntries(DIFFICULTIES.map((difficulty) => [difficulty, DIFFICULTY_PARAMS[difficulty].budgetMs])),
    },
    rows.length,
    startedAt,
    loadStart,
    [
      'Phase 13C 更难多手题：7/9/11 手连续冲四；答案只由独立证明器现算。',
      '真实时钟 + 各档正式参数（含默认 VCF 层数）；高负载时耗时与超时分类只作诊断，固定时钟检查为确定性对照。',
    ],
  )
  const markdown = [renderMetaHeader(meta), '', renderPhase13cHardTacticsMarkdown(rows), ''].join('\n')
  const payload = { meta, rows }
  const written = writeExperiment(RESULT_PREFIX.phase13chard!, payload, markdown)
  console.log(`\n=== Phase 13C 更难多手题 ===`)
  for (const difficulty of DIFFICULTIES) {
    const subset = rows.filter((row) => row.difficulty === difficulty)
    console.log(
      `${DIFFICULTY_LABELS[difficulty]}\t通过 ${subset.filter((row) => row.correct === true).length}/${subset.length}\t` +
        `超时 ${subset.filter((row) => row.timedOut).length}`,
    )
  }
  console.log(`结果：${written.jsonPath}\n      ${written.markdownPath}`)
}

function parseCompleted<T extends Difficulty>(value: string | undefined, fallback: readonly T[]): readonly T[] {
  if (value === undefined) return fallback
  const parts = value.split(',').filter((part) => part !== '')
  for (const part of parts) if (!isDifficulty(part)) throw new Error(`未知难度：${part}`)
  return parts as T[]
}

function runPhase13cH1Mode(): void {
  const startedAt = new Date()
  const loadStart = phase13cLoadAtStart()
  const difficulties = parseCompleted(env('EVAL_PHASE13C_DIFFICULTIES'), ['hard', 'expert'] as const)
  const repeats = positiveInt('EVAL_PHASE13C_REPEATS', 1)
  const workloads = buildPhase13bWorkloads().map((workload) => ({
    id: workload.id,
    category: workload.category,
    note: workload.note,
    lines: workload.lines,
    player: workload.player,
    board: workload.board,
  }))
  const result = runPhase13cH1({ difficulties, repeats, workloads })
  const meta = phase13b2Meta(
    'phase13c-h1',
    env('EVAL_COMMAND') ?? `EVAL_MODE=phase13ch1 EVAL_PHASE13C_DIFFICULTIES=${difficulties.join(',')} EVAL_PHASE13C_REPEATS=${repeats} yarn eval`,
    {
      difficulties,
      repeats,
      retainPartialRoot: result.retention,
      workloads: workloads.map((workload) => workload.id),
    },
    result.rows.length,
    startedAt,
    loadStart,
    [
      'H-1 时间管理：同一工作负载交替跑 retainPartialRoot 关/开，记录着法/深度/节点/超时。',
      '真实时钟结果受共享机负载影响；高负载下只作行为诊断，不能当棋力结论。',
    ],
  )
  const payload = { meta, ...result }
  const markdown = renderPhase13cH1Markdown(result, meta)
  const written = writeExperiment(RESULT_PREFIX.phase13ch1!, payload, markdown)
  console.log(`\n=== Phase 13C H-1 时间管理对照 ===`)
  for (const row of result.summary) {
    console.log(
      `${{ hard: '高级', medium: '中级', expert: '专家', easy: '初级', beginner: '入门' }[row.difficulty]}\t${row.retain ? '开' : '关'}\t` +
        `样本 ${row.runs}\t超时 ${row.timeouts}\t着法变化 ${row.retain ? row.moveDiffsAgainstOff : '—'}\t平均深度 ${row.avgDepth.toFixed(2)}`,
    )
  }
  console.log(`结果：${written.jsonPath}\n      ${written.markdownPath}`)
}

const MATCH_MODES: Record<string, { openings: readonly string[]; repeats: number; maxMoves: number }> = {
  smoke: { openings: ['center-adjacent', 'center-diagonal'], repeats: 1, maxMoves: 80 },
  standard: {
    openings: ['center-adjacent', 'center-diagonal', 'center-knight', 'offset-first'],
    repeats: 1,
    maxMoves: 120,
  },
  extended: { openings: EVAL_OPENINGS.map((opening) => opening.id), repeats: 1, maxMoves: 160 },
}

function matchEngineFromEnv(prefix: 'A' | 'B', fallback: Difficulty): MatchEngineConfig {
  const difficulty = difficultyEnv(`EVAL_MATCH_${prefix}`, fallback)
  const fixed = envInt(`EVAL_MATCH_${prefix}_FIXED`, 1)
  const budget = envInt(`EVAL_MATCH_${prefix}_BUDGET`, 1)
  const width = envInt(`EVAL_MATCH_${prefix}_WIDTH`, 1)
  const threatPlies = envInt(`EVAL_MATCH_${prefix}_THREAT_PLIES`, 0)
  if (fixed !== undefined && budget !== undefined) {
    throw new Error(`EVAL_MATCH_${prefix}_FIXED 与 EVAL_MATCH_${prefix}_BUDGET 不能同时使用`)
  }
  const id =
    env(`EVAL_MATCH_${prefix}_ID`) ??
    `${difficulty}${fixed === undefined ? '' : `-d${fixed}`}${budget === undefined ? '' : `-b${budget}`}`
  return {
    id,
    label: `${DIFFICULTY_LABELS[difficulty]}${fixed === undefined ? '' : `·定深${fixed}`}`,
    difficulty,
    clock: fixed === undefined ? 'real' : 'fixed',
    ...(fixed === undefined ? {} : { maxDepth: fixed }),
    ...(budget === undefined ? {} : { budgetMs: budget }),
    ...(width === undefined ? {} : { width }),
    ...(threatPlies === undefined ? {} : { threatPlies }),
  }
}

function matchCommandLine(
  mode: string,
  a: MatchEngineConfig,
  b: MatchEngineConfig,
  requestedOpenings: readonly string[],
  random: { seed: number; count: number; plies: number } | null,
  repeats: number,
  maxMoves: number,
  seed: number,
  abortAfterMs: number | undefined,
): string {
  const parts = ['EVAL_MODE=matches', `EVAL_MATCH_MODE=${mode}`]
  const describe = (prefix: 'A' | 'B', spec: MatchEngineConfig): void => {
    parts.push(`EVAL_MATCH_${prefix}=${spec.difficulty}`)
    if (spec.clock === 'fixed') parts.push(`EVAL_MATCH_${prefix}_FIXED=${spec.maxDepth!}`)
    if (spec.budgetMs !== undefined) parts.push(`EVAL_MATCH_${prefix}_BUDGET=${spec.budgetMs}`)
    if (spec.width !== undefined) parts.push(`EVAL_MATCH_${prefix}_WIDTH=${spec.width}`)
    if (spec.threatPlies !== undefined) parts.push(`EVAL_MATCH_${prefix}_THREAT_PLIES=${spec.threatPlies}`)
    parts.push(`EVAL_MATCH_${prefix}_ID=${spec.id}`)
  }
  describe('A', a)
  describe('B', b)
  parts.push(`EVAL_MATCH_OPENINGS=${requestedOpenings.join(',')}`)
  if (random !== null) {
    parts.push(`EVAL_MATCH_RANDOM_SEED=${random.seed}`)
    parts.push(`EVAL_MATCH_RANDOM_COUNT=${random.count}`)
    parts.push(`EVAL_MATCH_RANDOM_PLIES=${random.plies}`)
  }
  parts.push(`EVAL_MATCH_REPEATS=${repeats}`, `EVAL_MATCH_MAX_MOVES=${maxMoves}`, `EVAL_MATCH_SEED=${seed}`)
  if (abortAfterMs !== undefined) parts.push(`EVAL_MATCH_ABORT_MS=${abortAfterMs}`)
  parts.push('yarn eval')
  return parts.join(' ')
}

function runMatchesMode(): void {
  const startedAt = new Date()
  const loadAtStart = startLoad()
  const mode = env('EVAL_MATCH_MODE') ?? 'standard'
  const preset = MATCH_MODES[mode]
  if (preset === undefined) {
    throw new Error(`未知 EVAL_MATCH_MODE=${mode}（可选：${Object.keys(MATCH_MODES).join(' / ')}）`)
  }
  const requested = env('EVAL_MATCH_OPENINGS')?.split(',') ?? preset.openings
  const selected: EvalOpening[] = requested.map((id) => {
    const found = EVAL_OPENINGS.find((opening) => opening.id === id)
    if (found === undefined) throw new Error(`未知开局：${id}`)
    return found
  })
  const randomSeed = envInt('EVAL_MATCH_RANDOM_SEED', 0)
  const randomCountRaw = envInt('EVAL_MATCH_RANDOM_COUNT', 1)
  const randomPlies = envInt('EVAL_MATCH_RANDOM_PLIES', 2) ?? 4
  let random: { seed: number; count: number; plies: number } | null = null
  if (randomSeed !== undefined || randomCountRaw !== undefined) {
    random = { seed: randomSeed ?? 0, count: randomCountRaw ?? 2, plies: randomPlies }
  }
  const generated = random === null ? [] : randomOpenings(random.seed, random.count, random.plies, selected)
  const openings = [...selected, ...generated]
  if (new Set(openings.map((opening) => opening.id)).size !== openings.length) {
    throw new Error('开局 id 重复：请检查 EVAL_MATCH_OPENINGS 与随机开局参数')
  }
  const repeats = positiveInt('EVAL_MATCH_REPEATS', preset.repeats)
  const maxMoves = positiveInt('EVAL_MATCH_MAX_MOVES', preset.maxMoves)
  const seed = envInt('EVAL_MATCH_SEED', 0) ?? 0x9e3779b9
  const abortAfterMs = envInt('EVAL_MATCH_ABORT_MS', 1)
  const a = matchEngineFromEnv('A', 'beginner')
  const b = matchEngineFromEnv('B', 'easy')
  if (a.id === b.id) throw new Error('A 与 B 的 id 相同；请用 EVAL_MATCH_A_ID / EVAL_MATCH_B_ID 区分')
  if (a.clock !== b.clock) throw new Error('A 与 B 必须同为 real 或 fixed')

  const command = matchCommandLine(
    mode,
    a,
    b,
    requested,
    random,
    repeats,
    maxMoves,
    seed,
    abortAfterMs,
  )
  const result = runEvalMatch({
    a,
    b,
    openings,
    repeats,
    maxMoves,
    seed,
    ...(abortAfterMs === undefined ? {} : { abortAfterMs }),
  })
  const meta: RunMeta = buildMeta({
    kind: 'match',
    command: env('EVAL_COMMAND') ?? command,
    config: {
      mode,
      a,
      b,
      openings: openings.map((opening) => opening.id),
      requestedOpenings: requested,
      randomOpenings: random,
      repeats,
      maxMoves,
      abortAfterMs: abortAfterMs ?? null,
      bootstrapSamples: 2_000,
      bootstrapSeed: seed,
      clusterUnit: 'opening',
    },
    seed,
    sampleSize: result.sets.length * 2,
    startedAt,
    loadAtStart,
    notes: [
      '配对赛：同一开局 A 执黑、B 执黑各一局，双方先后手对称。',
      '置信区间按开局簇 Bootstrap 2,000 次；计分局只含胜负与和棋。',
      a.clock === 'fixed' || b.clock === 'fixed'
        ? '确定性固定深度结果不代表正式时间预算下的棋力。'
        : '真实预算结果依赖机器速度与当时负载。',
    ],
  })
  const payload: MatchPayload = {
    meta,
    a,
    b,
    openings,
    repeats,
    maxMoves,
    summary: result.summary,
    search: result.search,
    games: result.sets.flatMap((set) => [set.aBlack, set.bBlack]),
    sets: result.sets,
  }
  const written = writeExperiment(RESULT_PREFIX.matches!, payload, renderMatchMarkdown(payload))
  const t = result.summary.tally
  console.log('\n=== Phase 13A 配对赛 ===')
  console.log(
    `${a.id} vs ${b.id}（${mode}，${t.games} 局，计分 ${t.scored}）：` +
      `A 胜 ${t.aWins} / B 胜 ${t.bWins} / 和 ${t.draws}；` +
      `A 得分率 ${pct(result.summary.scoreRate)}` +
      (result.summary.ci === null
        ? ''
        : `（95% CI ${pct(result.summary.ci.low)}–${pct(result.summary.ci.high)}）`),
  )
  console.log(`未完成/异常：手数上限 ${t.moveLimit}，中止 ${t.aborted}，非法 ${t.illegalMove}，无着法 ${t.noMove}，引擎异常 ${t.engineError}`)
  console.log(`结果：${written.jsonPath}\n      ${written.markdownPath}`)
}

test('Phase 13A evaluation runner', async () => {
  const mode = env('EVAL_MODE') ?? 'tactics'
  if (mode === 'tactics') runTacticsMode()
  else if (mode === 'search') runSearchMode()
  else if (mode === 'perf') runPerfMode()
  else if (mode === 'matches') runMatchesMode()
  else if (mode === 'baseline13b') runBaseline13bMode()
  else if (mode === 'phase13b1') runPhase13b1Mode()
  else if (mode === 'phase13b1ab') await runPhase13b1AbMode()
  else if (mode === 'phase13b2matrix') runPhase13b2MatrixMode()
  else if (mode === 'phase13b2tiers') runPhase13b2TiersMode()
  else if (mode === 'phase13b2perf') runPhase13b2PerfMode()
  else if (mode === 'phase13b2matches') runPhase13b2MatchesMode()
  else if (mode === 'phase13chard') runPhase13cHardTacticsMode()
  else if (mode === 'phase13ch1') runPhase13cH1Mode()
  else if (mode === 'all') {
    console.warn('EVAL_MODE=all 依次运行 tactics + search + perf；不包含 matches（配对赛请单独传 EVAL_MODE=matches）')
    runTacticsMode()
    runSearchMode()
    runPerfMode()
  } else {
    throw new Error(`未知 EVAL_MODE=${mode}（可选：tactics / search / perf / matches / baseline13b / phase13b1 / phase13b1ab / phase13b2matrix / phase13b2tiers / phase13b2perf / phase13b2matches / phase13chard / phase13ch1 / all）`)
  }
}, 30 * 60_000)
