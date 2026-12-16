import { describe, expect, it } from 'vitest'
import { createBoard, idx } from '../core/board'
import { BLACK, WHITE, type Board, type Player, type Point } from '../core/types'
import { candidateMoves } from './candidates'
import { DIFFICULTY_PARAMS } from './difficulty'
import { analyzeFast, threatScoreWith } from './patterns'
import { orderRootCandidates, searchBoard, searchOptionsFor } from './search'

/**
 * 四三候选保护（Phase 13B.1）的算法性质测试。
 *
 * 不照抄任何评测题目的坐标：用「一个四三 + 若干对手活四诱饵」的生成局面，
 * 验证排序分来自组合威胁语义、宽度截断不会丢掉四三、变换/换色行为一致，
 * 以及候选池仍受原有合法性/去重/宽度上限约束。
 */

const TARGET: Point = { x: 7, y: 7 }
const DECOY_CENTERS: readonly Point[] = [
  { x: 2, y: 0 },
  { x: 10, y: 2 },
  { x: 2, y: 4 },
  { x: 10, y: 8 },
  { x: 2, y: 10 },
  { x: 10, y: 12 },
  { x: 2, y: 14 },
]

function put(board: Board, point: Point, player: Player): void {
  board[idx(point.x, point.y)] = player
}

/**
 * 黑方在 TARGET 有四三（横线冲四 + 竖线活三）；
 * 白方在 7 个诱饵中心各有一组「落在中心即活四」的三连，使这些点的防守分为 120,000。
 * 修改了原来的单冲四排序（14,000）时，宽度 6 会把 TARGET 截掉。
 */
function fourThreeWithDecoys(): Board {
  const board = createBoard()
  for (const [x, y] of [
    [4, 7],
    [5, 7],
    [6, 7],
    [7, 5],
    [7, 6],
  ] as const) {
    put(board, { x, y }, BLACK)
  }
  put(board, { x: 3, y: 7 }, WHITE)

  for (const center of DECOY_CENTERS) {
    put(board, { x: center.x + 1, y: center.y }, WHITE)
    put(board, { x: center.x + 2, y: center.y }, WHITE)
    put(board, { x: center.x + 3, y: center.y }, WHITE)
  }
  return board
}

const HIGH_SCORE_DECOY: Point = { x: 7, y: 11 }

/**
 * 在黑方四三之外，再放一个总排序分高于四三的候选：
 * 白棋在 Q=(7,11) 有四三（防守分 124,000），黑棋在 Q 同时形成斜向活三（进攻分 10,000+），
 * 合计 > 124,000。仅靠四三分值会被它挤出宽度 1；四三的 priority 保护应保住 TARGET。
 */
function fourThreeWithHighScoreDecoy(): Board {
  const board = createBoard()
  // 目标四三：横线冲四 + 竖线活三。
  for (const [x, y] of [
    [4, 7],
    [5, 7],
    [6, 7],
    [7, 5],
    [7, 6],
  ] as const) {
    put(board, { x, y }, BLACK)
  }
  put(board, { x: 3, y: 7 }, WHITE)

  // Q=(7,11)：白方横线冲四 + 竖线活三（四三）。
  for (const [x, y] of [
    [4, 11],
    [5, 11],
    [6, 11],
    [7, 12],
    [7, 13],
  ] as const) {
    put(board, { x, y }, WHITE)
  }
  put(board, { x: 3, y: 11 }, BLACK)
  // 黑方在 Q 同时形成斜向活三。
  put(board, { x: 8, y: 10 }, BLACK)
  put(board, { x: 9, y: 9 }, BLACK)
  return board
}

function totalScore(board: Board, point: Point, player: Player): number {
  return (
    threatScoreWith(board, point, player, analyzeFast(board, point, player)) +
    threatScoreWith(board, point, player === BLACK ? WHITE : BLACK, analyzeFast(board, point, player === BLACK ? WHITE : BLACK))
  )
}

function fixedOptions(width: number, maxDepth = 2) {
  return {
    ...searchOptionsFor(DIFFICULTY_PARAMS.hard, { budgetMs: 1_000_000_000 }),
    maxDepth,
    width,
    // 四三验收必须关闭 VCF：测的是主搜索的排序/截断，不是算杀兜底。
    threatPlies: 0,
  }
}

const DIHEDRAL = [
  (p: Point): Point => ({ x: p.x, y: p.y }),
  (p: Point): Point => ({ x: 14 - p.y, y: p.x }),
  (p: Point): Point => ({ x: 14 - p.x, y: 14 - p.y }),
  (p: Point): Point => ({ x: p.y, y: 14 - p.x }),
  (p: Point): Point => ({ x: 14 - p.x, y: p.y }),
  (p: Point): Point => ({ x: p.x, y: 14 - p.y }),
  (p: Point): Point => ({ x: p.y, y: p.x }),
  (p: Point): Point => ({ x: 14 - p.y, y: 14 - p.x }),
] as const

