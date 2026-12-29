import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { loadavg } from 'node:os'
import { performance } from 'node:perf_hooks'
import { resolve } from 'node:path'
import { candidateMoves } from '../../src/ai/candidates'
import { DIFFICULTIES, DIFFICULTY_LABELS, DIFFICULTY_PARAMS } from '../../src/ai/difficulty'
import { startAiCounters, stopAiCounters, type AiCallCounters } from '../../src/ai/metrics'
import { analyzeFast, threatScoreDetail, threatScoreWith } from '../../src/ai/patterns'
import { searchBoard, searchOptionsFor } from '../../src/ai/search'
import { ENGINE_VERSION } from '../../src/ai/version'
import { opponentOf } from '../../src/core/board'
import { validateMove } from '../../src/core/rules'
import type { Board, Player, Point } from '../../src/core/types'
import { loadEngine } from '../strength/engines'
import type { Engine, EngineSpec } from '../strength/types'
import { buildPhase13bWorkloads, type Phase13bCategory, type Phase13bWorkload } from './phase13b-baseline'
import { timeoutClassOf } from './goals'
import { metaLines, type RunMeta } from './meta'
import { distribution, mean, pct, rate, type Distribution } from './stats'
import { buildSuite, runTacticsTier } from './tactics-run'
import { TACTICS } from './tactics'
import { pointKey, type TacticCategory, type TimeoutClass } from './types'

/**
 * Phase 13B.1：四三候选保护的专项验收与 A/B 性能对照。
 *
 * 1. 排序/截断与主搜索决策分开记录：排序探针按 `orderMoves` 同口径复算根候选，
 *    给出目标进入候选、截断前名次、截断后是否保留；搜索探针只记录实际着法、
 *    深度、超时与零层兜底（关闭 VCF）。
 * 2. 四三验收全部关闭 VCF（`threatPlies: 0`），固定深度与真实时钟矩阵分开列。
 * 3. A/B 使用两个独立打包引擎（改动前 `base-13e6680.mjs` 与当前源码打包），
 *    同局面、同配置、交替先后顺序；固定深度与正式预算分开汇总。
 *
 * **历史脚本的语义锁定**：Phase 13B.1 的排序/截断对照针对 `search-4` 语义
 * （威胁感知叶子评估尚未引入）。Phase 13B.2 把 `threatEval` 默认改为 `true`
 * 后，本脚本的每个搜索入口与 A/B 引擎配置都显式传 `threatEval: false`，
 * 复跑时不启用威胁感知叶子。它不是历史引擎切换器：`search-6` 起排序保护与
 * 强制应手边界也变了，要逐字段复现 `search-4` 须用当时的提交；
 * 若要看 `search-5` 的威胁感知叶子，应走 `EVAL_MODE=phase13b2...` 或显式
 * 覆盖 `threatEval: true` 的实验框架，不要直接改本文件。
 */

const FIXED_BUDGET_MS = 1_000_000_000
const FIXED_CLOCK = (): number => 0
const SPECIAL_IDS = ['four-three-truncation', 'four-three-basic'] as const
const SPECIAL_DEPTHS = [1, 2, 3] as const
const SPECIAL_WIDTHS = [6, 10, 14, 20] as const
const REAL_RUN_BUDGET_MS = 500
const FIXED_CONFIGS = [
  { id: 'fixed-depth2-width6', maxDepth: 2, width: 6 },
  { id: 'fixed-depth2-width10', maxDepth: 2, width: 10 },
  { id: 'fixed-depth2-width14', maxDepth: 2, width: 14 },
  { id: 'fixed-depth4-width10', maxDepth: 4, width: 10 },
] as const
const DEEP_COUNTER_CONFIGS = [
  { id: 'hard-depth6-width12', maxDepth: 6, width: 12 },
  { id: 'expert-depth8-width14', maxDepth: 8, width: 14 },
] as const
const DEEP_COUNTER_POSITIONS = ['quiet-midgame', 'middle-real-ply6'] as const

function loadTriple(): [number, number, number] {
  const load = loadavg()
  return [load[0] ?? 0, load[1] ?? 0, load[2] ?? 0]
}

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

export interface RootRankingProbe {
  readonly candidateCount: number
  readonly targetKey: string
  readonly targetOwnScore: number | null
  readonly targetOpponentScore: number | null
  readonly targetScore: number | null
  readonly rankBeforeTruncation: number | null
  readonly strictAboveCount: number
  readonly targetPriority: number | null
  readonly retainedAfterTruncation: boolean
  readonly keptCount: number
  readonly enteredCandidates: boolean
  readonly hintMoveKey: string | null
  readonly winNow: boolean
}

/**
 * 与 `search.ts` 的 `orderMoves` 同一排序规则复算根候选：`candidateMoves` +
 * 攻防 `threatScoreDetail/threatScoreWith` + 稳定降序 + `slice(0, width)` +
 * priority 末位替换；`hintMove` 为上一层迭代最佳着法，获得与 `searchRoot`
 * 相同的 +1,000,000 加分（根节点没有 killer）。导出供单测对照真实
 * `orderRootCandidates()`，防止探针与搜索排序分叉。
 */
