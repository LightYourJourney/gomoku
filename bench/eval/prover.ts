import { DIRECTIONS, idx, opponentOf } from '../../src/core/board'
import { findWinLine, validateMove } from '../../src/core/rules'
import { BOARD_SIZE, CELL_COUNT, type Board, type Player, type Point } from '../../src/core/types'

/**
 * Phase 13A 的独立证明器。
 *
 * **不依赖 `src/ai/` 的任何模块**——不调用搜索、棋型或评分函数。
 * 只使用 `core/board.ts`、`core/rules.ts`、`core/types.ts` 与五子棋规则本身：
 * 成五由 `findWinLine` 判定，成五点由「枚举全部 5 格窗口」独立算出。
 *
 * 能证明什么、不能证明什么，见 `docs/ai-research/phase13a/PROVER.md`：
 * - `winWithin1` / `winWithin3` / `winWithin5` 是**精确的有限层证明**；
 * - `forcingWin` 是**连续冲四模型**（VCF 与四三链）内的精确证明；
 * - 需要制造或阻止威胁的着法只需查「已有棋子 4 格以内」。理由：一个 5 连窗口里
 *   最远的棋子只差 4 格；对最多 5 手的证明，范围外的落子既不能参与成五，
 *   也不能挡住范围内的成五点。但弃一手也可能获胜，故枚举五手胜首手必须扫全盘。
 */

const PROOF_RADIUS = 4
const WIN_LENGTH = 5

function buildWindows(): readonly (readonly number[])[] {
  const windows: number[][] = []

  for (const dir of DIRECTIONS) {
    for (let y = 0; y < BOARD_SIZE; y++) {
      for (let x = 0; x < BOARD_SIZE; x++) {
        const endX = x + dir.x * 4
        const endY = y + dir.y * 4
        if (endX < 0 || endX >= BOARD_SIZE || endY < 0 || endY >= BOARD_SIZE) continue
        const cells: number[] = []
        for (let k = 0; k < WIN_LENGTH; k++) cells.push(idx(x + dir.x * k, y + dir.y * k))
        windows.push(cells)
      }
    }
  }

  return windows
}

const WINDOWS = buildWindows()

function buildWindowsByCell(): readonly (readonly (readonly number[])[])[] {
  const byCell: number[][][] = Array.from({ length: CELL_COUNT }, () => [])
  for (const window of WINDOWS) {
    for (const cell of window) byCell[cell]!.push(window as number[])
  }
  return byCell
}

const WINDOWS_BY_CELL = buildWindowsByCell()

/**
 * 当前方所有「一步成五」的空点。
 *
 * 与 `ai/patterns.ts` 的窗口枚举是两套独立实现：这里直接枚举棋盘上全部 5 格窗口，
 * 不借用任何棋型分析函数。
 */
export function winningPoints(board: Board, player: Player): Point[] {
  const points: number[] = []

  for (const cells of WINDOWS) {
    let own = 0
    let empty = -1
    let blocked = false

    for (const index of cells) {
      const cell = board[index]
      if (cell === player) {
        own++
      } else if (cell === 0) {
        if (empty !== -1) {
          blocked = true
          break
        }
        empty = index
      } else {
        blocked = true
        break
      }
    }

    if (blocked) continue
    if (own === WIN_LENGTH - 1 && empty !== -1 && !points.includes(empty)) points.push(empty)
  }

  return points.map((index) => ({ x: index % BOARD_SIZE, y: Math.floor(index / BOARD_SIZE) }))
}

/** 棋盘上是否已经存在该方的五连（用于局面自检）。 */
export function hasFive(board: Board, player: Player): boolean {
  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      if (board[idx(x, y)] !== player) continue
      if (findWinLine(board, { x, y }) !== null) return true
    }
  }
  return false
}

/** 把某一手落在棋盘副本上；调用方保证落点合法或会先检查。 */
function withStone(board: Board, move: Point, player: Player): Board {
  const next = board.slice()
  next[idx(move.x, move.y)] = player
  return next
}

function legal(board: Board, move: Point): boolean {
  return validateMove(board, move) === null
}

export function samePoint(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y
}

/** 全部空点，按行主序。仅用于「已有立即成五」时需要完整枚举所有合法首手的路径。 */
function allEmptyPoints(board: Board): Point[] {
  const points: Point[] = []
  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      if (board[idx(x, y)] === 0) points.push({ x, y })
    }
  }
  return points
}

