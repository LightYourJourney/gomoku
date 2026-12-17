import { describe, expect, it } from 'vitest'
import { EVAL_OPENINGS, openingClass, openingHasEarlyForce, openingStateOf, randomOpenings } from './openings'

describe('Phase 13A 开局集', () => {
  it('id 唯一，所有开局合法且未分胜负', () => {
    const ids = EVAL_OPENINGS.map((opening) => opening.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(EVAL_OPENINGS.map(openingClass)).size).toBe(ids.length)
    for (const opening of EVAL_OPENINGS) {
      const state = openingStateOf(opening)
      expect(state.status).toBe('playing')
      expect(state.moves).toHaveLength(opening.moves.length)
    }
  })

  it('没有任何开局对任一方存在 3 手、连续冲四 5 手或精确 5 手强制胜', () => {
    for (const opening of EVAL_OPENINGS) {
      expect(openingHasEarlyForce(opening), `${opening.id} 存在早期强制胜`).toBeNull()
    }
  })

  it('覆盖多种手数与白棋应手，包含非天元首手', () => {
    expect(EVAL_OPENINGS.length).toBeGreaterThanOrEqual(12)
    expect(EVAL_OPENINGS.some((opening) => opening.moves[0]!.x !== 7 || opening.moves[0]!.y !== 7)).toBe(true)
    const lengths = new Set(EVAL_OPENINGS.map((opening) => opening.moves.length))
    expect([...lengths].sort()).toEqual([2, 4, 6])
    const replies = new Set(
      EVAL_OPENINGS.filter((opening) => opening.moves.length === 2).map(
        (opening) => `${opening.moves[1]!.x},${opening.moves[1]!.y}`,
      ),
    )
    expect(replies.size).toBeGreaterThanOrEqual(4)
  })

  it('两手开局按棋盘对称类去重，随机补充也不重复既选样本', () => {
    const twoPly = EVAL_OPENINGS.filter(({ moves }) => moves.length === 2 && moves[0]!.x === 7 && moves[0]!.y === 7)
    const generated = randomOpenings(0, 12, 2, twoPly)
    expect(generated).toHaveLength(12)
    const classes = [...twoPly, ...generated].map(({ moves }) => {
      const reply = moves[1]!
      return [Math.abs(reply.x - 7), Math.abs(reply.y - 7)].sort().join(',')
    })
    expect(new Set(classes).size).toBe(classes.length)
    expect(() => randomOpenings(0, 36, 2)).toThrow(/35/)
  })

  it('随机开局由种子完全复现，且每条都合法、无早期强制胜', () => {
    const first = randomOpenings(20261216, 3, 4)
    const second = randomOpenings(20261216, 3, 4)
    expect(second).toEqual(first)
    expect(first).toHaveLength(3)
    for (const opening of first) {
      expect(opening.moves).toHaveLength(4)
      const state = openingStateOf(opening)
      expect(state.status).toBe('playing')
      expect(openingHasEarlyForce(opening)).toBeNull()
    }
    expect(() => randomOpenings(1, 1, 3)).toThrow()
    expect(() => randomOpenings(1, 0, 4)).toThrow()
  })
})
