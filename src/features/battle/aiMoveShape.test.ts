import { describe, expect, it } from 'vitest'
import { BLACK, WHITE, type Point } from '../../core/types'
import { aiMoveShape } from './aiMoveShape'

const p = (x: number, y: number): Point => ({ x, y })

describe('aiMoveShape —— AI 这一手落子前的攻防棋型', () => {
  it('AI 做出活三：进攻是活三，对方在这点没有威胁', () => {
    // 黑散在最左列，白（AI）在 y=7 上连出 F8 G8 H8
    const moves = [p(0, 0), p(5, 7), p(0, 2), p(6, 7), p(0, 4), p(7, 7)]

    expect(aiMoveShape(moves, BLACK, p(7, 7))).toEqual({ attack: 'openThree', defense: 'none' })
  })

  it('AI 挡住对方的冲四：防守是冲四', () => {
    // 黑 E8 F8 G8 三连，左端 D8 已被白堵；白（AI）落 H8 堵右端——黑在 H8 本来能成冲四
    const moves = [p(4, 7), p(3, 7), p(5, 7), p(0, 0), p(6, 7), p(7, 7)]

    expect(aiMoveShape(moves, BLACK, p(7, 7))).toEqual({ attack: 'none', defense: 'four' })
  })

  it('用的是落子「之前」的盘面：这一手自己不算进它挡住的棋型里', () => {
    // 黑四连 D8..G8 两端都空：白（AI）堵 H8，黑在 H8 本来是成五
    const moves = [p(3, 7), p(0, 0), p(4, 7), p(0, 2), p(5, 7), p(0, 4), p(6, 7), p(7, 7)]

    expect(aiMoveShape(moves, BLACK, p(7, 7))?.defense).toBe('five')
  })

  it('AI 执黑（先手）时按手顺奇偶判出是黑方落的这一手', () => {
    // AI 是黑、第一手就落在 (7,7)：此前盘面为空，攻防都没有棋型
    expect(aiMoveShape([p(7, 7)], BLACK, p(7, 7))).toEqual({ attack: 'none', defense: 'none' })
  })

  it('白先开局时第一手属于白方', () => {
    // 白先：W(5,7) B(0,0) W(6,7) B(0,2) W(7,7)——第 5 手仍是白，做出活三
    const moves = [p(5, 7), p(0, 0), p(6, 7), p(0, 2), p(7, 7)]

    expect(aiMoveShape(moves, WHITE, p(7, 7))).toEqual({ attack: 'openThree', defense: 'none' })
  })

  it('手顺里找不到那一手就返回 null', () => {
    expect(aiMoveShape([p(7, 7), p(8, 8)], BLACK, p(1, 1))).toBeNull()
    expect(aiMoveShape([], BLACK, p(7, 7))).toBeNull()
  })

  it('手顺本身在那一手之前就走不通（重复落子）时返回 null，不拿错位的盘面去算', () => {
    // 第二手重复了第一手：重放在那里就停了，之后的手顺属于哪一方已经对不上
    expect(aiMoveShape([p(7, 7), p(7, 7), p(8, 8)], BLACK, p(8, 8))).toBeNull()
  })
})
