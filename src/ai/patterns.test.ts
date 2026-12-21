import { describe, expect, it } from 'vitest'
import { createBoard, DIRECTIONS } from '../core/board'
import { findWinLine } from '../core/rules'
import { BLACK, CELL_COUNT, WHITE, type Board, type Point, type Player } from '../core/types'
import { boardFromLines } from '../test/board-fixtures'
import { startAiCounters, stopAiCounters } from './metrics'
import {
  analyzeDirection,
  analyzeFast,
  analyzePoint,
  completesFive,
  doubleThreat,
  hasDoubleThreat,
  isWinningPoint,
  shapeScore,
  threatAt,
  threatScoreWith,
  type FastThreat,
  type ShapeCount,
} from './patterns'

const HORIZONTAL = DIRECTIONS[0]
const VERTICAL = DIRECTIONS[1]

/**
 * 把一行字符画放到第 7 行（y = 7）。'B' = 黑，'W' = 白，'.' = 空。
 * 长度必须正好 15——写错一个点，下面所有 x 坐标的注释都会失效。
 */
function rowBoard(line: string): Board {
  if (line.length !== 15) {
    throw new Error(`测试数据必须正好 15 列，实际 ${line.length} 列：${line}`)
  }
  return boardFromLines([...Array.from({ length: 7 }, () => ''), line])
}

/** 造一个只有一色棋子的棋型计数，方便断言。 */
function counts(patch: Partial<ShapeCount>): ShapeCount {
  return {
    five: 0,
    openFour: 0,
    four: 0,
    openThree: 0,
    three: 0,
    openTwo: 0,
    two: 0,
    ...patch,
  }
}

describe('analyzeDirection —— 成五与四', () => {
  it('连续四子补上第五子判成五', () => {
    // x = 4,5,6,7 是黑子，分析第 8 点
    const board = rowBoard('....BBBB.......')

    expect(analyzeDirection(board, { x: 8, y: 7 }, BLACK, HORIZONTAL).kind).toBe('five')
  })

  it('.mmmm. 是活四，两端各有一个成五点', () => {
    // x = 5,6,7 是黑子，分析第 8 点 → 4..8 形成 B B B B，两端 x=4 与 x=9 都空
    const board = rowBoard('.....BBB.......')

    const threat = analyzeDirection(board, { x: 8, y: 7 }, BLACK, HORIZONTAL)

    expect(threat.kind).toBe('openFour')
    expect(threat.winningPoints).toHaveLength(2)
    expect(threat.winningPoints).toEqual(
      expect.arrayContaining([
        { x: 4, y: 7 },
        { x: 9, y: 7 },
      ]),
    )
  })

  it('mmmm. 是冲四，只有一个成五点', () => {
    // x=3 白子堵住左边，x = 4,5,6 黑子，分析第 7 点
    const board = rowBoard('...WBBB........')

    const threat = analyzeDirection(board, { x: 7, y: 7 }, BLACK, HORIZONTAL)

    expect(threat.kind).toBe('four')
    expect(threat.winningPoints).toEqual([{ x: 8, y: 7 }])
  })

  it('mm.mm 是冲四，成五点是中间的空位', () => {
    // x = 3,4 与 6,7 是黑子，中间 x=5 空，分析第 7 点
    const board = rowBoard('...BB.BB.......')

    const threat = analyzeDirection(board, { x: 7, y: 7 }, BLACK, HORIZONTAL)

    expect(threat.kind).toBe('four')
    expect(threat.winningPoints).toEqual([{ x: 5, y: 7 }])
  })

  it('m.mmm 是冲四', () => {
    // x=3 黑，x=4 空，x = 5,6,7 黑，分析第 3 点
    const board = rowBoard('...B.BBB.......')

    const threat = analyzeDirection(board, { x: 3, y: 7 }, BLACK, HORIZONTAL)

    expect(threat.kind).toBe('four')
    expect(threat.winningPoints).toEqual([{ x: 4, y: 7 }])
  })

  it('mmm.m 是冲四', () => {
    // x = 3,4,5 黑，x=6 空，x=7 黑，分析第 7 点
    const board = rowBoard('...BBB.B.......')

    const threat = analyzeDirection(board, { x: 7, y: 7 }, BLACK, HORIZONTAL)

    expect(threat.kind).toBe('four')
    expect(threat.winningPoints).toEqual([{ x: 6, y: 7 }])
  })

  it('贴边的 mmmm. 仍是冲四而不是活四', () => {
    // x = 0,1,2,3 黑，左端是棋盘外面——外面放不下棋子，不算开口
    const board = rowBoard('BBBB...........')

    const threat = analyzeDirection(board, { x: 3, y: 7 }, BLACK, HORIZONTAL)

    expect(threat.kind).toBe('four')
    expect(threat.winningPoints).toEqual([{ x: 4, y: 7 }])
  })

  it('被对手堵死的四子什么都不是', () => {
    // x = 0,1,2,3 黑，x=4 白
    const board = rowBoard('BBBBW..........')

    expect(analyzeDirection(board, { x: 3, y: 7 }, BLACK, HORIZONTAL).kind).toBe('none')
  })

  it('白棋用同一套判定', () => {
    const board = rowBoard('.....WWW.......')

    expect(analyzeDirection(board, { x: 8, y: 7 }, WHITE, HORIZONTAL).kind).toBe('openFour')
  })
})

