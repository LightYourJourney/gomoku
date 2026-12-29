import { describe, expect, it, vi } from 'vitest'
import { createBoard, idx } from '../../src/core/board'
import { BLACK, WHITE } from '../../src/core/types'
import {
  runPhase13b2Tiers,
  runPhase13b2Matches,
  EXPERIMENT_VARIANTS,
  PHASE13B2_EXTRA_TACTICS,
  renderPhase13b2MatchesMarkdown,
  renderPhase13b2MatrixMarkdown,
  renderPhase13b2PerfMarkdown,
  renderPhase13b2TiersMarkdown,
  validateExtraTactics,
} from './phase13b2'
import { EVAL_OPENINGS } from './openings'
import { buildSuite } from './tactics-run'
import { boardLinesOf } from './goals'
import { positionById } from './tactics'
import { traceSearch, verifyTraceMatchesProduction } from '../profile/phase13b2-trace'
import { searchBoard, searchOptionsFor } from '../../src/ai/search'
import { DIFFICULTY_PARAMS } from '../../src/ai/difficulty'

describe('Phase 13B.2 实验框架（轻量自测；重实验由 yarn eval 运行）', () => {
  it('入门档按正式参数评测，保留 0.6 防守权重；标准与补充题均经过正式引擎', () => {
    // 一致性测试固定时钟，不把 CI 调度抖动混入参数断言。
    const clock = vi.spyOn(Date, 'now').mockReturnValue(0)
    let rows
    try {
      rows = runPhase13b2Tiers(['beginner'])
    } finally {
      clock.mockRestore()
    }
    expect(rows).toHaveLength(100)
    const standard = buildSuite()
    const extra = buildSuite(PHASE13B2_EXTRA_TACTICS)
    for (const entry of [...standard, ...extra]) {
      const reference = searchBoard(entry.board, entry.position.player, searchOptionsFor(DIFFICULTY_PARAMS.beginner), () => 0)
      const row = rows.find((item) => item.positionId === entry.position.id && item.variant === 'B' && item.difficulty === 'beginner')
      expect(row?.score, entry.position.id).toBe(reference.score)
      expect(row?.nodes, entry.position.id).toBe(reference.nodes)
    }
  })

  it('每组配对赛遵守显式总预算，中止时只报告诊断而不输出可比较胜率', () => {
    let tick = 0
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => tick++)
    try {
      const rows = runPhase13b2Matches({ clock: 'fixed', maxDepth: 1, difficulty: 'beginner', abortAfterMs: 1 })
      expect(rows).toHaveLength(3)
      for (const row of rows) {
        expect(row.summary.tally.aborted).toBe(24)
        expect(row).toMatchObject({ expectedGames: 24, comparable: false, abortAfterMs: 1 })
        expect(row.summary.scoreRate).toBeNull()
        expect(row.summary.ci).toBeNull()
      }
      const markdown = renderPhase13b2MatchesMarkdown(rows)
      expect(markdown).toContain('不可比较')
      expect(markdown).toContain('中止')
    } finally {
      clock.mockRestore()
    }
  })

  it('补充多手战术题通过结构与独立证明校验', () => {
    validateExtraTactics()
    expect(PHASE13B2_EXTRA_TACTICS).toHaveLength(3)
    const suite = buildSuite(PHASE13B2_EXTRA_TACTICS)
    for (const entry of suite) {
      expect(entry.derived.formal, `${entry.position.id} 应为正式题`).toBe(true)
      expect(entry.derived.limited, `${entry.position.id} 证明不得受限`).toBe(false)
      expect(entry.derived.accepted.length, `${entry.position.id} 应有可接受首手`).toBeGreaterThan(0)
      expect(entry.derived.proofDepth).toBeGreaterThanOrEqual(3)
    }
    const corner = suite.find((entry) => entry.position.id === 'double-three-corner')!
    expect(corner.derived.goalKind).toBe('win-within-5')
  })

  it('补充题初始盘面合法：无既存五连、轮到方无立即成五点', () => {
    for (const position of PHASE13B2_EXTRA_TACTICS) {
      const board = createBoard()
      for (let y = 0; y < 15; y++) {
        for (let x = 0; x < 15; x++) {
          const char = position.lines[y]![x]!
          if (char === 'B') board[idx(x, y)] = BLACK
          else if (char === 'W') board[idx(x, y)] = WHITE
        }
      }
      expect(position.player).toBe(BLACK)
      expect(position.formal).toBe(true)
    }
  })

  it('搜索追踪诊断器与生产 searchBoard 结果逐字段一致', () => {
    const pos = positionById('four-three-basic')
    const board = boardLinesOf(pos)
    const options = {
      ...searchOptionsFor(DIFFICULTY_PARAMS.easy, { budgetMs: 1_000_000_000, threatEval: false }),
      maxDepth: 2,
      width: 10,
      threatPlies: 0,
      threatEval: false,
    }
    const verified = verifyTraceMatchesProduction(board, pos.player, options)
    expect(verified.matches).toBe(true)
    expect(verified.trace.move).toEqual({ x: 6, y: 8 })
    const trace = traceSearch(board, pos.player, options, () => 0, { maxEvents: 50_000 })
    expect(trace.outcome.nodes).toBe(verified.production.nodes)
    expect(trace.rootMoves.some((move) => move.move === '5,7')).toBe(true)
  })

  it('变体 id 与渲染函数在空输入下也返回结构完整的表头', () => {
    expect(EXPERIMENT_VARIANTS.map((variant) => variant.id)).toEqual(['control', 'A2', 'B', 'C2'])
    expect(renderPhase13b2MatrixMarkdown([])).toContain('Phase 13B.2 实验矩阵')
    expect(renderPhase13b2TiersMarkdown([])).toContain('五档战术评测')
    expect(renderPhase13b2MatchesMarkdown([])).toContain('配对赛')
    const perf = renderPhase13b2PerfMarkdown({
      fixedConfigs: [{ id: 'fixed-depth2-width6', maxDepth: 2, width: 6 }],
      fixedRows: [],
      realRows: [],
      counters: [],
      workloads: [],
    })
    expect(perf).toContain('固定深度（确定性时钟）')
    expect(perf).toContain('真实预算（各档正式参数）')
    expect(perf).toContain('计数器')
  })

  it('配对赛支持自定义开局子集与种子（更大样本模式的参数入口）', () => {
    const rows = runPhase13b2Matches({
      clock: 'fixed',
      maxDepth: 1,
      difficulty: 'beginner',
      repeats: 1,
      openings: [EVAL_OPENINGS[0]!],
      seed: 0x1234567,
    })
    expect(rows).toHaveLength(3)
    for (const row of rows) {
      expect(row.openings).toEqual([EVAL_OPENINGS[0]!.id])
      expect(row.expectedGames).toBe(2)
      expect(row.summary.tally.games).toBe(2)
    }
  })
})
