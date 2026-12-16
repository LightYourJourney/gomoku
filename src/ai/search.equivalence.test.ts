import { describe, expect, it } from 'vitest'
import { BLACK } from '../core/types'
import { boardFromLines, nearlyFullBoard } from '../test/board-fixtures'
import { DIFFICULTY_PARAMS } from './difficulty'
import { searchBoard, searchOptionsFor } from './search'

/**
 * 固定深度下的搜索输出快照。
 *
 * 用途只有一个：**给「纯性能优化」划一条语义红线**。这一阶段会改着法排序与候选生成的
 * 内部实现；只要它们真的只是「同样的事做得更快」，固定深度下的
 * 着法 / 分值 / 节点数 / 置换表命中数就**一个都不能变**。
 *
 * 这些数字是优化前（`6e16ed0`）用同一段代码跑出来的。它们不是「正确答案」，
 * 而是「行为没变的证据」。真要改搜索策略，就应该先改这里——那是一次显式决定。
 *
 * `search-2`（2026-12-08：叶子判成五点、深度不足的置换表条目交出着法排序）是这样一次决定：
 * 四个局面的着法与分值没变，`opening` / `quiet-midgame` / `endgame` 的节点数或命中数按新值更新。
 *
 * `search-4`（Phase 13B.1：四三组合按真实组合威胁排序）也是一次显式决定：
 * `threatScoreWith()` 在单冲四分支识别另一方向活三，四三得分从单冲四的 14,000
 * 变为组合分 124,000。四个局面的着法、分值、深度与命中数不变；`quiet-midgame`
 * 的固定深度节点数因排序变化从 860 变为 862。
 *
 * `search-5`（Phase 13B.2：威胁感知叶子评估默认开启）是第三次显式策略变更：
 * 叶子在轮走方存在「3 子 + 2 空」窗口且能一步做活四/双四时，按 3 手内强制胜结算
 * 而不是只看静态分。`quiet-midgame` 分值 1600 → 999994（叶子识别到强制胜，节点 862 → 795），
 * `double-three` 分值 800 → -0（节点 286 → 288），`endgame` 节点 272 → 273；着法不变。
 * 显式传 `threatEval: false` 可退回 `search-4` 的静态叶子评估。
 */

interface Golden {
  readonly name: string
  readonly board: ReturnType<typeof boardFromLines>
  readonly depth: number
  readonly move: { readonly x: number; readonly y: number }
  readonly score: number
  readonly reached: number
  readonly nodes: number
  readonly ttHits: number
  readonly reason: string
}

const QUIET_MIDGAME = boardFromLines([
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

const GOLDENS: readonly Golden[] = [
  {
    name: 'opening',
    board: boardFromLines(['...............', '...............', '...............', '......WB.......']),
    depth: 3,
    move: { x: 6, y: 4 },
    score: 800,
    reached: 3,
    nodes: 363,
    ttHits: 0,
    reason: 'search',
  },
  {
    name: 'quiet-midgame',
    board: QUIET_MIDGAME,
    depth: 4,
    move: { x: 6, y: 5 },
    score: 999994,
    reached: 4,
    nodes: 795,
    ttHits: 15,
    reason: 'search',
  },
  {
    name: 'double-three',
    board: boardFromLines([
      '...............',
      '...............',
      '...............',
      '..........B....',
      '.......B.......',
      '......B........',
      '.....W.W.......',
      '......W........',
    ]),
    depth: 3,
    move: { x: 8, y: 3 },
    score: -0,
    reached: 3,
    nodes: 288,
    ttHits: 0,
    reason: 'search',
  },
  {
    name: 'endgame（接近满盘）',
    board: nearlyFullBoard(),
    depth: 4,
    move: { x: 8, y: 7 },
    score: 0,
    reached: 4,
    nodes: 273,
    ttHits: 7,
    reason: 'search',
  },
]

describe('固定深度搜索输出（行为红线）', () => {
  it.each(GOLDENS.map((g) => [g.name, g] as const))('%s', (_name, golden) => {
    const options = {
      ...searchOptionsFor(DIFFICULTY_PARAMS.hard, { budgetMs: 1_000_000_000 }),
      maxDepth: golden.depth,
    }

    const result = searchBoard(golden.board, BLACK, options, () => 0)

    expect(result.move).toEqual(golden.move)
    expect(result.score).toBe(golden.score)
    expect(result.depth).toBe(golden.reached)
    expect(result.nodes).toBe(golden.nodes)
    expect(result.ttHits).toBe(golden.ttHits)
    expect(result.reason).toBe(golden.reason)
  })
})