describe('analyzeDirection —— 三', () => {
  it('.mmm. 是活三：存在能做成活四的点', () => {
    // x = 5,6,7 黑，分析第 7 点；在第 4 点补一子即成为两端开口的四
    const board = rowBoard('.....BBB.......')

    const threat = analyzeDirection(board, { x: 7, y: 7 }, BLACK, HORIZONTAL)

    expect(threat.kind).toBe('openThree')
    expect(threat.winningPoints).toEqual([])
  })

  it('.mm.m. 是活三', () => {
    // x = 4,5 与 7 黑，x=6 空，分析第 7 点；补第 6 点成为活四
    const board = rowBoard('....BB.B.......')

    expect(analyzeDirection(board, { x: 7, y: 7 }, BLACK, HORIZONTAL).kind).toBe('openThree')
  })

  it('.m.mm. 是活三', () => {
    // x = 4 与 6,7 黑，x=5 空，分析第 7 点；补第 5 点成为活四
    const board = rowBoard('....B.BB.......')

    expect(analyzeDirection(board, { x: 7, y: 7 }, BLACK, HORIZONTAL).kind).toBe('openThree')
  })

  it('ommm. 是眠三：只能做成冲四', () => {
    // x=3 白，x = 4,5,6 黑，分析第 6 点
    const board = rowBoard('...WBBB........')

    expect(analyzeDirection(board, { x: 6, y: 7 }, BLACK, HORIZONTAL).kind).toBe('three')
  })

  it('.mm.mo 是眠三', () => {
    // x = 4,5 黑，x=6 空，x=7 黑，x=8 白，分析第 7 点
    const board = rowBoard('....BB.BW......')

    expect(analyzeDirection(board, { x: 7, y: 7 }, BLACK, HORIZONTAL).kind).toBe('three')
  })

  it('两子连不成三', () => {
    const board = rowBoard('.....BB........')

    expect(analyzeDirection(board, { x: 6, y: 7 }, BLACK, HORIZONTAL).kind).toBe('none')
  })

  it('纵向与横向判定一致', () => {
    // 第 7 列从 y=5 到 y=7 放三颗黑子
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.......B.......',
      '.......B.......',
      '.......B.......',
    ])

    expect(analyzeDirection(board, { x: 7, y: 7 }, BLACK, VERTICAL).kind).toBe('openThree')
  })
})

describe('analyzeFast —— 搜索热路径用的廉价档', () => {
  it('识别成五', () => {
    const board = rowBoard('....BBBB.......')

    expect(analyzeFast(board, { x: 8, y: 7 }, BLACK).five).toBe(true)
  })

  it('识别活四与冲四', () => {
    expect(analyzeFast(rowBoard('.....BBB.......'), { x: 8, y: 7 }, BLACK).openFour).toBe(true)
    expect(analyzeFast(rowBoard('...WBBB........'), { x: 7, y: 7 }, BLACK).four).toBe(true)
  })

  it('给出成五点，供强制链使用', () => {
    const threat = analyzeFast(rowBoard('...BB.BB.......'), { x: 7, y: 7 }, BLACK)

    expect(threat.winningPoints).toEqual([{ x: 5, y: 7 }])
  })

  it('不判三——三的精确判定不进搜索热路径', () => {
    const threat = analyzeFast(rowBoard('.....BBB.......'), { x: 7, y: 7 }, BLACK)

    expect(threat.five).toBe(false)
    expect(threat.openFour).toBe(false)
    expect(threat.four).toBe(false)
  })

  it('与 analyzeDirection 在五与四上结论一致', () => {
    const cases: ReadonlyArray<[string, Point]> = [
      ['....BBBB.......', { x: 8, y: 7 }],
      ['.....BBB.......', { x: 8, y: 7 }],
      ['...WBBB........', { x: 7, y: 7 }],
      ['...BB.BB.......', { x: 7, y: 7 }],
      ['BBBBW..........', { x: 3, y: 7 }],
    ]

    for (const [line, point] of cases) {
      const board = rowBoard(line)
      const fast = analyzeFast(board, point, BLACK)
      const full = analyzeDirection(board, point, BLACK, HORIZONTAL)

      expect(fast.five).toBe(full.kind === 'five')
      expect(fast.openFour).toBe(full.kind === 'openFour')
      expect(fast.four).toBe(full.kind === 'four')
      expect(fast.winningPoints).toEqual(full.winningPoints)
    }
  })
})

/**
 * `analyzeFast` 内部走的是「直接扫窗口」的版本，`analyzeDirection` 走的是
 * 「先建 9 格数组再扫」的版本。两段窗口逻辑重复，所以这里用随机棋盘把
 * 直扫版的四个聚合字段与数组版逐项对齐——不是抽样比对，是逐局面全等。
 */
function referenceFast(board: Board, point: Point, player: Player): FastThreat {
  let five = false
  let maxWinningInOneDirection = 0
  const winningPoints: Point[] = []

  for (const dir of DIRECTIONS) {
    const threat = analyzeDirection(board, point, player, dir)
    if (threat.kind === 'five') {
      five = true
      break
    }
    if (threat.winningPoints.length > maxWinningInOneDirection) {
      maxWinningInOneDirection = threat.winningPoints.length
    }
    for (const q of threat.winningPoints) {
      if (!winningPoints.some((p) => p.x === q.x && p.y === q.y)) winningPoints.push(q)
    }
  }

  if (five) return { five: true, openFour: false, four: false, winningPoints: [] }

  const openFour = maxWinningInOneDirection >= 2
  return {
    five: false,
    openFour,
    four: !openFour && winningPoints.length > 0,
    winningPoints,
  }
}

