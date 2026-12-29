import { describe, expect, it } from 'vitest'
import { createBoard, idx, inBounds } from '../core/board'
import type { Board, Point } from '../core/types'
import { boardFromLines } from '../test/board-fixtures'
import { candidateMoves, NEIGHBOR_RADIUS } from './candidates'

describe('candidateMoves', () => {
  it('空盘没有任何候选点', () => {
    expect(candidateMoves(createBoard())).toEqual([])
  })

  it('候选点全部落在已有棋子的邻域内', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.......B.......',
    ])

    for (const point of candidateMoves(board)) {
      expect(Math.abs(point.x - 7)).toBeLessThanOrEqual(NEIGHBOR_RADIUS)
      expect(Math.abs(point.y - 7)).toBeLessThanOrEqual(NEIGHBOR_RADIUS)
    }
  })

  it('不会把已有棋子当成候选点', () => {
    const board = boardFromLines(['...............', '...............', '...............', '...............', '...............', '...............', '...............', '.......B.......'])

    for (const point of candidateMoves(board)) {
      expect(board[idx(point.x, point.y)]).toBe(0)
    }
  })

  it('只下一子时，候选点是该子邻域内的全部空位', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.......B.......',
    ])

    // 半径 2 的 5×5 邻域共 25 格，扣掉棋子本身。
    expect(candidateMoves(board)).toHaveLength(24)
  })

  it('贴角的棋子只产生界内候选点', () => {
    const board = boardFromLines(['B..............'])

    // 角上半径 2 的邻域是 3×3 共 9 格，扣掉棋子本身。
    expect(candidateMoves(board)).toHaveLength(8)
  })

  it('候选点不重复', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.....BBBB......',
    ])
    const points = candidateMoves(board)
    const keys = new Set(points.map((p) => `${p.x},${p.y}`))

    expect(keys.size).toBe(points.length)
  })

  it('满盘时没有候选点', () => {
    const board = createBoard()
    board.fill(1)

    expect(candidateMoves(board)).toEqual([])
  })

  it('可以指定更小的搜索半径', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.......B.......',
    ])

    expect(candidateMoves(board, 1)).toHaveLength(8)
  })

  it('与朴素实现在随机棋盘上逐项相同——连顺序也相同', () => {
    /*
     * 候选的**顺序**也是搜索语义的一部分：排序是稳定的，同分的候选按这里给出的先后进搜索树，
     * 顺序一变，固定深度的节点数就跟着变。所以这里比的是整个数组，不是集合。
     * 参照实现走 `inBounds`（规则层的界内判定），与生产实现里展开的边界判断互为对照。
     */
    function reference(board: Board, radius: number): Point[] {
      const moves: Point[] = []
      for (let y = 0; y < 15; y++) {
        for (let x = 0; x < 15; x++) {
          if (board[idx(x, y)] === 0) continue
          for (let dy = -radius; dy <= radius; dy++) {
            for (let dx = -radius; dx <= radius; dx++) {
              const point = { x: x + dx, y: y + dy }
              if (!inBounds(point.x, point.y) || board[idx(point.x, point.y)] !== 0) continue
              if (moves.some((seen) => seen.x === point.x && seen.y === point.y)) continue
              moves.push(point)
            }
          }
        }
      }
      return moves
    }

    let seed = 0x0c0ffee
    const next = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 0x1_0000_0000
    }

    for (let round = 0; round < 200; round++) {
      const board = createBoard()
      // 密度从「三两颗子」到「半满」，棋子均匀撒满全盘——四条边与四个角都会被贴到。
      const density = 0.01 + (round % 10) * 0.05
      for (let i = 0; i < board.length; i++) {
        const r = next()
        if (r < density) board[i] = r < density / 2 ? 1 : 2
      }
      for (const radius of [1, NEIGHBOR_RADIUS]) {
        expect(candidateMoves(board, radius), `第 ${round} 轮，半径 ${radius}`).toEqual(reference(board, radius))
      }
    }
  })
})