export function probeRootRanking(
  board: Board,
  player: Player,
  width: number,
  targetKeys: readonly string[],
  hintMove: Point | null = null,
): RootRankingProbe {
  const opponent = opponentOf(player)
  const candidates = candidateMoves(board)
  const hintKey = hintMove === null ? null : pointKey(hintMove)
  const scored: Array<{
    point: Point
    key: string
    own: number
    opp: number
    score: number
    priority: number
  }> = []
  let strongest = 0
  let winNow: Point | null = null

  for (const point of candidates) {
    const mine = analyzeFast(board, point, player)
    if (mine.five) {
      winNow = point
      break
    }
    const theirs = analyzeFast(board, point, opponent)
    const mineDetail = threatScoreDetail(board, point, player, mine)
    const priority = theirs.five ? 3 : mine.winningPoints.length >= 2 ? 2 : mineDetail.fourThree ? 1 : 0
    const own = mineDetail.score
    const opp = threatScoreWith(board, point, opponent, theirs)
    let score = own + opp
    const key = pointKey(point)
    if (hintKey !== null && key === hintKey) score += 1_000_000
    if (priority > strongest) strongest = priority
    scored.push({ point, key, own, opp, score, priority })
  }

  const targetKey = targetKeys[0] ?? ''
  const enteredCandidates = candidates.some((point) => targetKeys.includes(pointKey(point)))
  if (winNow !== null) {
    return {
      candidateCount: candidates.length,
      targetKey,
      targetOwnScore: null,
      targetOpponentScore: null,
      targetScore: null,
      rankBeforeTruncation: null,
      strictAboveCount: 0,
      targetPriority: null,
      retainedAfterTruncation: false,
      keptCount: 0,
      enteredCandidates,
      hintMoveKey: hintKey,
      winNow: true,
    }
  }

  scored.sort((a, b) => b.score - a.score)
  const kept = scored.slice(0, width)
  if (strongest > 0 && kept.length > 0 && !kept.some((entry) => entry.priority === strongest)) {
    kept[kept.length - 1] = scored.find((entry) => entry.priority === strongest)!
  }

  const index = scored.findIndex((row) => targetKeys.includes(row.key))
  const row = index === -1 ? null : scored[index]!
  return {
    candidateCount: scored.length,
    targetKey: row?.key ?? targetKey,
    targetOwnScore: row?.own ?? null,
    targetOpponentScore: row?.opp ?? null,
    targetScore: row?.score ?? null,
    rankBeforeTruncation: index === -1 ? null : index + 1,
    strictAboveCount: row === null ? 0 : scored.filter((item) => item.score > row.score).length,
    targetPriority: row?.priority ?? null,
    retainedAfterTruncation: kept.some((entry) => targetKeys.includes(entry.key)),
    keptCount: kept.length,
    enteredCandidates,
    hintMoveKey: hintKey,
    winNow: false,
  }
}

export interface FourThreeMatrixRow extends RootRankingProbe {
  readonly positionId: string
  readonly category: TacticCategory
  readonly player: Player
  readonly acceptedKeys: readonly string[]
  readonly depth: number
  readonly width: number
  readonly threatPlies: 0
  readonly clock: 'fixed' | 'real'
  readonly budgetMs: number | null
  readonly move: Point | null
  readonly moveKey: string | null
  readonly legal: boolean
  readonly selectedAccepted: boolean
  readonly reason: string
  readonly completedDepth: number
  readonly nodes: number
  readonly ttHits: number
  readonly elapsedMs: number
  readonly wallMs: number
  readonly timeoutClass: TimeoutClass
  readonly timedOut: boolean
  readonly fallbackDepth0: boolean
  readonly error?: string
}

export interface FourThreeVcfOffRow {
  readonly difficulty: string
  readonly difficultyLabel: string
  readonly positionId: string
  readonly category: TacticCategory
  readonly acceptedKeys: readonly string[]
  readonly moveKey: string | null
  readonly legal: boolean
  readonly correct: boolean | null
  readonly strictPassed: boolean | null
  readonly reason: string
  readonly completedDepth: number
  readonly nodes: number
  readonly elapsedMs: number
  readonly timeoutClass: TimeoutClass
  readonly timedOut: boolean
  readonly fallbackDepth0: boolean
}

export interface SpecialPayload {
  readonly meta: RunMeta
  readonly matrix: readonly FourThreeMatrixRow[]
  readonly fourThreeVcfOff: readonly FourThreeVcfOffRow[]
  readonly counters: readonly {
    readonly configId: string
    readonly positionId: string
    readonly nodes: number
    readonly counters: AiCallCounters
  }[]
}