/** 可复现的伪随机数（mulberry32）。差分测试必须能在失败时按种子重放。 */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('completesFive —— 独立成五检测', () => {
  /*
   * 候选预筛要在**完整打分之前**先判「这一步能不能直接赢」，所以 `completesFive`
   * 必须便宜。代价是它成了新的实现，而「漏掉一步成五」是这条方案里唯一
   * 灾难性的失败模式——唯一的闸门就是下面这条差分测试。
   */
  it('直白的成五局面为真，断开的四为假', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...BBBB........',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
    ])
    // 第 4 颗黑右边落子即成五
    expect(completesFive(board, { x: 7, y: 7 }, BLACK)).toBe(true)
    // 同一行但中间有缺口：`BB.B` 需要的是 f 点而非缺口以外的位置
    expect(completesFive(board, { x: 12, y: 7 }, BLACK)).toBe(false)
  })

  it('对手子夹在中间时凑不成五', () => {
    /*
     * 两块白子夹住四颗黑：两侧的空点都补不出五——它们各自那一侧的窗口里
     * 都含一颗白子。注意落点本身必须**是空的**：`analyzeFast` 的语义是
     * 「假定这里落下己方子」，拿白子所在格当落点会得到「五」这个假答案。
     */
    const blocked = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '....WBBBBW.....',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
    ])
    // 落点必须是**空格**：x=3 在左侧白子左邻，x=10 在右侧白子右邻
    expect(completesFive(blocked, { x: 3, y: 7 }, BLACK)).toBe(false)
    expect(completesFive(blocked, { x: 10, y: 7 }, BLACK)).toBe(false)

    // 对照组：同样的四颗黑，两侧无子——补一手就是五
    const open = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.....BBBB......',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
    ])
    expect(completesFive(open, { x: 4, y: 7 }, BLACK)).toBe(true)
    expect(completesFive(open, { x: 9, y: 7 }, BLACK)).toBe(true)
    // 再远两格就连不上五
    expect(completesFive(open, { x: 2, y: 7 }, BLACK)).toBe(false)
  })

  it('贴边与长连都按五连窗口判', () => {
    const board = boardFromLines([
      'BBBB...........',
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
    ])
    expect(completesFive(board, { x: 4, y: 0 }, BLACK)).toBe(true)
  })

  it('与 analyzeFast().five 在 5,000+ 局面 × 全部点位上逐点相等', { timeout: 90_000 }, () => {
    /*
     * 规格 §4.3 要求 ≥5,000 个局面。100 种子 × 60 手 = 6,000 个局面，
     * 每个局面扫全盘 225 点 × 2 方 ≈ 270 万次对比。
     *
     * **对比在循环里做，`expect` 只在最后调一次。** 原先每次对比都调一次
     * `expect(...).toBe(...)`：270 万次断言本身的开销把用例拖到空载 82 秒、
     * 全量并发 149 秒（超过 90 秒上限，基线因此变红）。判据没变——每一处不一致
     * 都会带着种子/手数/坐标/颜色被收集并报出来，只是不再为「相等」付断言的钱。
     * 这条用例的**唯一价值**是覆盖量，缩规模等于自废判据，所以规模一点没减。
     */
    const SEEDS = 100
    const MOVES = 60
    const mismatches: string[] = []
    let comparisons = 0

    for (let seed = 1; seed <= SEEDS; seed++) {
      const random = mulberry32(seed)
      const board = createBoard()
      const empty = Array.from({ length: CELL_COUNT }, (_, i) => i)

      for (let move = 0; move < MOVES; move++) {
        const pick = Math.floor(random() * empty.length)
        const cell = empty[pick]
        empty[pick] = empty[empty.length - 1]
        empty.pop()
        board[cell] = random() < 0.5 ? BLACK : WHITE

        // 每一手都做一次全盘扫描（含已占点与空点两种输入）。
        for (let at = 0; at < CELL_COUNT; at++) {
          const point = { x: at % 15, y: Math.floor(at / 15) }
          for (const player of [BLACK, WHITE]) {
            comparisons += 1
            const fast = completesFive(board, point, player)
            const reference = analyzeFast(board, point, player).five
            if (fast !== reference && mismatches.length < 20) {
              mismatches.push(
                `种子 ${seed} 第 ${move + 1} 手，点 (${point.x},${point.y})，${player === BLACK ? '黑' : '白'}：` +
                  `completesFive=${fast}，analyzeFast=${reference}`,
              )
            }
          }
        }
      }
    }

    // 先钉住覆盖量：循环若被改坏（例如跑了 0 次），下面那条「没有不一致」会空洞地成立。
    expect(comparisons).toBe(SEEDS * MOVES * CELL_COUNT * 2)
    expect(mismatches).toEqual([])
  })

  it('界外落点同样与 analyzeFast 一致', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      'BBBB...........',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
    ])
    for (const point of [
      { x: -1, y: 7 },
      { x: 15, y: 7 },
      { x: 3, y: -1 },
      { x: 3, y: 15 },
    ]) {
      for (const player of [BLACK, WHITE]) {
        expect(completesFive(board, point, player)).toBe(analyzeFast(board, point, player).five)
      }
    }
  })
})

