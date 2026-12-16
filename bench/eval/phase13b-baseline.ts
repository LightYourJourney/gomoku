import { loadavg } from 'node:os'
import { performance } from 'node:perf_hooks'
import { candidateMoves } from '../../src/ai/candidates'
import { DIFFICULTIES, DIFFICULTY_LABELS, DIFFICULTY_PARAMS } from '../../src/ai/difficulty'
import { findForcedWin } from '../../src/ai/threat'
import type { Difficulty, SearchReason } from '../../src/ai/types'
import { ENGINE_VERSION } from '../../src/ai/version'
import { idx } from '../../src/core/board'
import { replay } from '../../src/core/game'
import { validateMove } from '../../src/core/rules'
import type { Board, Player, Point } from '../../src/core/types'
import { formatBoardLines, parseBoardLines } from '../../src/lib/board-lines'
import { nearlyFullBoard } from '../../src/test/board-fixtures'
import { runEngine } from './engine'
import { metaLines, type RunMeta } from './meta'
import { hasFive, winningPoints } from './prover'
import { distribution, mean, num, pct, rate, type Distribution } from './stats'
import { boardLinesOf, timeoutClassOf } from './goals'
import { positionById } from './tactics'
import { pointKey, type TimeoutClass } from './types'

/**
 * Phase 13B.0 性能基线。
 *
 * 复用 Phase 13A 的评测框架（`runEngine` / `buildMeta` / `writeExperiment` /
 * `stats.ts`），只扩展局面覆盖与逐次搜索的记录字段，不改变任何引擎决策。
 *
 * 八个局面按任务书的四类组织，每类两个不同棋盘：
 * - opening：opening-adjacent / opening-diagonal
 * - middle：quiet-midgame / middle-real-ply6
 * - tactical：four-three-truncation / four-three-basic
 * - near-full：nearly-full-8-holes / nearly-full-4-holes
 *
 * 所有局面在构造时都由独立规则扫描确认：双方都无立即成五点、盘面无五连。
 * 因此样本里不会出现「一手成五 / 必防 / 空盘」这类规则捷径；算杀命中
 * （`reason: 'win'` 且 `nodes > 0`）仍然会出现，并单独记录为 `vcfHit`。
 */

export type Phase13bCategory = 'opening' | 'middle' | 'tactical' | 'near-full'

export interface Phase13bWorkload {
  readonly id: string
  readonly category: Phase13bCategory
  readonly player: Player
  readonly board: Board
  readonly lines: readonly string[]
  readonly note: string
  readonly source: string
  readonly candidateCount: number
}

function stonesBoard(stones: readonly (readonly [number, number, 1 | 2])[]): Board {
  const board = parseBoardLines([])
  for (const [x, y, player] of stones) board[idx(x, y)] = player
  return board
}

const NEAR_FULL_EIGHT_HOLES: readonly Point[] = [
  { x: 7, y: 7 },
  { x: 6, y: 6 },
  { x: 8, y: 8 },
  { x: 5, y: 5 },
  { x: 9, y: 9 },
  { x: 7, y: 8 },
  { x: 8, y: 7 },
  { x: 3, y: 3 },
]

const NEAR_FULL_FOUR_HOLES: readonly Point[] = [
  { x: 7, y: 7 },
  { x: 6, y: 8 },
  { x: 9, y: 5 },
  { x: 3, y: 11 },
]

function fromTactics(id: string, category: Phase13bCategory, note: string): Phase13bWorkload {
  const position = positionById(id)
  const board = boardLinesOf(position)
  return {
    id,
    category,
    player: position.player,
    board,
    lines: formatBoardLines(board),
    note,
    source: `bench/eval/tactics.ts:${id}`,
    candidateCount: candidateMoves(board).length,
  }
}

function middleRealPly6(): Phase13bWorkload {
  const state = replay([
    { x: 6, y: 7 },
    { x: 8, y: 7 },
    { x: 6, y: 9 },
    { x: 6, y: 8 },
    { x: 5, y: 8 },
    { x: 8, y: 8 },
  ])
  if (state.status !== 'playing') throw new Error('middle-real-ply6 的前 6 手已经分出胜负')
  return {
    id: 'middle-real-ply6',
    category: 'middle',
    player: state.current,
    board: state.board,
    lines: formatBoardLines(state.board),
    note: '真实对局前 6 手局面（由 replay 重建），非历史战术摆子。',
    source: 'bench/profile/workloads.ts:real-game-ply6',
    candidateCount: candidateMoves(state.board).length,
  }
}

