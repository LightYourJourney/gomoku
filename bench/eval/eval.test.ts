import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createBoard, idx } from '../../src/core/board'
import { boardLinesOf, deriveGoal, judgeTacticCase } from './goals'
import { runEngine } from './engine'
import { buildMeta, metaLines, writeExperiment } from './meta'
import { positionById, TACTICS } from './tactics'
import { aggregateTier, buildSuite, renderTacticsMarkdown, summarizeSuite, runTacticsTier } from './tactics-run'
import { distribution, num, pct, percentile } from './stats'
import type { DerivedGoal, EvalPosition, TacticCaseResult } from './types'
import { pointKey } from './types'
import { runBudgetSweep, runDepthLadder, runWidthSweep } from './search-quality'

function fakeOutcome(overrides: Partial<Parameters<typeof judgeTacticCase>[3]> & Record<string, unknown> = {}) {
  return {
    move: { x: 4, y: 7 },
    score: 0,
    reason: 'search' as const,
    depth: 1,
    nodes: 10,
    ttHits: 0,
    elapsedMs: 1,
    ...overrides,
  }
}

function openFourPosition(): { position: EvalPosition; board: ReturnType<typeof boardLinesOf>; derived: DerivedGoal } {
  const position = positionById('win-open-four-horizontal')
  const board = boardLinesOf(position)
  return { position, board, derived: deriveGoal(position, board) }
}

describe('判定结果分类', () => {
  it('多解题目：任一可接受点都算通过', () => {
    const { position, board, derived } = openFourPosition()
    for (const x of [4, 9]) {
      const judged = judgeTacticCase(position, board, derived, fakeOutcome({ move: { x, y: 7 } }))
      expect(judged.verdict).toBe('pass')
      expect(judged.correct).toBe(true)
      expect(judged.legalMove).toBe(true)
    }
    const wrong = judgeTacticCase(position, board, derived, fakeOutcome({ move: { x: 0, y: 0 } }))
    expect(wrong.verdict).toBe('fail')
    expect(wrong.correct).toBe(false)
    expect(wrong.legalMove).toBe(true)
  })

  it('非法着法、空着法与引擎异常都不通过，并保留原因', () => {
    const { position, board, derived } = openFourPosition()
    const occupied = judgeTacticCase(position, board, derived, fakeOutcome({ move: { x: 5, y: 7 } }))
    expect(occupied.legalMove).toBe(false)
    expect(occupied.verdict).toBe('fail')

    const nullMove = judgeTacticCase(position, board, derived, fakeOutcome({ move: null }))
    expect(nullMove.legalMove).toBe(false)
    expect(nullMove.verdict).toBe('fail')

    const errored = judgeTacticCase(position, board, derived, { error: 'boom' })
    expect(errored.reason).toBe('engine-error')
    expect(errored.verdict).toBe('fail')
    expect(errored.error).toBe('boom')
    expect(errored.timeoutClass).toBe('none')
  })

  it('超时区分已完成迭代层与零层贪心兜底', () => {
    const { position, board, derived } = openFourPosition()
    const fallback = judgeTacticCase(
      position,
      board,
      derived,
      fakeOutcome({ move: { x: 4, y: 7 }, reason: 'timeout', depth: 0 }),
    )
    expect(fallback.timedOut).toBe(true)
    expect(fallback.fallback).toBe(true)
    expect(fallback.timeoutClass).toBe('timeout-fallback-depth0')
    expect(fallback.verdict).toBe('pass')

    const completed = judgeTacticCase(
      position,
      board,
      derived,
      fakeOutcome({ move: { x: 0, y: 0 }, reason: 'timeout', depth: 3 }),
    )
    expect(completed.timedOut).toBe(true)
    expect(completed.fallback).toBe(false)
    expect(completed.timeoutClass).toBe('timeout-completed-depth')
    expect(completed.verdict).toBe('fail')

    const shortcut = judgeTacticCase(position, board, derived, fakeOutcome({ move: { x: 9, y: 7 }, reason: 'win', depth: 0 }))
    expect(shortcut.timeoutClass).toBe('shortcut')
    expect(shortcut.verdict).toBe('pass')
  })

  it('必败题不计分，只输出防守画像', () => {
    const position = positionById('block-open-four-lost')
    const board = boardLinesOf(position)
    const derived = deriveGoal(position, board)
    const blocking = judgeTacticCase(position, board, derived, fakeOutcome({ move: { x: 4, y: 7 } }))
    expect(blocking.verdict).toBe('diagnostic')
    expect(blocking.correct).toBeNull()
    expect(blocking.defense?.blocksImmediateThreats).toBe(1)
    expect(blocking.defense?.opponentImmediateThreats).toBe(2)
    expect(blocking.defense?.classification).toBe('blocks-threat')

    const unrelated = judgeTacticCase(position, board, derived, fakeOutcome({ move: { x: 14, y: 14 } }))
    expect(unrelated.verdict).toBe('diagnostic')
    expect(unrelated.defense?.blocksImmediateThreats).toBe(0)
    expect(unrelated.defense?.classification).toBe('unrelated')
  })

  it('安静局面诊断只核验声称必胜的实际首着，不冒用其他棋步的证明', () => {
    const position = { ...positionById('quiet-midgame'), player: 1 as const }
    const board = boardLinesOf(positionById('four-three-basic'))
    const derived = deriveGoal(position, board)
    const claim = (move: { x: number; y: number } | null) =>
      judgeTacticCase(position, board, derived, fakeOutcome({ move, reason: 'win' }))
    expect(claim({ x: 5, y: 7 }).proverConfirmedForcedWin).toBe(true)
    for (const move of [{ x: 0, y: 0 }, { x: 7, y: 7 }, null]) {
      expect(claim(move)).toMatchObject({ proverConfirmedForcedWin: false, unverifiedWinClaim: true })
    }
  })

  it('安静局面诊断：引擎声称必胜但独立证明器未证实会被标记', () => {
    const board = createBoard()
    board[idx(7, 7)] = 1
    board[idx(8, 8)] = 2
    const position: EvalPosition = {
      id: 'unit-quiet',
      category: 'quiet-diagnostic',
      tags: ['diagnostic'],
      player: 1,
      lines: [],
      source: 'unit',
      note: 'unit',
      formal: false,
      goal: { kind: 'quiet-diagnostic' },
      proofDepth: 0,
      level: 1,
    }
    const derived: DerivedGoal = {
      formal: false,
      goalKind: 'quiet-diagnostic',
      accepted: [],
      exact: false,
      basis: 'unit',
      proofDepth: 0,
      nodes: 0,
      limited: false,
      proof: null,
    }
    const claimed = judgeTacticCase(position, board, derived, fakeOutcome({ move: { x: 7, y: 8 }, reason: 'win', depth: 0 }))
    expect(claimed.verdict).toBe('diagnostic')
    expect(claimed.claimedForcedWin).toBe(true)
    expect(claimed.proverConfirmedForcedWin).toBe(false)
    expect(claimed.unverifiedWinClaim).toBe(true)
  })
})