describe('analyzeFast 与数组版（analyzeDirection）随机差分', () => {
  it('20 个种子 × 60 手随机棋局上逐项一致', () => {
    const SEEDS = 20
    const MOVES = 60

    for (let seed = 1; seed <= SEEDS; seed++) {
      const random = mulberry32(seed)
      const board = createBoard()
      const empty = Array.from({ length: CELL_COUNT }, (_, i) => i)

      for (let move = 0; move < MOVES; move++) {
        const pick = Math.floor(random() * empty.length)
        const cell = empty[pick]
        empty[pick] = empty[empty.length - 1]
        empty.pop()
        board[cell] = random() < 0.5 ? BLACK : WHITE

        // 每个局面问三个点、黑白两方——包含**已有棋子**的点，
        // 那正是「落点无条件当己方」这条前置行为要覆盖的分支。
        for (let probe = 0; probe < 3; probe++) {
          const at = Math.floor(random() * CELL_COUNT)
          const point = { x: at % 15, y: Math.floor(at / 15) }

          for (const player of [BLACK, WHITE]) {
            expect(
              analyzeFast(board, point, player),
              `种子 ${seed} 第 ${move + 1} 手，点 (${point.x},${point.y})，'${player === BLACK ? '黑' : '白'}'`,
            ).toEqual(referenceFast(board, point, player))
          }
        }

        // 再问一个可能落在**棋盘外**的点：公开函数没有界内前置条件，
        // 两条实现必须对同样的输入给同样的答案（生产调用点都在界内，但这条更便宜也更明确）。
        const off = {
          x: Math.floor(random() * 19) - 2,
          y: Math.floor(random() * 19) - 2,
        }
        for (const player of [BLACK, WHITE]) {
          expect(
            analyzeFast(board, off, player),
            `种子 ${seed} 第 ${move + 1} 手，点 (${off.x},${off.y})，'${player === BLACK ? '黑' : '白'}'`,
          ).toEqual(referenceFast(board, off, player))
        }
      }
    }
  })
})

describe('analyzePoint —— 四方向汇总', () => {
  it('两个方向各有冲四时分别计入', () => {
    // 横向 (3,6)(4,6)(5,6) 黑、左端 (2,6) 白；
    // 纵向 (6,3)(6,4)(6,5) 黑、上端 (6,2) 白。两者在第 6 点交汇。
    const board = boardFromLines([
      '...............',
      '...............',
      '......W........',
      '......B........',
      '......B........',
      '......B........',
      '..WBBB.........',
    ])

    const result = analyzePoint(board, { x: 6, y: 6 }, BLACK)

    expect(result.five).toBe(0)
    expect(result.four + result.openFour).toBeGreaterThanOrEqual(2)
  })

  it('成五时只计 five，不再计更低级的棋型', () => {
    const board = rowBoard('....BBBB.......')

    const result = analyzePoint(board, { x: 8, y: 7 }, BLACK)

    expect(result.five).toBe(1)
    expect(result.openFour).toBe(0)
    expect(result.four).toBe(0)
  })

  it('空盘上任意点都是空计数', () => {
    const board = boardFromLines([])

    expect(analyzePoint(board, { x: 7, y: 7 }, BLACK)).toEqual(counts({}))
  })

  it('四角不越界也不死循环', () => {
    const board = boardFromLines(['B..............'])

    for (const point of [
      { x: 0, y: 0 },
      { x: 14, y: 0 },
      { x: 0, y: 14 },
      { x: 14, y: 14 },
    ]) {
      expect(() => analyzePoint(board, point, BLACK)).not.toThrow()
      expect(() => analyzeFast(board, point, BLACK)).not.toThrow()
    }
  })

  it('接近满盘时四角与中心都不崩', () => {
    const board = boardFromLines([
      'BWBWBWBWBWBWBWB',
      'WBWBWBWBWBWBWBW',
      'BWBWBWBWBWBWBWB',
      'WBWBWBWBWBWBWBW',
      'BWBWBWBWBWBWBWB',
      'WBWBWBWBWBWBWBW',
      'BWBWBWBWBWBWBWB',
      'WBWBWBWBWBWBWBW',
      'BWBWBWBWBWBWBWB',
      'WBWBWBWBWBWBWBW',
      'BWBWBWBWBWBWBWB',
      'WBWBWBWBWBWBWBW',
      'BWBWBWBWBWBWBWB',
      'WBWBWBWBWBWBWBW',
      'BWBWBWBWBWBWBWB',
    ])

    expect(() => analyzePoint(board, { x: 7, y: 7 }, BLACK)).not.toThrow()
    expect(() => analyzeFast(board, { x: 0, y: 14 }, WHITE)).not.toThrow()
  })
})

describe('shapeScore —— 棋型与双威胁', () => {
  it('活四 > 冲四 > 活三 > 眠三 > 活二', () => {
    const openFour = shapeScore(counts({ openFour: 1 }))
    const four = shapeScore(counts({ four: 1 }))
    const openThree = shapeScore(counts({ openThree: 1 }))
    const three = shapeScore(counts({ three: 1 }))
    const openTwo = shapeScore(counts({ openTwo: 1 }))

    expect(openFour).toBeGreaterThan(four)
    expect(four).toBeGreaterThan(openThree)
    expect(openThree).toBeGreaterThan(three)
    expect(three).toBeGreaterThan(openTwo)
  })

  it('成五的分值高于任何组合', () => {
    const five = shapeScore(counts({ five: 1 }))
    const everythingElse = shapeScore(
      counts({ openFour: 2, four: 2, openThree: 2, three: 2, openTwo: 2, two: 2 }),
    )

    expect(five).toBeGreaterThan(everythingElse)
  })

  it('双冲四高于单冲四加活三', () => {
    expect(shapeScore(counts({ four: 2 }))).toBeGreaterThan(shapeScore(counts({ four: 1, openThree: 1 })))
  })

  it('四三组合高于单活三', () => {
    expect(shapeScore(counts({ four: 1, openThree: 1 }))).toBeGreaterThan(
      shapeScore(counts({ openThree: 1 })),
    )
  })

  it('双活三高于单活三', () => {
    expect(shapeScore(counts({ openThree: 2 }))).toBeGreaterThan(shapeScore(counts({ openThree: 1 })))
  })

  it('单活三高于双活二', () => {
    expect(shapeScore(counts({ openThree: 1 }))).toBeGreaterThan(shapeScore(counts({ openTwo: 2 })))
  })

  it('空计数为 0', () => {
    expect(shapeScore(counts({}))).toBe(0)
  })
})