/** 已有棋子 4 格（Chebyshev）以内的空点，按行主序返回，保证可复现。 */
function relevantPoints(board: Board): Point[] {
  const near = new Uint8Array(CELL_COUNT)

  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      if (board[idx(x, y)] === 0) continue
      for (let dy = -PROOF_RADIUS; dy <= PROOF_RADIUS; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= BOARD_SIZE) continue
        for (let dx = -PROOF_RADIUS; dx <= PROOF_RADIUS; dx++) {
          const nx = x + dx
          if (nx < 0 || nx >= BOARD_SIZE) continue
          near[idx(nx, ny)] = 1
        }
      }
    }
  }

  const points: Point[] = []
  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      if (board[idx(x, y)] === 0 && near[idx(x, y)] === 1) points.push({ x, y })
    }
  }
  return points
}

interface MoveThreat {
  readonly five: boolean
  readonly winningPoints: readonly Point[]
}

/**
 * 落子在 `move` 之后、**只涉及该落点所在窗口**的新棋型。
 *
 * 调用方保证落子前该方没有立即成五点（否则应先走立即成五），
 * 因此该方落子后新增的成五点必然包含落点所在窗口。
 */
function threatsThroughMove(board: Board, move: Point, player: Player): MoveThreat {
  const moveIndex = idx(move.x, move.y)
  const points: number[] = []
  let five = false

  for (const cells of WINDOWS_BY_CELL[moveIndex]!) {
    let own = 0
    let empty = -1
    let blocked = false

    for (const index of cells) {
      const cell = index === moveIndex ? player : board[index]
      if (cell === player) {
        own++
      } else if (cell === 0) {
        if (empty !== -1) {
          blocked = true
          break
        }
        empty = index
      } else {
        blocked = true
        break
      }
    }

    if (blocked) continue
    if (own === WIN_LENGTH) {
      five = true
      break
    }
    if (own === WIN_LENGTH - 1 && empty !== -1 && !points.includes(empty)) points.push(empty)
  }

  return {
    five,
    winningPoints: points.map((index) => ({
      x: index % BOARD_SIZE,
      y: Math.floor(index / BOARD_SIZE),
    })),
  }
}

interface ProofStep {
  readonly player: Player
  readonly move: Point
}

export interface WinProof {
  readonly wins: boolean
  /** 证明成立时的第一步；`requiredFirst` 模式下就是被检查的那一手。 */
  readonly move: Point | null
  /** 最多用几手取胜（奇数）；不成立时为 0。 */
  readonly plies: number
  readonly variation: readonly ProofStep[]
  readonly nodes: number
  /** 触及节点上限时为 true；此时 `wins=false` 只表示「未证明」。 */
  readonly limited: boolean
}

interface SearchState {
  nodes: number
  nodeLimit: number
  limited: boolean
}

function budgetExhausted(state: SearchState): boolean {
  if (state.limited) return true
  if (state.nodes >= state.nodeLimit) {
    state.limited = true
    return true
  }
  return false
}

const FAIL = (state: SearchState): WinProof => ({
  wins: false,
  move: null,
  plies: 0,
  variation: [],
  nodes: state.nodes,
  limited: state.limited,
})

interface Win3Context {
  readonly knownOpponentWinningPoints?: readonly Point[]
}

