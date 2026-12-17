import { describe, expect, it } from 'vitest'
import { pointFromIdx } from '../core/board'
import { replayStrict } from '../core/game'
import { findWinLine } from '../core/rules'
import { BLACK, BOARD_SIZE, WHITE, type Board, type Player, type Point } from '../core/types'
import { formatPoint } from '../lib/coords'
import { boardFromLines } from '../test/board-fixtures'
import { DIFFICULTY_PARAMS } from './difficulty'
import { WIN_SCORE } from './evaluate'
import { createIncrementalEvaluator } from './incrementalEvaluate'
import { chooseMove, orderRootCandidates, searchBoard, searchOptionsFor, settleLeaf } from './search'

// 复现盘面用实际合法手顺，不拿搜索分数当胜负判据。
function point(move: string): Point {
  return { x: move.charCodeAt(0) - 65, y: BOARD_SIZE - Number(move.slice(1)) }
}

function position(moves: string, first: Player = BLACK): Board {
  const result = replayStrict(moves.split(' ').map(point), first)
  if (!result.ok || result.state.status !== 'playing') throw new Error('无效的测试局面')
  return result.state.board
}

// 逐格试落并调用规则层，独立检查强制链上的成五点。
function wins(moves: string, player: Player): string[] {
  const board = position(moves)
  const result: string[] = []
  board.forEach((cell, index) => {
    if (cell !== 0) return
    board[index] = player
    const move = pointFromIdx(index)
    if (findWinLine(board, move)) result.push(formatPoint(move))
    board[index] = 0
  })
  return result
}

const RACE = 'B10 A10 C10 F13 D10 F12 E11 F11 E9 K15 J5 L15 K5 M15 L5 K13 A15 L13 O8 M13 A6 K11 A1 L11 B3 M11 G2 G12 D2 H13'
const FIVE = 'B10 A10 C10 J5 D10 K5 E11 L5 E9 J10 A1 K10 B3 L10'
const SEVEN = 'A15 E12 E13 E11 A9 C10 B9 E10 C9 G9 F8 D8 H8 J8 I8 C7 F7 D7 E6 G7 H6 D6 I6 G5'
const clock = () => 0

describe('必防、双成五点和四三有不同的确定性', () => {
  it('I5、M5 都是三手胜，四三 E10 却让白 F10 挡住并反先', () => {
    expect(wins(RACE, WHITE)).toEqual([])
    expect(wins(RACE + ' I5', BLACK)).toEqual(['H5', 'M5'])
    expect(wins(RACE + ' M5', BLACK)).toEqual(['I5', 'N5'])
    expect(wins(RACE + ' E10', BLACK)).toEqual(['F10'])
    expect(wins(RACE + ' E10 F10', WHITE)).toEqual(['F14', 'F9'])
  })

  it.each([BLACK, WHITE])('轮到 %i：仅保留一个候选时，上一轮四三也不能挤掉双胜或必防', (player) => {
    const kept = orderRootCandidates(position(RACE, player), player, 1, point('E10'))
    expect(kept).toHaveLength(1)
    expect(['I5', 'M5']).toContain(formatPoint(kept[0]!))
    const blocked = position(RACE + ' O15 N15', player)
    expect(orderRootCandidates(blocked, player, 1, point('I5'))).toEqual([point('J15')])
  })

  it.each(['beginner', 'easy'] as const)('%s 不漏三手胜', (difficulty) => {
    const options = searchOptionsFor(DIFFICULTY_PARAMS[difficulty])
    const board = position(RACE)
    const full = searchBoard(board, BLACK, options, clock)
    expect(['I5', 'M5']).toContain(formatPoint(full.move!))
    expect(full.depth).toBe(options.maxDepth)
    expect(full.score).toBe(WIN_SCORE - 2)
  })

  it.each(['beginner', 'easy'] as const)('%s 零预算兜底不先取四三', (difficulty) => {
    const options = searchOptionsFor(DIFFICULTY_PARAMS[difficulty], { budgetMs: 0 })
    const fallback = searchBoard(position(RACE), BLACK, options, clock)
    expect(fallback.reason).toBe('timeout')
    expect(fallback.depth).toBe(0)
    expect(['I5', 'M5']).toContain(formatPoint(fallback.move!))
  })
})

