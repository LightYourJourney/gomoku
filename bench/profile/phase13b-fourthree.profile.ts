import { loadavg } from 'node:os'
import { performance } from 'node:perf_hooks'
import { test } from 'vitest'
import { candidateMoves } from '../../src/ai/candidates'
import { DIFFICULTY_PARAMS } from '../../src/ai/difficulty'
import { startAiCounters, stopAiCounters, type AiCallCounters } from '../../src/ai/metrics'
import { analyzeFast, threatScoreWith } from '../../src/ai/patterns'
import { searchBoard, searchOptionsFor } from '../../src/ai/search'
import { findForcedWin } from '../../src/ai/threat'
import type { Player } from '../../src/core/types'
import { opponentOf } from '../../src/core/board'
import { buildSuite, type SuiteEntry } from '../eval/tactics-run'
import { TACTICS } from '../eval/tactics'
import { metaLines, buildMeta, writeExperiment } from '../eval/meta'
import { runRankingProbes, type RankingProbe } from '../eval/search-quality'
import { pointKey } from '../eval/types'
import { cpuNowUs, measureCpuUs, type CpuMeasurement } from './cpuMeasure'
import { sink } from './measure'

/**
 * Phase 13B.0 四三专项性能剖析（诊断脚本，不修改引擎）。
 *
 * 仅测量当前 search-3 的：
 * - 根候选数量与排序成本；
 * - 目标着法排序名次与宽度包含（复用 Phase 13A 的 rankingProbe 逻辑）；
 * - 固定深度 2、宽度 6/10/12/14/20/30/40 下的搜索节点、耗时与调用次数。
 *
 * 计时使用 loadavg/中位数；高负载机器上的绝对毫秒只能当诊断。
 * 调用次数由单独一趟开启 `ai/metrics.ts` 计数器的运行得到，不计入计时样本。
 */

const IDS = ['four-three-truncation', 'four-three-basic'] as const
const WIDTHS = [6, 10, 12, 14, 20, 30, 40] as const
const FIXED_CLOCK = (): number => 0
const FIXED_BUDGET_MS = 1_000_000_000
const FIXED_DEPTH = 2
const REPEATS = 5
const OUT_DIR = process.env.PHASE13B_OUT_DIR ?? 'bench/profile/phase13b-results'

interface RankingRow {
  readonly pointKey: string
  readonly score: number
  readonly own: number
  readonly opp: number
}

function scoreAllCandidates(entry: SuiteEntry): RankingRow[] {
  const board = entry.board
  const player = entry.position.player
  const opponent = opponentOf(player)
  return candidateMoves(board).map((point) => {
    const own = threatScoreWith(board, point, player, analyzeFast(board, point, player))
    const opp = threatScoreWith(board, point, opponent, analyzeFast(board, point, opponent))
    return {
      pointKey: pointKey(point),
      score: own + opp,
      own,
      opp,
    }
  })
}

function sortRanking(rows: readonly RankingRow[]): RankingRow[] {
  return [...rows].sort((a, b) => b.score - a.score)
}

function timingSummary(m: CpuMeasurement): { minUs: number; medianUs: number; maxUs: number; calls: number } {
  return { minUs: m.minUs, medianUs: m.medianUs, maxUs: m.maxUs, calls: m.calls }
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? 0
}

function searchWithCounters(
  entry: SuiteEntry,
  width: number,
  depth: number,
): { outcome: ReturnType<typeof searchBoard>; calls: AiCallCounters } {
  const base = searchOptionsFor(DIFFICULTY_PARAMS.hard, { budgetMs: FIXED_BUDGET_MS })
  const options = {
    ...base,
    maxDepth: depth,
    width,
    threatPlies: 0,
    transposition: true,
  }
  const counters = startAiCounters()
  const outcome = searchBoard(entry.board, entry.position.player, options, FIXED_CLOCK)
  stopAiCounters()
  return { outcome, calls: counters }
}

