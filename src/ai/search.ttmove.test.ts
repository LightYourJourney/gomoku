import { describe, expect, it, vi } from 'vitest'
import { BLACK, WHITE } from '../core/types'
import { boardFromLines } from '../test/board-fixtures'
import { DIFFICULTY_PARAMS } from './difficulty'
import type { TtEntry, ZobristKey } from './transposition'

/*
 * 2026-12-08 第八次全量审查：`probe` 深度不足即返回 null，内部节点于是拿不到上一轮迭代的最佳着法，
 * 「置换表着法优先」跨迭代从没起过作用。深度不足时只把着法交给排序——分数与界一概不用。
 *
 * 对照做法：同一份搜索代码，让 `moveFor` 只交出刚才 `probe` 命中的条目的着法，就是改前的行为。
 */
let handOutMoves = true

vi.mock('./transposition', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./transposition')>()
  return {
    ...actual,
    createTranspositionTable() {
      const table = actual.createTranspositionTable()
      // `negamax` 里 `probe` 与 `moveFor` 紧挨着调用同一个键
      let hit: TtEntry | null = null
      return {
        probe: (key: ZobristKey, depth: number) => (hit = table.probe(key, depth)),
        moveFor: (key: ZobristKey) => (handOutMoves ? table.moveFor(key) : (hit?.move ?? null)),
        store: table.store,
        get size() {
          return table.size
        },
        clear: () => table.clear(),
      }
    },
  }
})

const { searchBoard, searchOptionsFor } = await import('./search')

describe('置换表 —— 深度不足的条目只交出着法', () => {
  const POSITIONS = [
    [
      '中盘',
      WHITE,
      boardFromLines([
        '...............',
        '...............',
        '...............',
        '...............',
        '......WB.......',
        '.....BWB.......',
        '......BW.......',
        '.......B.......',
      ]),
    ],
    [
      '安静中盘',
      BLACK,
      boardFromLines([
        '...............',
        '...............',
        '...............',
        '.......W.......',
        '.......B.......',
        '.....B.....W...',
        '......WB.......',
        '....W.B.B......',
        '.......W.......',
      ]),
    ],
  ] as const

  const options = {
    ...searchOptionsFor(DIFFICULTY_PARAMS.hard, { budgetMs: 1_000_000_000 }),
    maxDepth: 4,
  }
  const run = (on: boolean, player: typeof BLACK | typeof WHITE, board: Parameters<typeof searchBoard>[0]) => {
    handOutMoves = on
    return searchBoard(board, player, options, () => 0)
  }

  it.each(POSITIONS)('%s：选点与分数不变', (_name, player, board) => {
    const without = run(false, player, board)
    const withMoves = run(true, player, board)

    expect(withMoves.move).toEqual(without.move)
    expect(withMoves.score).toBe(without.score)
  })

  // 单个局面不保证更少（「中盘」这一例是 850 → 878）：表着法排到最前会挤掉宽度截断里的另一手，
  // 搜的不再是同一棵树。合起来看才是省的（两例合计 1995 → 1738）。
  it('合计节点更少', () => {
    const total = (on: boolean) =>
      POSITIONS.reduce((sum, [, player, board]) => sum + run(on, player, board).nodes, 0)

    expect(total(true)).toBeLessThan(total(false))
  })
})
