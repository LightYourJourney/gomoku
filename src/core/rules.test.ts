import { describe, expect, it } from 'vitest'
import { boardFromLines, linesFromBoard } from '../test/board-fixtures'
import { createBoard, idx } from './board'
import { findWins } from './position'
import { findWinLine, isBoardFull, validateMove } from './rules'
import { BOARD_SIZE, CELL_COUNT, type Board, type Point } from './types'

/** 断言 findWinLine 返回的连线正好是这些点（顺序：沿连线的负方向端到正方向端）。 */
function expectLine(actual: readonly Point[] | null, expected: readonly Point[]): void {
  expect(actual).not.toBeNull()
  expect(actual).toEqual(expected)
}

describe('findWinLine —— 四个方向', () => {
  it('识别横向五连', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...BBBBB.......',
    ])

    expectLine(findWinLine(board, { x: 7, y: 7 }), [
      { x: 3, y: 7 },
      { x: 4, y: 7 },
      { x: 5, y: 7 },
      { x: 6, y: 7 },
      { x: 7, y: 7 },
    ])
  })

  it('识别纵向五连', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '.......B.......',
      '.......B.......',
      '.......B.......',
      '.......B.......',
      '.......B.......',
    ])

    expectLine(findWinLine(board, { x: 7, y: 7 }), [
      { x: 7, y: 3 },
      { x: 7, y: 4 },
      { x: 7, y: 5 },
      { x: 7, y: 6 },
      { x: 7, y: 7 },
    ])
  })

  it('识别主对角线（↘）五连', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...B...........',
      '....B..........',
      '.....B.........',
      '......B........',
      '.......B.......',
    ])

    expectLine(findWinLine(board, { x: 7, y: 7 }), [
      { x: 3, y: 3 },
      { x: 4, y: 4 },
      { x: 5, y: 5 },
      { x: 6, y: 6 },
      { x: 7, y: 7 },
    ])
  })

  it('识别副对角线（↗）五连', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '.......B.......',
      '......B........',
      '.....B.........',
      '....B..........',
      '...B...........',
    ])

    expectLine(findWinLine(board, { x: 4, y: 6 }), [
      { x: 3, y: 7 },
      { x: 4, y: 6 },
      { x: 5, y: 5 },
      { x: 6, y: 4 },
      { x: 7, y: 3 },
    ])
  })

  it('白棋同样可以五连获胜', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...WWWWW.......',
    ])

    expect(findWinLine(board, { x: 5, y: 7 })).toHaveLength(5)
  })
})

describe('findWinLine —— 边界', () => {
  it('识别贴左边缘的五连', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      'BBBBB..........',
    ])

    expect(findWinLine(board, { x: 0, y: 7 })).toHaveLength(5)
  })

  it('识别贴右边缘的五连', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '..........BBBBB',
    ])

    expect(findWinLine(board, { x: 14, y: 7 })).toHaveLength(5)
  })

  it('识别贴顶边的五连', () => {
    const board = boardFromLines(['.....BBBBB.....'])

    expectLine(findWinLine(board, { x: 9, y: 0 }), [
      { x: 5, y: 0 },
      { x: 6, y: 0 },
      { x: 7, y: 0 },
      { x: 8, y: 0 },
      { x: 9, y: 0 },
    ])
  })

  it('识别贴底边的五连', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.....BBBBB.....',
    ])

    expect(findWinLine(board, { x: 5, y: 14 })).toHaveLength(5)
  })

  it('识别贴左上角的主对角线五连', () => {
    const board = boardFromLines([
      'B..............',
      '.B.............',
      '..B............',
      '...B...........',
      '....B..........',
    ])

    expect(findWinLine(board, { x: 0, y: 0 })).toHaveLength(5)
  })

  it('识别贴右下角的主对角线五连', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '..........B....',
      '...........B...',
      '............B..',
      '.............B.',
      '..............B',
    ])

    expect(findWinLine(board, { x: 14, y: 14 })).toHaveLength(5)
  })

  it('识别贴右上角的副对角线五连', () => {
    const board = boardFromLines([
      '..............B',
      '.............B.',
      '............B..',
      '...........B...',
      '..........B....',
    ])

    // 顺序是沿 ↗ 的负方向端（左下）到正方向端（右上）。
    expectLine(findWinLine(board, { x: 14, y: 0 }), [
      { x: 10, y: 4 },
      { x: 11, y: 3 },
      { x: 12, y: 2 },
      { x: 13, y: 1 },
      { x: 14, y: 0 },
    ])
  })

  it('识别贴左下角的副对角线五连', () => {
    const board = boardFromLines([
      ...Array.from({ length: 10 }, () => ''),
      '....B..........',
      '...B...........',
      '..B............',
      '.B.............',
      'B..............',
    ])

    expectLine(findWinLine(board, { x: 0, y: 14 }), [
      { x: 0, y: 14 },
      { x: 1, y: 13 },
      { x: 2, y: 12 },
      { x: 3, y: 11 },
      { x: 4, y: 10 },
    ])
  })

  /*
   * 棋盘是一维数组，四个方向在索引上的步长分别是 1 / 15 / 16 / 14。**索引连续不等于在棋盘上相连**：
   * 一行的行尾与下一行的行首索引只差 1，却隔着整张棋盘。下面三组五颗子在索引上都是等差数列，
   * 在棋盘上都被边界断开——判成五连就是凭空送出一局。
   */
  it.each([
    ['横向：行尾接下一行行首', [13, 14, 15, 16, 17]],
    ['↘：右边缘接两行之下的左边缘', [12, 28, 44, 60, 76]],
    ['↗：左边缘接同一行的右边缘', [1, 15, 29, 43, 57]],
  ] as const)('被棋盘边界断开的五颗子不算五连（%s）', (_name, cells) => {
    const board = createBoard()
    for (const cell of cells) board[cell] = 1

    for (const cell of cells) {
      expect(findWinLine(board, { x: cell % BOARD_SIZE, y: Math.floor(cell / BOARD_SIZE) })).toBeNull()
    }
    expect(findWins(board)).toEqual([])
  })
})