function runMatrixRow(
  entry: ReturnType<typeof buildSuite>[number],
  depth: number,
  width: number,
  clock: 'fixed' | 'real',
): FourThreeMatrixRow {
  const { position, board, derived } = entry
  const acceptedKeys = derived.accepted.map(pointKey)
  // 深度迭代的根排序带上一层最佳着法的 +1,000,000 hint 加分；固定时钟下
  // 前一层结果确定可复算，真实时钟行也用同一静态 hint（仅作诊断，见文档）。
  let hintMove: Point | null = null
  if (depth > 1) {
    const priorOptions = {
      ...searchOptionsFor(DIFFICULTY_PARAMS.hard, { budgetMs: FIXED_BUDGET_MS, threatEval: false }),
      maxDepth: depth - 1,
      width,
      threatPlies: 0,
      threatThrees: false,
    }
    hintMove = searchBoard(board, position.player, priorOptions, FIXED_CLOCK).move
  }
  const ranking = probeRootRanking(board, position.player, width, acceptedKeys, hintMove)
  const options = {
    ...searchOptionsFor(DIFFICULTY_PARAMS.hard, {
      budgetMs: clock === 'fixed' ? FIXED_BUDGET_MS : REAL_RUN_BUDGET_MS,
      threatEval: false,
    }),
    maxDepth: depth,
    width,
    threatPlies: 0,
    threatThrees: false,
  }
  const now = clock === 'fixed' ? FIXED_CLOCK : () => performance.now()
  const startedAt = performance.now()
  const clockStart = now()
  const outcome = searchBoard(board, position.player, options, now)
  const elapsedMs = now() - clockStart
  const wallMs = performance.now() - startedAt
  const move = outcome.move
  const moveKeyValue = move === null ? null : pointKey(move)
  const timeoutClass = timeoutClassOf(outcome.reason, outcome.depth)
  return {
    positionId: position.id,
    category: position.category,
    player: position.player,
    acceptedKeys,
    depth,
    width,
    threatPlies: 0,
    clock,
    budgetMs: clock === 'fixed' ? null : REAL_RUN_BUDGET_MS,
    ...ranking,
    move,
    moveKey: moveKeyValue,
    legal: move !== null && validateMove(board, move) === null,
    selectedAccepted: moveKeyValue !== null && acceptedKeys.includes(moveKeyValue),
    reason: outcome.reason,
    completedDepth: outcome.depth,
    nodes: outcome.nodes,
    ttHits: outcome.ttHits,
    elapsedMs,
    wallMs,
    timeoutClass,
    timedOut: outcome.reason === 'timeout',
    fallbackDepth0: timeoutClass === 'timeout-fallback-depth0',
  }
}

function runVcfOffTiers(): FourThreeVcfOffRow[] {
  const positions = TACTICS.filter((position) => position.tags.includes('four-three'))
  const suite = buildSuite(positions)
  const rows: FourThreeVcfOffRow[] = []
  for (const entry of suite) {
    for (const difficulty of DIFFICULTIES) {
      // 历史 Phase 13B.1 VCF-off 回归固定为 search-4 叶子语义（见文件头注）。
      const result = runTacticsTier(entry, difficulty, { threatPlies: 0, threatEval: false })
      const acceptedKeys = entry.derived.accepted.map(pointKey)
      rows.push({
        difficulty,
        difficultyLabel: DIFFICULTY_LABELS[difficulty],
        positionId: entry.position.id,
        category: entry.position.category,
        acceptedKeys,
        moveKey: result.moveKey,
        legal: result.legalMove,
        correct: result.correct,
        strictPassed:
          result.verdict === 'pass' ? result.timeoutClass !== 'timeout-fallback-depth0' && result.timeoutClass !== 'search-depth0' : result.verdict === 'fail' ? false : null,
        reason: result.reason,
        completedDepth: result.depth,
        nodes: result.nodes,
        elapsedMs: result.elapsedMs,
        timeoutClass: result.timeoutClass,
        timedOut: result.timedOut,
        fallbackDepth0: result.timeoutClass === 'timeout-fallback-depth0',
      })
    }
  }
  return rows
}

function runCounters(workloads: readonly Phase13bWorkload[]): SpecialPayload['counters'] {
  const out: Array<{
    readonly configId: string
    readonly positionId: string
    readonly nodes: number
    readonly counters: AiCallCounters
  }> = []
  const configs = [...FIXED_CONFIGS, ...DEEP_COUNTER_CONFIGS]
  for (const config of configs) {
    const selected = config.id.startsWith('hard-depth') || config.id.startsWith('expert-depth')
      ? workloads.filter((workload) => (DEEP_COUNTER_POSITIONS as readonly string[]).includes(workload.id))
      : workloads
    for (const workload of selected) {
      const options = {
        ...searchOptionsFor(DIFFICULTY_PARAMS.hard, { budgetMs: FIXED_BUDGET_MS, threatEval: false }),
        maxDepth: config.maxDepth,
        width: config.width,
        threatPlies: 0,
        threatThrees: false,
      }
      const counters = startAiCounters()
      const outcome = searchBoard(workload.board, workload.player, options, FIXED_CLOCK)
      const stopped = stopAiCounters()!
      out.push({
        configId: config.id,
        positionId: workload.id,
        nodes: outcome.nodes,
        counters: { ...stopped },
      })
      if (counters !== stopped) throw new Error('计数器引用不一致')
    }
  }
  return out
}

export function runPhase13b1Special(workloads: readonly Phase13bWorkload[] = buildPhase13bWorkloads()): Omit<SpecialPayload, 'meta'> {
  const suite = buildSuite(TACTICS.filter((position) => (SPECIAL_IDS as readonly string[]).includes(position.id)))
  const matrix: FourThreeMatrixRow[] = []
  for (const entry of suite) {
    for (const depth of SPECIAL_DEPTHS) {
      for (const width of SPECIAL_WIDTHS) {
        for (const clock of ['fixed', 'real'] as const) {
          matrix.push(runMatrixRow(entry, depth, width, clock))
        }
      }
    }
  }
  return { matrix, fourThreeVcfOff: runVcfOffTiers(), counters: runCounters(workloads) }
}

