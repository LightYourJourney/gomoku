import { createBoard, idx, opponentOf } from './board'
import { findWinLine, isBoardFull, validateMove } from './rules'
import {
  BLACK,
  type Board,
  type GameStatus,
  type MoveError,
  type Player,
  type Point,
} from './types'

export interface GameState {
  readonly board: Board
  /** 手顺。索引 i 即第 i+1 手。 */
  readonly moves: readonly Point[]
  readonly firstPlayer: Player
  /** 轮到谁。对局结束后表示「若还能下则该谁下」。 */
  readonly current: Player
  readonly status: GameStatus
  readonly winner: Player | null
  readonly winLine: readonly Point[] | null
  readonly lastMove: Point | null
  /**
   * 局面版本，等于实际生效的手数。
   * AI 请求带上它，主线程据此作废过期响应。
   */
  readonly version: number
}

export type MoveOutcome =
  | { readonly ok: true; readonly state: GameState }
  | { readonly ok: false; readonly error: MoveError }

/**
 * 从手顺从零重建局面。
 *
 * 这是唯一构造 GameState 的路径：落子与悔棋都委托给它，因此不存在
 * 「棋盘与手顺不同步」这类只有增量维护才会有的 bug。
 * 遇到非法手顺（越界 / 重复落子）即停止，忽略其余。
 */
export function replay(moves: readonly Point[], firstPlayer: Player = BLACK): GameState {
  const board = createBoard()
  let current = firstPlayer
  let status: GameStatus = 'playing'
  let winner: Player | null = null
  let winLine: readonly Point[] | null = null
  let lastMove: Point | null = null
  let played = 0

  for (const move of moves) {
    if (status !== 'playing') break
    if (validateMove(board, move) !== null) break

    board[idx(move.x, move.y)] = current
    lastMove = move
    played++

    const line = findWinLine(board, move)
    if (line !== null) {
      // 先判胜、再判和：最后一手既连成五子又把棋盘填满时，赢就是赢。
      status = 'won'
      winner = current
      winLine = line
    } else if (isBoardFull(board)) {
      status = 'draw'
    }

    current = opponentOf(current)
  }

  return {
    board,
    moves: moves.slice(0, played),
    firstPlayer,
    current,
    status,
    winner,
    winLine,
    lastMove,
    version: played,
  }
}

export type StrictReplay =
  | { readonly ok: true; readonly state: GameState }
  | { readonly ok: false; readonly failedAt: number; readonly error: MoveError }

/**
 * 严格重放：整条手顺都合法才算成功；否则说清**第几手**（0-based）、**为什么**不行。
 *
 * `replay` 遇到非法手会停下并丢掉其余——那是给恢复本地存档用的宽松语义。导入、棋谱库、
 * 分支、局面来源这些地方要的是相反的语义：截断了就是坏数据。它们以前各自写
 * `state.moves.length !== moves.length`，现在都用这一个。
 *
 * 用 `replay` 实现，不另写一遍重放循环：两者对「哪一手合法」永远是同一个答案。
 */
export function replayStrict(moves: readonly Point[], firstPlayer: Player = BLACK): StrictReplay {
  const state = replay(moves, firstPlayer)
  const failedAt = state.moves.length
  if (failedAt === moves.length) return { ok: true, state }
  if (state.status !== 'playing') return { ok: false, failedAt, error: 'game_over' }
  // replay 只在两种情况下停：对局已结束（上一行）或这一手落不下去——所以这里必然有错误
  return { ok: false, failedAt, error: validateMove(state.board, moves[failedAt]!)! }
}

/** 棋谱记着的认输方叠加到重放出的局面上；`null` 原样返回。已终局的局面不受影响（同 `resign`）。 */
export function withResignation(state: GameState, resignedBy: Player | null): GameState {
  return resignedBy === null ? state : resign(state, resignedBy)
}

export function createGame(firstPlayer: Player = BLACK): GameState {
  return replay([], firstPlayer)
}

export function applyMove(state: GameState, point: Point): MoveOutcome {
  if (state.status !== 'playing') return { ok: false, error: 'game_over' }

  const error = validateMove(state.board, point)
  if (error !== null) return { ok: false, error }

  return { ok: true, state: replay([...state.moves, point], state.firstPlayer) }
}

/** 撤销最近 plies 手。超出已有手数时回到空盘。 */
export function undo(state: GameState, plies = 1): GameState {
  if (!Number.isInteger(plies) || plies <= 0) return state
  const keep = Math.max(0, state.moves.length - plies)
  if (keep === state.moves.length) return state
  return replay(state.moves.slice(0, keep), state.firstPlayer)
}

export function resign(state: GameState, player: Player): GameState {
  if (state.status !== 'playing') return state

  const next: GameState = {
    ...state,
    status: 'resigned',
    winner: opponentOf(player),
  }
  return next
}

/**
 * 认输的一方。`null` 表示这局不是认输结束的。
 *
 * 手顺能还原出胜负与和棋，唯独还原不出**谁认输**（`resign` 只存了赢家）——
 * 所以凡是要把一局交出去的地方（本地存档、棋谱库）都得单独带这个字段。
 * 两处必须用同一个判据推导：各写一遍的话，同一局在两条通道里会记出不同的认输方。
 */
export function resignerOf(game: GameState): Player | null {
  return game.status === 'resigned' && game.winner !== null ? opponentOf(game.winner) : null
}

/** 第 index 手（0-based）由谁落子。 */
export function moverAt(index: number, firstPlayer: Player): Player {
  return index % 2 === 0 ? firstPlayer : opponentOf(firstPlayer)
}
