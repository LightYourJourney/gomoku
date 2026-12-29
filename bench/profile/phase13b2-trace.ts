import { idx, opponentOf, samePoint } from '../../src/core/board'
import type { Board, Player, Point } from '../../src/core/types'
import { candidateMoves } from '../../src/ai/candidates'
import { WIN_SCORE } from '../../src/ai/evaluate'
import { createIncrementalEvaluator, type IncrementalEvaluator } from '../../src/ai/incrementalEvaluate'
import {
  analyzeFast,
  threatScoreDetail,
  threatScoreWith,
  type FastThreat,
} from '../../src/ai/patterns'
import {
  fromTableScore,
  searchBoard,
  toTableScore,
  type SearchOptions,
  type SearchOutcome,
} from '../../src/ai/search'
import {
  computeKey,
  createTranspositionTable,
  toggleStone,
  toggleTurn,
  type TranspositionTable,
  type TtFlag,
  type ZobristKey,
} from '../../src/ai/transposition'
import type { SearchReason } from '../../src/ai/types'

/**
 * Phase 13B.2.1 只用于根因分析的搜索追踪器。
 *
 * 与生产 `src/ai/search.ts` **物理隔离**：不修改、不 import 内部函数，只复用其
 * 导出的纯函数与公开常量，按同样规则复刻 Negamax + Alpha-Beta + 置换表 + 杀手，
 * 并在每个关键决策点记录事件，用于解释浅层搜索为何选错。
 *
 * 测试/评测侧会断言：无追踪时同一配置下它的 move/score/depth/nodes/ttHits/reason
 * 与 `searchBoard` 完全一致；不一致时拒绝使用追踪结果。
 */

export type TraceEvent =
  | {
      readonly kind: 'node'
      readonly ply: number
      readonly depth: number
      readonly player: Player
      readonly key: string
      readonly alpha: number
      readonly beta: number
      readonly tt: 'exact' | 'lower' | 'upper' | 'miss' | 'none'
      readonly ttScore: number | null
      readonly ttMove: string | null
    }
  | {
      readonly kind: 'order'
      readonly ply: number
      readonly depth: number
      readonly player: Player
      readonly winNow: string | null
      readonly width: number
      readonly candidates: readonly {
        readonly key: string
        readonly score: number
        readonly ownScore: number
        readonly oppScore: number
        readonly priority: number
        readonly kept: boolean
        readonly mineThreat: string
        readonly theirsThreat: string
        readonly mineFourThree: boolean
        readonly tableMove: boolean
        readonly killer: boolean
      }[]
    }
  | {
      readonly kind: 'move'
      readonly ply: number
      readonly depth: number
      readonly player: Player
      readonly move: string
      readonly orderIndex: number
      readonly childDepth: number
      readonly alpha: number
      readonly beta: number
      readonly value: number | null
      readonly cutoff: boolean
      readonly windowAfter: number
    }
  | {
      readonly kind: 'leaf'
      readonly ply: number
      readonly depth: number
      readonly player: Player
      readonly evaluatorScore: number
      readonly hasFivePoint: boolean
      readonly opponentHasFivePoint: boolean
      readonly opponentFivePoints: readonly string[]
      readonly staticEval: number
      readonly settlePath: readonly {
        readonly player: Player
        readonly index: number
        readonly kind: 'forced-block' | 'terminal-win' | 'terminal-loss'
      }[]
      readonly settledValue: number
      readonly ownThreats?: readonly string[]
      readonly openThreePoints?: readonly string[]
    }
  | {
      readonly kind: 'table-store'
      readonly ply: number
      readonly depth: number
      readonly player: Player
      readonly flag: TtFlag
      readonly score: number
      readonly move: string | null
    }

export interface TraceNodeSummary {
  readonly ply: number
  readonly depth: number
  readonly player: Player
  readonly alpha: number
  readonly beta: number
  readonly value: number
  readonly tt: string
  readonly candidates: readonly string[]
  readonly bestMove: string | null
}

interface TraceContext {
  readonly options: SearchOptions
  readonly now: () => number
  readonly deadline: number
  readonly table: TranspositionTable | null
  readonly killers: Array<Array<Point | null>>
  readonly evaluator: IncrementalEvaluator
  readonly events: TraceEvent[]
  readonly nodes: TraceNodeSummary[]
  readonly recordEvents: boolean
  readonly maxEvents: number
  nodeCount: number
  ttHits: number
  expired: boolean
  eventCount: number
}