function mapBoard(
  board: Board,
  map: (p: Point) => Point,
  swapColors: boolean,
): Board {
  const mapped = createBoard()
  for (let y = 0; y < 15; y++) {
    for (let x = 0; x < 15; x++) {
      const cell = board[idx(x, y)]
      if (cell === 0) continue
      const point = map({ x, y })
      mapped[idx(point.x, point.y)] = (swapColors ? 3 - cell : cell) as Player
    }
  }
  return mapped
}

describe('四三排序语义与候选保护', () => {
  it('四三候选按组合威胁计分，高于任何对手活四诱饵的防守分', () => {
    const board = fourThreeWithDecoys()
    const targetFast = analyzeFast(board, TARGET, BLACK)

    expect(targetFast.four).toBe(true)
    expect(threatScoreWith(board, TARGET, BLACK, targetFast)).toBe(124_000)

    for (const center of DECOY_CENTERS) {
      const fast = analyzeFast(board, center, WHITE)
      expect(fast.openFour).toBe(true)
      expect(threatScoreWith(board, center, WHITE, fast)).toBe(120_000)
    }
  })

  it.each([6, 10, 14, 20])('关闭 VCF、宽度 %i 时四三不被截断并成为搜索首选', (width) => {
    const board = fourThreeWithDecoys()
    const result = searchBoard(board, BLACK, fixedOptions(width), () => 0)

    expect(result.move).toEqual(TARGET)
    expect(result.reason).toBe('search')
    expect(result.depth).toBe(2)
  })

  it('宽度 1 也能保留四三——修复不靠额外扩招候选池', () => {
    const board = fourThreeWithDecoys()
    const result = searchBoard(board, BLACK, fixedOptions(1), () => 0)

    expect(result.move).toEqual(TARGET)
    expect(result.depth).toBe(2)
  })

  it('旋转、镜像与黑白互换后仍按相同语义选出变换后的四三', () => {
    const board = fourThreeWithDecoys()

    for (const map of DIHEDRAL) {
      for (const swapColors of [false, true]) {
        const mapped = mapBoard(board, map, swapColors)
        const player = (swapColors ? WHITE : BLACK) as Player
        const result = searchBoard(mapped, player, fixedOptions(6), () => 0)

        expect(result.move).toEqual(map(TARGET))
        expect(result.depth).toBe(2)
      }
    }
  })

  it('根候选保留数不超过 width，候选合法不重复且包含四三目标', () => {
    const board = fourThreeWithDecoys()
    const candidates = candidateMoves(board)

    expect(candidates).toContainEqual(TARGET)
    for (const width of [1, 2, 6, 10, 14, 20]) {
      const kept = orderRootCandidates(board, BLACK, width)
      const keys = kept.map((point) => `${point.x},${point.y}`)

      expect(kept.length).toBeLessThanOrEqual(width)
      expect(new Set(keys).size).toBe(kept.length)
      expect(kept).toContainEqual(TARGET)
      for (const point of kept) {
        expect(point.x).toBeGreaterThanOrEqual(0)
        expect(point.x).toBeLessThan(15)
        expect(point.y).toBeGreaterThanOrEqual(0)
        expect(point.y).toBeLessThan(15)
        expect(board[idx(point.x, point.y)]).toBe(0)
      }
    }
  })

  it('多诱饵威胁下候选仍受 width 上限约束，不会无限扩张', () => {
    const board = fourThreeWithDecoys()
    const result = searchBoard(board, BLACK, fixedOptions(6), () => 0)
    const kept = orderRootCandidates(board, BLACK, 6)

    expect(kept.length).toBeLessThanOrEqual(6)
    expect(result.move).toEqual(TARGET)
    expect(result.reason).toBe('search')
  })

  it('攻防总分高于四三的防守候选也不能把四三挤出宽度 1（priority 保护）', () => {
    const board = fourThreeWithHighScoreDecoy()
    const targetScore = totalScore(board, TARGET, BLACK)
    const decoyScore = totalScore(board, HIGH_SCORE_DECOY, BLACK)

    expect(decoyScore).toBeGreaterThan(targetScore)
    expect(orderRootCandidates(board, BLACK, 1)).toEqual([TARGET])
    expect(orderRootCandidates(board, BLACK, 6)).toContainEqual(TARGET)

    const result = searchBoard(board, BLACK, fixedOptions(1), () => 0)
    expect(result.move).toEqual(TARGET)
    expect(result.depth).toBe(2)
  })

  it('对手下一手已成五时仍先防守，不为四三放弃必防点', () => {
    const board = fourThreeWithDecoys()
    // 白方横线四连，两个成五点；黑必须先堵一个。
    put(board, { x: 2, y: 2 }, WHITE)
    put(board, { x: 3, y: 2 }, WHITE)
    put(board, { x: 4, y: 2 }, WHITE)
    put(board, { x: 5, y: 2 }, WHITE)

    const result = searchBoard(board, BLACK, fixedOptions(6), () => 0)
    const winningPoints = [
      { x: 1, y: 2 },
      { x: 6, y: 2 },
    ]

    expect(winningPoints).toContainEqual(result.move)
    expect(result.reason).toBe('block')
  })

})