describe('提示按首着验证强制胜，而不是看静态棋型或搜索分值', () => {
  it('五手胜：白只有 F10，不能反击；反之黑去堵 I10、M10 都会被反杀', () => {
    expect(wins(FIVE + ' E10', BLACK)).toEqual(['F10'])
    expect(wins(FIVE + ' E10', WHITE)).toEqual([])
    expect(wins(FIVE + ' E10 F10', WHITE)).toEqual([])
    expect(wins(FIVE + ' E10 F10 E8', BLACK)).toEqual(['E12', 'E7'])
    for (const alternative of ['I10', 'M10']) {
      expect(wins(FIVE + ' ' + alternative + ' I5', WHITE)).toEqual(['H5', 'M5'])
    }
  })

  it.each(['beginner', 'easy'] as const)('%s 的真实提示只列五手胜 E10，不把防点也推荐成胜着', (difficulty) => {
    const board = position(FIVE)
    const before = board.slice()
    const hint = chooseMove({
      requestId: 1, gameVersion: 14, board, player: BLACK, difficulty, purpose: 'hint', budgetMs: 800,
    })
    expect(hint.reason).toBe('search')
    expect(hint.confidence).toBe('complete')
    expect(hint.urgency).toBe('win')
    expect(hint.candidates.map((c) => formatPoint(c.move))).toEqual(['E10'])
    expect(board).toEqual(before)
  })

  it('关掉威胁叶子结算仍可单独复核胜着；不改变落子路径、分值和节点', () => {
    const board = position(FIVE)
    const options = searchOptionsFor(DIFFICULTY_PARAMS.beginner, { threatEval: false })
    const play = searchBoard(board, BLACK, options, clock)
    const hint = searchBoard(board, BLACK, { ...options, diagnostics: true }, clock)
    expect(play.urgency).toBe('normal')
    expect(play.score).toBeLessThan(0)
    expect(hint.move).toEqual(play.move)
    expect(hint.score).toBe(play.score)
    expect(hint.nodes).toBe(play.nodes)
    expect(hint.urgency).toBe('win')
    expect(hint.candidates.map((c) => formatPoint(c.move))).toEqual(['E10'])
  })

  it('白 F10 能反先时，形同四三不能标胜；时间用尽不启动额外算杀', () => {
    const options = searchOptionsFor(DIFFICULTY_PARAMS.beginner, { diagnostics: true })
    const bait = position('B10 A10 C10 F13 D10 F12 E11 F11 E9 J10 A1 K10 B3 L10')
    const losing = searchBoard(bait, BLACK, { ...options, width: 1 }, clock)
    expect(losing.move).toEqual(point('E10'))
    expect(losing.urgency).toBe('danger')
    const timeout = searchBoard(position(FIVE), BLACK, { ...options, budgetMs: 0 }, clock)
    expect(timeout.move).toEqual(point('E10'))
    expect(timeout.reason).toBe('timeout')
    expect(timeout.urgency).toBe('danger')
  })
})

describe('四步强制应手上限不遮蔽已摆在盘上的双胜', () => {
  it('只禁止新的递归，仍先判己方立即成五，再判对手双胜', () => {
    for (const [row, expected] of [['..WWWW...', -(WIN_SCORE - 6)], ['..WWWW...BBBB.', WIN_SCORE - 5]] as const) {
      const board = boardFromLines([row])
      const evaluator = createIncrementalEvaluator(board)
      expect(settleLeaf(board, BLACK, 5, { evaluator }, 0)).toBe(expected)
      expect(evaluator.depth).toBe(0)
    }
  })

  it('入门档走 D9，经 E9 E8 G8 G6 后有两个成五点，而非 F6', () => {
    expect(wins(SEVEN + ' D9 E9 E8 G8 G6', BLACK)).toEqual(['F6', 'H5'])
    expect(wins(SEVEN + ' F6 G6 G8 E8 E9 D9', WHITE)).toEqual(['D10', 'D5'])
    const options = searchOptionsFor(DIFFICULTY_PARAMS.beginner, { diagnostics: true })
    const result = searchBoard(position(SEVEN), BLACK, options, clock)
    expect(result.move).toEqual(point('D9'))
    expect(result.score).toBe(WIN_SCORE - 6)
    expect(result.urgency).toBe('win')
  })
})