function pointKey(p: Point): string {
  return `${p.x},${p.y}`
}

function hasExpired(ctx: TraceContext): boolean {
  if (!ctx.expired && ctx.now() >= ctx.deadline) ctx.expired = true
  return ctx.expired
}

function pushEvent(ctx: TraceContext, event: TraceEvent): void {
  if (!ctx.recordEvents) return
  if (ctx.eventCount >= ctx.maxEvents) return
  ctx.eventCount++
  ctx.events.push(event)
}

function recordKiller(ctx: TraceContext, ply: number, move: Point): void {
  const slot = ctx.killers[ply]
  if (slot === undefined) return
  if (slot[0] !== null && samePoint(slot[0], move)) return
  for (let i = slot.length - 1; i > 0; i--) slot[i] = slot[i - 1]
  slot[0] = move
}

function isKiller(ctx: TraceContext, ply: number, move: Point): boolean {
  const slot = ctx.killers[ply]
  if (slot === undefined) return false
  return slot.some((killer) => killer !== null && samePoint(killer, move))
}

interface OrderedMoves {
  readonly points: readonly Point[]
  readonly winNow: Point | null
}

function threatLabel(fast: FastThreat): string {
  if (fast.five) return 'five'
  if (fast.openFour) return 'openFour'
  if (fast.four) return 'four'
  return 'none'
}

/** 按生产 `orderMoves` 的同一规则复刻，带完整候选评分记录。 */
function traceOrderMoves(
  board: Board,
  candidates: readonly Point[],
  player: Player,
  width: number,
  ctx: TraceContext,
  ply: number,
  depth: number,
  tableMove: Point | null,
): OrderedMoves {
  const opponent = opponentOf(player)
  const scored: Array<{ point: Point; key: string; score: number; priority: number; own: number; opp: number; cd: ReturnType<typeof threatScoreDetail>; theirs: FastThreat; mine: FastThreat; table: boolean; killer: boolean }> = []
  let strongest = 0
  let winNow: Point | null = null

  for (const point of candidates) {
    const mine = analyzeFast(board, point, player)
    if (mine.five) {
      winNow = point
      break
    }
    const theirs = analyzeFast(board, point, opponent)
    const cd = threatScoreDetail(board, point, player, mine)
    const priority = theirs.five ? 3 : mine.winningPoints.length >= 2 ? 2 : cd.fourThree ? 1 : 0
    const own = cd.score
    const opp = threatScoreWith(board, point, opponent, theirs)
    let score = own + opp
    const table = tableMove !== null && point.x === tableMove.x && point.y === tableMove.y
    const killer = !table && isKiller(ctx, ply, point)
    if (table) score += 1_000_000
    else if (killer) score += 500_000
    if (priority > strongest) strongest = priority
    scored.push({
      point,
      key: pointKey(point),
      score,
      priority,
      own,
      opp,
      cd,
      theirs,
      mine,
      table,
      killer,
    })
  }

  if (winNow !== null) {
    pushEvent(ctx, {
      kind: 'order',
      ply,
      depth,
      player,
      winNow: pointKey(winNow),
      width,
      candidates: scored.map((s) => ({
        key: s.key,
        score: s.score,
        ownScore: s.own,
        oppScore: s.opp,
        priority: s.priority,
        kept: false,
        mineThreat: threatLabel(s.mine),
        theirsThreat: threatLabel(s.theirs),
        mineFourThree: s.cd.fourThree,
        tableMove: s.table,
        killer: s.killer,
      })),
    })
    return { points: [], winNow }
  }

  scored.sort((a, b) => b.score - a.score)
  const kept = scored.slice(0, width)
  if (strongest > 0 && kept.length > 0 && !kept.some((entry) => entry.priority === strongest)) {
    kept[kept.length - 1] = scored.find((entry) => entry.priority === strongest)!
  }
  const keptKeys = new Set(kept.map((entry) => entry.key))
  pushEvent(ctx, {
    kind: 'order',
    ply,
    depth,
    player,
    winNow: null,
    width,
    candidates: scored.map((s) => ({
      key: s.key,
      score: s.score,
      ownScore: s.own,
      oppScore: s.opp,
      priority: s.priority,
      kept: keptKeys.has(s.key),
      mineThreat: threatLabel(s.mine),
      theirsThreat: threatLabel(s.theirs),
      mineFourThree: s.cd.fourThree,
      tableMove: s.table,
      killer: s.killer,
    })),
  })
  return { points: kept.map((entry) => entry.point), winNow: null }
}

