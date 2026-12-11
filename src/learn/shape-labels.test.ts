import { describe, expect, it } from 'vitest'
import { DEFINED_THREATS, SHAPE_LABELS, THREAT_GLOSSARY, threatLabel } from './shape-labels'
import { analyzeDirection } from '../ai/patterns'
import { BLACK } from '../core/types'
import { boardFromLines } from '../test/board-fixtures'
import { LESSONS } from './lessons'

describe('THREAT_GLOSSARY', () => {
  it('每种有名字的棋型都有定义，且 DEFINED_THREATS 列全了它们（由强到弱）', () => {
    expect(DEFINED_THREATS).toEqual(['five', 'openFour', 'four', 'openThree', 'three'])
    expect(Object.keys(THREAT_GLOSSARY).sort()).toEqual([...DEFINED_THREATS].sort())
    for (const kind of DEFINED_THREATS) {
      expect(THREAT_GLOSSARY[kind].definition.length).toBeGreaterThan(8)
    }
  })

  it('指向的课程都真实存在', () => {
    const ids = new Set(LESSONS.map((lesson) => lesson.id))
    for (const kind of DEFINED_THREATS) {
      expect(ids.has(THREAT_GLOSSARY[kind].lessonId)).toBe(true)
    }
  })

  it('活三、眠三归「活三与眠三」，冲四、活四归「冲四与活四」', () => {
    expect(THREAT_GLOSSARY.openThree.lessonId).toBe('three')
    expect(THREAT_GLOSSARY.three.lessonId).toBe('three')
    expect(THREAT_GLOSSARY.four.lessonId).toBe('four')
    expect(THREAT_GLOSSARY.openFour.lessonId).toBe('four')
  })

  it('定义与课程讲法一致：活四有两个成五点，冲四只有一个，眠三最多只能做冲四', () => {
    expect(THREAT_GLOSSARY.openFour.definition).toMatch(/两端都能补成五子/)
    expect(THREAT_GLOSSARY.four.definition).toMatch(/只有一个点能补成五子/)
    expect(THREAT_GLOSSARY.openThree.definition).toMatch(/下一手就能补成活四/)
    expect(THREAT_GLOSSARY.three.definition).toMatch(/只能做成冲四/)
  })

  it('冲四、活三、眠三的定义都说明中间可以隔一格（引擎判隔子型，不止连着的）', () => {
    for (const kind of ['four', 'openThree', 'three'] as const) {
      expect(THREAT_GLOSSARY[kind].definition, kind).toMatch(/中间可以隔一格/)
    }
    // 活四只可能是连着的四颗（两个成五点必在两端），不加这句
    expect(THREAT_GLOSSARY.openFour.definition).not.toMatch(/隔/)
  })
})

/*
 * 上面那几句「隔一格」的说法对着真引擎验：每个例子都是 `analyzeDirection` 在落子之后的真实判定。
 * 字符画里 B 是黑、W 是白；判的是最后落下的那颗（括号里的 x 坐标）所在的横向。
 */
describe('THREAT_GLOSSARY —— 对着引擎的判定验一遍', () => {
  const HORIZONTAL = { x: 1, y: 0 }
  function kindAt(row: string, x: number): string {
    const rows = Array.from({ length: 15 }, () => '...............')
    rows[7] = row
    return analyzeDirection(boardFromLines(rows), { x, y: 7 }, BLACK, HORIZONTAL).kind
  }

  it('冲四可以是隔子型：BBB.B', () => {
    expect(kindAt('.....BBB.B.....', 9)).toBe('four')
  })

  it('活三可以是隔子型：.BB.B.', () => {
    expect(kindAt('....BB.B.......', 7)).toBe('openThree')
  })

  it('眠三可以是隔子型：一头被堵的 WBB.B', () => {
    expect(kindAt('....WBB.B......', 8)).toBe('three')
  })

  it('两端都空着也可能只是眠三：空间不够（W.BBB.W）做不成活四', () => {
    expect(kindAt('....W.BBB.W....', 8)).toBe('three')
  })

  it('活四只有连着的四颗：.BBBB.', () => {
    expect(kindAt('....BBBB.......', 7)).toBe('openFour')
  })
})

describe('既有导出没变', () => {
  it('threatLabel 与 SHAPE_LABELS', () => {
    expect(threatLabel('none')).toBe('无')
    expect(threatLabel('openThree')).toBe(SHAPE_LABELS.openThree)
  })
})
