import { performance } from 'node:perf_hooks'
import { DIFFICULTIES, DIFFICULTY_LABELS, DIFFICULTY_PARAMS } from '../../src/ai/difficulty'
import { findForcedWin } from '../../src/ai/threat'
import type { Difficulty } from '../../src/ai/types'
import { idx } from '../../src/core/board'
import { validateMove } from '../../src/core/rules'
import type { Board, Player, Point } from '../../src/core/types'
import { parseBoardLines } from '../../src/lib/board-lines'
import { nearlyFullBoard } from '../../src/test/board-fixtures'
import { runEngine } from './engine'
import { metaLines, type RunMeta } from './meta'
import { distribution, mean, num, pct, rate, type Distribution } from './stats'
import { pointKey } from './types'
import { boardLinesOf } from './goals'
import { positionById } from './tactics'

export type PerfPhase = 'opening' | 'middle' | 'end' | 'shortcut'

export interface PerfWorkload {
  readonly id: string
  readonly phase: PerfPhase
  readonly player: Player
  readonly board: Board
  readonly note: string
}

function stonesBoard(stones: readonly (readonly [number, number, 1 | 2])[]): Board {
  const board = parseBoardLines([])
  for (const [x, y, player] of stones) board[idx(x, y)] = player
  return board
}

export function buildPerfWorkloads(): PerfWorkload[] {
  const quiet = positionById('quiet-midgame')
  const truncation = positionById('four-three-truncation')
  const directWin = positionById('win-open-four-horizontal')
  return [
    {
      id: 'opening-adjacent',
      phase: 'opening',
      player: 1,
      board: stonesBoard([
        [7, 7, 1],
        [7, 8, 2],
      ]),
      note: '黑天元、白贴身应一手；轮到黑。',
    },
    {
      id: 'opening-diagonal',
      phase: 'opening',
      player: 1,
      board: stonesBoard([
        [7, 7, 1],
        [8, 8, 2],
      ]),
      note: '黑天元、白斜向应手；轮到黑。',
    },
    {
      id: 'quiet-midgame',
      phase: 'middle',
      player: quiet.player,
      board: boardLinesOf(quiet),
      note: '双方各五子、无立即成五点。',
    },
    {
      id: 'four-three-truncation',
      phase: 'middle',
      player: truncation.player,
      board: boardLinesOf(truncation),
      note: '子力密集的四三截断局面；检验高分支/排序成本。',
    },
    {
      id: 'endgame-eight-holes',
      phase: 'end',
      player: 2,
      board: nearlyFullBoard(),
      note: '接近满盘、八个空位；候选少。',
    },
    {
      id: 'shortcut-direct-win',
      phase: 'shortcut',
      player: directWin.player,
      board: boardLinesOf(directWin),
      note: '一手成五捷径；不进入搜索，用来核对捷径耗时与合法率。',
    },
  ]
}

export interface PerfMoveRow {
  readonly difficulty: Difficulty
  readonly positionId: string
  readonly phase: PerfPhase
  readonly repeat: number
  readonly moveKey: string | null
  readonly legal: boolean
  readonly reason: string
  readonly depth: number
  readonly nodes: number
  readonly ttHits: number
  readonly elapsedMs: number
  readonly wallMs: number
}

export interface PerfDifficultySummary {
  readonly difficulty: Difficulty
  readonly label: string
  readonly budgetMs: number
  readonly runs: number
  readonly legal: number
  readonly legalRate: number | null
  readonly elapsed: Distribution | null
  readonly nodes: Distribution | null
  readonly avgDepth: number
  readonly depthHistogram: Readonly<Record<string, number>>
  readonly engaged: number
  readonly timeouts: number
  readonly timeoutRate: number | null
  readonly shortcuts: number
  readonly fallbackDepth0: number
  readonly timeoutCompletedDepth: number
  readonly searchedComplete: number
  readonly budgetUtilization: number | null
}

export interface PerfPhaseRow {
  readonly difficulty: Difficulty
  readonly phase: PerfPhase
  readonly runs: number
  readonly legalRate: number | null
  readonly elapsed: Distribution | null
  readonly timeoutRate: number | null
  readonly avgDepth: number
  readonly avgNodes: number
}

