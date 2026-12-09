import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { createBoard } from '../../core/board'
import { boardFromLines } from '../../test/board-fixtures'
import { MiniBoard } from './MiniBoard'

const viewBox = () => screen.getByTestId('mini-board').getAttribute('viewBox')!.split(' ').map(Number)

describe('MiniBoard —— 列表里的缩略盘', () => {
  it('纯装饰：读屏跳过它（旁边的文字已经说了是哪一局）', () => {
    render(<MiniBoard board={createBoard()} />)
    expect(screen.getByTestId('mini-board')).toHaveAttribute('aria-hidden', 'true')
  })

  it('空盘取中间七路，不画棋子', () => {
    render(<MiniBoard board={createBoard()} />)
    // 七路 = 6 格，四周各留 0.75
    expect(viewBox()[2]).toBe(7.5)
    expect(screen.getByTestId('mini-board').querySelectorAll('circle')).toHaveLength(0)
  })

  it('按棋子取景：三颗挨着的子取七路，画出的棋子数与颜色都对', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.....BWB.......',
    ])
    render(<MiniBoard board={board} />)

    expect(viewBox()[2]).toBe(7.5)
    const stones = [...screen.getByTestId('mini-board').querySelectorAll('circle')]
    expect(stones.map((stone) => stone.getAttribute('fill'))).toEqual([
      'var(--c-stone-black-b)',
      'var(--c-stone-white-a)',
      'var(--c-stone-black-b)',
    ])
    // 三颗都在取景窗里（窗口 7 路：坐标 0–6）
    for (const stone of stones) {
      expect(Number(stone.getAttribute('cx'))).toBeGreaterThanOrEqual(0)
      expect(Number(stone.getAttribute('cx'))).toBeLessThanOrEqual(6)
    }
  })

  it('棋子铺得开就把窗口放大，最多整张十五路；贴边的子不被裁掉', () => {
    const lines = Array.from({ length: 15 }, () => '...............')
    lines[0] = 'B..............'
    lines[14] = '..............W'
    render(<MiniBoard board={boardFromLines(lines)} />)

    expect(viewBox()[2]).toBe(15.5)
    const xs = [...screen.getByTestId('mini-board').querySelectorAll('circle')].map((stone) =>
      Number(stone.getAttribute('cx')),
    )
    expect(xs).toEqual([0, 14])
  })

  it('有成五的一线就垫一条色带，端点跟着取景窗平移；没有就不画', () => {
    const lines = Array.from({ length: 15 }, () => '...............')
    lines[7] = '.....BBBBB.....'
    const board = boardFromLines(lines)
    const winLine = [5, 6, 7, 8, 9].map((x) => ({ x, y: 7 }))
    const { rerender } = render(<MiniBoard board={board} winLine={winLine} />)

    const band = screen.getByTestId('mini-board-win')
    const stones = [...screen.getByTestId('mini-board').querySelectorAll('circle')]
    expect(band.getAttribute('x1')).toBe(stones[0]!.getAttribute('cx'))
    expect(band.getAttribute('x2')).toBe(stones[4]!.getAttribute('cx'))
    expect(band.getAttribute('y1')).toBe(stones[0]!.getAttribute('cy'))

    rerender(<MiniBoard board={board} />)
    expect(screen.queryByTestId('mini-board-win')).toBeNull()
  })
})