export interface AbRunRow {
  readonly engine: 'baseline' | 'candidate'
  readonly engineId: string
  readonly engineDigest: string | null
  readonly kind: 'fixed' | 'real'
  readonly configId: string
  readonly difficulty: string
  readonly positionId: string
  readonly category: Phase13bCategory
  readonly repeat: number
  readonly order: 'baseline-first' | 'candidate-first'
  readonly player: Player
  readonly moveKey: string | null
  readonly legal: boolean
  readonly reason: string
  readonly depth: number
  readonly nodes: number
  readonly ttHits: number
  readonly elapsedMs: number
  readonly wallMs: number
  readonly timeoutClass: TimeoutClass
  readonly timedOut: boolean
  readonly fallbackDepth0: boolean
  readonly loadAverage: readonly [number, number, number]
}

export interface AbSummaryRow {
  readonly kind: 'fixed' | 'real'
  readonly configId: string
  readonly difficulty: string | null
  readonly engine: 'baseline' | 'candidate'
  readonly runs: number
  readonly legalRate: number | null
  readonly wall: Distribution | null
  readonly elapsed: Distribution | null
  readonly nodes: Distribution | null
  readonly avgDepth: number
  readonly maxDepth: number
  readonly timeouts: number
  readonly timeoutRate: number | null
  readonly timeoutCompletedDepth: number
  readonly timeoutFallbackDepth0: number
  readonly shortcuts: number
  readonly searchDepth0: number
}

export interface AbPayload {
  readonly meta: RunMeta
  readonly repeats: number
  readonly fixedRepeats: number
  readonly engines: {
    readonly baseline: { readonly path: string; readonly digest: string | null; readonly id: string }
    readonly candidate: { readonly path: string; readonly digest: string | null; readonly id: string }
  }
  readonly workloads: readonly {
    readonly id: string
    readonly category: Phase13bCategory
    readonly candidateCount: number
    readonly note: string
  }[]
  readonly fixedConfigs: readonly { readonly id: string; readonly maxDepth: number; readonly width: number; readonly threatPlies: number }[]
  readonly rows: readonly AbRunRow[]
  readonly summary: readonly AbSummaryRow[]
  readonly moveComparisons: readonly {
    readonly kind: 'fixed' | 'real'
    readonly configId: string
    readonly positionId: string
    readonly difficulty: string | null
    readonly compared: number
    readonly moveDiffs: number
    readonly nodeDiffs: number
  }[]
}

function summaryOf(
  rows: readonly AbRunRow[],
  kind: 'fixed' | 'real',
  configId: string,
  difficulty: string | null,
  engine: 'baseline' | 'candidate',
  wallIsEngineElapsed = false,
): AbSummaryRow {
  const subset = rows.filter(
    (row) => row.kind === kind && row.configId === configId && row.engine === engine && (difficulty === null || row.difficulty === difficulty),
  )
  const valid = subset.filter((row) => row.reason !== 'engine-error')
  const timeouts = valid.filter((row) => row.timedOut).length
  const wallValues = valid.map((row) => (wallIsEngineElapsed ? row.elapsedMs : row.wallMs))
  return {
    kind,
    configId,
    difficulty,
    engine,
    runs: subset.length,
    legalRate: rate(subset.filter((row) => row.legal).length, subset.length),
    wall: distribution(wallValues),
    elapsed: distribution(valid.map((row) => row.elapsedMs)),
    nodes: distribution(valid.map((row) => row.nodes)),
    avgDepth: mean(valid.map((row) => row.depth)) ?? 0,
    maxDepth: valid.reduce((max, row) => Math.max(max, row.depth), 0),
    timeouts,
    timeoutRate: rate(timeouts, valid.length),
    timeoutCompletedDepth: valid.filter((row) => row.timeoutClass === 'timeout-completed-depth').length,
    timeoutFallbackDepth0: valid.filter((row) => row.timeoutClass === 'timeout-fallback-depth0').length,
    shortcuts: valid.filter((row) => row.timeoutClass === 'shortcut').length,
    searchDepth0: valid.filter((row) => row.timeoutClass === 'search-depth0').length,
  }
}

function compareMoves(
  rows: readonly AbRunRow[],
  kind: 'fixed' | 'real',
  configId: string,
  positionId: string,
  difficulty: string | null,
  repeatKey: (row: AbRunRow) => string,
): { compared: number; moveDiffs: number; nodeDiffs: number } {
  const base = rows.filter(
    (row) => row.kind === kind && row.configId === configId && row.positionId === positionId && row.engine === 'baseline' && (difficulty === null || row.difficulty === difficulty),
  )
  const cand = rows.filter(
    (row) => row.kind === kind && row.configId === configId && row.positionId === positionId && row.engine === 'candidate' && (difficulty === null || row.difficulty === difficulty),
  )
  let compared = 0
  let moveDiffs = 0
  let nodeDiffs = 0
  for (const baseRow of base) {
    const key = repeatKey(baseRow)
    const match = cand.find((row) => repeatKey(row) === key)
    if (match === undefined) continue
    compared += 1
    if (match.moveKey !== baseRow.moveKey) moveDiffs += 1
    if (match.nodes !== baseRow.nodes) nodeDiffs += 1
  }
  return { compared, moveDiffs, nodeDiffs }
}

