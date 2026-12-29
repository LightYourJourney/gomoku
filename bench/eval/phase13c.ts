import { loadavg } from 'node:os'
import { performance } from 'node:perf_hooks'
import { DIFFICULTIES, DIFFICULTY_LABELS } from '../../src/ai/difficulty'
import type { Difficulty } from '../../src/ai/types'
import { idx } from '../../src/core/board'
import { BLACK, WHITE, type Board, type Player } from '../../src/core/types'
import { formatBoardLines } from '../../src/lib/board-lines'
import { createBoard } from '../../src/core/board'
import { validateMove } from '../../src/core/rules'
import { runEngine } from './engine'
import { metaLines, type RunMeta } from './meta'
import { hasFive, winningPoints } from './prover'
import { buildSuite, runTacticsTier } from './tactics-run'
import { pointKey, type EvalPosition, type TimeoutClass } from './types'

/**
 * Phase 13C 补充研究（0.14.0 之后）：
 * 1. 更难多手题集：7 / 9 / 11 手连续冲四（VCF）局面，答案只由独立证明器现算；
 *    分别要求 hard(9) / expert(13) 才能覆盖的深度，用来重新测量五档战术梯度。
 * 2. 专家时间管理 H-1：`retainPartialRoot` 在超时未满层里保留已完整搜完的根着法；
 *    这里提供 on/off 对照评测。
 */

function linesFromStones(stones: readonly (readonly [number, number, 1 | 2])[]): string[] {
  const board = createBoard()
  for (const [x, y, player] of stones) board[idx(x, y)] = player
  return formatBoardLines(board)
}

/** 从行画还原成坐标；仅用于把公开题面与证明验证对齐。 */
function parse(lines: readonly string[]): Board {
  const board = createBoard()
  for (let y = 0; y < 15; y++) {
    for (let x = 0; x < 15; x++) {
      const ch = lines[y]![x]!
      board[idx(x, y)] = ch === 'B' ? BLACK : ch === 'W' ? WHITE : 0
    }
  }
  return board
}

/**
 * Phase 13C 更难多手题（4 道，全部 `synthetic: true`、`formal: true`）。
 *
 * 坐标不写答案：goal 只声明 `forcing-win` 与 maxPlies，可接受首手由
 * `deriveGoal` 调用 `allForcingWinMoves` 独立现算（不依赖 `src/ai`）。
 * 7/9/11 手分别跨过中级(5)、高级(9)、专家(13)的算杀层数上限。
 * 9 手与 11 手题面由固定种子随机局面搜索得到，经证明器筛选（无立即成五、
 * 7/9 手证明为空、目标手数证明非空、5 手精确证明为空），不是历史对局。
 */
