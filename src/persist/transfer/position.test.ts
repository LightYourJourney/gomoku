import { describe, expect, it } from 'vitest'
import { BLACK, type Point } from '../../core/types'
import { applyEdit, createPosition, positionFromReplay } from '../../core/position'
import { parsePositionText, toPositionFile } from './position'

const NINE_MOVES: readonly Point[] = [
  { x: 3, y: 7 }, { x: 3, y: 9 },
  { x: 4, y: 7 }, { x: 4, y: 9 },
  { x: 5, y: 7 }, { x: 5, y: 9 },
  { x: 6, y: 7 }, { x: 6, y: 9 },
  { x: 7, y: 7 },
]

describe('局面文件格式', () => {
  it('自由摆盘往返一致', () => {
    const position = applyEdit(createPosition(), { x: 7, y: 7 }, 'black')
    const parsed = parsePositionText(JSON.stringify(toPositionFile(position, '天元', null)))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.title).toBe('天元')
    expect(parsed.provenance).toBeNull()
    expect([...parsed.position.board]).toEqual([...position.board])
    expect(parsed.position.nextPlayer).toBe(BLACK)
  })

  it('title / provenance 显式写 null 等同于省略（与备份里的局面段同一口径）', () => {
    const position = applyEdit(createPosition(), { x: 7, y: 7 }, 'black')
    const file = { ...JSON.parse(JSON.stringify(toPositionFile(position, '天元', null))), title: null, provenance: null }
    const parsed = parsePositionText(JSON.stringify(file))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) throw new Error('应接受 null')
    expect(parsed.title).toBeNull()
    expect(parsed.provenance).toBeNull()
  })

  // 2026-12-01 全量审查：手工构造的链接 / 文件把标题写成空串或全空格，原样存成一条无名局面。
  it('空串或全空格的标题等同于没有标题', () => {
    const position = applyEdit(createPosition(), { x: 7, y: 7 }, 'black')
    for (const title of ['', '   ']) {
      const file = { ...JSON.parse(JSON.stringify(toPositionFile(position, null, null))), title }
      const parsed = parsePositionText(JSON.stringify(file))
      if (!parsed.ok) throw new Error('应接受')
      expect(parsed.title).toBeNull()
    }
  })

  // 2026-12-01 第六次审查：首尾空格原样带进库（编辑器保存时会去掉，两处口径不一）。
  it('标题去掉首尾空白', () => {
    const position = applyEdit(createPosition(), { x: 7, y: 7 }, 'black')
    const file = { ...JSON.parse(JSON.stringify(toPositionFile(position, null, null))), title: '  天元  ' }
    const parsed = parsePositionText(JSON.stringify(file))
    if (!parsed.ok) throw new Error('应接受')
    expect(parsed.title).toBe('天元')
  })

  it('已知手顺可以证明可重放，并原样往返', () => {
    const loaded = positionFromReplay(NINE_MOVES, BLACK, 5)
    const parsed = parsePositionText(
      JSON.stringify(toPositionFile(loaded.position, '第 5 手', loaded.provenance)),
    )
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.provenance?.moves).toHaveLength(5)
    expect([...parsed.position.board]).toEqual([...loaded.position.board])
  })

  it('已知手顺与盘面不一致时拒绝', () => {
    const loaded = positionFromReplay(NINE_MOVES, BLACK, 5)
    const file = JSON.parse(
      JSON.stringify(toPositionFile(loaded.position, '坏手顺', loaded.provenance)),
    )
    file.stones.push({ x: 0, y: 0, color: 1 })
    const parsed = parsePositionText(JSON.stringify(file))
    expect(parsed.ok).toBe(false)
    if (parsed.ok) return
    expect(parsed.errors[0]!.message).toContain('不一致')
  })

  it('重复交叉点被拒绝', () => {
    const file = JSON.parse(
      JSON.stringify(toPositionFile(createPosition(), null, null)),
    )
    file.stones = [
      { x: 1, y: 1, color: 1 },
      { x: 1, y: 1, color: 2 },
    ]
    const parsed = parsePositionText(JSON.stringify(file))
    expect(parsed.ok).toBe(false)
    if (parsed.ok) return
    expect(parsed.errors[0]!.message).toContain('多次')
  })

  it('未来版本被拒绝', () => {
    const file = JSON.parse(
      JSON.stringify(toPositionFile(createPosition(), null, null)),
    )
    file.formatVersion = 2
    const parsed = parsePositionText(JSON.stringify(file))
    expect(parsed.ok).toBe(false)
    if (parsed.ok) return
    expect(parsed.errors[0]!.message).toContain('不支持版本')
  })

  it('超过 80 字符或带首尾空白的标题导出时规范化，保证能导回来', () => {
    const position = applyEdit(createPosition(), { x: 7, y: 7 }, 'black')
    const longTitle = `  ${'棋'.repeat(90)}  `
    const file = toPositionFile(position, longTitle, null)
    expect(file.title).toBe('棋'.repeat(80))
    const parsed = parsePositionText(JSON.stringify(file))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.title).toBe('棋'.repeat(80))
  })
})