function winIn3Scan(
  board: Board,
  player: Player,
  state: SearchState,
  requiredFirst: Point | undefined,
  ctx: Win3Context,
): WinProof {
  const opponent = opponentOf(player)

  if (requiredFirst !== undefined) {
    if (!legal(board, requiredFirst)) return FAIL(state)
    state.nodes++
    const threat = threatsThroughMove(board, requiredFirst, player)
    if (threat.five) {
      return {
        wins: true,
        move: requiredFirst,
        plies: 1,
        variation: [{ player, move: requiredFirst }],
        nodes: state.nodes,
        limited: state.limited,
      }
    }
    const oppWins = ctx.knownOpponentWinningPoints ?? winningPoints(board, opponent)
    if (oppWins.some((point) => !samePoint(point, requiredFirst))) return FAIL(state)
    if (threat.winningPoints.length >= 2) {
      const block = threat.winningPoints[0]!
      const finish = threat.winningPoints[1]!
      return {
        wins: true,
        move: requiredFirst,
        plies: 3,
        variation: [
          { player, move: requiredFirst },
          { player: opponent, move: block },
          { player, move: finish },
        ],
        nodes: state.nodes,
        limited: state.limited,
      }
    }
    return FAIL(state)
  }

  const oppWins = ctx.knownOpponentWinningPoints ?? winningPoints(board, opponent)
  if (oppWins.length > 1) {
    // 对手有两个不同的成五点，一次落子最多挡住一个；除非当前方能立即成五（已在调用方处理）。
    return FAIL(state)
  }

  for (const move of relevantPoints(board)) {
    if (budgetExhausted(state)) break
    state.nodes++
    const threat = threatsThroughMove(board, move, player)
    if (threat.five) {
      return {
        wins: true,
        move,
        plies: 1,
        variation: [{ player, move }],
        nodes: state.nodes,
        limited: state.limited,
      }
    }
    if (oppWins.some((point) => !samePoint(point, move))) continue
    if (threat.winningPoints.length >= 2) {
      const block = threat.winningPoints[0]!
      const finish = threat.winningPoints[1]!
      return {
        wins: true,
        move,
        plies: 3,
        variation: [
          { player, move },
          { player: opponent, move: block },
          { player, move: finish },
        ],
        nodes: state.nodes,
        limited: state.limited,
      }
    }
  }

  return FAIL(state)
}

/** 当前方是否存在 3 手内强制胜；给了 `requiredFirst` 就只检查那一手。 */
export function proveWinWithin3(
  board: Board,
  player: Player,
  options: { readonly requiredFirst?: Point; readonly nodeLimit?: number } = {},
): WinProof {
  const state: SearchState = { nodes: 0, nodeLimit: options.nodeLimit ?? 2_000_000, limited: false }

  const immediate = winningPoints(board, player)
  if (immediate.length > 0) {
    const move =
      options.requiredFirst === undefined
        ? immediate[0]
        : immediate.find((point) => samePoint(point, options.requiredFirst!))
    if (move !== undefined) {
      return {
        wins: true,
        move,
        plies: 1,
        variation: [{ player, move }],
        nodes: 0,
        limited: false,
      }
    }
    if (options.requiredFirst !== undefined) {
      return winIn3RequiredSlow(board, player, options.requiredFirst, state)
    }
  }

  return winIn3Scan(board, player, state, options.requiredFirst, {})
}

function winIn3RequiredSlow(
  board: Board,
  player: Player,
  move: Point,
  state: SearchState,
): WinProof {
  if (!legal(board, move)) return FAIL(state)
  const opponent = opponentOf(player)
  const after = withStone(board, move, player)
  if (findWinLine(after, move) !== null) {
    return {
      wins: true,
      move,
      plies: 1,
      variation: [{ player, move }],
      nodes: state.nodes,
      limited: state.limited,
    }
  }
  if (winningPoints(after, opponent).length > 0) return FAIL(state)
  const own = winningPoints(after, player)
  if (own.length >= 2) {
    return {
      wins: true,
      move,
      plies: 3,
      variation: [
        { player, move },
        { player: opponent, move: own[0]! },
        { player, move: own[1]! },
      ],
      nodes: state.nodes,
      limited: state.limited,
    }
  }
  return FAIL(state)
}