export const PHASE13C_HARD_TACTICS: readonly EvalPosition[] = [
  {
    id: 'long-vcf-7',
    category: 'vcf',
    tags: ['forced-win', 'vcf', 'long-vcf', 'multi-step'],
    player: 1,
    lines: linesFromStones([
      [8, 0, 2],
      [7, 1, 1],
      [6, 2, 1],
      [5, 3, 1],
      [0, 4, 2],
      [2, 4, 1],
      [1, 5, 1],
      [1, 6, 1],
      [1, 7, 1],
      [1, 8, 2],
    ]),
    synthetic: true,
    formal: true,
    goal: { kind: 'forcing-win', maxPlies: 7 },
    proofDepth: 7,
    level: 3,
    source: 'Phase 13C 构造 + 独立证明器筛选',
    note: '7 手连续冲四链：需要至少 7 手强制胜，5 手内无连续冲四胜；中级(算杀 5 手)不足以覆盖。',
  },
  {
    id: 'long-vcf-9',
    category: 'vcf',
    tags: ['forced-win', 'vcf', 'long-vcf', 'multi-step'],
    player: 1,
    lines: [
      '...............',
      '...............',
      '...............',
      '...............',
      '......B........',
      '.....B.........',
      '...B...........',
      '...............',
      '....B..........',
      '.....BB.BWB....',
      '...B..W........',
      '...W.....B.....',
      '...............',
      '...............',
      '...............',
    ],
    synthetic: true,
    formal: true,
    goal: { kind: 'forcing-win', maxPlies: 9 },
    proofDepth: 9,
    level: 3,
    source: 'Phase 13C 随机局面搜索（seed=0xC0FFEE）+ 独立证明器筛选',
    note: '9 手连续冲四链：7 手内无连续冲四胜、5 手精确胜为空；需要高级档(算杀 9 手)或更深。',
  },
  {
    id: 'long-vcf-9-b',
    category: 'vcf',
    tags: ['forced-win', 'vcf', 'long-vcf', 'multi-step'],
    player: 1,
    lines: [
      '...............',
      '...............',
      '...............',
      '...............',
      '.........W.....',
      '...............',
      '.......B.......',
      '.........B.....',
      '..........BW...',
      '.........B.....',
      '...BB......B...',
      '.........B.B...',
      '...............',
      '...............',
      '...............',
    ],
    synthetic: true,
    formal: true,
    goal: { kind: 'forcing-win', maxPlies: 9 },
    proofDepth: 9,
    level: 3,
    source: 'Phase 13C 随机局面搜索（seed=0xC0FFEE）+ 独立证明器筛选',
    note: '第二道 9 手连续冲四链：唯一首手由独立证明器给出；9 手与专家 13 手证明的可接受集合一致。',
  },
  {
    id: 'long-vcf-11',
    category: 'vcf',
    tags: ['forced-win', 'vcf', 'long-vcf', 'multi-step'],
    player: 1,
    lines: [
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '......B........',
      '...............',
      '......BB.......',
      '..W...W...B....',
      '....WW.B.......',
      '...........B...',
      '.....B.B..B....',
      '...............',
      '...............',
    ],
    synthetic: true,
    formal: true,
    goal: { kind: 'forcing-win', maxPlies: 11 },
    proofDepth: 11,
    level: 3,
    source: 'Phase 13C 随机局面搜索（seed=0xBADF00D）+ 独立证明器筛选',
    note: '11 手连续冲四链（唯一首手）：9 手内无连续冲四胜，固定深度 6 层也不足；只有专家档(算杀 13 手)能靠 VCF 覆盖。',
  },
]

export function validateHardTactics(): void {
  for (const position of PHASE13C_HARD_TACTICS) {
    const board = parse(position.lines)
    if (hasFive(board, BLACK) || hasFive(board, WHITE)) {
      throw new Error(`${position.id}：初始棋盘已有五连`)
    }
    if (winningPoints(board, position.player).length > 0) {
      throw new Error(`${position.id}：当前方已有立即成五点`)
    }
    if (winningPoints(board, position.player === BLACK ? WHITE : BLACK).length > 0) {
      throw new Error(`${position.id}：对手已有立即成五点`)
    }
    const entry = buildSuite([position])[0]!
    if (entry.derived.limited) throw new Error(`${position.id}：独立证明触及节点上限`)
    if (entry.derived.accepted.length === 0) throw new Error(`${position.id}：可接受首手为空`)
  }
}

export interface HardTacticRow {
  readonly positionId: string
  readonly category: string
  readonly difficulty: Difficulty
  readonly label: string
  readonly goalKind: string
  readonly goalMaxPlies: number | null
  readonly accepted: readonly string[]
  readonly move: { readonly x: number; readonly y: number } | null
  readonly legal: boolean
  readonly correct: boolean | null
  readonly strictPassed: boolean | null
  readonly reason: string
  readonly depth: number
  readonly nodes: number
  readonly elapsedMs: number
  readonly timeoutClass: TimeoutClass
  readonly timedOut: boolean
  readonly fallback: boolean
}

