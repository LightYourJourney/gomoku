import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createBoard, idx } from '../../src/core/board'
import { findWinLine } from '../../src/core/rules'
import type { Board, Point } from '../../src/core/types'
import { parseBoardLines } from '../../src/lib/board-lines'
import {
  allForcingWinMoves,
  allWinWithin3Moves,
  allWinWithin5Moves,
  defenseProfile,
  findDefenseMoves,
  hasFive,
  proveForcingWin,
  proveWinWithin3,
  proveWinWithin5,
  samePoint,
  winningPoints,
} from './prover'

type Stone = readonly [number, number, 1 | 2]

function boardOf(stones: readonly Stone[]): Board {
  const board = createBoard()
  for (const [x, y, player] of stones) board[idx(x, y)] = player
  return board
}

function keys(points: readonly Point[]): string[] {
  return points.map((point) => `${point.x},${point.y}`).sort()
}

function hasPoint(points: readonly Point[], x: number, y: number): boolean {
  return points.some((point) => samePoint(point, { x, y }))
}

describe('独立证明器的独立性', () => {
  it('只导入 core 规则层，不导入 ai 搜索/棋型模块', () => {
    const source = readFileSync(resolve(process.cwd(), 'bench/eval/prover.ts'), 'utf8')
    const imports = source
      .split('\n')
      .filter((line) => /^import\b/.test(line.trim()))
      .join('\n')
    expect(imports).toContain("../../src/core/board")
    expect(imports).toContain("../../src/core/rules")
    expect(imports).toContain("../../src/core/types")
    expect(imports).not.toMatch(/src\/ai|ai\//)
    expect(source).not.toMatch(/searchBoard|findForcedWin|analyzeFast|analyzePoint/)
    for (const file of ['board.ts', 'rules.ts', 'types.ts']) {
      const coreSource = readFileSync(resolve(process.cwd(), 'src/core', file), 'utf8')
      expect(coreSource).not.toMatch(/from ['"]\.\.\/ai|from ['"]\.\.\/\.\.\/ai/)
    }
  })
})

describe('立即成五点（规则扫描）', () => {
  it('横四两端全开有两个成五点', () => {
    const board = boardOf([
      [5, 7, 1],
      [6, 7, 1],
      [7, 7, 1],
      [8, 7, 1],
    ])
    expect(keys(winningPoints(board, 1))).toEqual(['4,7', '9,7'])
  })

  it('一端被堵只剩一个成五点', () => {
    const board = boardOf([
      [5, 7, 2],
      [6, 7, 1],
      [7, 7, 1],
      [8, 7, 1],
      [9, 7, 1],
    ])
    expect(keys(winningPoints(board, 1))).toEqual(['10,7'])
  })

  it('贴边与隔子型都能识别，且已存在五连能被 hasFive 发现', () => {
    const edge = boardOf([
      [0, 0, 1],
      [0, 1, 1],
      [0, 2, 1],
      [0, 3, 1],
    ])
    expect(keys(winningPoints(edge, 1))).toEqual(['0,4'])
    expect(hasFive(edge, 1)).toBe(false)

    const gap = boardOf([
      [5, 7, 1],
      [6, 7, 1],
      [8, 7, 1],
      [9, 7, 1],
    ])
    expect(keys(winningPoints(gap, 1))).toEqual(['7,7'])

    const five = boardOf([
      [1, 2, 1],
      [2, 2, 1],
      [3, 2, 1],
      [4, 2, 1],
      [5, 2, 1],
    ])
    expect(hasFive(five, 1)).toBe(true)
    expect(findWinLine(five, { x: 3, y: 2 })).not.toBeNull()
  })
})

describe('有限层证明', () => {
  it('活三：两个端点都能 3 手内做成活四', () => {
    const board = boardOf([
      [6, 7, 1],
      [7, 7, 1],
      [8, 7, 1],
    ])
    expect(keys(allWinWithin3Moves(board, 1).moves)).toEqual(['5,7', '9,7'])
    expect(proveWinWithin3(board, 1).wins).toBe(true)
    expect(proveWinWithin3(board, 1, { requiredFirst: { x: 7, y: 7 } }).wins).toBe(false)
  })

  it('对手已有冲四时不能只顾自己的活三', () => {
    const board = boardOf([
      [4, 5, 1],
      [5, 5, 2],
      [6, 5, 2],
      [7, 5, 2],
      [8, 5, 2],
      [6, 7, 1],
      [7, 7, 1],
      [8, 7, 1],
    ])
    expect(proveWinWithin3(board, 1).wins).toBe(false)
    expect(allWinWithin3Moves(board, 1).moves).toEqual([])
    // 唯一不立即输的点是堵白棋的四。
    expect(keys(winningPoints(board, 2))).toEqual(['9,5'])
  })

  it('双活三不是强制首手，但 5 手内精确必胜；唯一首手是中心', () => {
    const board = boardOf([
      [6, 7, 1],
      [8, 7, 1],
      [7, 6, 1],
      [7, 8, 1],
    ])
    const proof = proveWinWithin5(board, 1, { requiredFirst: { x: 7, y: 7 } })
    expect(proof.wins).toBe(true)
    expect(proof.plies).toBe(5)
    expect(keys(allWinWithin5Moves(board, 1).moves)).toEqual(['7,7'])
    // 连续冲四模型要求每一手都做出成五点，双活三首手 (7,7) 做出 0 个成五点。
    expect(proveForcingWin(board, 1, { maxPlies: 5 }).wins).toBe(false)
  })

  it('四三：连续冲四模型内 5 手必胜，只有 (5,7) 可接受', () => {
    const board = boardOf([
      [4, 7, 2],
      [10, 7, 2],
      [6, 7, 1],
      [7, 7, 1],
      [8, 7, 1],
      [5, 8, 1],
      [5, 9, 1],
    ])
    const proof = proveForcingWin(board, 1, { maxPlies: 5, requiredFirst: { x: 5, y: 7 } })
    expect(proof.wins).toBe(true)
    expect(proof.plies).toBe(5)
    expect(keys(allForcingWinMoves(board, 1, 5).moves)).toEqual(['5,7'])
    expect(proveForcingWin(board, 1, { maxPlies: 5, requiredFirst: { x: 6, y: 8 } }).wins).toBe(false)
    // 精确 5 手证明与连续冲四模型给出相同唯一解。
    expect(keys(allWinWithin5Moves(board, 1).moves)).toEqual(['5,7'])
  })

  it('两条独立活三：远处让一手也能在五手内取胜，全部 213 个空位都应被枚举', () => {
    const board = boardOf([
      [5, 4, 1], [6, 4, 1], [7, 4, 1], [5, 9, 1], [6, 9, 1], [7, 9, 1],
      [0, 1, 2], [0, 5, 2], [0, 9, 2], [2, 0, 2], [2, 3, 2], [2, 7, 2],
    ])
    const far = proveWinWithin5(board, 1, { requiredFirst: { x: 14, y: 14 } })
    expect(far).toMatchObject({ wins: true, limited: false, plies: 5 })
    const result = allWinWithin5Moves(board, 1)
    expect(result.limited).toBe(false)
    expect(new Set(keys(result.moves)).size).toBe(213)
    expect(result.moves.every(({ x, y }) => board[idx(x, y)] === 0)).toBe(true)
  })

  it('已有立即成五时仍列出全部可接受首手', () => {
    const board = boardOf([
      [5, 7, 1],
      [6, 7, 1],
      [7, 7, 1],
      [8, 7, 1],
    ])
    // 两端都打开：除立即成五点外，其它相关首手也能在对手堵一端后赢另一端，
    // 因此只要求两个立即成五点一定包含在可接受集合里。
    expect(keys(allWinWithin3Moves(board, 1).moves)).toEqual(expect.arrayContaining(['4,7', '9,7']))
    expect(keys(allWinWithin5Moves(board, 1).moves)).toEqual(expect.arrayContaining(['4,7', '9,7']))
  })

  it('节点上限截断返回 limited，而不是“无解”', () => {
    const board = boardOf([
      [6, 7, 1],
      [8, 7, 1],
      [7, 6, 1],
      [7, 8, 1],
    ])
    const enumerated = allWinWithin5Moves(board, 1, 1)
    expect(enumerated.limited).toBe(true)
    const proof = proveWinWithin5(board, 1, { requiredFirst: { x: 7, y: 7 }, nodeLimit: 1 })
    expect(proof.wins).toBe(false)
    expect(proof.limited).toBe(true)
    const forcing = proveForcingWin(board, 1, { maxPlies: 5, requiredFirst: { x: 7, y: 7 }, nodeLimit: 1 })
    expect(forcing.wins).toBe(false)
    expect(forcing.limited).toBe(true)
  })
  it('安静局面与空盘证不出强制胜', () => {
    expect(proveWinWithin3(createBoard(), 1).wins).toBe(false)
    expect(proveForcingWin(createBoard(), 1, { maxPlies: 5 }).wins).toBe(false)
    const quiet = parseBoardLines([
      '...............',
      '...............',
      '...............',
      '.......W.......',
      '.......B.......',
      '.....B.....W...',
      '......WB.......',
      '....W.B.B......',
      '.......W.......',
    ])
    expect(proveWinWithin3(quiet, 2).wins).toBe(false)
    expect(proveForcingWin(quiet, 2, { maxPlies: 5 }).wins).toBe(false)
  })
})

describe('防守证明', () => {
  it('对方活三时只有堵两端能阻止对手 5 手内强制胜', () => {
    const board = boardOf([
      [6, 7, 2],
      [7, 7, 2],
      [8, 7, 2],
    ])
    const defense = findDefenseMoves(board, 1, 5)
    expect(defense.limited).toBe(false)
    expect(defense.opponentHasWin).toBe(true)
    expect(keys(defense.accepted)).toEqual(['5,7', '9,7'])
  })

  it('必败局面的防守画像只记录，不把某一手判成「正确」', () => {
    const board = boardOf([
      [5, 7, 2],
      [6, 7, 2],
      [7, 7, 2],
      [8, 7, 2],
    ])
    const block = defenseProfile(board, 1, { x: 4, y: 7 })
    expect(block.legal).toBe(true)
    expect(block.opponentImmediateThreats).toBe(2)
    expect(block.blocksImmediateThreats).toBe(1)
    expect(block.classification).toBe('blocks-threat')
    expect(defenseProfile(board, 1, null).legal).toBe(false)
    expect(hasPoint(winningPoints(board, 2), 9, 7)).toBe(true)
  })
})

describe('独立参考穷举对拍（3 手）', () => {
  function refWinningPoints(board: Board, player: 1 | 2): Point[] {
    const points: Point[] = []
    for (let y = 0; y < 15; y++) {
      for (let x = 0; x < 15; x++) {
        if (board[idx(x, y)] !== 0) continue
        const after = board.slice()
        after[idx(x, y)] = player
        if (findWinLine(after, { x, y }) !== null) points.push({ x, y })
      }
    }
    return points
  }

  function refRelevant(board: Board): Point[] {
    const seen = new Set<string>()
    const points: Point[] = []
    for (let y = 0; y < 15; y++) {
      for (let x = 0; x < 15; x++) {
        if (board[idx(x, y)] === 0) continue
        for (let dy = -4; dy <= 4; dy++) {
          for (let dx = -4; dx <= 4; dx++) {
            const nx = x + dx
            const ny = y + dy
            if (nx < 0 || nx >= 15 || ny < 0 || ny >= 15) continue
            if (board[idx(nx, ny)] !== 0) continue
            const key = `${nx},${ny}`
            if (seen.has(key)) continue
            seen.add(key)
            points.push({ x: nx, y: ny })
          }
        }
      }
    }
    return points
  }

  function refWin3Moves(board: Board, player: 1 | 2): string[] {
    const opponent: 1 | 2 = player === 1 ? 2 : 1
    const moves: string[] = []
    for (const move of refRelevant(board)) {
      const after = board.slice()
      after[idx(move.x, move.y)] = player
      if (findWinLine(after, move) !== null) {
        moves.push(`${move.x},${move.y}`)
        continue
      }
      if (refWinningPoints(after, opponent).length > 0) continue
      if (refWinningPoints(after, player).length >= 2) moves.push(`${move.x},${move.y}`)
    }
    return moves.sort()
  }

  it('与证明器在多个局面上逐手一致', () => {
    const boards: Board[] = [
      boardOf([
        [6, 7, 1],
        [7, 7, 1],
        [8, 7, 1],
      ]),
      boardOf([
        [4, 7, 2],
        [7, 4, 2],
        [5, 7, 1],
        [6, 7, 1],
        [8, 7, 1],
        [7, 5, 1],
        [7, 6, 1],
        [7, 8, 1],
      ]),
      boardOf([
        [4, 7, 2],
        [10, 7, 2],
        [6, 7, 1],
        [7, 7, 1],
        [8, 7, 1],
        [5, 8, 1],
        [5, 9, 1],
      ]),
      boardOf([
        [6, 7, 1],
        [8, 7, 1],
        [7, 6, 1],
        [7, 8, 1],
      ]),
      boardOf([
        [7, 3, 2],
        [7, 4, 1],
        [5, 5, 1],
        [11, 5, 2],
        [6, 6, 2],
        [7, 6, 1],
      ]),
    ]
    for (const board of boards) {
      const expected = refWin3Moves(board, 1)
      const actual = allWinWithin3Moves(board, 1)
      expect(actual.limited).toBe(false)
      expect(keys(actual.moves)).toEqual(expected)
    }
  })
})