function winIn5WithMove(
  board: Board,
  player: Player,
  move: Point,
  state: SearchState,
  oppWinsBefore: readonly Point[],
): WinProof {
  state.nodes++
  const opponent = opponentOf(player)
  if (!legal(board, move)) return FAIL(state)

  const threat = threatsThroughMove(board, move, player)
  if (threat.five) {
    return {
      wins: true,
      move,
      plies: 1,
      variation: [{ player, move }],
      nodes: state.nodes,
      limited: state.limited,
    }
  }

  // 对手在落子前就有成五点：除被这一手占住的那个之外，其余仍然存在。
  const oppWinsAfter = oppWinsBefore.filter((point) => !samePoint(point, move))
  if (oppWinsAfter.length > 0) return FAIL(state)

  const after = withStone(board, move, player)
  const own = threat.winningPoints

  if (own.length >= 2) {
    return {
      wins: true,
      move,
      plies: 3,
      variation: [
        { player, move },
        { player: opponent, move: own[0]! },
        { player, move: own[1]! },
      ],
      nodes: state.nodes,
      limited: state.limited,
    }
  }

  if (own.length === 1) {
    const forcedBlock = own[0]!
    const blockThreat = threatsThroughMove(after, forcedBlock, opponent)
    if (blockThreat.five) return FAIL(state)
    const afterBlock = withStone(after, forcedBlock, opponent)
    // 落子前攻方没有立即成五点；这一手只做出一个成五点且被堵住。
    const child = winIn3Scan(afterBlock, player, state, undefined, {
      knownOpponentWinningPoints: blockThreat.winningPoints,
    })
    if (!child.wins) return FAIL(state)
    return {
      wins: true,
      move,
      plies: 2 + child.plies,
      variation: [
        { player, move },
        { player: opponent, move: forcedBlock },
        ...child.variation,
      ],
      nodes: state.nodes,
      limited: state.limited,
    }
  }

  // 首手没有做出成五点：对手可以任意应手（含下在远处＝弃一手）。
  // 先检查「对手弃一手」：若连这都赢不了，任何应手只会让攻方更难受。
  const passCheck = winIn3Scan(after, player, state, undefined, {
    knownOpponentWinningPoints: oppWinsAfter,
  })
  if (!passCheck.wins) return FAIL(state)

  const replies = relevantPoints(after)
  // 远处的应手等价于弃一手；上面的 passCheck 已经覆盖。其余相关点逐个验证。
  for (const reply of replies) {
    if (budgetExhausted(state)) return FAIL(state)
    state.nodes++
    const replyThreat = threatsThroughMove(after, reply, opponent)
    if (replyThreat.five) return FAIL(state)
    const afterReply = withStone(after, reply, opponent)
    // 多数应手并不破坏弃手时找到的胜着。先在新盘上复核它；若已失效，再完整搜索。
    if (budgetExhausted(state)) return FAIL(state)
    const ctx = { knownOpponentWinningPoints: replyThreat.winningPoints }
    if (passCheck.move !== null && winIn3Scan(afterReply, player, state, passCheck.move, ctx).wins) continue
    if (!winIn3Scan(afterReply, player, state, undefined, ctx).wins) return FAIL(state)
  }

  return {
    wins: true,
    move,
    plies: 5,
    variation: [{ player, move }],
    nodes: state.nodes,
    limited: state.limited,
  }
}

/** 当前方是否存在 5 手内的精确强制胜；给了 `requiredFirst` 就只检查那一手。 */
export function proveWinWithin5(
  board: Board,
  player: Player,
  options: { readonly requiredFirst?: Point; readonly nodeLimit?: number } = {},
): WinProof {
  const state: SearchState = { nodes: 0, nodeLimit: options.nodeLimit ?? 5_000_000, limited: false }
  const opponent = opponentOf(player)

  const immediate = winningPoints(board, player)
  if (immediate.length > 0) {
    const move =
      options.requiredFirst === undefined
        ? immediate[0]
        : immediate.find((point) => samePoint(point, options.requiredFirst!))
    if (move !== undefined) {
      return {
        wins: true,
        move,
        plies: 1,
        variation: [{ player, move }],
        nodes: 0,
        limited: false,
      }
    }
    if (options.requiredFirst !== undefined) {
      return winIn5RequiredSlow(board, player, options.requiredFirst, state)
    }
  }

  // 先查 3 手胜：有 3 手胜时直接返回，避免把 3 手胜候选当成普通 5 手候选展开。
  const quick = proveWinWithin3(
    board,
    player,
    options.requiredFirst === undefined
      ? { nodeLimit: state.nodeLimit }
      : { requiredFirst: options.requiredFirst, nodeLimit: state.nodeLimit },
  )
  state.nodes += quick.nodes
  if (quick.limited) {
    state.limited = true
    return FAIL(state)
  }
  if (quick.wins) return quick

  const oppWinsBefore = winningPoints(board, opponent)

  if (options.requiredFirst !== undefined) {
    return winIn5WithMove(board, player, options.requiredFirst, state, oppWinsBefore)
  }

  for (const move of relevantPoints(board)) {
    if (budgetExhausted(state)) break
    const proof = winIn5WithMove(board, player, move, state, oppWinsBefore)
    if (proof.wins) return proof
  }

  return FAIL(state)
}

