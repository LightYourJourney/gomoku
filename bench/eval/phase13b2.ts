import { loadavg } from 'node:os'
import { performance } from 'node:perf_hooks'
import { DIFFICULTIES, DIFFICULTY_LABELS, DIFFICULTY_PARAMS } from '../../src/ai/difficulty'
import { startAiCounters, stopAiCounters, type AiCallCounters } from '../../src/ai/metrics'
import { searchBoard, searchOptionsFor } from '../../src/ai/search'
import { createBoard, idx } from '../../src/core/board'
import { validateMove } from '../../src/core/rules'
import { BLACK, WHITE, type Board, type Player } from '../../src/core/types'
import { formatBoardLines } from '../../src/lib/board-lines'
import { runEvalMatch, type MatchEngineConfig, type MatchPayload } from './match'
import { buildMeta, metaLines, type RunMeta } from './meta'
import { EVAL_OPENINGS } from './openings'
import { buildPhase13bWorkloads, type Phase13bCategory, type Phase13bWorkload } from './phase13b-baseline'
import { boardLinesOf } from './goals'
import { buildSuite, type SuiteEntry } from './tactics-run'
import { TACTICS } from './tactics'
import { pointKey, type EvalPosition, type TimeoutClass } from './types'
import { distribution, mean, pct, rate } from './stats'
import { hasFive, winningPoints } from './prover'

/**
 * Phase 13B.2 实验框架：Experiment A（选择性战术延伸）、Experiment B（威胁感知叶子评估）
 * 与 Control（`search-4` 原样关闭两个开关）的确定性/真实预算对照与配对赛。
 *
 * 本文件只做编排与记录，不修改生产决策；所有实验开关通过 `SearchOptions` 显式传入。
 */

export type ExperimentVariantId = 'control' | 'A2' | 'B' | 'C2'

export interface ExperimentVariant {
  readonly id: ExperimentVariantId
  readonly label: string
  readonly threatEval?: true
  readonly extensionMaxPlies?: number
}

export const EXPERIMENT_VARIANTS: readonly ExperimentVariant[] = [
  { id: 'control', label: 'Control（search-4）' },
  { id: 'A2', label: 'Experiment A（选择性战术延伸 2 层）', extensionMaxPlies: 2 },
  { id: 'B', label: 'Experiment B（威胁感知叶子评估）', threatEval: true },
  { id: 'C2', label: 'Experiment C（B + A2）', threatEval: true, extensionMaxPlies: 2 },
]

function variantOf(id: ExperimentVariantId): ExperimentVariant {
  const found = EXPERIMENT_VARIANTS.find((variant) => variant.id === id)
  if (found === undefined) throw new Error(`未知实验变体：${id}`)
  return found
}

function linesFromStones(stones: readonly (readonly [number, number, 1 | 2])[]): string[] {
  const board = createBoard()
  for (const [x, y, player] of stones) board[idx(x, y)] = player
  return formatBoardLines(board)
}

/**
 * Phase 13B.2 新增多手战术题（3 道，均用独立证明器现算，不写死答案坐标）。
 * 它们不替换 Phase 13A 的 22 题标准集；追加在独立补充集里。
 */
export const PHASE13B2_EXTRA_TACTICS: readonly EvalPosition[] = [
  {
    id: 'four-three-diagonal',
    category: 'four-three',
    tags: ['forced-win', 'four-three', 'diagonal'],
    player: 1,
    lines: linesFromStones([
      [6, 6, 1],
      [8, 8, 1],
      [9, 9, 1],
      [7, 8, 1],
      [7, 9, 1],
      [5, 5, 2],
    ]),
    synthetic: true,
    formal: true,
    goal: { kind: 'forcing-win', maxPlies: 5 },
    proofDepth: 5,
    level: 2,
    source: 'Phase 13B.2 新增（独立证明器验证）',
    note: '斜向四三：黑 (7,7) 斜向冲四 + 竖向活三，独立证明 5 手强制胜；用于检验斜向棋型。',
  },
  {
    id: 'double-three-corner',
    category: 'double-three',
    tags: ['forced-win', 'double-three', 'edge-corner'],
    player: 1,
    lines: linesFromStones([
      [1, 2, 1],
      [3, 2, 1],
      [2, 1, 1],
      [2, 3, 1],
    ]),
    synthetic: true,
    formal: true,
    goal: { kind: 'win-within-5' },
    proofDepth: 5,
    level: 2,
    source: 'Phase 13B.2 新增（独立证明器验证）',
    note: '贴边双活三：黑 (2,2) 同时成横向与纵向活三，需精确 5 手证明（非连续冲四）。',
  },
  {
    id: 'double-three-near-edge',
    category: 'double-three',
    tags: ['forced-win', 'double-three', 'edge-corner'],
    player: 1,
    lines: linesFromStones([
      [2, 2, 1],
      [4, 2, 1],
      [3, 1, 1],
      [3, 3, 1],
    ]),
    synthetic: true,
    formal: true,
    goal: { kind: 'win-within-5' },
    proofDepth: 5,
    level: 2,
    source: 'Phase 13B.2 新增（独立证明器验证）',
    note: '近边双活三：黑 (3,2) 同时成横向与纵向活三，独立精确 5 手证明。',
  },
]

