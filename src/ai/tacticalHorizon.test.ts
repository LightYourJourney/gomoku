import { describe, expect, it } from 'vitest'
import { createBoard, idx } from '../core/board'
import { BLACK, WHITE, type Board, type Player } from '../core/types'
import { boardFromLines } from '../test/board-fixtures'
import { DIFFICULTY_PARAMS } from './difficulty'
import { SHAPE_VALUES, WIN_SCORE } from './evaluate'
import { createIncrementalEvaluator } from './incrementalEvaluate'
import { startAiCounters, stopAiCounters } from './metrics'
import { searchBoard, searchOptionsFor, settleLeaf } from './search'

/**
 * Phase 13B.2 实验性质测试：威胁感知叶子评估（Experiment B）与选择性战术延伸（Experiment A）。
 *
 * 性质来自通用棋型语义，不依赖评测题坐标：
 * - 威胁感知结算只在实际存在一步成活四/双四的胜着时返回胜分，不接受单纯静态分抬升；
 * - 延伸受路径预算约束、受时间预算约束，关闭时与基线逐字段一致。
 */

function place(board: Board, x: number, y: number, player: Player): void {
  board[idx(x, y)] = player
}

/**
 * 通用四三局面的「落子 + 被强制堵」之后：黑刚把四三下在 (8,5)，白堵住冲四的
 * 成五点 (12,5)。此时黑在列 8 有一个开放活三 (8,5)(8,6)(8,7)，下一步在
 * (8,4) 或 (8,8) 即可做成活四，静态分只有活三档 12,000。
 */
function afterForcedBlock(): { board: Board; player: Player } {
  const board = createBoard()
  for (const [x, y] of [
    [8, 5],
    [9, 5],
    [10, 5],
    [11, 5],
    [8, 6],
    [8, 7],
  ] as const) {
    place(board, x, y, BLACK)
  }
  place(board, 7, 5, WHITE)
  place(board, 12, 5, WHITE)
  return { board, player: BLACK }
}

/**
 * 通用「四三 + 双活三诱饵」：黑落 (8,5) 是四三（横线冲四 + 竖线活三）；
 * 黑落 (5,11) 只形成两条活三（横向与纵向），第 1 层静态分 24,000，高于四三
 * 被堵后的 12,000。浅层控制引擎会偏好诱饵，威胁感知/延伸应识别四三。
 */
function fourThreeWithDoubleThreeDecoy(): Board {
  const board = createBoard()
  // 四三：横线 (9,5)(10,5)(11,5) + 竖线 (8,6)(8,7)，左端 (7,5) 白堵。
  for (const [x, y] of [
    [9, 5],
    [10, 5],
    [11, 5],
    [8, 6],
    [8, 7],
  ] as const) {
    place(board, x, y, BLACK)
  }
  place(board, 7, 5, WHITE)
  // 右端堵住：否则 (12,5) 本身就能做成活四，成为另一个（非四三的）胜着。
  place(board, 13, 5, WHITE)
  // 诱饵 (5,11)：横向 (4,11)(6,11) 与纵向 (5,10)(5,12) 两组黑子。
  for (const [x, y] of [
    [4, 11],
    [6, 11],
    [5, 10],
    [5, 12],
  ] as const) {
    place(board, x, y, BLACK)
  }
  return board
}

const baseOptions = (overrides: Record<string, unknown> = {}) => ({
  ...searchOptionsFor(DIFFICULTY_PARAMS.easy, { budgetMs: 1_000_000_000, threatEval: false }),
  maxDepth: 1,
  width: 10,
  threatPlies: 0,
  ...overrides,
})

