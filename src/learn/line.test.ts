import { describe, expect, it } from 'vitest'
import { BLACK, WHITE } from '../core/types'
import { idx } from '../core/board'
import { parseBoardLines } from '../lib/board-lines'
import { boardAfter, goalAfter, solutionLine } from './line'
import { FOUR_THREE } from './positions'

const NOW = Date.now

describe('goalAfter', () => {
  it('每走对一手，允许的手数减 2，减到一手时目标就是连成五子', () => {
    const goal = { kind: 'forcedWin', maxPlies: 7 } as const
    expect(goalAfter(goal, 0)).toEqual(goal)
    expect(goalAfter(goal, 1)).toEqual({ kind: 'forcedWin', maxPlies: 5 })
    expect(goalAfter(goal, 2)).toEqual({ kind: 'forcedWin', maxPlies: 3 })
    expect(goalAfter(goal, 3)).toEqual({ kind: 'win' })
  })

  it('其他目标原样返回', () => {
    expect(goalAfter({ kind: 'blockFive' }, 0)).toEqual({ kind: 'blockFive' })
  })
})

describe('boardAfter', () => {
  it('攻守交替落下，不改原盘', () => {
    const base = parseBoardLines(FOUR_THREE.lines)
    const copy = base.slice()
    const board = boardAfter(base, [{ x: 0, y: 14 }, { x: 1, y: 14 }, { x: 2, y: 14 }], BLACK)
    expect([0, 1, 2].map((x) => board[idx(x, 14)])).toEqual([BLACK, WHITE, BLACK])
    expect(base).toEqual(copy)
    expect(base[idx(0, 14)]).toBe(0)
  })
})

describe('solutionLine', () => {
  const base = parseBoardLines(FOUR_THREE.lines)

  it('攻、守、攻……最后一手成五', () => {
    const line = solutionLine(base, BLACK, { kind: 'forcedWin', maxPlies: 5 }, NOW)
    expect(line).toHaveLength(5)
  })

  it('走不通返回 null', () => {
    expect(solutionLine(base, BLACK, { kind: 'win' }, NOW)).toBeNull()
  })
})