export interface ThreatProbeRow {
  readonly difficulty: Difficulty
  readonly positionId: string
  readonly maxPlies: number
  readonly budgetMs: number
  readonly found: boolean
  readonly moveKey: string | null
  readonly plies: number
  readonly nodes: number
  readonly elapsedMs: number
  readonly hitDeadline: boolean
  /** 独立探针耗时 / 该档该局面主搜索平均耗时（近似；非同一次运行）。 */
  readonly shareOfMeanElapsed: number | null
}

export interface PerformancePayload {
  readonly meta: RunMeta
  readonly repeats: number
  readonly workloads: readonly {
    readonly id: string
    readonly phase: PerfPhase
    readonly player: Player
    readonly note: string
  }[]
  readonly rows: readonly PerfMoveRow[]
  readonly summary: readonly PerfDifficultySummary[]
  readonly phases: readonly PerfPhaseRow[]
  readonly threatProbe: readonly ThreatProbeRow[]
}

function isLegal(board: Board, move: Point | null): boolean {
  if (move === null) return false
  return validateMove(board, move) === null
}

export function runPerformanceExperiment(
  options: { repeats?: number; difficulties?: readonly Difficulty[]; workloads?: readonly PerfWorkload[] } = {},
): Omit<PerformancePayload, 'meta'> {
  const repeats = options.repeats ?? 3
  const difficulties = options.difficulties ?? DIFFICULTIES
  const workloads = options.workloads ?? buildPerfWorkloads()
  const rows: PerfMoveRow[] = []

  for (const difficulty of difficulties) {
    for (const workload of workloads) {
      for (let repeat = 0; repeat < repeats; repeat++) {
        const startedAt = performance.now()
        const outcome = runEngine(workload.board, workload.player, { difficulty, clock: 'real' })
        const wallMs = performance.now() - startedAt
        const move = 'error' in outcome ? null : outcome.move
        rows.push({
          difficulty,
          positionId: workload.id,
          phase: workload.phase,
          repeat,
          moveKey: move === null ? null : pointKey(move),
          legal: isLegal(workload.board, move),
          reason: 'error' in outcome ? 'engine-error' : outcome.reason,
          depth: 'error' in outcome ? 0 : outcome.depth,
          nodes: 'error' in outcome ? 0 : outcome.nodes,
          ttHits: 'error' in outcome ? 0 : outcome.ttHits,
          elapsedMs: 'error' in outcome ? Math.round(wallMs) : outcome.elapsedMs,
          wallMs,
        })
      }
    }
  }

  const summary: PerfDifficultySummary[] = difficulties.map((difficulty) => {
    const subset = rows.filter((row) => row.difficulty === difficulty)
    const engaged = subset.filter((row) => row.reason === 'search' || row.reason === 'timeout')
    const elapsedValues = engaged.map((row) => row.elapsedMs)
    const nodesValues = engaged.map((row) => row.nodes)
    const timeouts = subset.filter((row) => row.reason === 'timeout')
    const depthHistogram: Record<string, number> = {}
    for (const row of engaged) {
      const key = String(row.depth)
      depthHistogram[key] = (depthHistogram[key] ?? 0) + 1
    }
    const params = DIFFICULTY_PARAMS[difficulty]
    return {
      difficulty,
      label: DIFFICULTY_LABELS[difficulty],
      budgetMs: params.budgetMs,
      runs: subset.length,
      legal: subset.filter((row) => row.legal).length,
      legalRate: rate(subset.filter((row) => row.legal).length, subset.length),
      elapsed: distribution(elapsedValues),
      nodes: distribution(nodesValues),
      avgDepth: mean(engaged.map((row) => row.depth)) ?? 0,
      depthHistogram,
      engaged: engaged.length,
      timeouts: timeouts.length,
      timeoutRate: rate(timeouts.length, engaged.length),
      shortcuts: subset.filter(
        (row) => row.reason === 'win' || row.reason === 'block' || row.reason === 'opening',
      ).length,
      fallbackDepth0: timeouts.filter((row) => row.depth === 0).length,
      timeoutCompletedDepth: timeouts.filter((row) => row.depth >= 1).length,
      searchedComplete: subset.filter((row) => row.reason === 'search').length,
      budgetUtilization:
        engaged.length === 0
          ? null
          : (mean(engaged.map((row) => row.elapsedMs)) ?? 0) / params.budgetMs,
    }
  })

  const phases: PerfPhaseRow[] = []
  for (const difficulty of difficulties) {
    for (const phase of ['opening', 'middle', 'end', 'shortcut'] as const) {
      const subset = rows.filter((row) => row.difficulty === difficulty && row.phase === phase)
      if (subset.length === 0) continue
      const engaged = subset.filter((row) => row.reason === 'search' || row.reason === 'timeout')
      phases.push({
        difficulty,
        phase,
        runs: subset.length,
        legalRate: rate(subset.filter((row) => row.legal).length, subset.length),
        elapsed: distribution(engaged.map((row) => row.elapsedMs)),
        timeoutRate: rate(subset.filter((row) => row.reason === 'timeout').length, engaged.length),
        avgDepth: mean(engaged.map((row) => row.depth)) ?? 0,
        avgNodes: mean(engaged.map((row) => row.nodes)) ?? 0,
      })
    }
  }

  const threatProbe: ThreatProbeRow[] = []
  for (const difficulty of difficulties) {
    const params = DIFFICULTY_PARAMS[difficulty]
    if (params.threatPlies <= 0) {
      for (const workload of workloads) {
        threatProbe.push({
          difficulty,
          positionId: workload.id,
          maxPlies: 0,
          budgetMs: 0,
          found: false,
          moveKey: null,
          plies: 0,
          nodes: 0,
          elapsedMs: 0,
          hitDeadline: false,
          shareOfMeanElapsed: null,
        })
      }
      continue
    }
    const budget = Math.floor(params.budgetMs * 0.35)
    for (const workload of workloads) {
      const startedAt = performance.now()
      const deadline = startedAt + budget
      const result = findForcedWin(workload.board, workload.player, {
        maxPlies: params.threatPlies,
        allowThrees: params.threatThrees,
        deadline,
        now: () => performance.now(),
      })
      const elapsedMs = performance.now() - startedAt
      const engagedRows = rows.filter(
        (row) =>
          row.difficulty === difficulty &&
          row.positionId === workload.id &&
          (row.reason === 'search' || row.reason === 'timeout'),
      )
      const totalMean = mean(engagedRows.map((row) => row.elapsedMs))
      threatProbe.push({
        difficulty,
        positionId: workload.id,
        maxPlies: params.threatPlies,
        budgetMs: budget,
        found: result.move !== null,
        moveKey: result.move === null ? null : pointKey(result.move),
        plies: result.plies,
        nodes: result.nodes,
        elapsedMs,
        hitDeadline: elapsedMs >= budget,
        shareOfMeanElapsed:
          totalMean === null || totalMean <= 0 ? null : elapsedMs / totalMean,
      })
    }
  }

  return {
    repeats,
    workloads: workloads.map((workload) => ({
      id: workload.id,
      phase: workload.phase,
      player: workload.player,
      note: workload.note,
    })),
    rows,
    summary,
    phases,
    threatProbe,
  }
}