function loadAbEngine(spec: EngineSpec, modulePath: string): Promise<{ engine: Engine; digest: string | null }> {
  return loadEngine({ ...spec, module: modulePath }).then((loaded) => ({
    engine: loaded.engine,
    digest: loaded.digest,
  }))
}

export async function runPhase13b1Ab(options: {
  workloads?: readonly Phase13bWorkload[]
  repeats?: number
  fixedRepeats?: number
  basePath?: string
  candidatePath?: string
  kinds?: readonly ('fixed' | 'real')[]
} = {}): Promise<Omit<AbPayload, 'meta'>> {
  const kinds = options.kinds ?? (['fixed', 'real'] as const)
  const workloads = options.workloads ?? buildPhase13bWorkloads()
  const repeats = options.repeats ?? 3
  const fixedRepeats = options.fixedRepeats ?? 5
  const basePath = resolve(options.basePath ?? process.env.EVAL_PHASE13B1_BASE_BUNDLE ?? 'bench/strength/.engines/base-13e6680.mjs')
  const candidatePath = resolve(
    options.candidatePath ?? process.env.EVAL_PHASE13B1_CURRENT_BUNDLE ?? 'bench/strength/.engines/current-phase13b1.mjs',
  )
  const baseEngineId = `baseline-13e6680`
  const candidateEngineId = `candidate-${ENGINE_VERSION}`
  const baseDigest = sha256(basePath)
  const candidateDigest = sha256(candidatePath)
  if (baseDigest === candidateDigest) {
    throw new Error('baseline 与 candidate 引擎包内容相同：请确认 base/current bundle 路径没有指错')
  }
  const rows: AbRunRow[] = []

  const runOne = (
    engine: 'baseline' | 'candidate',
    instance: Engine,
    engineId: string,
    digest: string | null,
    kind: 'fixed' | 'real',
    configId: string,
    difficulty: string,
    positionId: string,
    category: Phase13bCategory,
    player: Player,
    board: Board,
    repeat: number,
    order: 'baseline-first' | 'candidate-first',
  ): void => {
    const loadBefore = loadTriple()
    const startedAt = performance.now()
    const move = instance.choose(board.slice(), player)
    const wallMs = performance.now() - startedAt
    const moveKeyValue = move.move === null ? null : pointKey(move.move)
    const legal = move.move !== null && validateMove(board, move.move) === null
    const timeoutClass = timeoutClassOf(move.reason, move.depth)
    rows.push({
      engine,
      engineId,
      engineDigest: digest,
      kind,
      configId,
      difficulty,
      positionId,
      category,
      repeat,
      order,
      player,
      moveKey: moveKeyValue,
      legal,
      reason: move.reason,
      depth: move.depth,
      nodes: move.nodes,
      ttHits: move.ttHits,
      elapsedMs: move.elapsedMs,
      wallMs,
      timeoutClass,
      timedOut: move.reason === 'timeout',
      fallbackDepth0: timeoutClass === 'timeout-fallback-depth0',
      loadAverage: loadBefore,
    })
  }

  // 固定深度对照：确定性时钟、关闭 VCF，只比较排序语义变化带来的节点/耗时差。
  if (kinds.includes('fixed')) for (const config of FIXED_CONFIGS) {
    const baseSpec: EngineSpec = {
      id: baseEngineId,
      label: 'baseline-13e6680',
      difficulty: 'hard',
      clock: 'fixed',
      maxDepth: config.maxDepth,
      width: config.width,
      threatPlies: 0,
      threatThrees: false,
      transposition: true,
      threatEval: false,
    }
    const candSpec: EngineSpec = { ...baseSpec, id: candidateEngineId, label: candidateEngineId }
    const base = await loadAbEngine(baseSpec, basePath)
    const cand = await loadAbEngine(candSpec, candidatePath)
    for (let repeat = 0; repeat < fixedRepeats; repeat++) {
      workloads.forEach((workload, index) => {
        const order: 'baseline-first' | 'candidate-first' = (repeat + index) % 2 === 0 ? 'baseline-first' : 'candidate-first'
        const runBase = () =>
          runOne('baseline', base.engine, baseEngineId, base.digest, 'fixed', config.id, 'fixed', workload.id, workload.category, workload.player, workload.board, repeat, order)
        const runCand = () =>
          runOne('candidate', cand.engine, candidateEngineId, cand.digest, 'fixed', config.id, 'fixed', workload.id, workload.category, workload.player, workload.board, repeat, order)
        if (order === 'baseline-first') {
          runBase()
          runCand()
        } else {
          runCand()
          runBase()
        }
      })
    }
  }

  // 正式预算对照：每个难度使用各自参数与真实时钟，交替先后顺序。
  if (kinds.includes('real')) for (const difficulty of DIFFICULTIES) {
    const baseSpec: EngineSpec = {
      id: baseEngineId,
      label: 'baseline-13e6680',
      difficulty,
      clock: 'real',
      threatEval: false,
    }
    const candSpec: EngineSpec = { ...baseSpec, id: candidateEngineId, label: candidateEngineId }
    const base = await loadAbEngine(baseSpec, basePath)
    const cand = await loadAbEngine(candSpec, candidatePath)
    for (let repeat = 0; repeat < repeats; repeat++) {
      workloads.forEach((workload, index) => {
        const order: 'baseline-first' | 'candidate-first' = (repeat + index) % 2 === 0 ? 'baseline-first' : 'candidate-first'
        const runBase = () =>
          runOne('baseline', base.engine, baseEngineId, base.digest, 'real', difficulty, difficulty, workload.id, workload.category, workload.player, workload.board, repeat, order)
        const runCand = () =>
          runOne('candidate', cand.engine, candidateEngineId, cand.digest, 'real', difficulty, difficulty, workload.id, workload.category, workload.player, workload.board, repeat, order)
        if (order === 'baseline-first') {
          runBase()
          runCand()
        } else {
          runCand()
          runBase()
        }
      })
    }
  }

  const summary: AbSummaryRow[] = []
  for (const config of FIXED_CONFIGS) {
    if (!kinds.includes('fixed')) continue
    for (const engine of ['baseline', 'candidate'] as const) {
      summary.push(summaryOf(rows, 'fixed', config.id, 'fixed', engine))
    }
  }
  for (const difficulty of DIFFICULTIES) {
    if (!kinds.includes('real')) continue
    for (const engine of ['baseline', 'candidate'] as const) {
      summary.push(summaryOf(rows, 'real', difficulty, difficulty, engine))
    }
  }

  const moveComparisons: Array<{
    readonly kind: 'fixed' | 'real'
    readonly configId: string
    readonly positionId: string
    readonly difficulty: string | null
    readonly compared: number
    readonly moveDiffs: number
    readonly nodeDiffs: number
  }> = []
  for (const config of FIXED_CONFIGS) {
    if (!kinds.includes('fixed')) continue
    for (const workload of workloads) {
      const comparison = compareMoves(rows, 'fixed', config.id, workload.id, null, (row) => String(row.repeat))
      moveComparisons.push({
        kind: 'fixed',
        configId: config.id,
        positionId: workload.id,
        difficulty: null,
        ...comparison,
      })
    }
  }
  for (const difficulty of DIFFICULTIES) {
    if (!kinds.includes('real')) continue
    for (const workload of workloads) {
      const comparison = compareMoves(rows, 'real', difficulty, workload.id, difficulty, (row) => String(row.repeat))
      moveComparisons.push({
        kind: 'real',
        configId: difficulty,
        positionId: workload.id,
        difficulty,
        ...comparison,
      })
    }
  }

  return {
    repeats,
    fixedRepeats,
    engines: {
      baseline: { path: basePath, digest: baseDigest, id: baseEngineId },
      candidate: { path: candidatePath, digest: candidateDigest, id: candidateEngineId },
    },
    workloads: workloads.map((workload) => ({
      id: workload.id,
      category: workload.category,
      candidateCount: workload.candidateCount,
      note: workload.note,
    })),
    fixedConfigs: FIXED_CONFIGS.map((config) => ({
      id: config.id,
      maxDepth: config.maxDepth,
      width: config.width,
      threatPlies: 0,
    })),
    rows,
    summary,
    moveComparisons,
  }
}