/**
 * 规则判定只有 `findWinLine`（从最后一手出发）与 `findWins`（全盘扫描，编辑器的静态检查用）两处，
 * 而整个应用的胜负都押在它们身上。这里另写一份**不共用任何代码**的朴素扫描当参照：
 * 逐个交叉点、逐个方向按坐标走，不经 `cellAt` / `DIRECTIONS` / 一维步长。
 */
describe('findWinLine / findWins 与朴素扫描的差分', () => {
  const STEPS = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ] as const

  const read = (board: Board, x: number, y: number): number =>
    x >= 0 && x < BOARD_SIZE && y >= 0 && y < BOARD_SIZE ? board[y * BOARD_SIZE + x]! : -1

  /** 经过 (x, y) 的最长同色连线（按 STEPS 的顺序取第一条 ≥5 的），没有则 null。 */
  function referenceLine(board: Board, x: number, y: number): Point[] | null {
    const color = read(board, x, y)
    if (color <= 0) return null
    for (const [dx, dy] of STEPS) {
      let back = 0
      while (read(board, x - dx * (back + 1), y - dy * (back + 1)) === color) back++
      let forward = 0
      while (read(board, x + dx * (forward + 1), y + dy * (forward + 1)) === color) forward++
      if (back + forward + 1 >= 5) {
        return Array.from({ length: back + forward + 1 }, (_, i) => ({
          x: x + dx * (i - back),
          y: y + dy * (i - back),
        }))
      }
    }
    return null
  }

  it('随机棋盘上逐点相同：连线内容、顺序与「有没有」都一致', () => {
    let seed = 0x9e3779b9
    const next = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 0x1_0000_0000
    }
    let boardsWithWin = 0
    let linesChecked = 0

    for (let round = 0; round < 400; round++) {
      const board = createBoard()
      // 密度从三成到近满：密的盘面才有足够多的五连与长连，也才会贴满四条边。
      const density = 0.3 + (round % 8) * 0.09
      for (let i = 0; i < CELL_COUNT; i++) {
        const r = next()
        // 黑子偏多：两色各半时五连太稀，覆盖不到长连。
        if (r < density) board[i] = r < density * 0.7 ? 1 : 2
      }

      const expectedWins = new Set<string>()
      for (let y = 0; y < BOARD_SIZE; y++) {
        for (let x = 0; x < BOARD_SIZE; x++) {
          const expected = referenceLine(board, x, y)
          expect(findWinLine(board, { x, y }), `第 ${round} 轮 (${x},${y})`).toEqual(expected)
          if (expected !== null) linesChecked++

          // 全盘口径：每条 ≥5 的连续段记一次。这里按「段的起点 + 方向」去重后再比。
          const color = read(board, x, y)
          if (color <= 0) continue
          for (const [dx, dy] of STEPS) {
            if (read(board, x - dx, y - dy) === color) continue
            let length = 1
            while (read(board, x + dx * length, y + dy * length) === color) length++
            if (length >= 5) expectedWins.add(`${color}:${idx(x, y)}:${dx},${dy}:${length}`)
          }
        }
      }

      const actualWins = new Set(
        findWins(board).map(({ player, points }) => {
          const [first, second] = points
          return `${player}:${idx(first!.x, first!.y)}:${second!.x - first!.x},${second!.y - first!.y}:${points.length}`
        }),
      )
      expect(actualWins, `第 ${round} 轮的全盘五连`).toEqual(expectedWins)
      if (expectedWins.size > 0) boardsWithWin++
    }

    // 两头都得真的出现过：全是「没有五连」的盘面时，上面的相等是空洞的。
    expect(boardsWithWin).toBeGreaterThan(100)
    expect(boardsWithWin).toBeLessThan(400)
    expect(linesChecked).toBeGreaterThan(1_000)
  })
})