describe('Experiment B — 威胁感知叶子评估', () => {
  it('searchOptionsFor 默认开启威胁评估；显式 false 可退回基线', () => {
    expect(searchOptionsFor(DIFFICULTY_PARAMS.easy).threatEval).toBe(true)
    expect(searchOptionsFor(DIFFICULTY_PARAMS.easy, { threatEval: false }).threatEval).toBe(false)
    const board = fourThreeWithDoubleThreeDecoy()
    const on = searchBoard(board, BLACK, { ...searchOptionsFor(DIFFICULTY_PARAMS.easy, { budgetMs: 1_000_000_000 }), maxDepth: 1, width: 10, threatPlies: 0 }, () => 0)
    const off = searchBoard(board, BLACK, { ...searchOptionsFor(DIFFICULTY_PARAMS.easy, { budgetMs: 1_000_000_000, threatEval: false }), maxDepth: 1, width: 10, threatPlies: 0 }, () => 0)
    expect(on.move).toEqual({ x: 8, y: 5 })
    expect(off.move).toEqual({ x: 5, y: 11 })
  })

  it('增量评估器的三窗口特征与盘面一致，默认关闭时不维护', () => {
    const { board } = afterForcedBlock()
    const evaluator = createIncrementalEvaluator(board, { features: true })
    expect(evaluator.hasThreeWindow(BLACK)).toBe(true)
    expect(evaluator.hasThreeWindow(WHITE)).toBe(false)
    expect(evaluator.threeWindowLines(BLACK).length).toBeGreaterThan(0)
    const empty = createIncrementalEvaluator(createBoard(), { features: true })
    expect(empty.hasThreeWindow(BLACK)).toBe(false)
    expect(empty.hasThreeWindow(WHITE)).toBe(false)
    expect(empty.threeWindowLines(BLACK)).toEqual([])
    // 默认构造不开启特征，结果仍与全盘评估一致。
    const plain = createIncrementalEvaluator(board)
    expect(plain.hasThreeWindow(BLACK)).toBe(false)
    expect(plain.score(BLACK)).toBe(evaluator.score(BLACK))
  })

  it('开启威胁感知后，强制堵后的一步活四胜着按胜分结算（关闭时维持静态分）', () => {
    const { board, player } = afterForcedBlock()
    const staticScore = createIncrementalEvaluator(board, { features: true }).score(player)
    expect(staticScore).toBe(SHAPE_VALUES.openThree)

    const off = settleLeaf(board, player, 2, { evaluator: createIncrementalEvaluator(board, { features: true }) })
    expect(off).toBe(staticScore)

    const on = settleLeaf(board, player, 2, {
      evaluator: createIncrementalEvaluator(board, { features: true }),
      options: baseOptions({ threatEval: true }),
    })
    expect(on).toBe(WIN_SCORE - 4)
  })

  it('普通安静局面威胁感知不改变静态分', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '......WB.......',
      '.....BWB.......',
      '......BW.......',
    ])
    const evaluator = createIncrementalEvaluator(board, { features: true })
    expect(settleLeaf(board, BLACK, 2, { evaluator, options: baseOptions({ threatEval: true }) })).toBe(
      evaluator.score(BLACK),
    )
  })


  it('两端被堵死的三子既无强威胁也无三窗口，不触发威胁感知', () => {
    const board = createBoard()
    for (const x of [6, 7, 8] as const) place(board, x, 7, BLACK)
    place(board, 5, 7, WHITE)
    place(board, 9, 7, WHITE)
    const evaluator = createIncrementalEvaluator(board, { features: true })
    expect(evaluator.hasThreeWindow(BLACK)).toBe(false)
    expect(evaluator.threeWindowLines(BLACK)).toEqual([])
    expect(settleLeaf(board, BLACK, 2, { evaluator, options: baseOptions({ threatEval: true }) })).toBe(
      evaluator.score(BLACK),
    )
  })

  it('一侧被堵的眠三有三窗口但不是强威胁，不触发威胁感知', () => {
    const board = createBoard()
    for (const x of [6, 7, 8] as const) place(board, x, 7, BLACK)
    place(board, 5, 7, WHITE)
    const evaluator = createIncrementalEvaluator(board, { features: true })
    expect(evaluator.hasThreeWindow(BLACK)).toBe(true)
    expect(evaluator.threeWindowLines(BLACK).length).toBeGreaterThan(0)
    expect(settleLeaf(board, BLACK, 2, { evaluator, options: baseOptions({ threatEval: true }) })).toBe(
      evaluator.score(BLACK),
    )
  })

  it('含三窗口但不能一步做活四的局面不触发威胁感知（不误报胜分）', () => {
    // 斜向分散的 3 子 + 2 空窗口不总能连成活四：构造一个含三窗口但落点无法
    // 做出两个成五点的通用局面（用实际逐点扫描确认）。
    const board = createBoard()
    // 横线 (6,7)(7,7)(8,7) 被白 (5,7)(9,7) 堵死；另一方向 (7,6)(7,8)(7,9) 也被堵。
    for (const [x, y] of [[6, 7], [7, 7], [8, 7], [7, 6], [7, 8], [7, 9]] as const) {
      place(board, x, y, BLACK)
    }
    for (const [x, y] of [[5, 7], [9, 7], [7, 5], [7, 10]] as const) {
      place(board, x, y, WHITE)
    }
    const evaluator = createIncrementalEvaluator(board, { features: true })
    const value = settleLeaf(board, BLACK, 2, { evaluator, options: baseOptions({ threatEval: true }) })
    expect(value).toBeLessThan(WIN_SCORE - 100_000)
  })

  it('开启威胁感知时对手已有成五点不会误判为胜', () => {
    const board = createBoard()
    // 黑可一步做活四，但白已有四连（一步成五）——黑必须堵，不能判黑胜。
    for (const [x, y] of [[8, 5], [8, 6], [8, 7]] as const) place(board, x, y, BLACK)
    for (const [x, y] of [[4, 10], [5, 10], [6, 10], [7, 10]] as const) place(board, x, y, WHITE)
    place(board, 3, 10, WHITE)
    const evaluator = createIncrementalEvaluator(board, { features: true })
    expect(evaluator.hasFivePoint(WHITE)).toBe(true)
    const value = settleLeaf(board, BLACK, 2, { evaluator, options: baseOptions({ threatEval: true }) })
    expect(value).toBeLessThan(0)
  })

  it('四三浅层失败问题在关闭 VCF 时得到修复（合成局面：不会被双活三诱饵压过）', () => {
    const board = fourThreeWithDoubleThreeDecoy()

    const control = searchBoard(board, BLACK, baseOptions({ maxDepth: 1 }), () => 0)
    const aware = searchBoard(board, BLACK, baseOptions({ maxDepth: 1, threatEval: true }), () => 0)
    expect(control.reason).toBe('search')
    expect(aware.reason).toBe('search')
    expect(control.move).toEqual({ x: 5, y: 11 })
    expect(aware.move).toEqual({ x: 8, y: 5 })

    // 深度 2 仍能恢复正确选择（与实验前的行为对照）。
    const aware2 = searchBoard(board, BLACK, baseOptions({ maxDepth: 2, threatEval: true }), () => 0)
    expect(aware2.move).toEqual({ x: 8, y: 5 })
  })
})