function nearFull(id: string, holes: readonly Point[], player: Player, note: string): Phase13bWorkload {
  const board = nearlyFullBoard(holes)
  return {
    id,
    category: 'near-full',
    player,
    board,
    lines: formatBoardLines(board),
    note,
    source: `src/test/board-fixtures.ts:nearlyFullBoard(${holes.length} holes)`,
    candidateCount: candidateMoves(board).length,
  }
}

function validateWorkload(workload: Phase13bWorkload): void {
  if (hasFive(workload.board, 1) || hasFive(workload.board, 2)) {
    throw new Error(`${workload.id}：初始棋盘存在五连`)
  }
  if (winningPoints(workload.board, 1).length > 0 || winningPoints(workload.board, 2).length > 0) {
    throw new Error(`${workload.id}：存在立即成五点，会走规则捷径而不是性能搜索路径`)
  }
  if (workload.candidateCount === 0) throw new Error(`${workload.id}：没有候选点`)
}

export function buildPhase13bWorkloads(): Phase13bWorkload[] {
  const openingAdjacent = stonesBoard([
    [7, 7, 1],
    [7, 8, 2],
  ])
  const openingDiagonal = stonesBoard([
    [7, 7, 1],
    [8, 8, 2],
  ])
  const workloads: Phase13bWorkload[] = [
    {
      id: 'opening-adjacent',
      category: 'opening',
      player: 1,
      board: openingAdjacent,
      lines: formatBoardLines(openingAdjacent),
      note: '黑天元、白贴身应一手；轮到黑。',
      source: 'bench/eval/performance.ts:opening-adjacent',
      candidateCount: candidateMoves(openingAdjacent).length,
    },
    {
      id: 'opening-diagonal',
      category: 'opening',
      player: 1,
      board: openingDiagonal,
      lines: formatBoardLines(openingDiagonal),
      note: '黑天元、白斜向应手；轮到黑。',
      source: 'bench/eval/performance.ts:opening-diagonal',
      candidateCount: candidateMoves(openingDiagonal).length,
    },
    fromTactics('quiet-midgame', 'middle', '双方各五子、无立即成五点的安静中盘。'),
    middleRealPly6(),
    fromTactics('four-three-truncation', 'tactical', '子力密集的四三截断局面；排序与截断重点样本。'),
    fromTactics('four-three-basic', 'tactical', '干净四三局面；目标排序并列靠前但低档仍会走错。'),
    nearFull('nearly-full-8-holes', NEAR_FULL_EIGHT_HOLES, 2, '接近满盘、8 个空位；候选少但棋盘扫描重。'),
    nearFull('nearly-full-4-holes', NEAR_FULL_FOUR_HOLES, 1, '接近满盘、4 个空位；更极端的棋盘扫描与叶子分支。'),
  ]
  for (const workload of workloads) validateWorkload(workload)
  return workloads
}

export interface Phase13bRow {
  readonly positionId: string
  readonly category: Phase13bCategory
  readonly difficulty: Difficulty
  readonly repeat: number
  readonly player: Player
  readonly engineVersion: string
  readonly node: string
  readonly platform: string
  readonly loadAverage: readonly [number, number, number]
  readonly config: {
    readonly width: number
    readonly maxDepth: number
    readonly budgetMs: number
    readonly threatPlies: number
    readonly threatThrees: boolean
    readonly transposition: boolean
  }
  readonly candidateCount: number
  readonly candidateWidth: number
  readonly move: Point | null
  readonly moveKey: string | null
  readonly legal: boolean
  readonly reason: SearchReason | 'engine-error'
  readonly depth: number
  readonly nodes: number
  readonly ttHits: number
  readonly elapsedMs: number
  readonly wallMs: number
  readonly timeoutClass: TimeoutClass
  readonly timedOut: boolean
  readonly budgetTouched: boolean
  readonly fallbackDepth0: boolean
  readonly vcfHit: boolean
  readonly error?: string
}

export interface Phase13bStats {
  readonly runs: number
  readonly legal: number
  readonly legalRate: number | null
  readonly errors: number
  readonly elapsed: Distribution | null
  readonly nodes: Distribution | null
  readonly avgDepth: number
  readonly depthHistogram: Readonly<Record<string, number>>
  readonly timeouts: number
  readonly timeoutRate: number | null
  readonly timeoutCompletedDepth: number
  readonly timeoutFallbackDepth0: number
  readonly vcfHits: number
  readonly ruleShortcuts: number
  readonly budgetTouched: number
}

