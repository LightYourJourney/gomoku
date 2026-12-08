import { describe, expect, it, vi } from 'vitest'
import { WHITE } from '../core/types'
import { boardFromLines } from '../test/board-fixtures'
import type { TtEntry, ZobristKey } from './transposition'

/*
 * 2026-12-01 全量审查：节点从置换表拿到下界、把 alpha 抬高之后，存表的边界类型仍按**抬高前**的
 * alpha 判——`原 alpha < best ≤ 抬高后的 alpha` 时，这个值只是上界，却被存成 exact，
 * 以后同一局面同一深度查表就把上界当精确值用。
 *
 * 做法：让第一个子节点（根下第一手，窗口是 (-∞, +∞)）第一次查表时拿到一个很高的下界，
 * 它的真实最好值一定低于这个下界，存回去的只能是上界。
 */
const injected = 400_000
const stores: { key: ZobristKey; entry: TtEntry }[] = []
let target: ZobristKey | null = null

vi.mock('./transposition', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./transposition')>()
  return {
    ...actual,
    createTranspositionTable() {
      const table = actual.createTranspositionTable()
      return {
        probe(key: ZobristKey, depth: number) {
          if (target === null && depth >= 1) {
            target = key
            return { lo: key.lo, depth: 99, score: injected, flag: 'lower', move: null } satisfies TtEntry
          }
          return table.probe(key, depth)
        },
        moveFor: (key: ZobristKey) => table.moveFor(key),
        store(key: ZobristKey, entry: TtEntry) {
          stores.push({ key, entry })
          table.store(key, entry)
        },
        get size() {
          return table.size
        },
        clear: () => table.clear(),
      }
    },
  }
})

const { searchBoard } = await import('./search')

describe('置换表 —— 被下界抬高过 alpha 的节点', () => {
  it('真实最好值不超过抬高后的 alpha：存成上界，不存成精确值', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '......B........',
      '.......W.......',
      '......B........',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
    ])
    searchBoard(board, WHITE, {
      width: 6,
      maxDepth: 3,
      budgetMs: 60_000,
      transposition: true,
      threatPlies: 0,
      threatThrees: false,
      attack: 1,
      defense: 1,
    }, () => 0)

    expect(target).not.toBeNull()
    const written = stores.filter(({ key }) => key.hi === target!.hi && key.lo === target!.lo)
    // 只看被注入的那一次访问写回的条目（第一条）；之后迭代加深再访问它时窗口正常，存 exact 是对的。
    const first = written[0]
    expect(first).toBeDefined()
    expect(first!.entry.score).toBeLessThan(injected)
    expect(first!.entry.flag).toBe('upper')
  })
})
