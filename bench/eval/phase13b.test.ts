import { describe, expect, it } from 'vitest'
import { ENGINE_VERSION } from '../../src/ai/version'
import { timeoutClassOf } from './goals'
import { buildMeta } from './meta'
import {
  buildPhase13bWorkloads,
  renderPhase13bMarkdown,
  runPhase13bBaseline,
  type Phase13bBaselinePayload,
} from './phase13b-baseline'
import { hasFive, winningPoints } from './prover'

describe('Phase 13B.0 性能基线的局面与记录', () => {
  it('四类局面各两个不同棋盘，合法且都没有规则捷径', () => {
    const workloads = buildPhase13bWorkloads()
    expect(workloads).toHaveLength(8)
    expect(new Set(workloads.map((workload) => workload.id)).size).toBe(8)
    expect(new Set(workloads.map((workload) => workload.lines.join('\n'))).size).toBe(8)
    for (const category of ['opening', 'middle', 'tactical', 'near-full'] as const) {
      expect(workloads.filter((workload) => workload.category === category)).toHaveLength(2)
    }
    for (const workload of workloads) {
      expect(workload.lines).toHaveLength(15)
      expect(workload.candidateCount).toBeGreaterThan(0)
      expect(hasFive(workload.board, 1)).toBe(false)
      expect(hasFive(workload.board, 2)).toBe(false)
      expect(winningPoints(workload.board, 1)).toHaveLength(0)
      expect(winningPoints(workload.board, 2)).toHaveLength(0)
    }
  })

  it('超时分类与 Phase 13A 语义一致', () => {
    expect(timeoutClassOf('timeout', 5)).toBe('timeout-completed-depth')
    expect(timeoutClassOf('timeout', 0)).toBe('timeout-fallback-depth0')
    expect(timeoutClassOf('search', 0)).toBe('search-depth0')
    expect(timeoutClassOf('win', 0)).toBe('shortcut')
    expect(timeoutClassOf('search', 3)).toBe('none')
    expect(timeoutClassOf('engine-error', 0)).toBe('none')
  })

  it('真实运行一次最小样本并记录逐次字段与报告', () => {
    const workload = buildPhase13bWorkloads().find((item) => item.id === 'nearly-full-4-holes')!
    const result = runPhase13bBaseline({
      repeats: 1,
      difficulties: ['beginner'],
      workloads: [workload],
    })
    expect(result.rows).toHaveLength(1)
    const row = result.rows[0]!
    expect(row.engineVersion).toBe(ENGINE_VERSION)
    expect(row.candidateCount).toBe(workload.candidateCount)
    expect(row.config).toMatchObject({ width: 6, maxDepth: 1, budgetMs: 250, threatPlies: 0 })
    expect(row.candidateWidth).toBe(6)
    expect(row.legal).toBe(true)
    expect(row.timeoutClass).toBe(timeoutClassOf(row.reason, row.depth))
    expect(row.timedOut).toBe(row.reason === 'timeout')
    expect(row.fallbackDepth0).toBe(row.timeoutClass === 'timeout-fallback-depth0')
    expect(['search', 'timeout']).toContain(row.reason)
    expect(result.threatProbe).toHaveLength(1)
    expect(result.threatProbe[0]?.enabled).toBe(false)
    expect(result.summary[0]?.runs).toBe(1)
    expect(result.categories[0]?.category).toBe('near-full')

    const meta = buildMeta({
      kind: 'phase13b-baseline',
      command: 'unit',
      config: {},
      sampleSize: 2,
      startedAt: new Date(),
    })
    const payload: Phase13bBaselinePayload = {
      meta,
      environmentQuality: 'diagnostic-high-load',
      ...result,
    }
    const markdown = renderPhase13bMarkdown(payload)
    expect(markdown).toContain(`Phase 13B.0 ${ENGINE_VERSION} 性能基线`)
    expect(markdown).toContain('diagnostic-high-load')
    expect(markdown).toContain('nearly-full-4-holes')
    expect(markdown).toContain(`引擎 \`${ENGINE_VERSION}\``)
  })
})