/** 补充题的完整盘面自检：无既存五连、轮到方没有立即成五点。 */
export function validateExtraTactics(): void {
  for (const position of PHASE13B2_EXTRA_TACTICS) {
    const board = boardLinesOf(position)
    if (hasFive(board, BLACK) || hasFive(board, WHITE)) {
      throw new Error(`${position.id}：初始棋盘已有五连`)
    }
    if (winningPoints(board, position.player).length > 0) {
      throw new Error(`${position.id}：当前方已有立即成五点`)
    }
  }
}

export interface ExperimentResultRow {
  readonly positionId: string
  readonly variant: ExperimentVariantId
  readonly difficulty: string | null
  readonly depth: number
  readonly width: number
  readonly threatPlies: number
  readonly clock: 'fixed' | 'real'
  readonly budgetMs: number | null
  readonly moveKey: string | null
  readonly legal: boolean
  readonly accepted: boolean | null
  readonly score: number
  readonly nodes: number
  readonly ttHits: number
  readonly completedDepth: number
  readonly elapsedMs: number
  readonly timedOut: boolean
  readonly timeoutClass: TimeoutClass
  readonly error?: string
}

function isAccepted(entry: SuiteEntry, move: { x: number; y: number } | null): boolean | null {
  if (!entry.derived.formal) return null
  if (move === null) return false
  return entry.derived.accepted.some((point: { x: number; y: number }) => point.x === move.x && point.y === move.y)
}

function timeoutClassOf(reason: string, depth: number): TimeoutClass {
  if (reason === 'timeout') return depth >= 1 ? 'timeout-completed-depth' : 'timeout-fallback-depth0'
  if (reason === 'win' || reason === 'block' || reason === 'opening' || reason === 'no_move') return 'shortcut'
  if (reason === 'search' && depth === 0) return 'search-depth0'
  return 'none'
}

