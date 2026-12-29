import { describe, expect, it } from 'vitest'
import { candidateMoves } from '../../src/ai/candidates'
import { orderRootCandidates } from '../../src/ai/search'
import { boardLinesOf } from './goals'
import { probeRootRanking } from './phase13b1'
import { positionById } from './tactics'
import { buildSuite, runTacticsTier } from './tactics-run'

describe('Phase 13B.1 排序探针与真实根排序一致', () => {
  const position = positionById('four-three-truncation')!
  const board = boardLinesOf(position)
  const player = position.player
  const target = { x: 5, y: 7 }
  const acceptedKeys = ['5,7']

  it('无 hint 探针的名次、保留与 orderRootCandidates 一致，且受 width 上限约束', () => {
    const candidateCount = candidateMoves(board).length
    for (const width of [1, 6, 10, 14, 20]) {
      const probe = probeRootRanking(board, player, width, acceptedKeys, null)
      const kept = orderRootCandidates(board, player, width, null)
      const targetKey = '5,7'

      expect(probe.candidateCount).toBe(candidateCount)
      expect(probe.enteredCandidates).toBe(true)
      expect(probe.rankBeforeTruncation).toBe(4)
      expect(probe.retainedAfterTruncation).toBe(
        kept.some((point) => `${point.x},${point.y}` === targetKey),
      )
      expect(probe.retainedAfterTruncation).toBe(true)
      expect(kept.length).toBeLessThanOrEqual(width)
    }
  })

  it('上一层 hint 着法获得与 searchRoot 相同的加分并排到第一，探针复算一致', () => {
    const noHint = probeRootRanking(board, player, 6, acceptedKeys, null)
    const withHint = probeRootRanking(board, player, 6, acceptedKeys, target)

    expect(noHint.rankBeforeTruncation).toBe(4)
    expect(withHint.hintMoveKey).toBe('5,7')
    expect(withHint.rankBeforeTruncation).toBe(1)
    expect(withHint.targetScore).toBe((noHint.targetScore ?? 0) + 1_000_000)
    expect(orderRootCandidates(board, player, 6, target)[0]).toEqual(target)
  })

  it('探针额外报告 winNow：己方立即成五点时不排序', () => {
    // 构造一个已有四连、待下即成的合成局面（与评测题无关）。
    const fourBoard = boardLinesOf({
      ...position,
      lines: [
        '...............',
        '...............',
        '...............',
        '...............',
        '...BBBB........',
        '...............',
      ],
    })
    const probe = probeRootRanking(fourBoard, player, 6, ['7,4'], null)
    expect(probe.winNow).toBe(true)
    expect(probe.rankBeforeTruncation).toBeNull()
    expect(probe.retainedAfterTruncation).toBe(false)
  })
})


describe('Phase 13B.1 历史搜索入口锁定 search-4 叶子语义', () => {
  it('显式 threatEval:false 时固定深度对照仍复现 search-4 的 (6,8)，默认威胁感知开启为 (5,7)', () => {
    const entry = buildSuite([positionById('four-three-basic')])[0]!
    const base = { clock: 'fixed' as const, fixedDepth: 2, width: 10, threatPlies: 0 }
    const old = runTacticsTier(entry, 'easy', { ...base, threatEval: false })
    const current = runTacticsTier(entry, 'easy', base)
    expect(old.moveKey).toBe('6,8')
    expect(current.moveKey).toBe('5,7')
  })
})