function fmt(n: number | null | undefined, digits = 1): string {
  return n === null || n === undefined ? '—' : n.toFixed(digits)
}

function renderSpecialMarkdown(payload: SpecialPayload): string {
  const { meta, matrix, fourThreeVcfOff, counters } = payload
  const lines: string[] = [
    '# Phase 13B.1 四三候选保护专项验收',
    '',
    ...metaLines(meta),
    '',
    '## 1. 排序/截断与主搜索决策（关闭 VCF，`threatPlies=0`）',
    '',
    '- `clock=fixed`：确定性时钟 + 无限预算，排除超时/兜底；`clock=real`：真实时钟、500 ms 预算。',
    '- `进入候选` / `截断前名次` / `截断后保留` 来自按 `orderMoves` 同口径复算的根排序探针（深度 >1 带上一层最佳着法的 +1,000,000 hint 加分；真实时钟行也沿用固定时钟前一层 hint，仅作诊断）；',
    '  `选中目标` 来自实际 `searchBoard` 着法。两件事分开列出，避免把排序保留成功等同于主搜索决策成功。',
    '',
    '| 题 | 深度 | 宽度 | 时钟 | hint | 候选数 | 进入候选 | 目标分（己/对） | 截断前名次 | 严格更高分 | 截断后保留 | 选中目标 | 完成深度 | 原因 | 超时 | 超时分类 | 零层兜底 | 节点 | 墙钟 ms |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...matrix.map(
      (row) =>
        `| \`${row.positionId}\` | ${row.depth} | ${row.width} | ${row.clock} | ${row.hintMoveKey ?? '—'} | ${row.candidateCount} | ${
          row.enteredCandidates ? '是' : '否'
        } | ${row.targetScore ?? '—'}（${row.targetOwnScore ?? '—'}/${row.targetOpponentScore ?? '—'}） | ${
          row.rankBeforeTruncation ?? '—'
        } | ${row.strictAboveCount} | ${row.retainedAfterTruncation ? '是' : '否'} | ${
          row.selectedAccepted ? '是' : '否'
        } | ${row.completedDepth} | ${row.reason} | ${row.timedOut ? '是' : '否'} | ${row.timeoutClass} | ${
          row.fallbackDepth0 ? '是' : '否'
        } | ${row.nodes} | ${fmt(row.wallMs, 2)} |`,
    ),
    '',
    '## 2. 四三相关题关闭 VCF 的真实预算回归（各档正式预算）',
    '',
    '| 档位 | 题 | 可接受首手 | 实际着法 | 合法 | 正确 | 严格通过 | 深度 | 节点 | 耗时 ms | 原因 | 超时分类 | 超时 | 零层兜底 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...fourThreeVcfOff.map(
      (row) =>
        `| ${row.difficultyLabel} | \`${row.positionId}\` | ${row.acceptedKeys.join('、')} | ${
          row.moveKey === null ? '—' : `(${row.moveKey})`
        } | ${row.legal ? '是' : '否'} | ${row.correct === null ? '—' : row.correct ? '是' : '否'} | ${
          row.strictPassed === null ? '—' : row.strictPassed ? '是' : '否'
        } | ${row.completedDepth} | ${row.nodes} | ${row.elapsedMs} | ${row.reason} | ${row.timeoutClass} | ${
          row.timedOut ? '是' : '否'
        } | ${row.fallbackDepth0 ? '是' : '否'} |`,
    ),
    '',
    '## 3. 新四三检查调用次数（固定深度、关闭 VCF）',
    '',
    '| 配置 | 局面 | 节点 | orderMoves | 排序候选 | analyzeFast | threatScoreWith | 四三预筛 | 四三检查 | 四三命中 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...counters.map(
      (row) =>
        `| ${row.configId} | \`${row.positionId}\` | ${row.nodes} | ${row.counters.orderMoves} | ${row.counters.orderCandidates} | ${row.counters.analyzeFast} | ${row.counters.threatScoreWith} | ${row.counters.fourThreePrechecks} | ${row.counters.fourThreeChecks} | ${row.counters.fourThreeHits} |`,
    ),
    '',
    '## 局限',
    '',
    '- 排序探针与 `orderMoves` 使用同一排序分与 priority 规则，但不是直接读取搜索内部数组；真实决策以 `searchBoard` 为准。',
    '- 固定深度矩阵使用确定性时钟与无限预算；真实时钟 500 ms 行只作超时/兜底诊断，不代表正式难度预算。',
    '- 关闭 VCF 的正式预算回归会掩盖个别高档原本依赖算杀的路径；正式 22 题回归另行运行。',
    '',
  ]
  return lines.join('\n')
}

