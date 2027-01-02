import { opponentOf } from '../core/board'
import { findWinLine } from '../core/rules'
import type { Board, Player, Point } from '../core/types'
import { solveMove } from './hints'
import type { PuzzleGoal } from './types'
import { applyToBoard, winningPoints } from './verify'

/**
 * 连续冲四的「一手手走完」：攻、守、攻……
 *
 * `line` 一律从攻方第一手起、攻守交替；守方挡在攻方能成五的第一个点上。
 */

/** 攻方已经走对 done 手之后，这一步要做到什么。每一个来回用掉两手，只剩一手时就是成五。 */
export function goalAfter(goal: PuzzleGoal, done: number): PuzzleGoal {
  if (goal.kind !== 'forcedWin') return goal
  const left = goal.maxPlies - 2 * done
  return left >= 3 ? { kind: 'forcedWin', maxPlies: left } : { kind: 'win' }
}

/** 从题面起，把已经站住的着法（攻、守、攻……）依次落下。 */
export function boardAfter(base: Board, line: readonly Point[], first: Player): Board {
  return line.reduce(
    (board, move, index) => applyToBoard(board, move, index % 2 === 0 ? first : opponentOf(first)),
    base,
  )
}

/** 引擎走给你看的完整一条：攻、守、攻……最后一手成五。走不通返回 null。 */
export function solutionLine(
  base: Board,
  player: Player,
  goal: PuzzleGoal,
  now: () => number,
): readonly Point[] | null {
  const line: Point[] = []
  // `goalAfter` 最后收到 `win`：那一步要么成五收尾，要么 `solveMove` 无解，循环一定停。
  for (let done = 0; ; done++) {
    const board = boardAfter(base, line, player)
    const move = solveMove(board, player, goalAfter(goal, done), now)
    if (move === null) return null

    const after = applyToBoard(board, move, player)
    line.push(move)
    if (findWinLine(after, move) !== null) return line

    const block = winningPoints(after, player)[0]
    if (block === undefined) return null
    line.push(block)
  }
}
