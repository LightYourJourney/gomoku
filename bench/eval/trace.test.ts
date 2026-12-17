import { describe, expect, it } from 'vitest'
import { DIFFICULTY_PARAMS } from '../../src/ai/difficulty'
import { orderRootCandidates, searchOptionsFor } from '../../src/ai/search'
import { replayStrict } from '../../src/core/game'
import { BLACK, BOARD_SIZE } from '../../src/core/types'
import { verifyTraceMatchesProduction } from '../profile/phase13b2-trace'
import { probeRootRanking } from './phase13b1'

const fork = 'B10 A10 C10 F13 D10 F12 E11 F11 E9 K15 J5 L15 K5 M15 L5 K13 A15 L13 O8 M13 A6 K11 A1 L11 B3 M11 G2 G12 D2 H13'
const capped = 'A15 E12 E13 E11 A9 C10 B9 E10 C9 G9 F8 D8 H8 J8 I8 C7 F7 D7 E6 G7 H6 D6 I6 G5'

function boardOf(sequence: string) {
  const moves = sequence.split(' ').map((move) => ({
    x: move.charCodeAt(0) - 65,
    y: BOARD_SIZE - Number(move.slice(1)),
  }))
  const result = replayStrict(moves, BLACK)
  if (!result.ok) throw new Error('测试局面必须是合法手顺')
  return result.state.board
}

describe('战术截断与强制链探针跟随生产逻辑', () => {
  it('四三不会占用唯一的双胜保护位', () => {
    const board = boardOf(fork)
    const probe = probeRootRanking(board, BLACK, 1, ['8,10', '12,10'])
    expect(probe.targetPriority).toBe(2)
    expect(probe.retainedAfterTruncation).toBe(true)
    expect(orderRootCandidates(board, BLACK, 1, null)[0]).toEqual({ x: 8, y: 10 })
  })

  it.each([fork, capped])('静态叶子对照组：跟踪器结果与生产逐字段一致（%s）', (moves) => {
    const options = searchOptionsFor(DIFFICULTY_PARAMS.beginner, { threatEval: false })
    const result = verifyTraceMatchesProduction(boardOf(moves), BLACK, options)
    expect(result.trace).toEqual(result.production)
  })
})
