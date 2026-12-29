import { describe, expect, it } from 'vitest'
import { WHITE } from '../core/types'
import { boardFromLines } from '../test/board-fixtures'
import { DIFFICULTY_PARAMS } from './difficulty'
import { searchBoard, searchOptionsFor } from './search'

/**
 * 时间管理 H-1（`retainPartialRoot`）：迭代加深未满层里已完整搜完的根着法。
 *
 * 测试用注入时钟按「时钟读取次数」在指定点过期；前 `ticksLimit` 次读数为 0，
 * 之后跳到大数触发 deadline。这样能精确停在某一层/某一根着法中途，不依赖墙钟。
 */
const MIDGAME = boardFromLines([
  '...............',
  '...............',
  '...............',
  '...............',
  '......WB.......',
  '.....BWB.......',
  '......BW.......',
  '.......B.......',
])

function search(ticksLimit: number, retainPartialRoot: boolean, maxDepth = 4) {
  let ticks = 0
  const clock = (): number => {
    ticks++
    return ticks <= ticksLimit ? 0 : 1_000_000
  }
  const options = {
    ...searchOptionsFor(DIFFICULTY_PARAMS.easy, { budgetMs: 100, retainPartialRoot }),
    maxDepth,
    width: 10,
    threatPlies: 0,
    threatEval: false,
  }
  return searchBoard(MIDGAME, WHITE, options, clock)
}

describe('时间管理 H-1：超时保留未满层已完整搜完的根着法', () => {
  it('默认开启；显式 false 可关闭', () => {
    expect(searchOptionsFor(DIFFICULTY_PARAMS.easy).retainPartialRoot).toBe(true)
    expect(searchOptionsFor(DIFFICULTY_PARAMS.easy, { retainPartialRoot: false }).retainPartialRoot).toBe(false)
  })

  it('关闭时中途超时整层丢弃：回到上一层完整结果', () => {
    const result = search(45, false)
    expect(result.reason).toBe('timeout')
    expect(result.depth).toBe(1)
    expect(result.move).toEqual({ x: 5, y: 4 })
    expect(result.score === 0).toBe(true)
  })

  it('开启时采用未满层中已完整搜完的根着法（同深度下更高），但不把部分层当完整层', () => {
    const off = search(45, false)
    const on = search(45, true)
    const fullDepth2 = search(10000, true, 2)
    expect(on.reason).toBe('timeout')
    // 深度仍报告最后一层全部根着法搜完的深度，不能写成 2。
    expect(on.depth).toBe(1)
    expect(on.move).toEqual(fullDepth2.move)
    expect(on.move).toEqual({ x: 4, y: 4 })
    expect(on.score).toBe(fullDepth2.score)
    expect(on.move).not.toEqual(off.move)
  })

  it('未满层没有找到更好的完整根着法时保留上一层结果（不会拿浅层分值改写上一层结论）', () => {
    // 这个过期点只让上一层最佳着法在 depth=2 以更差分值完成，没有已完整搜完的更好根着法。
    const off = search(33, false)
    const on = search(33, true)
    expect(off).toEqual(on)
    expect(on.move).toEqual({ x: 5, y: 4 })
    expect(on.score === 0).toBe(true)
  })

  it('一层都没完整搜完（depth=0）时仍走贪心兜底，部分根着法不冒充已搜深度', () => {
    for (const ticks of [1, 3, 5, 10]) {
      const off = search(ticks, false)
      const on = search(ticks, true)
      expect(off).toEqual(on)
      expect(on.depth).toBe(0)
      expect(on.reason).toBe('timeout')
    }
  })

  it('完整搜完时开/关结果完全一致（固定深度与确定性结论不受影响）', () => {
    const off = search(10000, false)
    const on = search(10000, true)
    expect(off.reason).toBe('search')
    expect(off).toEqual(on)
  })

  it('被 deadline 打断的根着法不会进入保留集合', () => {
    /*
     * 逐个过期点扫过第 2、3 层。采用未满层的着法时，它的分值必须是完整搜出来的，
     * 所以不可能高过「同一层全部搜完」的最佳分。被打断的那一支返回的是静态估值，会高出来：
     * 第 34 次读数后过期若把它算进去，(4,4) 是 −800，而完整第 2 层的最佳是 −12800。
     */
    const layers = [1, 2, 3].map((depth) => search(1_000_000, true, depth))
    for (const layer of layers) expect(layer.reason).toBe('search')

    let adopted = 0
    let ticks = 0
    for (;;) {
      ticks++
      const result = search(ticks, true, 3)
      if (result.reason !== 'timeout') break
      if (result.depth === 0) continue
      const previous = layers[result.depth - 1]!
      if (result.move!.x === previous.move!.x && result.move!.y === previous.move!.y) {
        expect(result.score, `第 ${ticks} 次读数后过期：着法没变，分值变了`).toBe(previous.score)
        continue
      }
      adopted++
      expect(result.score, `第 ${ticks} 次读数后过期：采用了没搜完的分值`).toBeLessThanOrEqual(layers[result.depth]!.score)
    }
    expect(adopted, '没有一个过期点采用未满层的着法，上面的断言是空转').toBeGreaterThan(0)
  })
})