function winIn5RequiredSlow(
  board: Board,
  player: Player,
  move: Point,
  state: SearchState,
): WinProof {
  // 极少数路径：局面已有立即成五点，却要检查另一手是否也能在 5 手内赢。
  state.nodes++
  if (budgetExhausted(state)) return FAIL(state)
  if (!legal(board, move)) return FAIL(state)
  const opponent = opponentOf(player)
  const after = withStone(board, move, player)
  if (findWinLine(after, move) !== null) {
    return {
      wins: true,
      move,
      plies: 1,
      variation: [{ player, move }],
      nodes: state.nodes,
      limited: state.limited,
    }
  }
  if (winningPoints(after, opponent).length > 0) return FAIL(state)
  const own = winningPoints(after, player)
  if (own.length >= 2) {
    return {
      wins: true,
      move,
      plies: 3,
      variation: [
        { player, move },
        { player: opponent, move: own[0]! },
        { player, move: own[1]! },
      ],
      nodes: state.nodes,
      limited: state.limited,
    }
  }
  if (own.length === 1) {
    const block = own[0]!
    if (findWinLine(withStone(after, block, opponent), block) !== null) return FAIL(state)
    const afterBlock = withStone(after, block, opponent)
    const child = proveWinWithin3(afterBlock, player, {
      nodeLimit: state.nodeLimit - state.nodes,
    })
    state.nodes += child.nodes
    if (child.limited) {
      state.limited = true
      return FAIL(state)
    }
    if (!child.wins) return FAIL(state)
    return {
      wins: true,
      move,
      plies: 2 + child.plies,
      variation: [
        { player, move },
        { player: opponent, move: block },
        ...child.variation,
      ],
      nodes: state.nodes,
      limited: state.limited,
    }
  }

  // 首手没有做出成五点：对手可以弃一手或走任意相关点。
  const pass = proveWinWithin3(after, player, { nodeLimit: state.nodeLimit - state.nodes })
  state.nodes += pass.nodes
  if (pass.limited) {
    state.limited = true
    return FAIL(state)
  }
  if (!pass.wins) return FAIL(state)

  for (const reply of relevantPoints(after)) {
    if (budgetExhausted(state)) return FAIL(state)
    state.nodes++
    const replyBoard = withStone(after, reply, opponent)
    if (findWinLine(replyBoard, reply) !== null) return FAIL(state)
    const child = proveWinWithin3(replyBoard, player, {
      nodeLimit: state.nodeLimit - state.nodes,
    })
    state.nodes += child.nodes
    if (child.limited) {
      state.limited = true
      return FAIL(state)
    }
    if (!child.wins) return FAIL(state)
  }
  return {
    wins: true,
    move,
    plies: 5,
    variation: [{ player, move }],
    nodes: state.nodes,
    limited: state.limited,
  }
}

/** 列出 3 手内所有能强制取胜的首手。 */
export function allWinWithin3Moves(board: Board, player: Player, nodeLimit = 5_000_000): {
  readonly moves: Point[]
  readonly nodes: number
  readonly limited: boolean
} {
  const state: SearchState = { nodes: 0, nodeLimit, limited: false }
  const immediate = winningPoints(board, player)
  const moves: Point[] = [...immediate]

  if (immediate.length > 0) {
    // 已有立即成五时不能只看立即成五点或相关点：远处落子也可能保留双威胁，检查全部空位。
    for (const move of allEmptyPoints(board)) {
      if (budgetExhausted(state)) break
      if (moves.some((point) => samePoint(point, move))) continue
      state.nodes++
      const proof = winIn3RequiredSlow(board, player, move, state)
      if (proof.limited) {
        state.limited = true
        break
      }
      if (proof.wins) moves.push(move)
    }
    return { moves, nodes: state.nodes, limited: state.limited }
  }

  const oppWinsBefore = winningPoints(board, opponentOf(player))
  for (const move of relevantPoints(board)) {
    if (budgetExhausted(state)) break
    state.nodes++
    const threat = threatsThroughMove(board, move, player)
    if (threat.five) {
      moves.push(move)
      continue
    }
    if (oppWinsBefore.some((point) => !samePoint(point, move))) continue
    if (threat.winningPoints.length >= 2) moves.push(move)
  }

  return { moves, nodes: state.nodes, limited: state.limited }
}