describe('findWinLine —— 长连与反例', () => {
  it('长连（六连）同样判胜，并返回全部六枚', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...BBBBBB......',
    ])

    expectLine(findWinLine(board, { x: 8, y: 7 }), [
      { x: 3, y: 7 },
      { x: 4, y: 7 },
      { x: 5, y: 7 },
      { x: 6, y: 7 },
      { x: 7, y: 7 },
      { x: 8, y: 7 },
    ])
  })

  it('四连不算胜', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...BBBB........',
    ])

    expect(findWinLine(board, { x: 6, y: 7 })).toBeNull()
  })

  it('被对方棋子隔断的四连不算胜', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...BBWBB.......',
    ])

    expect(findWinLine(board, { x: 7, y: 7 })).toBeNull()
  })

  it('只检查最后一手所在的连线，盘中无关的五连不算最后一手获胜', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      'BBBBB..........',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '............W..',
    ])

    expect(findWinLine(board, { x: 12, y: 14 })).toBeNull()
  })

  it('最后一手落在空位上时返回 null', () => {
    expect(findWinLine(createBoard(), { x: 7, y: 7 })).toBeNull()
  })
})

describe('validateMove', () => {
  const board = boardFromLines(['...............', '...............', '...............', '...............', '...............', '...............', '...............', '...B...........'])

  it('空位可以通过', () => {
    expect(validateMove(board, { x: 0, y: 0 })).toBeNull()
    expect(validateMove(board, { x: 14, y: 14 })).toBeNull()
  })

  it('拒绝已占用的位置', () => {
    expect(validateMove(board, { x: 3, y: 7 })).toBe('occupied')
  })

  it.each([
    ['x 为负', { x: -1, y: 0 }],
    ['y 为负', { x: 0, y: -1 }],
    ['x 越上界', { x: BOARD_SIZE, y: 0 }],
    ['y 越上界', { x: 0, y: BOARD_SIZE }],
    ['x 非整数', { x: 1.5, y: 0 }],
    ['y 非整数', { x: 0, y: 2.5 }],
    ['x 为 NaN', { x: Number.NaN, y: 0 }],
    ['x 为 Infinity', { x: Number.POSITIVE_INFINITY, y: 0 }],
  ])('拒绝非法坐标：%s', (_label, point) => {
    expect(validateMove(board, point)).toBe('out_of_bounds')
  })
})

describe('isBoardFull', () => {
  it('空棋盘不算满', () => {
    expect(isBoardFull(createBoard())).toBe(false)
  })

  it('填满全部 225 格才算满', () => {
    const board = createBoard()
    board.fill(1)
    expect(isBoardFull(board)).toBe(true)
  })

  it('只差一格就不算满', () => {
    const board = createBoard()
    board.fill(2)
    board[0] = 0
    expect(isBoardFull(board)).toBe(false)
  })
})

describe('测试夹具自检', () => {
  it('boardFromLines 与 linesFromBoard 互为逆运算', () => {
    const lines = [
      'B.W............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '..............W',
    ]
    expect(linesFromBoard(boardFromLines(lines))).toEqual(lines)
  })

  it('列数超过棋盘宽度时直接报错，避免测试数据被静默截断', () => {
    expect(() => boardFromLines(['................'])).toThrow(/16 列/)
  })

  it('行数超过棋盘高度时直接报错', () => {
    expect(() => boardFromLines(Array.from({ length: 16 }, () => '...............'))).toThrow(
      /16 行/,
    )
  })
})