describe('isWinningPoint / threatAt', () => {
  it('补上第五子才算成五点', () => {
    // x = 4,5,6,7 是黑子：第 8 点与第 3 点都能补成五连，第 2 点不行（中间隔着第 3 点）
    const board = rowBoard('....BBBB.......')

    expect(isWinningPoint(board, { x: 8, y: 7 }, BLACK)).toBe(true)
    expect(isWinningPoint(board, { x: 3, y: 7 }, BLACK)).toBe(true)
    expect(isWinningPoint(board, { x: 2, y: 7 }, BLACK)).toBe(false)
  })

  it('对手的成五点不算我的成五点', () => {
    const board = rowBoard('....BBBB.......')

    expect(isWinningPoint(board, { x: 8, y: 7 }, WHITE)).toBe(false)
  })

  it('threatAt 在成五点上取到最高分', () => {
    const board = rowBoard('....BBBB.......')

    expect(threatAt(board, { x: 8, y: 7 }, BLACK)).toBe(shapeScore(counts({ five: 1 })))
  })
})

describe('doubleThreat —— 双重威胁谓词', () => {
  /**
   * 四个夹具都以 (7,7) 为落点，那个点必须是空的。
   *
   * `analyzePoint` 的语义是**假定落子方已经落在 point 上**再分析，
   * 所以直接拿它去分析一个已经有子的点会得到无意义的结果。
   *
   * 实测（改夹具后必须重跑）：
   *   DOUBLE_FOUR  openFour=0 four=2 openThree=0
   *   FOUR_THREE   openFour=0 four=1 openThree=1
   *   DOUBLE_THREE openFour=0 four=0 openThree=2
   *   SINGLE_FOUR  openFour=0 four=1 openThree=0
   */
  const DOUBLE_FOUR = boardFromLines([
    '...............',
    '...............',
    '...............',
    '...............',
    '.......B.......',
    '.......B.......',
    '.......B.......',
    '....BBB.W......',
    '.......W.......',
  ])

  const FOUR_THREE = boardFromLines([
    '...............',
    '...............',
    '...............',
    '...............',
    '.......B.......',
    '.......B.......',
    '...............',
    '....BBB.W......',
  ])

  const DOUBLE_THREE = boardFromLines([
    '...............',
    '...............',
    '...............',
    '...............',
    '.......B.......',
    '.......B.......',
    '...............',
    '....BB.........',
  ])

  const SINGLE_FOUR = boardFromLines([
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '....BBB.W......',
  ])

  const AT = { x: 7, y: 7 }

  it('双四与活四同样有两个成五点，排序分不能退成单冲四', () => {
    const openFour = rowBoard('....BBB........')
    expect(threatAt(DOUBLE_FOUR, AT, BLACK)).toBe(threatAt(openFour, AT, BLACK))
    expect(threatAt(DOUBLE_FOUR, AT, BLACK)).toBeGreaterThan(threatAt(SINGLE_FOUR, AT, BLACK))
  })

  it('两个方向各一个冲四就是双四', () => {
    expect(doubleThreat(analyzePoint(DOUBLE_FOUR, AT, BLACK))).toEqual({
      doubleFour: true,
      fourThree: false,
      doubleThree: false,
    })
  })

  it('一个冲四配一个活三算四三', () => {
    expect(doubleThreat(analyzePoint(FOUR_THREE, AT, BLACK))).toEqual({
      doubleFour: false,
      fourThree: true,
      doubleThree: false,
    })
  })

  it('两个活三算双三', () => {
    expect(doubleThreat(analyzePoint(DOUBLE_THREE, AT, BLACK))).toEqual({
      doubleFour: false,
      fourThree: false,
      doubleThree: true,
    })
  })

  it('只有一个冲四时三条全为假', () => {
    expect(hasDoubleThreat(analyzePoint(SINGLE_FOUR, AT, BLACK))).toBe(false)
  })

  it('活四本身就是两端开口的四，不是双重威胁', () => {
    // 活四已经必胜，但它只出现在一个方向上——判成「双四」会让
    // 「构造活四」和「构造双四」两类题混为一谈。
    const openFour = boardFromLines(['...............', '...............', '...............', '....BBB........'])

    expect(doubleThreat(analyzePoint(openFour, AT, BLACK)).doubleFour).toBe(false)
    expect(hasDoubleThreat(analyzePoint(openFour, AT, BLACK))).toBe(false)
  })

  it('空盘上什么都不算', () => {
    expect(hasDoubleThreat(analyzePoint(createBoard(), AT, BLACK))).toBe(false)
  })
})


describe('前置条件：只对空点调用', () => {

  /**
   * `buildLine` 无条件把落点那一格当成「己方已落下」（`line[CENTER] = player`）——
   * 那正是 `analyzeFast` 的用途（问「我下这里会怎样」）。代价是：**对一颗已有棋子
   * 的点调用，它会给出一个看起来合理、实际上毫无意义的答案**，不抛错也不返回空。
   *
   * 这一条把那个行为钉住，不是为了保护它，而是为了让将来任何改动都变成**刻意决定**。
   * 当前全部生产调用点都只传空点（取点来源只有 `candidateMoves` 与 `threat.ts` 的显式守卫）。
   */
  it('对一颗**对方**的棋子调用时，会假装它是空的并据此作答', () => {
    // 第 7 行：x=4 是白子，x=5..8 是黑子。黑棋在这条线上已经有五连了吗？没有——
    // 白子把左边堵死了，黑棋只有四颗。
    const board = rowBoard('....WBBBB......')

    expect(findWinLine(board, { x: 8, y: 7 })).toBeNull() // 黑棋并没有赢

    // 但若问「黑棋下在 (4,7) 会怎样」——那里明明是白子——它会回答「成五」，
    // 因为落点被强行当成了黑子，于是 x=4..8 凑成五连。
    const threat = analyzeFast(board, { x: 4, y: 7 }, BLACK)
    expect(threat.five).toBe(true)

    // 同一件事换个写法也成立：isWinningPoint 同样只回答「假如这里是空的」。
    expect(isWinningPoint(board, { x: 4, y: 7 }, BLACK)).toBe(true)

    // 对**空点**问同样的问题，答案才是真话：
    // x=5..8 是四颗黑子，左端被白子堵死，所以唯一的成五点是 (9,7)。
    expect(isWinningPoint(board, { x: 9, y: 7 }, BLACK)).toBe(true)
    expect(isWinningPoint(board, { x: 10, y: 7 }, BLACK)).toBe(false)

    // 三个点里只有 (4,7) 那一格是**对方**的棋子，而只有它被答成了「成五」。
    expect(board[7 * 15 + 4]).toBe(WHITE)
  })
})