function settleLeafTraced(
  board: Board,
  player: Player,
  ply: number,
  ctx: TraceContext,
  forcedLeft: number,
  path: Array<{ player: Player; index: number; kind: 'forced-block' | 'terminal-win' | 'terminal-loss' }>,
): number {
  const evaluator = ctx.evaluator
  if (evaluator.hasFivePoint(player)) {
    path.push({ player, index: -1, kind: 'terminal-win' })
    return WIN_SCORE - ply
  }
  const opponent = opponentOf(player)
  if (!evaluator.hasFivePoint(opponent)) return evaluator.score(player)
  const threats = evaluator.fivePoints(opponent)
  if (threats.length !== 1) {
    path.push({ player: opponent, index: threats[0] ?? -1, kind: 'terminal-loss' })
    return -(WIN_SCORE - (ply + 1))
  }
  if (forcedLeft <= 0) return evaluator.score(player)
  const index = threats[0]!
  board[index] = player
  evaluator.place(index, player)
  path.push({ player, index, kind: 'forced-block' })
  const value = -settleLeafTraced(board, opponent, ply + 1, ctx, forcedLeft - 1, path)
  evaluator.undo()
  board[index] = 0
  return value
}

const LEAF_FORCED_PLIES = 4

function negamaxTraced(
  board: Board,
  player: Player,
  key: ZobristKey,
  depth: number,
  ply: number,
  alpha: number,
  beta: number,
  ctx: TraceContext,
  pv: Array<{ ply: number; player: Player; move: string; value: number }>,
): number {
  ctx.nodeCount++
  if (hasExpired(ctx)) return ctx.evaluator.score(player)

  if (depth <= 0) {
    const evaluatorScore = ctx.evaluator.score(player)
    const ownHas = ctx.evaluator.hasFivePoint(player)
    const opp = opponentOf(player)
    const oppHas = ctx.evaluator.hasFivePoint(opp)
    const oppPoints = oppHas ? ctx.evaluator.fivePoints(opp).map((i) => `${i % 15},${Math.floor(i / 15)}`) : []
    const path: Array<{ player: Player; index: number; kind: 'forced-block' | 'terminal-win' | 'terminal-loss' }> = []
    const before = ctx.evaluator.depth
    const value = settleLeafTraced(board, player, ply, ctx, LEAF_FORCED_PLIES, path)
    if (ctx.evaluator.depth !== before) throw new Error('settleLeaf 未完全还原增量评估器')
    pushEvent(ctx, {
      kind: 'leaf',
      ply,
      depth,
      player,
      evaluatorScore,
      hasFivePoint: ownHas,
      opponentHasFivePoint: oppHas,
      opponentFivePoints: oppPoints,
      staticEval: evaluatorScore,
      settlePath: path,
      settledValue: value,
    })
    return value
  }

  const cached = ctx.table?.probe(key, depth) ?? null
  const ttMove = ctx.table?.moveFor(key) ?? null
  pushEvent(ctx, {
    kind: 'node',
    ply,
    depth,
    player,
    key: `${key.hi},${key.lo}`,
    alpha,
    beta,
    tt: cached === null ? (ctx.table === null ? 'none' : 'miss') : cached.flag,
    ttScore: cached?.score ?? null,
    ttMove: ttMove === null ? null : pointKey(ttMove),
  })

  if (cached !== null) {
    ctx.ttHits++
    const cachedScore = fromTableScore(cached.score, ply)
    if (cached.flag === 'exact') return cachedScore
    if (cached.flag === 'lower') {
      if (cachedScore > alpha) alpha = cachedScore
    } else if (cachedScore < beta) {
      beta = cachedScore
    }
    if (alpha >= beta) return cachedScore
  }

  const ordered = traceOrderMoves(board, candidateMoves(board), player, ctx.options.width, ctx, ply, depth, ttMove)
  if (ordered.winNow !== null) return WIN_SCORE - ply
  if (ordered.points.length === 0) return ctx.evaluator.score(player)

  let best = -Infinity
  let bestMove: Point | null = null
  let lowerBound = alpha
  let orderIndex = 0
  for (const point of ordered.points) {
    const index = idx(point.x, point.y)
    board[index] = player
    ctx.evaluator.place(index, player)
    const childKey = toggleTurn(toggleStone(key, index, player))
    const childPv: Array<{ ply: number; player: Player; move: string; value: number }> = []
    const value = -negamaxTraced(
      board,
      opponentOf(player),
      childKey,
      depth - 1,
      ply + 1,
      -beta,
      -lowerBound,
      ctx,
      childPv,
    )
    ctx.evaluator.undo()
    board[index] = 0

    let cutoff = false
    if (value > best) {
      best = value
      bestMove = point
    }
    if (best > lowerBound) lowerBound = best
    if (lowerBound >= beta) {
      cutoff = true
      if (!isKiller(ctx, ply, point)) recordKiller(ctx, ply, point)
    }
    pushEvent(ctx, {
      kind: 'move',
      ply,
      depth,
      player,
      move: pointKey(point),
      orderIndex,
      childDepth: depth - 1,
      alpha: -beta,
      beta: -lowerBound,
      value,
      cutoff,
      windowAfter: lowerBound,
    })
    if (bestMove === point) {
      pv.length = 0
      pv.push({ ply, player, move: pointKey(point), value: best })
      pv.push(...childPv)
    }
    orderIndex++
    if (cutoff) break
  }

  if (ctx.table !== null && !ctx.expired && bestMove !== null) {
    const flag: TtFlag = best <= alpha ? 'upper' : best >= beta ? 'lower' : 'exact'
    ctx.table.store(key, {
      lo: key.lo,
      depth,
      score: toTableScore(best, ply),
      flag,
      move: bestMove,
    })
    pushEvent(ctx, {
      kind: 'table-store',
      ply,
      depth,
      player,
      flag,
      score: toTableScore(best, ply),
      move: bestMove === null ? null : pointKey(bestMove),
    })
  }
  return best
}