function statsOf(rows: readonly Phase13bRow[]): Phase13bStats {
  const valid = rows.filter((row) => row.reason !== 'engine-error')
  const timeouts = valid.filter((row) => row.timedOut).length
  const depthHistogram: Record<string, number> = {}
  for (const row of valid) {
    const key = String(row.depth)
    depthHistogram[key] = (depthHistogram[key] ?? 0) + 1
  }
  const legal = rows.filter((row) => row.legal).length
  return {
    runs: rows.length,
    legal,
    legalRate: rate(legal, rows.length),
    errors: rows.length - valid.length,
    elapsed: distribution(valid.map((row) => row.elapsedMs)),
    nodes: distribution(valid.map((row) => row.nodes)),
    avgDepth: mean(valid.map((row) => row.depth)) ?? 0,
    depthHistogram,
    timeouts,
    timeoutRate: rate(timeouts, valid.length),
    timeoutCompletedDepth: valid.filter((row) => row.timeoutClass === 'timeout-completed-depth').length,
    timeoutFallbackDepth0: valid.filter((row) => row.timeoutClass === 'timeout-fallback-depth0').length,
    vcfHits: valid.filter((row) => row.vcfHit).length,
    ruleShortcuts: valid.filter(
      (row) => row.timeoutClass === 'shortcut' && !row.vcfHit,
    ).length,
    budgetTouched: valid.filter((row) => row.budgetTouched).length,
  }
}

export interface Phase13bDifficultySummary extends Phase13bStats {
  readonly difficulty: Difficulty
  readonly label: string
  readonly budgetMs: number
  readonly maxDepth: number
  readonly width: number
  readonly threatPlies: number
  /** 仅主搜索 / 超时样本（`reason` 为 `search` / `timeout`，排除算杀命中）。 */
  readonly searchOnly: Phase13bStats
}

export interface Phase13bCategoryRow extends Phase13bStats {
  readonly difficulty: Difficulty
  readonly label: string
  readonly category: Phase13bCategory
}

export interface Phase13bThreatProbe {
  readonly difficulty: Difficulty
  readonly positionId: string
  readonly category: Phase13bCategory
  readonly maxPlies: number
  readonly budgetMs: number
  readonly enabled: boolean
  readonly found: boolean
  readonly moveKey: string | null
  readonly plies: number
  readonly nodes: number
  readonly elapsedMs: number
  readonly hitDeadline: boolean
  readonly mainSearchMeanMs: number | null
  readonly shareOfMeanElapsed: number | null
}

export interface Phase13bBaselinePayload {
  readonly meta: RunMeta
  readonly environmentQuality: 'clean' | 'diagnostic-high-load'
  readonly repeats: number
  readonly workloads: readonly {
    readonly id: string
    readonly category: Phase13bCategory
    readonly player: Player
    readonly candidateCount: number
    readonly note: string
    readonly source: string
    readonly lines: readonly string[]
  }[]
  readonly rows: readonly Phase13bRow[]
  readonly summary: readonly Phase13bDifficultySummary[]
  readonly categories: readonly Phase13bCategoryRow[]
  readonly threatProbe: readonly Phase13bThreatProbe[]
}

function loadTriple(): [number, number, number] {
  const load = loadavg()
  return [load[0] ?? 0, load[1] ?? 0, load[2] ?? 0]
}

function isLegal(board: Board, move: Point | null): boolean {
  return move !== null && validateMove(board, move) === null
}