test('四三专项：排序名次、排序成本、宽度扫描与调用次数', () => {
  const startedAt = new Date()
  const loadAtStart: [number, number, number] = [
    loadavg()[0] ?? 0,
    loadavg()[1] ?? 0,
    loadavg()[2] ?? 0,
  ]
  const suite = buildSuite(TACTICS.filter((position) => (IDS as readonly string[]).includes(position.id)))

  const rankings: RankingProbe[] = runRankingProbes(suite)
  const rankingById = new Map(rankings.map((probe) => [probe.positionId, probe]))

  const positions = suite.map((entry) => {
    const { position, board, derived } = entry
    const player: Player = position.player
    const candidates = candidateMoves(board)
    const target = derived.accepted[0]
    if (target === undefined) throw new Error(`${position.id}：没有可接受首手`)
    const targetKey = pointKey(target)
    if (derived.accepted.length !== 1) {
      throw new Error(`${position.id}：预期唯一可接受首手，实际 ${derived.accepted.length} 个`)
    }

    const rows = scoreAllCandidates(entry)
    const sorted = sortRanking(rows)
    const targetIndex = sorted.findIndex((row) => row.pointKey === targetKey)
    const targetRow = sorted[targetIndex]
    if (targetIndex === -1 || targetRow === undefined) {
      throw new Error(`${position.id}：排序结果里找不到目标 ${targetKey}`)
    }
    const probe = rankingById.get(position.id)
    const rankingMatchesProbe =
      probe !== undefined &&
      probe.rank === targetIndex + 1 &&
      probe.targetScore === targetRow.score &&
      probe.candidateCount === candidates.length
    if (!rankingMatchesProbe) {
      throw new Error(`${position.id}：根排序结果与 Phase 13A rankingProbes 不一致`)
    }

    // 先把三个条件都预热到同一 JIT 状态，避免后测的组合微基准占便宜。
    for (let warm = 0; warm < 30; warm++) {
      const scored = scoreAllCandidates(entry)
      sink.value += scored[0]?.score ?? 0
      const sorted = sortRanking(scored)
      sink.value += sorted[0]?.score ?? 0
      const combinedRows = sortRanking(scoreAllCandidates(entry))
      sink.value += combinedRows[0]?.score ?? 0
    }

    const scoring = measureCpuUs(() => {
      const scored = scoreAllCandidates(entry)
      sink.value += scored[0]?.score ?? 0
    }, { warmup: 5, batches: 9, inner: 20 })
    const sorting = measureCpuUs(() => {
      const sortedRows = sortRanking(rows)
      sink.value += sortedRows[0]?.score ?? 0
    }, { warmup: 20, batches: 9, inner: 200 })
    const combined = measureCpuUs(() => {
      const sortedRows = sortRanking(scoreAllCandidates(entry))
      sink.value += sortedRows[0]?.score ?? 0
    }, { warmup: 5, batches: 9, inner: 20 })

    const widthRows = WIDTHS.map((width) => {
      const wallTimes: number[] = []
      const cpuTimes: number[] = []
      let lastOutcome: ReturnType<typeof searchBoard> | null = null
      let signature: string | null = null
      const base = searchOptionsFor(DIFFICULTY_PARAMS.hard, { budgetMs: FIXED_BUDGET_MS })
      const options = { ...base, maxDepth: FIXED_DEPTH, width, threatPlies: 0, transposition: true }
      for (let repeat = 0; repeat < REPEATS; repeat++) {
        const t0 = performance.now()
        const c0 = cpuNowUs()
        lastOutcome = searchBoard(board, player, options, FIXED_CLOCK)
        const cpuUs = cpuNowUs() - c0
        wallTimes.push(performance.now() - t0)
        cpuTimes.push(cpuUs / 1000)
        const outcomeSignature = JSON.stringify({
          move: lastOutcome.move,
          depth: lastOutcome.depth,
          nodes: lastOutcome.nodes,
          reason: lastOutcome.reason,
          score: lastOutcome.score,
          ttHits: lastOutcome.ttHits,
        })
        if (signature === null) signature = outcomeSignature
        else if (signature !== outcomeSignature) {
          throw new Error(`${position.id} 宽度 ${width}：重复运行结果不一致`)
        }
      }
      const outcome = lastOutcome!
      const counted = searchWithCounters(entry, width, FIXED_DEPTH)
      const countedSignature = JSON.stringify({
        move: counted.outcome.move,
        depth: counted.outcome.depth,
        nodes: counted.outcome.nodes,
        reason: counted.outcome.reason,
        score: counted.outcome.score,
        ttHits: counted.outcome.ttHits,
      })
      const timedSignature = JSON.stringify({
        move: outcome.move,
        depth: outcome.depth,
        nodes: outcome.nodes,
        reason: outcome.reason,
        score: outcome.score,
        ttHits: outcome.ttHits,
      })
      if (countedSignature !== timedSignature) {
        throw new Error(`${position.id} 宽度 ${width}：计数趟与计时趟结果不一致`)
      }
      return {
        width,
        targetInWidth: sorted.findIndex((row) => row.pointKey === targetKey) + 1 <= width,
        moveKey: outcome.move === null ? null : pointKey(outcome.move),
        targetChosen: outcome.move !== null && pointKey(outcome.move) === targetKey,
        depth: outcome.depth,
        nodes: outcome.nodes,
        reason: outcome.reason,
        minCpuMs: Math.min(...cpuTimes),
        medianCpuMs: median(cpuTimes),
        maxCpuMs: Math.max(...cpuTimes),
        minWallMs: Math.min(...wallTimes),
        medianWallMs: median(wallTimes),
        repeats: REPEATS,
        calls: counted.calls,
      }
    })

    return {
      id: position.id,
      player,
      targetKey,
      acceptedMoves: derived.accepted.map(pointKey),
      proofBasis: derived.basis,
      candidateCount: candidates.length,
      targetRank: targetIndex + 1,
      targetScore: targetRow.score,
      targetOwnScore: targetRow.own,
      targetOppScore: targetRow.opp,
      aboveCount: sorted.filter((row) => row.score > targetRow.score).length,
      rankingMatchesProbe,
      rootOrdering: {
        analyzeFastCalls: candidates.length * 2,
        threatScoreWithCalls: candidates.length * 2,
        scoreAll: timingSummary(scoring),
        sortOnly: timingSummary(sorting),
        scoreAndSort: timingSummary(combined),
      },
      widthSweep: widthRows,
    }
  })

  // VCF 探针先预热一次（不计入），再跑 5/9/13 手三档。
  findForcedWin(suite[0]!.board, suite[0]!.position.player, {
    maxPlies: 13,
    allowThrees: false,
    deadline: Number.POSITIVE_INFINITY,
    now: () => 0,
  })
  const vcfProbes = suite.flatMap((entry) => {
    return [5, 9, 13].map((maxPlies) => {
      const started = performance.now()
      const result = findForcedWin(entry.board, entry.position.player, {
        maxPlies,
        allowThrees: false,
        deadline: Number.POSITIVE_INFINITY,
        now: () => 0,
      })
      const elapsedMs = performance.now() - started
      return {
        positionId: entry.position.id,
        maxPlies,
        found: result.move !== null,
        moveKey: result.move === null ? null : pointKey(result.move),
        plies: result.plies,
        nodes: result.nodes,
        elapsedMs,
      }
    })
  })

  const meta = buildMeta({
    kind: 'phase13b-fourthree-profiling',
    command: `PHASE13B_OUT_DIR=${OUT_DIR} yarn vitest run --config vitest.profile.config.ts bench/profile/phase13b-fourthree.profile.ts`,
    config: {
      ids: IDS,
      fixedDepth: FIXED_DEPTH,
      widths: WIDTHS,
      repeats: REPEATS,
      clock: 'fixed',
      threatPlies: 0,
      transposition: true,
      vcfProbe: [5, 9, 13],
    },
    seed: null,
    sampleSize: positions.reduce((sum, position) => sum + position.widthSweep.length, 0) + positions.length * 3,
    startedAt,
    loadAtStart,
    notes: [
      '固定深度、固定时钟；节点数与调用次数确定。耗时同时记录 process.cpuUsage（主口径）与墙钟（参考）。',
      '根排序微基准复刻 runRankingProbes 的评分公式（不含置换表/杀手加分），并校验目标名次与总分一致（不一致则抛错）。',
      '计数趟单独运行，不计入计时；调用次数来自 src/ai/metrics.ts。',
    ],
  })
  const payload = { meta, positions, vcfProbes }
  const markdown = [
    '# Phase 13B.0 四三专项性能分析',
    '',
    ...metaLines(meta),
    '',
    '固定深度 2、关闭算杀（threatPlies=0）、固定时钟、width 从 6 到 40。',
    '',
    '## 根候选与排序',
    '',
    '| 局面 | 根候选数 | 目标 | 目标名次 | 总分 / 己方 / 对方 | 严格更高分候选 | 与 Phase 13A 诊断一致 | 根 analyzeFast 次数 | 根 threatScoreWith 次数 | 排序打分 CPU min/中位 µs | 打分+完整 sort CPU min/中位 µs |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...positions.map(
      (position) =>
        `| \`${position.id}\` | ${position.candidateCount} | (${position.targetKey}) | ${position.targetRank} | ` +
        `${position.targetScore} / ${position.targetOwnScore} / ${position.targetOppScore} | ${position.aboveCount} | ` +
        `${position.rankingMatchesProbe ? '是' : '否'} | ${position.rootOrdering.analyzeFastCalls} | ` +
        `${position.rootOrdering.threatScoreWithCalls} | ` +
        `${position.rootOrdering.scoreAll.minUs.toFixed(1)} / ${position.rootOrdering.scoreAll.medianUs.toFixed(1)} | ` +
        `${position.rootOrdering.scoreAndSort.minUs.toFixed(1)} / ${position.rootOrdering.scoreAndSort.medianUs.toFixed(1)} |`,
    ),
    '',
    `排序中的纯 sort 开销（单次全部候选）：` +
      positions
        .map(
          (position) =>
            `\`${position.id}\` ${position.rootOrdering.sortOnly.medianUs.toFixed(1)} µs（占打分+完整 sort 合计 ` +
            `${((position.rootOrdering.sortOnly.medianUs / position.rootOrdering.scoreAndSort.medianUs) * 100).toFixed(1)}%）`,
        )
        .join('；') +
      '。',
    '',
    '## 宽度扫描（固定深度 2，无算杀）',
    '',
    '| 局面 | 宽度 | 目标包含 | 引擎首手 | 选中目标 | 节点 | CPU 耗时 min/中位 ms | 墙钟耗时中位 ms | candidateMoves 次数 | orderMoves 次数 | orderCandidates 次数 | analyzeFast 次数 | threatScoreWith 次数 | TP 命中 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...positions.flatMap((position) =>
      position.widthSweep.map(
        (row) =>
          `| \`${position.id}\` | ${row.width} | ${row.targetInWidth ? '是' : '否'} | ` +
          `${row.moveKey === null ? '—' : `(${row.moveKey})`} | ${row.targetChosen ? '是' : '否'} | ` +
          `${row.nodes} | ${row.minCpuMs.toFixed(2)} / ${row.medianCpuMs.toFixed(2)} | ${row.medianWallMs.toFixed(2)} | ` +
          `${row.calls.candidateMoves} | ${row.calls.orderMoves} | ${row.calls.orderCandidates} | ` +
          `${row.calls.analyzeFast} | ${row.calls.threatScoreWith} | ${row.calls.ttProbe} |`,
      ),
    ),
    '',
    '## VCF 独立探针（固定时钟、不限时；耗时列为墙钟）',
    '',
    '| 局面 | 上界 | 找到 | 着法 | 手数 | 节点 | 墙钟 ms |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...vcfProbes.map(
      (row) =>
        `| \`${row.positionId}\` | ${row.maxPlies} | ${row.found ? '是' : '否'} | ` +
        `${row.moveKey === null ? '—' : `(${row.moveKey})`} | ${row.plies} | ${row.nodes} | ${row.elapsedMs.toFixed(2)} |`,
    ),
    '',
    '## 读数说明',
    '',
    '- `打分+完整 sort` 微基准复刻根节点 `candidateMoves` + 双方 `analyzeFast`/`threatScoreWith` 打分后做完整 `Array.sort`；**不含 `slice` 截断**，也不含正式 `orderMoves` 的置换表/杀手/hint 加分；`纯 sort` 为整数组排序开销。',
    '- 每个宽度的节点/着法/深度/分数/置换命中在重复运行间一致，且与计数趟一致（代码断言）；调用次数由单独计数趟记录。CPU 耗时来自 `process.cpuUsage`，墙钟受高负载调度影响，仅作对照。',
    '- 目标是否被宽度包含来自根排序名次；引擎是否最终选中目标还取决于后续搜索与深度。根 `analyzeFast`/`threatScoreWith` 次数列为候选数×2 的公式值（按未早退；早退会是高估）。',
    '',
  ].join('\n')

  const written = writeExperiment('phase13b-fourthree', payload, markdown, OUT_DIR)
  console.log(`\n=== Phase 13B.0 四三专项剖析 ===`)
  for (const position of positions) {
    console.log(
      `${position.id}: 候选 ${position.candidateCount}，目标(${position.targetKey}) 第 ${position.targetRank} 名，` +
        `排序中位 ${position.rootOrdering.scoreAndSort.medianUs.toFixed(1)} µs，` +
        `宽度 ${WIDTHS.map((w) => {
          const row = position.widthSweep.find((item) => item.width === w)!
          return `${w}:${row.targetInWidth ? '含' : '截'}/${row.nodes}节点/${row.medianCpuMs.toFixed(1)}msCPU`
        }).join(' ')}`,
    )
  }
  console.log(`结果：${written.jsonPath}\n      ${written.markdownPath}`)
  console.log(`sink=${sink.value}`)
}, 900_000)