export interface TraceRootMove {
  readonly depth: number
  readonly move: string
  readonly value: number
  readonly pv: readonly { readonly ply: number; readonly player: Player; readonly move: string; readonly value: number }[]
}

export interface TraceSearchResult {
  readonly outcome: Omit<SearchOutcome, 'candidates' | 'urgency'>
  readonly pv: readonly { readonly ply: number; readonly player: Player; readonly move: string; readonly value: number }[]
  readonly rootMoves: readonly TraceRootMove[]
  readonly events: readonly TraceEvent[]
  readonly nodes: readonly TraceNodeSummary[]
  readonly prunedByMove: number
  readonly totalNodes: number
}

export function traceSearch(
  board: Board,
  player: Player,
  options: SearchOptions,
  now: () => number,
  limits: { readonly maxEvents?: number; readonly rootDepthLimit?: number; readonly widthLimit?: number } = {},
): TraceSearchResult {
  const maxEvents = limits.maxEvents ?? 200_000
  const own = board.slice()
  const startedAt = now()
  const deadline = startedAt + options.budgetMs
  const ctx: TraceContext = {
    options: limits.widthLimit === undefined ? options : { ...options, width: limits.widthLimit },
    now,
    deadline,
    table: options.transposition ? createTranspositionTable() : null,
    killers: Array.from({ length: options.maxDepth + 2 }, () => Array.from({ length: 2 }, () => null as Point | null)),
    evaluator: createIncrementalEvaluator(own),
    events: [],
    nodes: [],
    recordEvents: true,
    maxEvents,
    nodeCount: 0,
    ttHits: 0,
    expired: false,
    eventCount: 0,
  }
  const key = computeKey(own, player)
  const maxDepth = limits.rootDepthLimit ?? options.maxDepth
  let best: { move: Point | null; score: number; depth: number } = { move: null, score: 0, depth: 0 }
  let timedOut = false
  let hint: Point | null = null
  let lastPv: Array<{ ply: number; player: Player; move: string; value: number }> = []
  const rootMoves: TraceRootMove[] = []
  // root: same iteration as searchRoot
  for (let depth = 1; depth <= maxDepth; depth++) {
    const ordered = traceOrderMoves(own, candidateMoves(own), player, ctx.options.width, ctx, 0, depth, hint)
    if (ordered.winNow !== null) {
      best = { move: ordered.winNow, score: WIN_SCORE, depth }
      hint = ordered.winNow
      lastPv = [{ ply: 0, player, move: pointKey(ordered.winNow), value: WIN_SCORE }]
      continue
    }
    let alpha = -Infinity
    let levelBest: { move: Point | null; score: number; depth: number } | null = null
    let levelPv: Array<{ ply: number; player: Player; move: string; value: number }> = []
    let expired = false
    let orderIndex = 0
    for (const point of ordered.points) {
      if (hasExpired(ctx)) {
        expired = true
        break
      }
      const index = idx(point.x, point.y)
      own[index] = player
      ctx.evaluator.place(index, player)
      ctx.nodeCount++
      const childKey = toggleTurn(toggleStone(key, index, player))
      const childPv: Array<{ ply: number; player: Player; move: string; value: number }> = []
      const value = -negamaxTraced(
        own,
        opponentOf(player),
        childKey,
        depth - 1,
        1,
        -Infinity,
        -alpha,
        ctx,
        childPv,
      )
      ctx.evaluator.undo()
      own[index] = 0
      pushEvent(ctx, {
        kind: 'move',
        ply: 0,
        depth,
        player,
        move: pointKey(point),
        orderIndex,
        childDepth: depth - 1,
        alpha: -Infinity,
        beta: -alpha,
        value,
        cutoff: false,
        windowAfter: Math.max(alpha, value),
      })
      rootMoves.push({
        depth,
        move: pointKey(point),
        value,
        pv: [{ ply: 0, player, move: pointKey(point), value }, ...childPv],
      })
      if (levelBest === null || value > levelBest.score) {
        levelBest = { move: point, score: value, depth }
        levelPv = [{ ply: 0, player, move: pointKey(point), value }]
        levelPv.push(...childPv)
      }
      if (value > alpha) alpha = value
      orderIndex++
    }
    if (expired || hasExpired(ctx)) {
      timedOut = true
      break
    }
    if (levelBest !== null) {
      best = levelBest
      hint = levelBest.move
      lastPv = levelPv
    }
  }
  return {
    outcome: {
      move: best.move,
      score: best.score,
      depth: best.depth,
      nodes: ctx.nodeCount,
      ttHits: ctx.ttHits,
      reason: (timedOut ? 'timeout' : 'search') as SearchReason,
    },
    pv: lastPv,
    rootMoves,
    events: ctx.events,
    nodes: ctx.nodes,
    prunedByMove: ctx.events.filter((e) => e.kind === 'move' && e.cutoff).length,
    totalNodes: ctx.nodeCount,
  }
}

/** 用生产 `searchBoard` 校验追踪器（同配置、固定时钟）。 */
export function verifyTraceMatchesProduction(
  board: Board,
  player: Player,
  options: SearchOptions,
): { readonly matches: boolean; readonly production: Omit<SearchOutcome, 'candidates' | 'urgency'>; readonly trace: Omit<SearchOutcome, 'candidates' | 'urgency'> } {
  const production = searchBoard(board, player, options, () => 0)
  const trace = traceSearch(board, player, options, () => 0, { maxEvents: 0 })
  const prodOutcome = {
    move: production.move,
    score: production.score,
    depth: production.depth,
    nodes: production.nodes,
    ttHits: production.ttHits,
    reason: production.reason,
  }
  const matches =
    JSON.stringify(prodOutcome.move) === JSON.stringify(trace.outcome.move) &&
    prodOutcome.score === trace.outcome.score &&
    prodOutcome.depth === trace.outcome.depth &&
    prodOutcome.nodes === trace.outcome.nodes &&
    prodOutcome.ttHits === trace.outcome.ttHits &&
    prodOutcome.reason === trace.outcome.reason
  return { matches, production: prodOutcome, trace: trace.outcome }
}