export function runPhase13bBaseline(
  options: {
    repeats?: number
    difficulties?: readonly Difficulty[]
    workloads?: readonly Phase13bWorkload[]
  } = {},
): Omit<Phase13bBaselinePayload, 'meta' | 'environmentQuality'> {
  const repeats = options.repeats ?? 3
  const difficulties = options.difficulties ?? DIFFICULTIES
  const workloads = options.workloads ?? buildPhase13bWorkloads()
  const rows: Phase13bRow[] = []

  for (const difficulty of difficulties) {
    const params = DIFFICULTY_PARAMS[difficulty]
    for (const workload of workloads) {
      for (let repeat = 0; repeat < repeats; repeat++) {
        const loadBefore = loadTriple()
        const startedAt = performance.now()
        const outcome = runEngine(workload.board, workload.player, { difficulty, clock: 'real' })
        const wallMs = performance.now() - startedAt
        const isError = 'error' in outcome
        const move = isError ? null : outcome.move
        const reason: SearchReason | 'engine-error' = isError ? 'engine-error' : outcome.reason
        const depth = isError ? 0 : outcome.depth
        const nodes = isError ? 0 : outcome.nodes
        const elapsedMs = isError ? Math.round(wallMs) : outcome.elapsedMs
        const timeoutClass = timeoutClassOf(reason, depth)
        const config = {
          width: params.width,
          maxDepth: params.depth,
          budgetMs: params.budgetMs,
          threatPlies: params.threatPlies,
          threatThrees: params.threatThrees,
          transposition: true,
        } as const
        rows.push({
          positionId: workload.id,
          category: workload.category,
          difficulty,
          repeat,
          player: workload.player,
          engineVersion: ENGINE_VERSION,
          node: process.version,
          platform: `${process.platform} ${process.arch}`,
          loadAverage: loadBefore,
          config,
          candidateCount: workload.candidateCount,
          candidateWidth: params.width,
          move,
          moveKey: move === null ? null : pointKey(move),
          legal: isLegal(workload.board, move),
          reason,
          depth,
          nodes,
          ttHits: isError ? 0 : outcome.ttHits,
          elapsedMs,
          wallMs,
          timeoutClass,
          timedOut: reason === 'timeout',
          budgetTouched: reason === 'timeout' || elapsedMs >= params.budgetMs || wallMs >= params.budgetMs,
          fallbackDepth0: timeoutClass === 'timeout-fallback-depth0',
          vcfHit: reason === 'win' && nodes > 0,
          ...(isError ? { error: outcome.error } : {}),
        })
      }
    }
  }

  const summary: Phase13bDifficultySummary[] = difficulties.map((difficulty) => {
    const subset = rows.filter((row) => row.difficulty === difficulty)
    const params = DIFFICULTY_PARAMS[difficulty]
    return {
      difficulty,
      label: DIFFICULTY_LABELS[difficulty],
      budgetMs: params.budgetMs,
      maxDepth: params.depth,
      width: params.width,
      threatPlies: params.threatPlies,
      ...statsOf(subset),
      searchOnly: statsOf(subset.filter((row) => row.reason === 'search' || row.reason === 'timeout')),
    }
  })

  const categories: Phase13bCategoryRow[] = []
  for (const difficulty of difficulties) {
    for (const category of ['opening', 'middle', 'tactical', 'near-full'] as const) {
      const subset = rows.filter((row) => row.difficulty === difficulty && row.category === category)
      if (subset.length === 0) continue
      categories.push({
        difficulty,
        label: DIFFICULTY_LABELS[difficulty],
        category,
        ...statsOf(subset),
      })
    }
  }

  const threatProbe: Phase13bThreatProbe[] = []
  for (const difficulty of difficulties) {
    const params = DIFFICULTY_PARAMS[difficulty]
    const budget = Math.floor(params.budgetMs * 0.35)
    for (const workload of workloads) {
      if (params.threatPlies <= 0) {
        threatProbe.push({
          difficulty,
          positionId: workload.id,
          category: workload.category,
          maxPlies: 0,
          budgetMs: 0,
          enabled: false,
          found: false,
          moveKey: null,
          plies: 0,
          nodes: 0,
          elapsedMs: 0,
          hitDeadline: false,
          mainSearchMeanMs: null,
          shareOfMeanElapsed: null,
        })
        continue
      }
      const startedAt = performance.now()
      const deadline = startedAt + budget
      const result = findForcedWin(workload.board, workload.player, {
        maxPlies: params.threatPlies,
        allowThrees: params.threatThrees,
        deadline,
        now: () => performance.now(),
      })
      const elapsedMs = performance.now() - startedAt
      const mainRows = rows.filter(
        (row) =>
          row.difficulty === difficulty &&
          row.positionId === workload.id &&
          row.reason !== 'engine-error' &&
          (row.reason === 'search' || row.reason === 'timeout'),
      )
      const mainMean = mean(mainRows.map((row) => row.elapsedMs))
      threatProbe.push({
        difficulty,
        positionId: workload.id,
        category: workload.category,
        maxPlies: params.threatPlies,
        budgetMs: budget,
        enabled: true,
        found: result.move !== null,
        moveKey: result.move === null ? null : pointKey(result.move),
        plies: result.plies,
        nodes: result.nodes,
        elapsedMs,
        hitDeadline: elapsedMs >= budget,
        mainSearchMeanMs: mainMean,
        shareOfMeanElapsed: mainMean === null || mainMean <= 0 ? null : elapsedMs / mainMean,
      })
    }
  }

  return {
    repeats,
    workloads: workloads.map((workload) => ({
      id: workload.id,
      category: workload.category,
      player: workload.player,
      candidateCount: workload.candidateCount,
      note: workload.note,
      source: workload.source,
      lines: workload.lines,
    })),
    rows,
    summary,
    categories,
    threatProbe,
  }
}