export function runPhase13cHardTactics(): HardTacticRow[] {
  validateHardTactics()
  const suite = buildSuite(PHASE13C_HARD_TACTICS)
  const rows: HardTacticRow[] = []
  for (const difficulty of DIFFICULTIES) {
    for (const entry of suite) {
      const result = runTacticsTier(entry, difficulty)
      rows.push({
        positionId: entry.position.id,
        category: entry.position.category,
        difficulty,
        label: DIFFICULTY_LABELS[difficulty],
        goalKind: entry.derived.goalKind,
        goalMaxPlies: entry.position.goal.kind === 'forcing-win' ? entry.position.goal.maxPlies : null,
        accepted: entry.derived.accepted.map(pointKey),
        move: result.move,
        legal: result.legalMove,
        correct: result.correct,
        strictPassed:
          result.verdict === 'pass'
            ? result.timeoutClass !== 'timeout-fallback-depth0' && result.timeoutClass !== 'search-depth0'
            : result.verdict === 'fail'
              ? false
              : null,
        reason: result.reason,
        depth: result.depth,
        nodes: result.nodes,
        elapsedMs: result.elapsedMs,
        timeoutClass: result.timeoutClass,
        timedOut: result.timedOut,
        fallback: result.fallback,
      })
    }
  }
  return rows
}