describe('threatScoreWith —— 四三组合威胁排序分', () => {
  const AT = { x: 7, y: 7 }

  /** 横线是冲四（唯一成五点 (3,7)），竖线是连续活三（y=5,6,7，补 y=4 或 y=8 成活四）。 */
  const FOUR_THREE = boardFromLines([
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '.......B.......',
    '.......B.......',
    '....BBB.W......',
  ])

  /** 横线是冲四（唯一成五点 (3,7)），竖线是隔子活三（y=4,5,7，补 y=6 成活四）。 */
  const BROKEN_THREE_FOUR_THREE = boardFromLines([
    '...............',
    '...............',
    '...............',
    '...............',
    '.......B.......',
    '.......B.......',
    '...............',
    '....BBB.W......',
  ])

  /** 只有横线冲四：另一个方向没有活三，应保持 14,000。 */
  const SINGLE_FOUR = boardFromLines([
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '....BBB.W......',
  ])

  /** 右上边缘四三（避开评测题坐标）：横线冲四、竖线活三沿上边缘一侧开口。 */
  const EDGE_FOUR_THREE = boardFromLines([
    '...............',
    '.........WBBB..',
    '.............B.',
    '.............B.',
  ])
  const EDGE_AT = { x: 13, y: 1 }

  /** 单冲四 + 另一方向眠三（若误把所有单冲四都走精确计分会被抬高）。 */
  const SINGLE_FOUR_WITH_SLEEP_THREE = boardFromLines([
    '...............',
    '...............',
    '...............',
    '...............',
    '.......W.......',
    '.......B.......',
    '.......B.......',
    '....BBB.W......',
  ])

  /** 单冲四 + 另一方向活二（同样必须保持 14,000）。 */
  const SINGLE_FOUR_WITH_OPEN_TWO = boardFromLines([
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '.......B.......',
    '....BBB.W......',
  ])

  /** 隔子冲四 + 另一方向活三：同样应按四三识别。 */
  const BROKEN_FOUR_THREE = boardFromLines([
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '......B........',
    '......B........',
    '....BB..B......',
  ])
  const BROKEN_FOUR_AT = { x: 6, y: 7 }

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

  function transform(
    board: Board,
    point: Point,
    player: Player,
    map: (p: Point) => Point,
    swapColors = false,
  ): { board: Board; point: Point; player: Player } {
    const mapped = createBoard()
    for (let y = 0; y < 15; y++) {
      for (let x = 0; x < 15; x++) {
        const cell = board[y * 15 + x]
        if (cell === 0) continue
        const to = map({ x, y })
        const color = swapColors ? ((3 - cell) as Player) : cell
        mapped[to.y * 15 + to.x] = color
      }
    }
    return {
      board: mapped,
      point: map(point),
      player: swapColors ? ((3 - player) as Player) : player,
    }
  }

  it('连续活三的四三按组合分计分，高于单冲四', () => {
    const fourThreeScore = threatAt(FOUR_THREE, AT, BLACK)

    expect(fourThreeScore).toBe(shapeScore(counts({ four: 1, openThree: 1 })))
    expect(fourThreeScore).toBe(124_000)
    expect(fourThreeScore).toBeGreaterThan(threatAt(SINGLE_FOUR, AT, BLACK))
    expect(fourThreeScore).toBeGreaterThan(shapeScore(counts({ openFour: 1 })))
  })

  it('隔子活三的四三同样被精确识别，不依赖连续三的便宜口径', () => {
    const analyzed = analyzePoint(BROKEN_THREE_FOUR_THREE, AT, BLACK)

    expect(analyzed.four).toBe(1)
    expect(analyzed.openThree).toBe(1)
    expect(doubleThreat(analyzed).fourThree).toBe(true)
    expect(threatAt(BROKEN_THREE_FOUR_THREE, AT, BLACK)).toBe(124_000)
  })

  it('单个冲四没有另一方向活三时仍计 14,000，不被误抬成四三', () => {
    expect(threatAt(SINGLE_FOUR, AT, BLACK)).toBe(14_000)
    expect(doubleThreat(analyzePoint(SINGLE_FOUR, AT, BLACK)).fourThree).toBe(false)
    // 单冲四 + 眠三 / 活二也不行：不能误把 analyzePoint 的全部棋型分带入单冲四分支。
    expect(threatAt(SINGLE_FOUR_WITH_SLEEP_THREE, AT, BLACK)).toBe(14_000)
    expect(threatAt(SINGLE_FOUR_WITH_OPEN_TWO, AT, BLACK)).toBe(14_000)
  })

  it('隔子冲四配另一方向活三同样是四三（124,000）', () => {
    expect(threatAt(BROKEN_FOUR_THREE, BROKEN_FOUR_AT, BLACK)).toBe(124_000)
    expect(doubleThreat(analyzePoint(BROKEN_FOUR_THREE, BROKEN_FOUR_AT, BLACK)).fourThree).toBe(true)
  })

  it('贴边四三按同样的组合语义计分', () => {
    expect(threatAt(EDGE_FOUR_THREE, EDGE_AT, BLACK)).toBe(124_000)
    expect(doubleThreat(analyzePoint(EDGE_FOUR_THREE, EDGE_AT, BLACK)).fourThree).toBe(true)
  })

  it('旋转、镜像与黑白互换后四三得分一致', () => {
    const fixtures = [
      { board: FOUR_THREE, point: AT, player: BLACK },
      { board: EDGE_FOUR_THREE, point: EDGE_AT, player: BLACK },
    ] as const

    for (const fixture of fixtures) {
      for (const map of DIHEDRAL) {
        for (const swapColors of [false, true]) {
          const mapped = transform(fixture.board, fixture.point, fixture.player, map, swapColors)
          expect(threatAt(mapped.board, mapped.point, mapped.player)).toBe(124_000)
          expect(doubleThreat(analyzePoint(mapped.board, mapped.point, mapped.player)).fourThree).toBe(
            true,
          )
        }
      }
    }
  })

  it('预筛不改变四三判定：随机簇局面逐点与 analyzePoint 口径一致', () => {
    let seed = 0x5eed1234
    const next = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 0x1_0000_0000
    }
    let exercised = 0
    for (let round = 0; round < 1500; round++) {
      const board = createBoard()
      for (let y = 3; y <= 11; y++) {
        for (let x = 3; x <= 11; x++) {
          if (x === 7 && y === 7) continue
          const r = next()
          if (r < 0.12) board[y * 15 + x] = 1
          else if (r < 0.24) board[y * 15 + x] = 2
        }
      }
      const fast = analyzeFast(board, AT, BLACK)
      if (!fast.four || fast.five || fast.winningPoints.length !== 1) continue
      exercised++
      const counts = analyzePoint(board, AT, BLACK)
      const expected = doubleThreat(counts).fourThree ? shapeScore(counts) : 14_000
      expect(threatScoreWith(board, AT, BLACK, fast)).toBe(expected)
    }
    expect(exercised).toBeGreaterThan(30)
  })

  it('只在单冲四分支做精确检查，且预筛跳过不可能成四三的候选', () => {
    const counters = startAiCounters()
    try {
      threatAt(FOUR_THREE, AT, BLACK)
      expect(counters.fourThreePrechecks).toBe(1)
      expect(counters.fourThreeChecks).toBe(1)
      expect(counters.fourThreeHits).toBe(1)

      // 单冲四但其他方向连两颗己方子都没有：预筛跳过，不调用 analyzePoint。
      threatAt(SINGLE_FOUR, AT, BLACK)
      expect(counters.fourThreePrechecks).toBe(2)
      expect(counters.fourThreeChecks).toBe(1)
      expect(counters.fourThreeHits).toBe(1)

      // 单冲四 + 眠三：其他方向有两颗己方子，预筛放行做精确检查，但不是四三。
      threatAt(SINGLE_FOUR_WITH_SLEEP_THREE, AT, BLACK)
      expect(counters.fourThreePrechecks).toBe(3)
      expect(counters.fourThreeChecks).toBe(2)
      expect(counters.fourThreeHits).toBe(1)

      // 无四的普通候选（活三）与双成五点候选（活四/双四）不走四三分支。
      threatAt(createBoard(), AT, BLACK)
      const openFour = rowBoard('....BBB........')
      threatAt(openFour, AT, BLACK)
      expect(counters.fourThreePrechecks).toBe(3)
      expect(counters.fourThreeChecks).toBe(2)
      expect(counters.fourThreeHits).toBe(1)
    } finally {
      stopAiCounters()
    }
  })
})