export function renderPerformanceMarkdown(payload: PerformancePayload): string {
  const { meta, summary, phases, threatProbe, rows, workloads } = payload
  const lines: string[] = [
    '# Phase 13A 性能基准结果',
    '',
    ...metaLines(meta),
    '',
    '工作负载（真实时钟、正式难度参数）：',
    '',
    '| 局面 | 阶段 | 轮到 | 说明 |',
    '| --- | --- | --- | --- |',
    ...workloads.map(
      (workload) => `| \`${workload.id}\` | ${workload.phase} | ${workload.player === 1 ? '黑' : '白'} | ${workload.note} |`,
    ),
    '',
    '## 各档位耗时与搜索分布',
    '',
    '| 档位 | 总样本 | 搜索样本 | 合法率 | P50 ms | P90 ms | P95 ms | 最大 ms | 平均节点 | 中位节点 | 平均深度 | 超时率 | 完成层 / 兜底 | 捷径 | 预算利用 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...summary.map(
      (item) =>
        `| ${item.label} | ${item.runs} | ${item.engaged} | ${pct(item.legalRate)} | ${num(item.elapsed?.p50 ?? null)} | ` +
        `${num(item.elapsed?.p90 ?? null)} | ${num(item.elapsed?.p95 ?? null)} | ${num(item.elapsed?.max ?? null)} | ` +
        `${num(item.nodes?.mean ?? null)} | ${num(item.nodes?.median ?? null)} | ${num(item.avgDepth, 2)} | ` +
        `${pct(item.timeoutRate)} | ${item.timeoutCompletedDepth} / ${item.fallbackDepth0} | ${item.shortcuts} | ` +
        `${pct(item.budgetUtilization)} |`,
    ),
    '',
    '耗时（P50/P90/P95/最大）、节点、深度与深度直方图**只统计进入搜索/超时的样本**；捷径单独计数，不计入延迟分布。' +
      '超时率 = 超时 / (搜索完成 + 超时)；预算利用 = 搜索类平均耗时 / 预算。',
    '',
    '深度直方图：',
    '',
    ...summary.map(
      (item) =>
        `- ${item.label}：` +
        Object.entries(item.depthHistogram)
          .sort(([a], [b]) => Number(a) - Number(b))
          .map(([depth, count]) => `${depth} 层 ×${count}`)
          .join('，'),
    ),
    '',
    '## 不同棋盘阶段',
    '',
    '| 档位 | 阶段 | 样本 | 合法率 | P50 ms | P90 | P95 | 超时率 | 平均深度 | 平均节点 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...phases.map(
      (row) =>
        `| ${DIFFICULTY_LABELS[row.difficulty]} | ${row.phase} | ${row.runs} | ${pct(row.legalRate)} | ` +
        `${num(row.elapsed?.p50 ?? null)} | ${num(row.elapsed?.p90 ?? null)} | ${num(row.elapsed?.p95 ?? null)} | ` +
        `${pct(row.timeoutRate)} | ${num(row.avgDepth, 2)} | ${num(row.avgNodes)} |`,
    ),
    '',
    '## 算杀独立探针（与主搜索时间占比的近似）',
    '',
    '单独调用 `findForcedWin`，预算与正式引擎的算杀份额相同（预算的 35%）。它与主搜索不是同一次运行，' +
      '`占比` 仅作量级参考（分母为该档该局面的搜索/超时平均耗时，不含捷径；未启用算杀的档显示 —）；算杀命中时正式引擎会直接返回、不再跑主搜索。',
    '',
    '| 档位 | 局面 | 算杀上界 | 算杀预算 ms | 找到 | 首手 | 手数 | 节点 | 耗时 ms | 触顶 | 相对平均总耗时 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...threatProbe.map(
      (row) =>
        `| ${DIFFICULTY_LABELS[row.difficulty]} | \`${row.positionId}\` | ${row.maxPlies || '关'} | ` +
        `${row.budgetMs} | ${row.found ? '是' : '否'} | ${row.moveKey === null ? '—' : `(${row.moveKey})`} | ` +
        `${row.plies} | ${row.nodes} | ${row.elapsedMs.toFixed(1)} | ${row.hitDeadline ? '是' : '否'} | ` +
        `${row.shareOfMeanElapsed === null ? '—' : pct(row.shareOfMeanElapsed)} |`,
    ),
    '',
    '## 原始样本备注',
    '',
    `- 共 ${rows.length} 次主搜索；逐次记录在 JSON 的 \`rows\`。`,
    '- 所有耗时均来自当前机器与当时负载；跨机器、跨负载的绝对毫秒不可直接比较。',
    '- 合法率 = 返回落在空位上的着法；`engine-error` 也计入非法。',
    '',
  ]
  return lines.join('\n')
}
