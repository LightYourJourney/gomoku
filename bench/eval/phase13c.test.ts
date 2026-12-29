import { describe, expect, it } from 'vitest'
import { DIFFICULTIES } from '../../src/ai/difficulty'
import { buildSuite } from './tactics-run'
import {
  PHASE13C_HARD_TACTICS,
  renderPhase13cH1Markdown,
  renderPhase13cHardTacticsMarkdown,
  runPhase13cH1,
  validateHardTactics,
} from './phase13c'
import { boardLinesOf } from './goals'
import { hasFive, winningPoints } from './prover'

describe('Phase 13C 更难多手题集与 H-1 对照框架（轻量自测）', () => {
  it('4 道长 VCF 题结构合法、由独立证明器验证且无立即胜', () => {
    validateHardTactics()
    expect(PHASE13C_HARD_TACTICS).toHaveLength(4)
    expect(new Set(PHASE13C_HARD_TACTICS.map((position) => position.id)).size).toBe(4)
    for (const position of PHASE13C_HARD_TACTICS) {
      expect(position.formal).toBe(true)
      expect(position.synthetic).toBe(true)
      expect(position.goal.kind).toBe('forcing-win')
      const board = boardLinesOf(position)
      expect(hasFive(board, 1)).toBe(false)
      expect(hasFive(board, 2)).toBe(false)
      expect(winningPoints(board, 1)).toHaveLength(0)
      expect(winningPoints(board, 2)).toHaveLength(0)
    }
  })

  it('证明器给出的可接受首手非空，且目标上界覆盖 7/9/11 手', () => {
    const suite = buildSuite(PHASE13C_HARD_TACTICS)
    expect(suite.map((entry) => entry.position.id)).toEqual(['long-vcf-7', 'long-vcf-9', 'long-vcf-9-b', 'long-vcf-11'])
    for (const entry of suite) {
      expect(entry.derived.formal).toBe(true)
      expect(entry.derived.limited).toBe(false)
      expect(entry.derived.accepted.length).toBeGreaterThan(0)
    }
    const maxPlies = suite.map((entry) => (entry.position.goal.kind === 'forcing-win' ? entry.position.goal.maxPlies : 0))
    expect(maxPlies).toEqual([7, 9, 9, 11])
  })

  it('渲染器在空输入下也输出完整表头', () => {
    expect(renderPhase13cHardTacticsMarkdown([])).toContain('# Phase 13C 更难多手题集')
    expect(renderPhase13cHardTacticsMarkdown([])).toContain('按档位汇总')
    expect(
      renderPhase13cH1Markdown({
        retention: [false, true],
        difficulties: ['expert'],
        repeats: 1,
        workloads: [],
        rows: [],
        summary: [],
        comparisons: [],
      }),
    ).toContain('时间管理 H-1 对照')
  })

  it('H-1 对照在空工作负载下不产生样本（避免自测触发真实搜索）', () => {
    const result = runPhase13cH1({ difficulties: ['expert'], repeats: 1, workloads: [] })
    expect(result.rows).toHaveLength(0)
    expect(result.summary).toHaveLength(2)
    expect(result.summary.every((row) => row.runs === 0 && row.moveDiffsAgainstOff === 0)).toBe(true)
    expect(DIFFICULTIES).toContain('expert')
  })
})