/**
 * 两处**只提速、不改结论**的捷径（2026-12-21）：
 *
 * 1. `scanDirection` 开头的预检——落点沿该方向 ±2 格内没有己方子就不枚举窗口；
 * 2. 四个方向都被预检挡下时 `analyzeFast` 交出同一个共用对象，`threatScoreWith` 认出它就不再跑
 *    连续口径（`analyzeRuns`）。
 *
 * 搜索每个节点对每个候选各算两次这条路径，所以它们必须与「不走捷径」逐点同答案——
 * 下面三条用例各拿一份独立的参照去对：数组版（`analyzeDirection`）、等值副本、朴素的连续口径。
 * 撤掉或改错任一处捷径（把 ±2 收成 ±1、只要有一个方向安静就当全安静、界外读成空位……）都会红。
 */
describe('稀疏预检与安静点捷径不改结论（差分）', () => {
  /** 中央 9×9 随机落子（密度可调）——既有大片四周无子的点，也有足够多的四与三。 */
  function clusterBoard(random: () => number, density: number): Board {
    const board = createBoard()
    for (let y = 0; y < 15; y++) {
      for (let x = 0; x < 15; x++) {
        // 边上也零星放几颗：贴边的读格正是界外判断最容易出错的地方。
        const inner = x >= 3 && x <= 11 && y >= 3 && y <= 11
        const r = random()
        const p = inner ? density : 0.04
        if (r < p) board[y * 15 + x] = BLACK
        else if (r < p * 2) board[y * 15 + x] = WHITE
      }
    }
    return board
  }

  /** 朴素的连续口径：逐格读、界外当「被堵」。与 `analyzeRuns` 的实现方式无关。 */
  function referenceRunsScore(board: Board, point: Point, player: Player): number {
    const read = (x: number, y: number): number =>
      Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < 15 && y >= 0 && y < 15
        ? board[y * 15 + x]!
        : -1
    const patch: Partial<ShapeCount> = {}
    const bump = (key: 'openThree' | 'three' | 'openTwo' | 'two') => {
      patch[key] = (patch[key] ?? 0) + 1
    }

    for (const dir of DIRECTIONS) {
      let forward = 0
      while (read(point.x + dir.x * (forward + 1), point.y + dir.y * (forward + 1)) === player) forward++
      let backward = 0
      while (read(point.x - dir.x * (backward + 1), point.y - dir.y * (backward + 1)) === player) backward++

      const total = forward + backward + 1
      const openEnds =
        (read(point.x + dir.x * (forward + 1), point.y + dir.y * (forward + 1)) === 0 ? 1 : 0) +
        (read(point.x - dir.x * (backward + 1), point.y - dir.y * (backward + 1)) === 0 ? 1 : 0)

      if (total === 3 && openEnds === 2) bump('openThree')
      else if (total === 3 && openEnds === 1) bump('three')
      else if (total === 2 && openEnds === 2) bump('openTwo')
      else if (total === 2 && openEnds === 1) bump('two')
    }

    return shapeScore(counts(patch))
  }

  const ROUNDS = 240
  /** 空盘上任意一点都是「四个方向全安静」，拿到的就是那个共用对象。 */
  const quiet = analyzeFast(createBoard(), { x: 7, y: 7 }, BLACK)

  it('analyzeFast 在全盘每个点上与数组版逐项一致（含四周无己方子的点）', () => {
    const mismatches: string[] = []
    let comparisons = 0
    let quietPoints = 0
    let withWinningPoints = 0

    for (let round = 0; round < ROUNDS; round++) {
      const random = mulberry32(0x51de + round)
      const board = clusterBoard(random, 0.06 + (round % 6) * 0.03)

      for (let at = 0; at < CELL_COUNT; at++) {
        const point = { x: at % 15, y: Math.floor(at / 15) }
        for (const player of [BLACK, WHITE]) {
          comparisons++
          const fast = analyzeFast(board, point, player)
          const reference = referenceFast(board, point, player)
          if (fast === quiet) quietPoints++
          if (reference.five || reference.winningPoints.length > 0) withWinningPoints++
          if (
            (fast.five !== reference.five ||
              fast.openFour !== reference.openFour ||
              fast.four !== reference.four ||
              JSON.stringify(fast.winningPoints) !== JSON.stringify(reference.winningPoints)) &&
            mismatches.length < 20
          ) {
            mismatches.push(
              `第 ${round} 轮，点 (${point.x},${point.y})，${player === BLACK ? '黑' : '白'}：` +
                `${JSON.stringify(fast)} ≠ ${JSON.stringify(reference)}`,
            )
          }
        }
      }
    }

    expect(comparisons).toBe(ROUNDS * CELL_COUNT * 2)
    // 两类点都得真的出现过，否则「没有不一致」是空洞的。
    expect(quietPoints).toBeGreaterThan(10_000)
    expect(withWinningPoints).toBeGreaterThan(1_000)
    expect(mismatches).toEqual([])
  })

  it('共用的安静结果不带任何威胁；有己方邻子的点不共用它', () => {
    expect(quiet).toEqual({ five: false, openFour: false, four: false, winningPoints: [] })
    // 只要有一个方向的 ±2 内有己方子，就不是那个共用对象——即便它的四个字段碰巧一样。
    const oneNeighbor = boardFromLines([...Array.from({ length: 7 }, () => ''), '.........B.....'])
    const nearby = analyzeFast(oneNeighbor, { x: 7, y: 7 }, BLACK)
    expect(nearby).toEqual(quiet)
    expect(nearby).not.toBe(quiet)
    // 对手的子不算：对黑是「有邻子」的点，对白仍是全安静。
    expect(analyzeFast(oneNeighbor, { x: 7, y: 7 }, WHITE)).toBe(quiet)
  })

  it('threatScoreWith：认出共用的安静结果与拿到等值副本得分相同，且都等于朴素连续口径', () => {
    const mismatches: string[] = []
    let quietPoints = 0
    let runPoints = 0
    let scoredRuns = 0

    for (let round = 0; round < ROUNDS; round++) {
      const random = mulberry32(0xa11ce + round)
      const board = clusterBoard(random, 0.06 + (round % 6) * 0.03)

      for (let at = 0; at < CELL_COUNT; at++) {
        if (board[at] !== 0) continue
        const point = { x: at % 15, y: Math.floor(at / 15) }
        for (const player of [BLACK, WHITE]) {
          const fast = analyzeFast(board, point, player)
          const viaShared = threatScoreWith(board, point, player, fast)
          // 展开成新对象：`threatScoreWith` 认不出它，只能老老实实跑完整条路径。
          const viaCopy = threatScoreWith(board, point, player, { ...fast })
          let expected = viaCopy
          if (fast === quiet) quietPoints++
          if (!fast.five && fast.winningPoints.length === 0) {
            runPoints++
            expected = referenceRunsScore(board, point, player)
            if (expected > 0) scoredRuns++
          }
          if ((viaShared !== viaCopy || viaShared !== expected) && mismatches.length < 20) {
            mismatches.push(
              `第 ${round} 轮，点 (${point.x},${point.y})，${player === BLACK ? '黑' : '白'}：` +
                `共用 ${viaShared}，副本 ${viaCopy}，朴素口径 ${expected}`,
            )
          }
        }
      }
    }

    expect(quietPoints).toBeGreaterThan(10_000)
    expect(runPoints).toBeGreaterThan(quietPoints)
    expect(scoredRuns).toBeGreaterThan(5_000)
    expect(mismatches).toEqual([])
  })
})