function runVariantOnBoard(
  board: Board,
  player: Player,
  variant: ExperimentVariant,
  options: {
    readonly clock: 'fixed' | 'real'
    readonly maxDepth: number
    readonly width: number
    readonly budgetMs: number
    readonly threatPlies: number
  },
): {
  readonly move: { x: number; y: number } | null
  readonly score: number
  readonly nodes: number
  readonly ttHits: number
  readonly depth: number
  readonly reason: string
  readonly elapsedMs: number
  readonly error?: string
} {
  const base = searchOptionsFor(DIFFICULTY_PARAMS.easy, {
    budgetMs: options.clock === 'fixed' ? 1_000_000_000 : options.budgetMs,
  })
  const searchOptions = {
    ...base,
    maxDepth: options.maxDepth,
    width: options.width,
    threatPlies: options.threatPlies,
    threatEval: variant.threatEval === true,
    ...(variant.extensionMaxPlies === undefined
      ? {}
      : { extension: { maxPlies: variant.extensionMaxPlies } }),
  }
  const clock = options.clock === 'fixed' ? () => 0 : Date.now
  const started = clock()
  try {
    const outcome = searchBoard(board, player, searchOptions, clock)
    return {
      move: outcome.move,
      score: outcome.score,
      nodes: outcome.nodes,
      ttHits: outcome.ttHits,
      depth: outcome.depth,
      reason: outcome.reason,
      elapsedMs: clock() - started,
    }
  } catch (error) {
    return {
      move: null,
      score: 0,
      nodes: 0,
      ttHits: 0,
      depth: 0,
      reason: 'engine-error',
      elapsedMs: clock() - started,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

function rowOfResult(
  positionId: string,
  variant: ExperimentVariantId,
  difficulty: string | null,
  depth: number,
  width: number,
  threatPlies: number,
  clock: 'fixed' | 'real',
  budgetMs: number | null,
  entry: SuiteEntry,
  board: Board,
  result: ReturnType<typeof runVariantOnBoard>,
): ExperimentResultRow {
  const legal = result.move !== null && validateMove(board, result.move) === null
  return {
    positionId,
    variant,
    difficulty,
    depth,
    width,
    threatPlies,
    clock,
    budgetMs,
    moveKey: result.move === null ? null : pointKey(result.move),
    legal,
    accepted: result.error === undefined ? isAccepted(entry, result.move) : false,
    score: result.score,
    nodes: result.nodes,
    ttHits: result.ttHits,
    completedDepth: result.depth,
    elapsedMs: result.elapsedMs,
    timedOut: result.reason === 'timeout',
    timeoutClass: timeoutClassOf(result.reason, result.depth),
    ...(result.error === undefined ? {} : { error: result.error }),
  }
}

/** 实验矩阵：四三/VCF/新增多手题 × 固定深度/宽度 × 4 变体，全部关闭 VCF。 */
export function runPhase13b2Matrix(): ExperimentResultRow[] {
  const ids = [
    'four-three-truncation',
    'four-three-basic',
    'four-three-edge',
    'four-three-midgame',
    'vcf-two-step',
    ...PHASE13B2_EXTRA_TACTICS.map((position) => position.id),
  ]
  const all = [...TACTICS, ...PHASE13B2_EXTRA_TACTICS]
  const suite = buildSuite(all.filter((position) => ids.includes(position.id)))
  validateExtraTactics()
  const rows: ExperimentResultRow[] = []
  for (const entry of suite) {
    for (const depth of [1, 2, 3]) {
      for (const width of [6, 10, 14]) {
        for (const variant of EXPERIMENT_VARIANTS) {
          const result = runVariantOnBoard(entry.board, entry.position.player, variant, {
            clock: 'fixed',
            maxDepth: depth,
            width,
            budgetMs: 1_000_000_000,
            threatPlies: 0,
          })
          rows.push(
            rowOfResult(
              entry.position.id,
              variant.id,
              null,
              depth,
              width,
              0,
              'fixed',
              null,
              entry,
              entry.board,
              result,
            ),
          )
        }
      }
    }
  }
  return rows
}

/**
 * 标准 22 题 + 补充 3 题的五档真实预算评测（各变体；补充题关闭 VCF）。
 * 标准集按各档正式预算与默认 VCF；补充集另按 `threatPlies=0` 跑 Control/B 两变体。
 */
export function runPhase13b2Tiers(): ExperimentResultRow[] {
  const rows: ExperimentResultRow[] = []
  const standard = buildSuite()
  for (const difficulty of DIFFICULTIES) {
    const params = DIFFICULTY_PARAMS[difficulty]
    for (const variant of EXPERIMENT_VARIANTS) {
      for (const entry of standard) {
        const result = runVariantOnBoard(entry.board, entry.position.player, variant, {
          clock: 'real',
          maxDepth: params.depth,
          width: params.width,
          budgetMs: params.budgetMs,
          threatPlies: params.threatPlies,
        })
        const row = rowOfResult(
          entry.position.id,
          variant.id,
          difficulty,
          params.depth,
          params.width,
          params.threatPlies,
          'real',
          params.budgetMs,
          entry,
          entry.board,
          result,
        )
        rows.push(row)
      }
    }
  }
  // 补充题：全部变体，关闭 VCF，真实预算（与验收要求一致）。
  const extra = buildSuite(PHASE13B2_EXTRA_TACTICS)
  for (const difficulty of DIFFICULTIES) {
    const params = DIFFICULTY_PARAMS[difficulty]
    for (const variant of EXPERIMENT_VARIANTS) {
      for (const entry of extra) {
        const result = runVariantOnBoard(entry.board, entry.position.player, variant, {
          clock: 'real',
          maxDepth: params.depth,
          width: params.width,
          budgetMs: params.budgetMs,
          threatPlies: 0,
        })
        rows.push(
          rowOfResult(
            entry.position.id,
            variant.id,
            difficulty,
            params.depth,
            params.width,
            0,
            'real',
            params.budgetMs,
            entry,
            entry.board,
            result,
          ),
        )
      }
    }
  }
  return rows
}

export interface Phase13b2PerfFixedRow {
  readonly configId: string
  readonly maxDepth: number
  readonly width: number
  readonly positionId: string
  readonly category: Phase13bCategory
  readonly variant: ExperimentVariantId
  readonly moveKey: string | null
  readonly nodes: number
  readonly score: number
  readonly ttHits: number
  readonly elapsedMs: number
}

export interface Phase13b2PerfRealRow {
  readonly difficulty: string
  readonly positionId: string
  readonly category: Phase13bCategory
  readonly variant: ExperimentVariantId
  readonly repeat: number
  readonly moveKey: string | null
  readonly legal: boolean
  readonly legalReason: string
  readonly nodes: number
  readonly depth: number
  readonly score: number
  readonly elapsedMs: number
  readonly wallMs: number
  readonly timeouts: boolean
  readonly timeoutClass: TimeoutClass
  readonly vcfHit: boolean
}

export interface Phase13b2CounterRow {
  readonly configId: string
  readonly positionId: string
  readonly variant: ExperimentVariantId
  readonly moveKey: string | null
  readonly nodes: number
  readonly score: number
  readonly counters: AiCallCounters
}

export interface Phase13b2PerfPayload {
  readonly fixedConfigs: readonly { readonly id: string; readonly maxDepth: number; readonly width: number }[]
  readonly fixedRows: readonly Phase13b2PerfFixedRow[]
  readonly realRows: readonly Phase13b2PerfRealRow[]
  readonly counters: readonly Phase13b2CounterRow[]
  readonly workloads: readonly Phase13bWorkload[]
}

const FIXED_CONFIGS = [
  { id: 'fixed-depth2-width6', maxDepth: 2, width: 6 },
  { id: 'fixed-depth2-width10', maxDepth: 2, width: 10 },
  { id: 'fixed-depth2-width14', maxDepth: 2, width: 14 },
  { id: 'fixed-depth4-width10', maxDepth: 4, width: 10 },
] as const

const COUNTER_CONFIGS = [
  { id: 'hard-depth6-width12', maxDepth: 6, width: 12, depth: 6 },
  { id: 'expert-depth8-width14', maxDepth: 8, width: 14, depth: 8 },
] as const

export function runPhase13b2Perf(options: { readonly realRepeats?: number; readonly includeCounters?: boolean } = {}): Phase13b2PerfPayload {
  const realRepeats = options.realRepeats ?? 3
  const workloads = buildPhase13bWorkloads()
  const fixedRows: Phase13b2PerfFixedRow[] = []
  const realRows: Phase13b2PerfRealRow[] = []
  const counters: Phase13b2CounterRow[] = []

  for (const config of FIXED_CONFIGS) {
    for (const workload of workloads) {
      for (const variant of EXPERIMENT_VARIANTS) {
        const result = runVariantOnBoard(workload.board, workload.player, variant, {
          clock: 'fixed',
          maxDepth: config.maxDepth,
          width: config.width,
          budgetMs: 1_000_000_000,
          threatPlies: 0,
        })
        fixedRows.push({
          configId: config.id,
          maxDepth: config.maxDepth,
          width: config.width,
          positionId: workload.id,
          category: workload.category,
          variant: variant.id,
          moveKey: result.move === null ? null : pointKey(result.move),
          nodes: result.nodes,
          score: result.score,
          ttHits: result.ttHits,
          elapsedMs: result.elapsedMs,
        })
      }
    }
  }

  for (const difficulty of DIFFICULTIES) {
    const params = DIFFICULTY_PARAMS[difficulty]
    for (const workload of workloads) {
      for (let repeat = 0; repeat < realRepeats; repeat++) {
        for (const variant of EXPERIMENT_VARIANTS) {
          const started = performance.now()
          const result = runVariantOnBoard(workload.board, workload.player, variant, {
            clock: 'real',
            maxDepth: params.depth,
            width: params.width,
            budgetMs: params.budgetMs,
            threatPlies: params.threatPlies,
          })
          const wallMs = performance.now() - started
          const legal = result.move !== null && validateMove(workload.board, result.move) === null
          realRows.push({
            difficulty,
            positionId: workload.id,
            category: workload.category,
            variant: variant.id,
            repeat,
            moveKey: result.move === null ? null : pointKey(result.move),
            legal,
            legalReason: legal ? 'legal' : 'illegal',
            nodes: result.nodes,
            depth: result.depth,
            score: result.score,
            elapsedMs: result.elapsedMs,
            wallMs,
            timeouts: result.reason === 'timeout',
            timeoutClass: timeoutClassOf(result.reason, result.depth),
            vcfHit: result.reason === 'win' && result.nodes > 0,
          })
        }
      }
    }
  }

  if (options.includeCounters !== false) {
    for (const config of COUNTER_CONFIGS) {
      for (const workload of workloads) {
        if (!['quiet-midgame', 'middle-real-ply6'].includes(workload.id)) continue
        for (const variant of [variantOf('control'), variantOf('B'), variantOf('A2')]) {
          const base = searchOptionsFor(DIFFICULTY_PARAMS.hard, { budgetMs: 1_000_000_000 })
          const searchOptions = {
            ...base,
            maxDepth: config.maxDepth,
            width: config.width,
            threatPlies: 0,
            threatEval: variant.threatEval === true,
            ...(variant.extensionMaxPlies === undefined
              ? {}
              : { extension: { maxPlies: variant.extensionMaxPlies } }),
          }
          startAiCounters()
          const outcome = searchBoard(workload.board, workload.player, searchOptions, () => 0)
          const stopped = stopAiCounters()!
          counters.push({
            configId: config.id,
            positionId: workload.id,
            variant: variant.id,
            moveKey: outcome.move === null ? null : pointKey(outcome.move),
            nodes: outcome.nodes,
            score: outcome.score,
            counters: { ...stopped },
          })
        }
      }
    }
  }

  return { fixedConfigs: [...FIXED_CONFIGS], fixedRows, realRows, counters, workloads }
}

export interface Phase13b2MatchSummary {
  readonly id: string
  readonly variant: ExperimentVariantId
  readonly clock: 'fixed' | 'real'
  readonly maxDepth: number | null
  readonly difficulty: string
  readonly summary: MatchPayload['summary']
  readonly searchA: MatchPayload['search']['a']
  readonly searchB: MatchPayload['search']['b']
  readonly openings: readonly string[]
}

export function runPhase13b2Matches(options: {
  readonly clock: 'fixed' | 'real'
  readonly maxDepth: number
  readonly difficulty: string
  readonly repeats?: number
  readonly openings?: typeof EVAL_OPENINGS
  readonly seed?: number
}): Phase13b2MatchSummary[] {
  const out: Phase13b2MatchSummary[] = []
  const openings = options.openings ?? EVAL_OPENINGS
  for (const variant of EXPERIMENT_VARIANTS.filter((item) => item.id !== 'control')) {
    const a: MatchEngineConfig = {
      id: `control-${options.clock}-${options.maxDepth}`,
      label: 'Control（search-4）',
      difficulty: options.difficulty as MatchEngineConfig['difficulty'],
      clock: options.clock,
      ...(options.clock === 'fixed' ? { maxDepth: options.maxDepth } : {}),
      width: DIFFICULTY_PARAMS[options.difficulty as keyof typeof DIFFICULTY_PARAMS].width,
      threatPlies: 0,
      threatEval: false,
      retainPartialRoot: false,
    }
    const b: MatchEngineConfig = {
      id: `${variant.id}-${options.clock}-${options.maxDepth}`,
      label: variant.label,
      difficulty: options.difficulty as MatchEngineConfig['difficulty'],
      clock: options.clock,
      ...(options.clock === 'fixed' ? { maxDepth: options.maxDepth } : {}),
      width: DIFFICULTY_PARAMS[options.difficulty as keyof typeof DIFFICULTY_PARAMS].width,
      threatPlies: 0,
      threatEval: variant.threatEval === true,
      ...(variant.extensionMaxPlies === undefined ? {} : { extensionMaxPlies: variant.extensionMaxPlies }),
    }
    const result = runEvalMatch({
      a,
      b,
      openings,
      repeats: options.repeats ?? 1,
      maxMoves: options.clock === 'fixed' ? 120 : 160,
      ...(options.clock === 'real' ? { abortAfterMs: 4000 } : {}),
      seed: options.seed ?? 0x9e3779b9,
    })
    out.push({
      id: `${a.id}-vs-${b.id}`,
      variant: variant.id,
      clock: options.clock,
      maxDepth: options.clock === 'fixed' ? options.maxDepth : null,
      difficulty: options.difficulty,
      summary: result.summary,
      searchA: result.search.a,
      searchB: result.search.b,
      openings: openings.map((opening) => opening.id),
    })
  }
  return out
}

export function renderPhase13b2MatrixMarkdown(rows: readonly ExperimentResultRow[]): string {
  const lines: string[] = [
    '# Phase 13B.2 实验矩阵',
    '',
    '| 题目 | 变体 | 深度 | 宽度 | 着法 | 正确 | 节点 | 分值 | 完成深度 | 超时分类 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ]
  for (const row of rows) {
    lines.push(
      `| \`${row.positionId}\` | ${row.variant} | ${row.depth} | ${row.width} | ` +
        `${row.moveKey === null ? '—' : `(${row.moveKey})`} | ${row.accepted === null ? '—' : row.accepted ? '✓' : '✗'} | ` +
        `${row.nodes} | ${row.score} | ${row.completedDepth} | ${row.timeoutClass} |`,
    )
  }
  return lines.join('\n')
}

export function renderPhase13b2TiersMarkdown(rows: readonly ExperimentResultRow[]): string {
  const lines: string[] = [
    '# Phase 13B.2 五档战术评测（各变体）',
    '',
    '| 档位 | 变体 | 样本 | 正式 | 通过 | 合法 | 超时（完成层/零层兜底） | 平均耗时 ms |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ]
  for (const difficulty of DIFFICULTIES) {
    for (const variant of EXPERIMENT_VARIANTS) {
      const subset = rows.filter((row) => row.difficulty === difficulty && row.variant === variant.id)
      const formal = subset.filter((row) => row.accepted !== null)
      const passed = formal.filter((row) => row.accepted === true).length
      const legal = subset.filter((row) => row.legal).length
      const timedOut = subset.filter((row) => row.timedOut)
      const linesText = `${timedOut.filter((row) => row.timeoutClass === 'timeout-completed-depth').length}/${timedOut.filter((row) => row.timeoutClass === 'timeout-fallback-depth0').length}`
      lines.push(
        `| ${DIFFICULTY_LABELS[difficulty]} | ${variant.id} | ${subset.length} | ${formal.length} | ${passed}/${formal.length} | ` +
          `${legal}/${subset.length} | ${timedOut.length}（${linesText}） | ${mean(subset.map((row) => row.elapsedMs))?.toFixed(1) ?? '—'} |`,
      )
    }
  }
  return lines.join('\n')
}

export function renderPhase13b2PerfMarkdown(payload: Phase13b2PerfPayload): string {
  const lines: string[] = ['# Phase 13B.2 性能对照（固定深度 + 真实预算）', '']
  lines.push('## 固定深度（确定性时钟）', '')
  lines.push('| 配置 | 变体 | 平均节点 | 最大节点 | 合法率 | 平均耗时 ms | 节点比（对 control） |')
  lines.push('| --- | --- | --- | --- | --- | --- | --- |')
  for (const config of payload.fixedConfigs) {
    const controlNodes = mean(
      payload.fixedRows
        .filter((row) => row.configId === config.id && row.variant === 'control')
        .map((row) => row.nodes),
    ) ?? 0
    for (const variant of EXPERIMENT_VARIANTS) {
      const subset = payload.fixedRows.filter((row) => row.configId === config.id && row.variant === variant.id)
      const nodesMean = mean(subset.map((row) => row.nodes)) ?? 0
      const maxNodes = Math.max(...subset.map((row) => row.nodes))
      const legalRate = rate(subset.filter((row) => row.moveKey !== null).length, subset.length)
      const meanMs = mean(subset.map((row) => row.elapsedMs)) ?? 0
      lines.push(
        `| ${config.maxDepth}/${config.width} | ${variant.id} | ${nodesMean.toFixed(1)} | ${maxNodes} | ${pct(legalRate)} | ` +
          `${meanMs.toFixed(1)} | ${controlNodes === 0 ? '—' : (nodesMean / controlNodes).toFixed(3)} |`,
      )
    }
  }
  lines.push('', '## 真实预算（各档正式参数）', '')
  lines.push('| 档位 | 变体 | 样本 | 合法率 | P50 ms | P90 ms | P95 ms | 平均节点 | 平均深度 | 超时（完成/兜底） | VCF 命中 |')
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |')
  for (const difficulty of DIFFICULTIES) {
    for (const variant of EXPERIMENT_VARIANTS) {
      const subset = payload.realRows.filter((row) => row.difficulty === difficulty && row.variant === variant.id)
      const elapsed = distribution(subset.map((row) => row.elapsedMs))
      const timed = subset.filter((row) => row.timeouts)
      lines.push(
        `| ${DIFFICULTY_LABELS[difficulty]} | ${variant.id} | ${subset.length} | ${pct(rate(subset.filter((row) => row.legal).length, subset.length))} | ` +
          `${elapsed?.p50 ?? '—'} | ${elapsed?.p90 ?? '—'} | ${elapsed?.p95 ?? '—'} | ` +
          `${(mean(subset.map((row) => row.nodes)) ?? 0).toFixed(1)} | ${(mean(subset.map((row) => row.depth)) ?? 0).toFixed(2)} | ` +
          `${timed.length}（${timed.filter((row) => row.timeoutClass === 'timeout-completed-depth').length}/${timed.filter((row) => row.timeoutClass === 'timeout-fallback-depth0').length}） | ` +
          `${subset.filter((row) => row.vcfHit).length} |`,
      )
    }
  }
  lines.push('', '## 计数器（固定深度、关闭 VCF）', '')
  lines.push('| 配置 | 局面 | 变体 | 节点 | threatEvalChecks | threatEvalHits | tacticalExtensions |')
  lines.push('| --- | --- | --- | --- | --- | --- | --- |')
  for (const row of payload.counters) {
    lines.push(
      `| ${row.configId} | \`${row.positionId}\` | ${row.variant} | ${row.nodes} | ${row.counters.threatEvalChecks} | ${row.counters.threatEvalHits} | ${row.counters.tacticalExtensions} |`,
    )
  }
  return lines.join('\n')
}

export function renderPhase13b2MatchesMarkdown(rows: readonly Phase13b2MatchSummary[]): string {
  const lines: string[] = [
    '# Phase 13B.2 配对赛（固定种子、先后手交换、开局簇 Bootstrap 95% CI）',
    '',
    '| 对照 | 变体 | 模式 | 难度 | 局数 | 计分 | Control 胜 | 变体胜 | 和 | Control 得分率（A，Bootstrap CI） | 变体得分率 | 未完成 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ]
  for (const row of rows) {
    const t = row.summary.tally
    const ci = row.summary.ci === null ? '—' : `${pct(row.summary.ci.low)}–${pct(row.summary.ci.high)}`
    const variantRate = row.summary.scoreRate === null ? null : 1 - row.summary.scoreRate
    lines.push(
      `| ${row.id} | ${row.variant} | ${row.clock}${row.maxDepth === null ? '' : ` d${row.maxDepth}`} | ${row.difficulty} | ${t.games} | ${t.scored} | ` +
        `${t.aWins} | ${t.bWins} | ${t.draws} | ${pct(row.summary.scoreRate)}（${ci}） | ${pct(variantRate)} | ` +
        `${t.moveLimit + t.aborted + t.illegalMove + t.noMove + t.engineError} |`,
    )
  }
  return lines.join('\n')
}

export function loadAtStart(): [number, number, number] {
  const load = loadavg()
  return [load[0] ?? 0, load[1] ?? 0, load[2] ?? 0]
}

export function phase13b2Meta(
  kind: string,
  command: string,
  config: Record<string, unknown>,
  sampleSize: number,
  startedAt: Date,
  loadStart: readonly [number, number, number],
  notes: readonly string[],
): RunMeta {
  return buildMeta({ kind, command, config, seed: null, sampleSize, startedAt, loadAtStart: loadStart, notes })
}

export function renderMetaHeader(meta: RunMeta): string {
  return metaLines(meta).join('\n')
}
