import { describe, expect, it } from 'vitest'
import { TACTICS } from './tactics'
import { boardLinesOf, deriveGoal } from './goals'
import { allWinWithin5Moves, hasFive, winningPoints } from './prover'
import { pointKey } from './types'

const derivedCache = new Map<string, ReturnType<typeof deriveGoal>>()

function derivedOf(position: (typeof TACTICS)[number]) {
  const cached = derivedCache.get(position.id)
  if (cached !== undefined) return cached
  const derived = deriveGoal(position)
  derivedCache.set(position.id, derived)
  return derived
}

function acceptedKeys(id: string): string[] {
  const position = TACTICS.find((item) => item.id === id)
  if (position === undefined) throw new Error(`缺少题目 ${id}`)
  return derivedOf(position).accepted.map(pointKey).sort()
}

describe('Phase 13A 标准战术题库', () => {
  it('id 唯一，所有盘面为 15×15 且没有既存五连', () => {
    const ids = TACTICS.map((position) => position.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const position of TACTICS) {
      expect(position.lines, `${position.id} 行数`).toHaveLength(15)
      for (const [index, line] of position.lines.entries()) {
        expect(line.length, `${position.id} 第 ${index} 行长度`).toBe(15)
        expect(line, `${position.id} 非法字符`).toMatch(/^[BW.]+$/)
      }
      const board = boardLinesOf(position)
      expect(hasFive(board, 1), `${position.id} 黑已五连`).toBe(false)
      expect(hasFive(board, 2), `${position.id} 白已五连`).toBe(false)
    }
  })

  it('每道题都有来源、说明、目标、证明深度与分类', () => {
    for (const position of TACTICS) {
      expect(position.source.length, `${position.id} 来源`).toBeGreaterThan(0)
      expect(position.note.length, `${position.id} 说明`).toBeGreaterThan(0)
      expect(position.tags.length, `${position.id} 标签`).toBeGreaterThan(0)
      expect(position.proofDepth, `${position.id} 证明深度`).toBeGreaterThanOrEqual(0)
      expect([1, 2, 3]).toContain(position.level)
      const derived = derivedOf(position)
      expect(derived.formal, `${position.id} formal 与推导不一致`).toBe(position.formal)
      expect(derived.limited, `${position.id} 证明被节点上限截断`).toBe(false)
      if (position.formal) {
        expect(derived.accepted.length, `${position.id} 正式题答案集为空`).toBeGreaterThan(0)
        expect(derived.goalKind).toBe(position.goal.kind)
        expect(derived.proofDepth).toBe(position.proofDepth)
        expect(derived.basis.length).toBeGreaterThan(0)
      }
    }
  })

  it('覆盖任务要求的主要战术类别', () => {
    const required = [
      'win-now',
      'must-block',
      'open-four',
      'rush-four',
      'double-four',
      'four-three',
      'vcf',
      'open-three',
      'double-three',
      'forced-defense',
      'counter-initiative',
      'edge-corner',
      'complex-midgame',
      'lost-diagnostic',
      'quiet-diagnostic',
    ] as const
    for (const category of required) {
      expect(TACTICS.some((position) => position.category === category), `缺少类别 ${category}`).toBe(true)
    }
  })

  it('多解题目接受全部可证明答案，不锁死单一坐标', () => {
    expect(acceptedKeys('win-open-four-horizontal')).toEqual(['4,7', '9,7'])
    expect(acceptedKeys('win-double-line')).toEqual(['12,6', '9,7'])
    expect(acceptedKeys('open-three-to-open-four')).toEqual(['5,7', '9,7'])
    expect(acceptedKeys('defend-open-three')).toEqual(['5,7', '9,7'])
  })

  it('立即成五、必防与双四的答案来自规则扫描', () => {
    expect(acceptedKeys('win-rush-four-blocked')).toEqual(['10,7'])
    expect(acceptedKeys('win-broken-four')).toEqual(['7,7'])
    expect(acceptedKeys('win-edge-corner')).toEqual(['0,4'])
    expect(acceptedKeys('win-over-block')).toEqual(['9,7'])
    expect(acceptedKeys('block-single-horizontal')).toEqual(['9,7'])
    expect(acceptedKeys('block-single-broken')).toEqual(['7,10'])
    expect(acceptedKeys('block-single-edge')).toEqual(['5,0'])
    expect(acceptedKeys('threat-not-win')).toEqual(['9,5'])
    expect(acceptedKeys('double-four-cross')).toEqual(['7,7'])
  })

  it('四三、双活三与 VCF 题目的唯一/多解答案由独立证明器推导', () => {
    expect(acceptedKeys('double-three-cross')).toEqual(['7,7'])
    expect(acceptedKeys('four-three-basic')).toEqual(['5,7'])
    expect(acceptedKeys('four-three-edge')).toEqual(['1,1'])
    expect(acceptedKeys('four-three-truncation')).toEqual(['5,7'])
    expect(acceptedKeys('four-three-midgame')).toEqual(['5,7'])
    expect(acceptedKeys('vcf-two-step')).toEqual(['9,9'])
  })

  it('四三截断题面：双方无既成五点，精确 5 手也确认唯一可接受首手', () => {
    const position = TACTICS.find((item) => item.id === 'four-three-truncation')!
    const board = boardLinesOf(position)
    expect(winningPoints(board, 1)).toEqual([])
    expect(winningPoints(board, 2)).toEqual([])
    const exact = allWinWithin5Moves(board, 1)
    expect(exact.limited).toBe(false)
    expect(exact.moves.map(pointKey)).toEqual(['5,7'])
  })

  it('必败题面确实有两个立即成五点，且不计分', () => {
    for (const id of ['block-open-four-lost', 'block-double-four-lost']) {
      const position = TACTICS.find((item) => item.id === id)!
      const derived = derivedOf(position)
      expect(derived.formal).toBe(false)
      expect(derived.accepted).toEqual([])
      expect(derived.opponentThreats?.length).toBe(2)
    }
    const openFour = TACTICS.find((item) => item.id === 'block-open-four-lost')!
    expect(winningPoints(boardLinesOf(openFour), 2).length).toBe(2)
    const doubleFour = TACTICS.find((item) => item.id === 'block-double-four-lost')!
    expect(winningPoints(boardLinesOf(doubleFour), 2).length).toBe(2)
  })

  it('安静诊断题不提供正式答案集', () => {
    const quiet = TACTICS.find((item) => item.id === 'quiet-midgame')!
    const derived = deriveGoal(quiet)
    expect(derived.formal).toBe(false)
    expect(derived.accepted).toEqual([])
    expect(derived.exact).toBe(false)
  })
})