const CATEGORY_LABELS: Record<Phase13bCategory, string> = {
  opening: 'Opening',
  middle: 'Middle',
  tactical: 'Tactical',
  'near-full': 'Near-full',
}

export function renderPhase13bMarkdown(payload: Phase13bBaselinePayload): string {
  const { meta, environmentQuality, summary, categories, threatProbe, rows, workloads } = payload
  const perDifficulty = summary[0]?.runs ?? 0
  const perCategory = categories[0]?.runs ?? 0
  const searchOnlyRuns = summary.reduce((sum, item) => sum + item.searchOnly.runs, 0)
  const vcfHits = summary.reduce((sum, item) => sum + item.vcfHits, 0)
  const enabledProbes = threatProbe.filter((row) => row.enabled).length
  const lines: string[] = [
    `# Phase 13B.0 ${meta.engineVersion} 性能基线`,
    '',
    ...metaLines(meta),
    '',
    `环境判定：**${environmentQuality === 'clean' ? 'clean（未被 overloaded 标记）' : 'diagnostic-high-load（高负载诊断，不得当作干净基线）'}**。`,
    '',
    '## 局面覆盖',
    '',
    '| 局面 | 类别 | 轮到 | 根候选数 | 说明 |',
    '| --- | --- | --- | --- | --- |',
    ...workloads.map(
      (workload) =>
        `| \`${workload.id}\` | ${CATEGORY_LABELS[workload.category]} | ${workload.player === 1 ? '黑' : '白'} | ` +
        `${workload.candidateCount} | ${workload.note} |`,
    ),
    '',
    '八个局面都由独立规则扫描确认：无五连，双方均无立即成五点；因此样本不含空盘 / 一手成五 / 必防捷径。',
    '',
    '## 各难度汇总（全部有效样本；含算杀命中）',
    '',
    '| 档位 | 样本 | 合法率 | P50 ms | P90 ms | P95 ms | 最大 ms | 平均节点 | 平均深度 | 超时率 | 完成层 / 兜底 | VCF 命中 | 规则捷径 | 触及预算 | 异常 | 配置（宽/深/预算/算杀手数） |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...summary.map(
      (item) =>
        `| ${item.label} | ${item.runs} | ${pct(item.legalRate)} | ${num(item.elapsed?.p50 ?? null)} | ` +
        `${num(item.elapsed?.p90 ?? null)} | ${num(item.elapsed?.p95 ?? null)} | ${num(item.elapsed?.max ?? null)} | ` +
        `${num(item.nodes?.mean ?? null)} | ${num(item.avgDepth, 2)} | ${pct(item.timeoutRate)} | ` +
        `${item.timeoutCompletedDepth} / ${item.timeoutFallbackDepth0} | ${item.vcfHits} | ${item.ruleShortcuts} | ` +
        `${item.budgetTouched} | ${item.errors} | ${item.width} / ${item.maxDepth} / ${item.budgetMs}ms / ${item.threatPlies} |`,
    ),
    '',
    `P50/P90/P95 采用最近秩；每档 ${perDifficulty} 个样本（按棋盘×重复计，属伪重复），P90/P95 仅作描述性读数，不应视为高精度统计估计。`,
    '`触及预算` 定义为超时样本或引擎返回耗时 / 墙钟耗时 ≥ 该档预算；`VCF 命中` 定义为 `reason = win` 且 `nodes > 0`（区别于 `nodes = 0` 的规则捷径）。',
    '',
    '主搜索样本（`reason` 为 `search` / `timeout`，排除算杀命中）：',
    '',
    '| 档位 | 样本 | 合法率 | P50 ms | P90 ms | P95 ms | 最大 ms | 平均节点 | 平均深度 | 超时率 | 完成层 / 兜底 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...summary.map((item) => {
      const stats = item.searchOnly
      return (
        `| ${item.label} | ${stats.runs} | ${pct(stats.legalRate)} | ${num(stats.elapsed?.p50 ?? null)} | ` +
        `${num(stats.elapsed?.p90 ?? null)} | ${num(stats.elapsed?.p95 ?? null)} | ${num(stats.elapsed?.max ?? null)} | ` +
        `${num(stats.nodes?.mean ?? null)} | ${num(stats.avgDepth, 2)} | ${pct(stats.timeoutRate)} | ` +
        `${stats.timeoutCompletedDepth} / ${stats.timeoutFallbackDepth0} |`
      )
    }),
    '',
    '实际完成深度分布（全部有效样本）：',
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
    '## 按局面阶段 × 难度（每格 6 个样本，仅作诊断）',
    '',
    `每类局面只有 ${perCategory} 个样本（多棋盘 × 重复）；P90/P95 在 n=${perCategory} 下没有稳定统计意义，仅用于查看现象。`,
    '',
    '| 档位 | 类别 | 样本 | P50 ms | P90 ms | P95 ms | 最大 ms | 平均节点 | 平均深度 | 超时 / 兜底 | VCF 命中 | 触及预算 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...categories.map(
      (item) =>
        `| ${item.label} | ${CATEGORY_LABELS[item.category]} | ${item.runs} | ${num(item.elapsed?.p50 ?? null)} | ` +
        `${num(item.elapsed?.p90 ?? null)} | ${num(item.elapsed?.p95 ?? null)} | ${num(item.elapsed?.max ?? null)} | ` +
        `${num(item.nodes?.mean ?? null)} | ${num(item.avgDepth, 2)} | ${item.timeouts} / ${item.timeoutFallbackDepth0} | ` +
        `${item.vcfHits} | ${item.budgetTouched} |`,
    ),
    '',
    '## 算杀独立探针（每档 × 每局面一次；未启用档为占位行）',
    '',
    '独立调用 `findForcedWin`，预算为正式预算的 35%；与主搜索不是同一次运行。`相对主搜索均值` 的分母只取该档该局面的主搜索/超时样本（不含算杀命中）；无样本时为 —。',
    '',
    '| 档位 | 局面 | 类别 | 上界 | 预算 ms | 找到 | 着法 | 手数 | 节点 | 耗时 ms | 触顶 | 主搜索均值 ms | 相对均值 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...threatProbe.map(
      (row) =>
        `| ${DIFFICULTY_LABELS[row.difficulty]} | \`${row.positionId}\` | ${CATEGORY_LABELS[row.category]} | ` +
        `${row.enabled ? row.maxPlies : '关'} | ${row.budgetMs} | ${row.enabled ? (row.found ? '是' : '否') : '—'} | ` +
        `${row.moveKey === null ? '—' : `(${row.moveKey})`} | ${row.plies} | ${row.nodes} | ` +
        `${row.enabled ? row.elapsedMs.toFixed(1) : '—'} | ${row.enabled ? (row.hitDeadline ? '是' : '否') : '—'} | ` +
        `${num(row.mainSearchMeanMs)} | ${row.shareOfMeanElapsed === null ? '—' : pct(row.shareOfMeanElapsed)} |`,
    ),
    '',
    '## 样本与局限',
    '',
    `- 全部运行样本共 ${rows.length} 次（其中主搜索 \`search/timeout\` ${searchOnlyRuns} 次、VCF 命中 ${vcfHits} 次）；原始逐次记录见 JSON 的 \`rows\`（含每次搜索时的 1/5/15 分钟负载、配置、候选数、最终着法与超时分类）。另有 ${enabledProbes}/${threatProbe.length} 行启用的算杀独立探针。`,
    `- 原始结果：\`${meta.outputFile ?? '{{OUTPUT_FILE}}'}\`；机器信息（CPU 型号/核数/Node/V8/OS）见顶部元数据。`,
    '- 高负载环境下只作诊断，不作为干净性能基线；跨机器、跨负载的绝对毫秒不可直接比较。',
    '- 所有合法率、延迟、节点与深度均来自真实运行；未使用模拟数据。',
    '',
  ]
  return lines.join('\n')
}