describe('截断与错误输入', () => {
  it('被节点上限截断的正式目标拒绝判定', () => {
    const { position, board, derived } = openFourPosition()
    expect(() =>
      judgeTacticCase(position, board, { ...derived, limited: true }, fakeOutcome()),
    ).toThrow()
  })

  it('未知题 id 直接报错，不静默改变样本量', () => {
    const suite = buildSuite()
    expect(() => runDepthLadder(suite, ['unknown-id'], [1])).toThrow()
    expect(() => runWidthSweep(suite, { depths: [2], ids: ['unknown-id'] })).toThrow()
    expect(() => runBudgetSweep(suite, ['unknown-id'], [1])).toThrow()
  })
})

describe('统计与元数据', () => {
  it('分位数采用最近秩，空数组返回 0、空分布返回 null', () => {
    expect(percentile([5, 1, 3, 2, 4], 0.5)).toBe(3)
    expect(percentile([1, 2, 3, 4, 5], 0.9)).toBe(5)
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9)).toBe(9)
    expect(percentile([], 0.5)).toBe(0)
    expect(distribution([])).toBeNull()
    const d = distribution([10, 20, 30, 40])
    // 最近秩 P50：ceil(0.5×4)=第 2 小，即 20（不是偶数中位平均）。
    expect(d?.median).toBe(20)
    expect(d?.min).toBe(10)
    expect(d?.max).toBe(40)
    expect(pct(0.625)).toBe('62.5%')
    expect(num(null)).toBe('—')
  })

  it('元数据包含提交、引擎版本、规则、环境、负载与种子', () => {
    const startedAt = new Date('2026-12-16T00:00:00.000Z')
    const meta = buildMeta(
      {
        kind: 'unit',
        command: 'yarn eval',
        config: { a: 1 },
        seed: 7,
        sampleSize: 3,
        startedAt,
      },
      new Date('2026-12-16T00:00:01.000Z'),
    )
    expect(meta.engineVersion).toBe('search-6')
    expect(meta.rules).toContain('15×15')
    expect(meta.seed).toBe(7)
    expect(meta.sampleSize).toBe(3)
    expect(meta.loadAverage).toHaveLength(3)
    expect(meta.loadStartAverage).toHaveLength(3)
    expect(typeof meta.overloaded).toBe('boolean')
    expect(meta.evaluatorDigest).not.toBe('unknown')
    expect(meta.durationMs).toBe(1000)
    expect(metaLines(meta).join('\n')).toContain('随机种子：7')
  })

  it('结果写入不覆盖旧文件，JSON 里记录输出路径', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gomoku-eval-test-'))
    try {
      const meta = buildMeta({
        kind: 'unit',
        command: 'yarn eval',
        config: {},
        sampleSize: 0,
        startedAt: new Date(),
      })
      const first = writeExperiment('unit', { meta }, '# test\n原始：{{OUTPUT_FILE}}\n', dir)
      const second = writeExperiment('unit', { meta }, '# test\n', dir)
      expect(first.jsonPath).not.toBe(second.jsonPath)
      expect(readFileSync(first.jsonPath, 'utf8')).toContain('"outputFile"')
      expect(readFileSync(first.markdownPath, 'utf8')).toContain('原始：')
      expect(readFileSync(first.markdownPath, 'utf8')).not.toContain('{{OUTPUT_FILE}}')
      expect(readFileSync(first.markdownPath, 'utf8')).toContain('unit.json')
      // 只有 .md 同名文件时也不能覆盖它。
      writeFileSync(join(dir, 'only.md'), 'keep')
      expect(existsSync(join(dir, 'only.md'))).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('引擎装配与报告', () => {
  it('真实时钟禁止固定深度，固定深度必须显式给 maxDepth', () => {
    const board = createBoard()
    expect(() =>
      runEngine(board, 1, { difficulty: 'medium', clock: 'real', maxDepth: 2 }),
    ).toThrow()
    expect(() => runEngine(board, 1, { difficulty: 'medium', clock: 'fixed' })).toThrow()
    const opening = runEngine(board, 1, { difficulty: 'medium', clock: 'fixed', maxDepth: 1 })
    expect('error' in opening ? null : opening.move).toEqual({ x: 7, y: 7 })
  })

  it('确定性模式同一局面给出相同结果', () => {
    const position = positionById('double-three-cross')
    const board = boardLinesOf(position)
    const config = { difficulty: 'medium' as const, clock: 'fixed' as const, maxDepth: 2, threatPlies: 0 }
    expect(runEngine(board, position.player, config)).toEqual(runEngine(board, position.player, config))
  })

  it('固定深度阶梯与战术报告可以渲染出关键信息', () => {
    const suite = buildSuite()
    const ladder = runDepthLadder(suite, ['win-open-four-horizontal'], [1, 2])
    expect(ladder.summary).toHaveLength(2)
    expect(ladder.summary[0]?.formal).toBe(1)

    const smallSuite = buildSuite(TACTICS.filter((position) => position.id === 'win-open-four-horizontal'))
    const cases: TacticCaseResult[] = smallSuite.map((entry) =>
      runTacticsTier(entry, 'beginner', { clock: 'fixed', fixedDepth: 1 }),
    )
    const tier = aggregateTier('beginner', 250, cases)
    expect(tier.passed).toBe(1)
    const meta = buildMeta({
      kind: 'tactics',
      command: 'yarn eval',
      config: {},
      sampleSize: 1,
      startedAt: new Date(),
    })
    const markdown = renderTacticsMarkdown({ meta, suite: summarizeSuite(smallSuite), tiers: [tier] })
    expect(markdown).toContain('Phase 13A 战术评测结果')
    expect(markdown).toContain('win-open-four-horizontal')
    expect(markdown).toContain('✓')
    expect(markdown).toContain('超时分类')
    expect(markdown).toContain('引擎 `search-6`')
    expect(smallSuite[0]!.derived.accepted.map(pointKey)).toContain('4,7')
  })
})