function renderAbMarkdown(payload: AbPayload): string {
  const { meta, engines, workloads, summary, moveComparisons, fixedConfigs, repeats, fixedRepeats } = payload
  const hasFixed = summary.some((row) => row.kind === 'fixed')
  const hasReal = summary.some((row) => row.kind === 'real')
  const lines: string[] = [
    '# Phase 13B.1 性能 A/B：search-3（13e6680）vs 当前引擎',
    '',
    ...metaLines(meta),
    '',
    `- 基线引擎包：\`${engines.baseline.path}\`（sha256 \`${engines.baseline.digest?.slice(0, 16)}\`）`,
    `- 候选引擎包：\`${engines.candidate.path}\`（sha256 \`${engines.candidate.digest?.slice(0, 16)}\`）`,
    `- 本次包含：${[
      hasFixed ? `固定深度（每配置重复 ${fixedRepeats} 次，关闭 VCF）` : '',
      hasReal ? `真实预算（每档重复 ${repeats} 次）` : '',
    ]
      .filter(Boolean)
      .join('；')}；同一局面两引擎紧邻交替先后顺序。`,
    '',
    '## 局面',
    '',
    '| 局面 | 类别 | 初始候选数 |',
    '| --- | --- | --- |',
    ...workloads.map((workload) => `| \`${workload.id}\` | ${workload.category} | ${workload.candidateCount} |`),
    '',
  ]

  if (hasReal) {
    lines.push(
      '## 1. 真实预算（各档正式参数）',
      '',
      '| 档位 | 引擎 | 样本 | 合法率 | P50 ms | P90 ms | P95 ms | 最大 ms | 平均节点 | 最大节点 | 平均深度 | 最大深度 | 超时率 | 超时（完成层/兜底） | 捷径 |',
      '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
      ...DIFFICULTIES.flatMap((difficulty) =>
        summary
          .filter((row) => row.kind === 'real' && row.difficulty === difficulty)
          .map(
            (row) =>
              `| ${DIFFICULTY_LABELS[difficulty]} | ${row.engine} | ${row.runs} | ${pct(row.legalRate)} | ${fmt(row.wall?.p50)} | ${fmt(row.wall?.p90)} | ${fmt(row.wall?.p95)} | ${fmt(row.wall?.max)} | ${fmt(row.nodes?.mean)} | ${row.nodes?.max ?? 0} | ${fmt(row.avgDepth, 2)} | ${row.maxDepth} | ${pct(row.timeoutRate)} | ${row.timeouts}（${row.timeoutCompletedDepth}/${row.timeoutFallbackDepth0}） | ${row.shortcuts} |`,
          ),
      ),
      '',
      '### 各档额外开销（候选/基线，墙钟）',
      '',
      '| 档位 | 基线平均 ms | 候选平均 ms | 均值比 | 基线中位 ms | 候选中位 ms | 中位比 | 基线最大 ms | 候选最大 ms | 基线超时 | 候选超时 |',
      '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
      ...DIFFICULTIES.map((difficulty) => {
        const base = summary.find(
          (row) => row.kind === 'real' && row.configId === difficulty && row.engine === 'baseline',
        )
        const cand = summary.find(
          (row) => row.kind === 'real' && row.configId === difficulty && row.engine === 'candidate',
        )
        if (base === undefined || cand === undefined) {
          return `| ${DIFFICULTY_LABELS[difficulty]} | — | — | — | — | — | — | — | — | — | — |`
        }
        const meanRatio = base.wall && cand.wall && base.wall.mean > 0 ? cand.wall.mean / base.wall.mean : null
        const medianRatio = base.wall && cand.wall && base.wall.p50 > 0 ? cand.wall.p50 / base.wall.p50 : null
        return `| ${DIFFICULTY_LABELS[difficulty]} | ${fmt(base.wall?.mean, 2)} | ${fmt(cand.wall?.mean, 2)} | ${fmt(meanRatio, 3)} | ${fmt(base.wall?.p50, 2)} | ${fmt(cand.wall?.p50, 2)} | ${fmt(medianRatio, 3)} | ${fmt(base.wall?.max, 2)} | ${fmt(cand.wall?.max, 2)} | ${base.timeouts} | ${cand.timeouts} |`
      }),
      '',
    )
  }

  if (hasFixed) {
    lines.push(
      '## 2. 固定深度（确定性时钟、关闭 VCF）',
      '',
      '| 配置 | 深度 | 宽度 | 引擎 | 样本 | P50 ms | 最大 ms | 平均节点 | 最大节点 | 平均深度 | 合法率 |',
      '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
      ...fixedConfigs.flatMap((config) =>
        (['baseline', 'candidate'] as const).flatMap((engine) => {
          const row = summary.find(
            (item) => item.kind === 'fixed' && item.configId === config.id && item.engine === engine,
          )
          if (row === undefined) return []
          return [
            `| ${config.id} | ${config.maxDepth} | ${config.width} | ${engine} | ${row.runs} | ${fmt(row.wall?.p50)} | ${fmt(row.wall?.max)} | ${fmt(row.nodes?.mean)} | ${row.nodes?.max ?? 0} | ${fmt(row.avgDepth, 2)} | ${pct(row.legalRate)} |`,
          ]
        }),
      ),
      '',
      '### 固定深度逐局面着法/节点差异',
      '',
      '只列出两引擎在固定深度下着法或节点数有差异的（局面 × 配置）。',
      '',
      '| 配置 | 局面 | 比较次数 | 着法不同次数 | 节点不同次数 |',
      '| --- | --- | --- | --- | --- |',
      ...moveComparisons
        .filter((row) => row.kind === 'fixed' && (row.moveDiffs > 0 || row.nodeDiffs > 0))
        .map(
          (row) =>
            `| ${row.configId} | \`${row.positionId}\` | ${row.compared} | ${row.moveDiffs} | ${row.nodeDiffs} |`,
        ),
      '',
    )
  }

  if (hasReal) {
    lines.push(
      '### 真实预算逐局面着法/节点差异',
      '',
      '| 档位 | 局面 | 配对比较次数 | 着法不同次数 | 节点不同次数 |',
      '| --- | --- | --- | --- | --- |',
      ...moveComparisons
        .filter((row) => row.kind === 'real' && (row.moveDiffs > 0 || row.nodeDiffs > 0))
        .map(
          (row) =>
            `| ${row.difficulty ?? '—'} | \`${row.positionId}\` | ${row.compared} | ${row.moveDiffs} | ${row.nodeDiffs} |`,
        ),
      '',
    )
  }

  lines.push(
    '## 局限',
    '',
    '- 真实预算受机器负载与共享机器噪声影响；两引擎交替运行只能减轻、不能消除顺序漂移，P90/P95 基于每档 8 局面 × 重复的伪重复样本。',
    '- 固定深度使用确定性时钟，耗时不代表正式预算下的用户体验；固定深度下节点差异反映排序改变导致的搜索树变化，不等于性能退化。',
    '- 候选生成与排序打分的单函数微基准见配套 `phase13b-micro` 产物（独立进程运行，不与本表混为同一次测量）。',
    '',
  )
  return lines.join('\n')
}

export function renderPhase13b1SpecialMarkdown(payload: SpecialPayload): string {
  return renderSpecialMarkdown(payload)
}

export function renderPhase13b1AbMarkdown(payload: AbPayload): string {
  return renderAbMarkdown(payload)
}