/** 列出 5 手内所有能强制取胜的首手（用于多解题目与题库自检）。 */
export function allWinWithin5Moves(board: Board, player: Player, nodeLimit = 20_000_000): {
  readonly moves: Point[]
  readonly nodes: number
  readonly limited: boolean
} {
  const state: SearchState = { nodes: 0, nodeLimit, limited: false }
  const opponent = opponentOf(player)

  const immediate = winningPoints(board, player)
  const moves: Point[] = [...immediate]

  if (immediate.length > 0) {
    for (const move of allEmptyPoints(board)) {
      if (budgetExhausted(state)) break
      if (moves.some((point) => samePoint(point, move))) continue
      const proof = winIn5RequiredSlow(board, player, move, state)
      if (proof.limited) {
        state.limited = true
        break
      }
      if (proof.wins) moves.push(move)
    }
    return { moves, nodes: state.nodes, limited: state.limited }
  }

  const oppWinsBefore = winningPoints(board, opponent)
  // 即使没有现成的成五点，也可能已有两条独立活三；远处让一手仍能在五手内赢。
  for (const move of allEmptyPoints(board)) {
    if (budgetExhausted(state)) break
    const proof = winIn5WithMove(board, player, move, state, oppWinsBefore)
    if (proof.limited) {
      state.limited = true
      break
    }
    if (proof.wins) moves.push(move)
  }

  return { moves, nodes: state.nodes, limited: state.limited }
}

function forcingMoveWins(
  board: Board,
  player: Player,
  move: Point,
  plies: number,
  state: SearchState,
  oppWinsBefore: readonly Point[],
): WinProof {
  state.nodes++
  if (budgetExhausted(state)) return FAIL(state)
  const opponent = opponentOf(player)
  if (plies < 1 || !legal(board, move)) return FAIL(state)

  const threat = threatsThroughMove(board, move, player)
  if (threat.five) {
    return {
      wins: true,
      move,
      plies: 1,
      variation: [{ player, move }],
      nodes: state.nodes,
      limited: state.limited,
    }
  }
  if (plies < 3) return FAIL(state)

  const oppWinsAfter = oppWinsBefore.filter((point) => !samePoint(point, move))
  if (oppWinsAfter.length > 0) return FAIL(state)

  const own = threat.winningPoints
  if (own.length >= 2) {
    return {
      wins: true,
      move,
      plies: 3,
      variation: [
        { player, move },
        { player: opponent, move: own[0]! },
        { player, move: own[1]! },
      ],
      nodes: state.nodes,
      limited: state.limited,
    }
  }
  if (own.length === 0) {
    // 强制模型：每一手都必须做出成五点（四），否则不算连续强制。
    return FAIL(state)
  }

  const forcedBlock = own[0]!
  const after = withStone(board, move, player)
  const blockThreat = threatsThroughMove(after, forcedBlock, opponent)
  if (blockThreat.five) return FAIL(state)
  const afterBlock = withStone(after, forcedBlock, opponent)
  const child = findForcingProof(afterBlock, player, plies - 2, state, null)
  if (!child.wins) return FAIL(state)
  return {
    wins: true,
    move,
    plies: 2 + child.plies,
    variation: [
      { player, move },
      { player: opponent, move: forcedBlock },
      ...child.variation,
    ],
    nodes: state.nodes,
    limited: state.limited,
  }
}