describe('Experiment A — 选择性战术延伸', () => {
  it('延伸受路径预算约束且改变关键局面浅层选择', () => {
    const board = fourThreeWithDoubleThreeDecoy()

    const control = searchBoard(board, BLACK, baseOptions({ maxDepth: 1 }), () => 0)
    const extended = searchBoard(
      board,
      BLACK,
      baseOptions({ maxDepth: 1, extension: { maxPlies: 2 } }),
      () => 0,
    )
    expect(control.reason).toBe('search')
    expect(extended.reason).toBe('search')
    expect(control.move).toEqual({ x: 5, y: 11 })
    expect(extended.move).toEqual({ x: 8, y: 5 })
    expect(extended.nodes).toBeGreaterThan(control.nodes)
  })

  it('关闭延伸时与基线逐字段一致', () => {
    const { board, player } = afterForcedBlock()
    const options = baseOptions({ maxDepth: 2 })
    const plain = searchBoard(board, player, options, () => 0)
    const zero = searchBoard(board, player, { ...options, extension: { maxPlies: 0 } }, () => 0)
    expect(zero).toEqual(plain)
  })

  it('延伸触发次数受路径预算约束并可由计数器观察', () => {
    const { board, player } = afterForcedBlock()
    const options = baseOptions({ maxDepth: 1, extension: { maxPlies: 2 } })
    startAiCounters()
    const outcome = searchBoard(board, player, options, () => 0)
    const counters = stopAiCounters()!
    expect(outcome.reason).toBe('search')
    expect(counters.tacticalExtensions).toBeGreaterThan(0)
    expect(counters.tacticalExtensions).toBeLessThanOrEqual(outcome.nodes)
  })

  it('时间预算耗尽后延伸立刻收手，不越过截止时间', () => {
    const { board, player } = afterForcedBlock()
    let calls = 0
    const now = (): number => {
      calls++
      return calls > 3 ? 100_000 : 0
    }
    const options = baseOptions({ maxDepth: 2, extension: { maxPlies: 2 }, budgetMs: 10 })
    const outcome = searchBoard(board, player, options, now)
    expect(['search', 'timeout']).toContain(outcome.reason)
    expect(outcome.move).not.toBeNull()
  })
})
