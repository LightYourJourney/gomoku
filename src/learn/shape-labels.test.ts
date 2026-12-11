import { describe, expect, it } from 'vitest'
import { DEFINED_THREATS, SHAPE_LABELS, THREAT_GLOSSARY, threatLabel } from './shape-labels'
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

  it('定义与课程讲法一致：活四有两个成五点，冲四只有一个，眠三只能做冲四', () => {
    expect(THREAT_GLOSSARY.openFour.definition).toMatch(/两端都能补成五子/)
    expect(THREAT_GLOSSARY.four.definition).toMatch(/只有一个点能补成五子/)
    expect(THREAT_GLOSSARY.openThree.definition).toMatch(/两端都空着/)
    expect(THREAT_GLOSSARY.three.definition).toMatch(/只能做成冲四/)
  })
})

describe('既有导出没变', () => {
  it('threatLabel 与 SHAPE_LABELS', () => {
    expect(threatLabel('none')).toBe('无')
    expect(threatLabel('openThree')).toBe(SHAPE_LABELS.openThree)
  })
})