function findForcingProof(
  board: Board,
  player: Player,
  plies: number,
  state: SearchState,
  requiredFirst: Point | null,
): WinProof {
  const immediate = winningPoints(board, player)
  if (immediate.length > 0) {
    const move =
      requiredFirst === null
        ? immediate[0]
        : immediate.find((point) => samePoint(point, requiredFirst))
    if (move !== undefined) {
      return {
        wins: true,
        move,
        plies: 1,
        variation: [{ player, move }],
        nodes: state.nodes,
        limited: state.limited,
      }
    }
  }

  if (plies < 1) return FAIL(state)

  if (requiredFirst !== null) {
    if (!legal(board, requiredFirst)) return FAIL(state)
    if (plies === 1) {
      const threat = threatsThroughMove(board, requiredFirst, player)
      if (!threat.five) return FAIL(state)
      return {
        wins: true,
        move: requiredFirst,
        plies: 1,
        variation: [{ player, move: requiredFirst }],
        nodes: state.nodes,
        limited: state.limited,
      }
    }
    if (immediate.length > 0) {
      // 盘面已有立即成五点但指定首手不是它：不能套用「落子前无立即成五点」的快路径，
      // 用完整的成五点集合重算，避免漏算原有威胁。
      state.nodes++
      if (budgetExhausted(state)) return FAIL(state)
      const opponent = opponentOf(player)
      const after = withStone(board, requiredFirst, player)
      if (findWinLine(after, requiredFirst) !== null) {
        return {
          wins: true,
          move: requiredFirst,
          plies: 1,
          variation: [{ player, move: requiredFirst }],
          nodes: state.nodes,
          limited: state.limited,
        }
      }
      if (winningPoints(after, opponent).length > 0) return FAIL(state)
      const own = winningPoints(after, player)
      if (own.length >= 2) {
        return {
          wins: true,
          move: requiredFirst,
          plies: 3,
          variation: [
            { player, move: requiredFirst },
            { player: opponent, move: own[0]! },
            { player, move: own[1]! },
          ],
          nodes: state.nodes,
          limited: state.limited,
        }
      }
      if (own.length === 1) {
        const block = own[0]!
        if (findWinLine(withStone(after, block, opponent), block) !== null) return FAIL(state)
        const afterBlock = withStone(after, block, opponent)
        const child = findForcingProof(afterBlock, player, plies - 2, state, null)
        if (!child.wins) return FAIL(state)
        return {
          wins: true,
          move: requiredFirst,
          plies: 2 + child.plies,
          variation: [
            { player, move: requiredFirst },
            { player: opponent, move: block },
            ...child.variation,
          ],
          nodes: state.nodes,
          limited: state.limited,
        }
      }
      return FAIL(state)
    }
    const oppWinsBefore = winningPoints(board, opponentOf(player))
    return forcingMoveWins(board, player, requiredFirst, plies, state, oppWinsBefore)
  }

  if (plies === 1) return FAIL(state)

  const oppWinsBefore = winningPoints(board, opponentOf(player))
  for (const move of relevantPoints(board)) {
    if (budgetExhausted(state)) break
    const proof = forcingMoveWins(board, player, move, plies, state, oppWinsBefore)
    if (proof.wins) return proof
  }
  return FAIL(state)
}

/**
 * 连续冲四模型（VCF / 四三链）内的精确证明。
 *
 * 与 `proveWinWithin5` 的区别：这里要求攻方**每一手都做出成五点**（至少一个
 * 立即成五点），守方因此只有唯一应手（成五点有多个时守方挡不完，直接判胜）。
 * 模型外的杀型（例如双活三、需要活三逼应的 VCT）可能证不出来——返回 `false`
 * 只表示「在这个模型与这个层数内没有强制胜」，不是「局面没有必胜」。
 */
export function proveForcingWin(
  board: Board,
  player: Player,
  options: { readonly maxPlies: number; readonly requiredFirst?: Point; readonly nodeLimit?: number },
): WinProof {
  if (options.maxPlies < 1 || options.maxPlies % 2 === 0) {
    throw new Error(`maxPlies 必须是正奇数，收到 ${options.maxPlies}`)
  }
  const state: SearchState = { nodes: 0, nodeLimit: options.nodeLimit ?? 2_000_000, limited: false }
  return findForcingProof(board, player, options.maxPlies, state, options.requiredFirst ?? null)
}

/** 列出连续冲四模型内所有可取胜的首手。 */
export function allForcingWinMoves(
  board: Board,
  player: Player,
  maxPlies: number,
  nodeLimit = 10_000_000,
): { readonly moves: Point[]; readonly nodes: number; readonly limited: boolean } {
  if (maxPlies < 1 || maxPlies % 2 === 0) {
    throw new Error(`maxPlies 必须是正奇数，收到 ${maxPlies}`)
  }
  const state: SearchState = { nodes: 0, nodeLimit, limited: false }
  const moves: Point[] = []

  const immediate = winningPoints(board, player)
  moves.push(...immediate)

  if (immediate.length > 0) {
    for (const move of allEmptyPoints(board)) {
      if (budgetExhausted(state)) break
      if (moves.some((point) => samePoint(point, move))) continue
      const proof = findForcingProof(board, player, maxPlies, state, move)
      if (proof.limited) {
        state.limited = true
        break
      }
      if (proof.wins) moves.push(move)
    }
    return { moves, nodes: state.nodes, limited: state.limited }
  }

  const oppWinsBefore = winningPoints(board, opponentOf(player))
  for (const move of relevantPoints(board)) {
    if (budgetExhausted(state)) break
    const proof = forcingMoveWins(board, player, move, maxPlies, state, oppWinsBefore)
    if (proof.limited) {
      state.limited = true
      break
    }
    if (proof.wins) moves.push(move)
  }

  return { moves, nodes: state.nodes, limited: state.limited }
}