export function renderPhase13cHardTacticsMarkdown(rows: readonly HardTacticRow[]): string {
  const lines: string[] = [
    '# Phase 13C 更难多手题集（五档真实预算）',
    '',
    '| 档位 | 题目 | 目标 | 可接受首手 | 着法 | 合法 | 正确 | 严格 | 原因 | 深度 | 节点 | 耗时 ms | 超时分类 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ]
  for (const row of rows) {
    lines.push(
      `| ${row.label} | \`${row.positionId}\` | ${row.goalKind}${row.goalMaxPlies === null ? '' : ` ${row.goalMaxPlies}`} | ${row.accepted.join(' ')} | ` +
        `${row.move === null ? '—' : `(${row.move.x},${row.move.y})`} | ${row.legal ? '✓' : '✗'} | ${row.correct === null ? '—' : row.correct ? '✓' : '✗'} | ` +
        `${row.strictPassed === null ? '—' : row.strictPassed ? '✓' : '✗'} | ${row.reason} | ${row.depth} | ${row.nodes} | ${row.elapsedMs.toFixed(1)} | ${row.timeoutClass} |`,
    )
  }
  lines.push('', '## 按档位汇总', '')
  lines.push('| 档位 | 题数 | 通过 | 严格通过 | 失败 | 合法 | 超时（完成/兜底） |')
  lines.push('| --- | --- | --- | --- | --- | --- | --- |')
  for (const difficulty of DIFFICULTIES) {
    const subset = rows.filter((row) => row.difficulty === difficulty)
    const passed = subset.filter((row) => row.correct === true).length
    const strict = subset.filter((row) => row.strictPassed === true).length
    const failed = subset.filter((row) => row.correct === false).length
    const legal = subset.filter((row) => row.legal).length
    const timed = subset.filter((row) => row.timedOut)
    lines.push(
      `| ${DIFFICULTY_LABELS[difficulty]} | ${subset.length} | ${passed} | ${strict} | ${failed} | ${legal}/${subset.length} | ` +
        `${timed.length}（${timed.filter((row) => row.timeoutClass === 'timeout-completed-depth').length}/${timed.filter((row) => row.timeoutClass === 'timeout-fallback-depth0').length}） |`,
    )
  }
  return lines.join('\n')
}

export interface H1Row {
  readonly positionId: string
  readonly difficulty: Difficulty
  readonly repeat: number
  readonly retainPartialRoot: boolean
  readonly moveKey: string | null
  readonly score: number
  readonly depth: number
  readonly nodes: number
  readonly reason: string
  readonly elapsedMs: number
  readonly wallMs: number
  readonly timeoutClass: TimeoutClass
  readonly timedOut: boolean
  readonly legal: boolean
  readonly error?: string
}

export interface H1Payload {
  readonly meta: RunMeta
  readonly retention: readonly boolean[]
  readonly difficulties: readonly Difficulty[]
  readonly repeats: number
  readonly workloads: readonly { readonly id: string; readonly category: string; readonly note: string; readonly lines: readonly string[] }[]
  readonly rows: readonly H1Row[]
  readonly summary: readonly {
    readonly difficulty: Difficulty
    readonly retain: boolean
    readonly runs: number
    readonly legal: number
    readonly timeouts: number
    readonly timeoutCompletedDepth: number
    readonly timeoutFallbackDepth0: number
    readonly moveDiffsAgainstOff: number
    readonly avgDepth: number
    readonly avgNodes: number
    readonly p50Ms: number
    readonly p90Ms: number
    readonly p95Ms: number
  }[]
  readonly comparisons: readonly {
    readonly difficulty: Difficulty
    readonly positionId: string
    readonly compared: number
    readonly moveDiffs: number
  }[]
}

function timeoutClassOf(reason: string, depth: number): TimeoutClass {
  if (reason === 'timeout') return depth >= 1 ? 'timeout-completed-depth' : 'timeout-fallback-depth0'
  if (reason === 'win' || reason === 'block' || reason === 'opening' || reason === 'no_move') return 'shortcut'
  if (reason === 'search' && depth === 0) return 'search-depth0'
  return 'none'
}

function pct(values: readonly number[], p: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
  return sorted[Math.max(0, index)]!
}

export function runPhase13cH1(options: {
  readonly difficulties?: readonly Difficulty[]
  readonly repeats?: number
  readonly retain?: readonly boolean[]
  readonly workloads?: readonly { readonly id: string; readonly player: Player; readonly board: Board; readonly lines?: readonly string[]; readonly category?: string; readonly note?: string }[]
} = {}): Omit<H1Payload, 'meta'> {
  // 延迟读取工作负载，避免评测自测在 import 阶段构造大对象。
  const workloads = options.workloads ?? []
  const difficulties = options.difficulties ?? (['hard', 'expert'] as const)
  const repeats = options.repeats ?? 1
  const retention = options.retain ?? [false, true]
  const rows: H1Row[] = []
  for (const difficulty of difficulties) {
    for (const workload of workloads) {
      for (let repeat = 0; repeat < repeats; repeat++) {
        for (const retain of retention) {
          const startedAt = performance.now()
          const outcome = runEngine(workload.board.slice(), workload.player, {
            difficulty,
            clock: 'real',
            retainPartialRoot: retain,
          })
          const wallMs = performance.now() - startedAt
          const error = 'error' in outcome ? outcome.error : undefined
          const move = 'error' in outcome ? null : outcome.move
          const legal = move !== null && validateMove(workload.board, move) === null
          rows.push({
            positionId: workload.id,
            difficulty,
            repeat,
            retainPartialRoot: retain,
            moveKey: move === null ? null : pointKey(move),
            score: 'error' in outcome ? 0 : outcome.score,
            depth: 'error' in outcome ? 0 : outcome.depth,
            nodes: 'error' in outcome ? 0 : outcome.nodes,
            reason: 'error' in outcome ? 'engine-error' : outcome.reason,
            elapsedMs: 'error' in outcome ? 0 : outcome.elapsedMs,
            wallMs,
            timeoutClass: timeoutClassOf('error' in outcome ? 'engine-error' : outcome.reason, 'error' in outcome ? 0 : outcome.depth),
            timedOut: !('error' in outcome) && outcome.reason === 'timeout',
            legal,
            ...(error === undefined ? {} : { error }),
          })
        }
      }
    }
  }
  const summary: Array<{ difficulty: Difficulty; retain: boolean; runs: number; legal: number; timeouts: number; timeoutCompletedDepth: number; timeoutFallbackDepth0: number; moveDiffsAgainstOff: number; avgDepth: number; avgNodes: number; p50Ms: number; p90Ms: number; p95Ms: number }> = []
  for (const difficulty of difficulties) {
    for (const retain of retention) {
      const subset = rows.filter((row) => row.difficulty === difficulty && row.retainPartialRoot === retain)
      const valid = subset.filter((row) => row.error === undefined)
      const el = valid.map((row) => row.elapsedMs)
      const off = rows.filter((row) => row.difficulty === difficulty && !row.retainPartialRoot)
      let diffs = 0
      for (const row of subset) {
        const ref = off.find((item) => item.positionId === row.positionId && item.repeat === row.repeat)
        if (retain && ref !== undefined && ref.moveKey !== row.moveKey) diffs += 1
      }
      summary.push({
        difficulty,
        retain,
        runs: subset.length,
        legal: subset.filter((row) => row.legal).length,
        timeouts: subset.filter((row) => row.timedOut).length,
        timeoutCompletedDepth: subset.filter((row) => row.timeoutClass === 'timeout-completed-depth').length,
        timeoutFallbackDepth0: subset.filter((row) => row.timeoutClass === 'timeout-fallback-depth0').length,
        moveDiffsAgainstOff: diffs,
        avgDepth: valid.length === 0 ? 0 : valid.reduce((s, r) => s + r.depth, 0) / valid.length,
        avgNodes: valid.length === 0 ? 0 : valid.reduce((s, r) => s + r.nodes, 0) / valid.length,
        p50Ms: pct(el, 50),
        p90Ms: pct(el, 90),
        p95Ms: pct(el, 95),
      })
    }
  }
  const comparisons: Array<{ difficulty: Difficulty; positionId: string; compared: number; moveDiffs: number }> = []
  for (const difficulty of difficulties) {
    for (const workload of workloads) {
      let compared = 0
      let moveDiffs = 0
      for (let repeat = 0; repeat < repeats; repeat++) {
        const off = rows.find((row) => row.difficulty === difficulty && row.positionId === workload.id && row.repeat === repeat && !row.retainPartialRoot)
        const on = rows.find((row) => row.difficulty === difficulty && row.positionId === workload.id && row.repeat === repeat && row.retainPartialRoot)
        if (off === undefined || on === undefined) continue
        compared += 1
        if (off.moveKey !== on.moveKey) moveDiffs += 1
      }
      comparisons.push({ difficulty, positionId: workload.id, compared, moveDiffs })
    }
  }
  return {
    retention,
    difficulties,
    repeats,
    workloads: workloads.map((workload) => ({
      id: workload.id,
      category: workload.category ?? '',
      note: workload.note ?? '',
      lines: workload.lines ?? formatBoardLines(workload.board),
    })),
    rows,
    summary,
    comparisons,
  }
}

export function renderPhase13cH1Markdown(payload: Omit<H1Payload, 'meta'>, meta?: RunMeta): string {
  const lines: string[] = ['# Phase 13C 时间管理 H-1 对照（超时保留未满层已完整搜完的根着法）', '']
  if (meta !== undefined) lines.push(...metaLines(meta), '')
  lines.push('| 档位 | 保留部分根着法 | 样本 | 合法 | 超时 | 完成层/零层兜底 | 着法变化 | 平均深度 | 平均节点 | P50 ms | P90 ms | P95 ms |')
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |')
  for (const row of payload.summary) {
    lines.push(
      `| ${DIFFICULTY_LABELS[row.difficulty]} | ${row.retain ? '开' : '关'} | ${row.runs} | ${row.legal}/${row.runs} | ${row.timeouts} | ` +
        `${row.timeoutCompletedDepth}/${row.timeoutFallbackDepth0} | ${row.retain ? row.moveDiffsAgainstOff : '—'} | ` +
        `${row.avgDepth.toFixed(2)} | ${row.avgNodes.toFixed(0)} | ${row.p50Ms.toFixed(1)} | ${row.p90Ms.toFixed(1)} | ${row.p95Ms.toFixed(1)} |`,
    )
  }
  lines.push('', '## 逐局面（开/关着法差异）', '')
  lines.push('| 档位 | 局面 | 对照次数 | 着法变化 |')
  lines.push('| --- | --- | --- | --- |')
  for (const row of payload.comparisons) {
    lines.push(`| ${DIFFICULTY_LABELS[row.difficulty]} | \`${row.positionId}\` | ${row.compared} | ${row.moveDiffs} |`)
  }
  return lines.join('\n')
}

export function phase13cLoadAtStart(): [number, number, number] {
  const load = loadavg()
  return [load[0] ?? 0, load[1] ?? 0, load[2] ?? 0]
}