export interface DefenseResult {
  /** 合法且能阻止对手在给定层数内强制取胜的着法（可能为空＝必败或证明边界不足）。 */
  readonly accepted: Point[]
  /** 对手存在至少一条被证明的取胜线。 */
  readonly opponentHasWin: boolean
  readonly opponentProof: WinProof | null
  readonly nodes: number
  readonly limited: boolean
}

/**
 * 「不让对手在 `maxPlies` 内强制取胜」的防守着法集合。
 *
 * 只用于 3 或 5 手（精确模型）。逐个检查全部空位，因此远处的「弃一手」也算在内。
 */
export function findDefenseMoves(
  board: Board,
  player: Player,
  maxPlies: 3 | 5,
  nodeLimit = 20_000_000,
): DefenseResult {
  const opponent = opponentOf(player)
  const state: SearchState = { nodes: 0, nodeLimit, limited: false }

  const currentProof =
    maxPlies === 3
      ? proveWinWithin3(board, opponent, { nodeLimit })
      : proveWinWithin5(board, opponent, { nodeLimit })
  state.nodes += currentProof.nodes
  if (currentProof.limited) state.limited = true
  const accepted: Point[] = []

  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      const move = { x, y }
      if (board[idx(x, y)] !== 0) continue
      if (budgetExhausted(state)) break
      const after = withStone(board, move, player)
      if (findWinLine(after, move) !== null) {
        // 当前方能直接成五，当然比「阻止对手」更好；本函数只用于没有立即胜的防守题。
        accepted.push(move)
        continue
      }
      const proof =
        maxPlies === 3
          ? proveWinWithin3(after, opponent, { nodeLimit: nodeLimit - state.nodes })
          : proveWinWithin5(after, opponent, { nodeLimit: nodeLimit - state.nodes })
      state.nodes += proof.nodes
      if (proof.limited) {
        state.limited = true
        break
      }
      if (!proof.wins) accepted.push(move)
    }
    if (state.limited) break
  }

  return {
    accepted,
    opponentHasWin: currentProof.wins,
    opponentProof: currentProof.wins ? currentProof : null,
    nodes: state.nodes,
    limited: state.limited,
  }
}

export interface DefenseProfile {
  readonly legal: boolean
  readonly blocksImmediateThreats: number
  readonly opponentImmediateThreats: number
  readonly createsOwnImmediateThreat: boolean
  readonly createsOwnFive: boolean
  readonly classification: 'blocks-threat' | 'counter-threat' | 'unrelated' | 'illegal'
}

/** 必败局面的「防守画像」：只作诊断，不计正式正确率。 */
export function defenseProfile(board: Board, player: Player, move: Point | null): DefenseProfile {
  const opponent = opponentOf(player)
  const threats = winningPoints(board, opponent)
  if (move === null || !legal(board, move)) {
    return {
      legal: false,
      blocksImmediateThreats: 0,
      opponentImmediateThreats: threats.length,
      createsOwnImmediateThreat: false,
      createsOwnFive: false,
      classification: 'illegal',
    }
  }
  const blocks = threats.filter((point) => samePoint(point, move)).length
  const after = withStone(board, move, player)
  const wins = findWinLine(after, move) !== null
  const ownThreat = winningPoints(after, player).length > 0
  const classification: DefenseProfile['classification'] = wins
    ? 'counter-threat'
    : blocks > 0
      ? 'blocks-threat'
      : ownThreat
        ? 'counter-threat'
        : 'unrelated'
  return {
    legal: true,
    blocksImmediateThreats: blocks,
    opponentImmediateThreats: threats.length,
    createsOwnImmediateThreat: ownThreat,
    createsOwnFive: wins,
    classification,
  }
}
