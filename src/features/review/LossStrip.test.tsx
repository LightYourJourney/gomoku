import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { WIN_SCORE } from '../../ai/types'
import { verdictLabel, type MoveVerdict } from '../../analysis/analyze'
import { LossPips, LossStrip } from './LossStrip'
import { lossLevel } from './lossLevel'

function verdict(moveIndex: number, loss: number | null, sameMove = false): MoveVerdict {
  return {
    moveIndex,
    move: { x: 7, y: 7 },
    engineMove: sameMove ? { x: 7, y: 7 } : { x: 8, y: 8 },
    loss,
    engineDepth: 4,
    engineNodes: 100,
    reason: 'block',
  }
}

describe('lossLevel —— 档位就是 verdictLabel 的三句话，不另立阈值', () => {
  it('三档各对一句措辞；没有亏损、没算出来、与引擎一致的都不属于任何一档', () => {
    const cases = [
      verdict(0, 800),
      verdict(1, 4_999),
      verdict(2, 5_000),
      verdict(3, 30_000),
      verdict(4, WIN_SCORE / 2),
      verdict(5, 0),
      verdict(6, null),
      verdict(7, 30_000, true),
    ]
    expect(cases.map((item) => [verdictLabel(item).slice(0, 4), lossLevel(item)])).toEqual([
      ['分差很小', 1],
      ['分差很小', 1],
      ['分差约 ', 2],
      ['分差约 ', 2],
      ['分差极大', 3],
      ['与引擎首', null],
      ['未算分差', null],
      ['与引擎一', null],
    ])
  })
})

describe('LossStrip —— 亏损分布', () => {
  it('只给有亏损的手立刻度，位置按手数排、高矮按档位；整条对读屏隐藏', () => {
    render(
      <LossStrip
        total={10}
        cursor={4}
        verdicts={[verdict(0, 0), verdict(3, 800), verdict(5, 30_000), verdict(9, WIN_SCORE), verdict(7, null)]}
      />,
    )

    expect(screen.getByTestId('loss-strip')).toHaveAttribute('aria-hidden', 'true')
    const ticks = screen.getAllByTestId('loss-tick')
    expect(ticks.map((tick) => [tick.getAttribute('data-move'), tick.getAttribute('data-level')])).toEqual([
      ['4', '1'],
      ['6', '2'],
      ['10', '3'],
    ])
    // 第 n 手在轴上是 (n − 0.5) / 总手数
    expect(ticks.map((tick) => tick.style.left)).toEqual(['35%', '55%', '95%'])
    expect(ticks.map((tick) => tick.className.match(/\bh-\d\b/)?.[0])).toEqual(['h-1', 'h-2', 'h-3'])
    // 游标与它所在那一手的刻度对在同一个位置上
    expect(screen.getByTestId('loss-cursor').style.left).toBe('35%')
  })

  it('空盘（游标 0）不画游标；一手都没有的棋谱不画这一条', () => {
    const { rerender } = render(<LossStrip total={10} cursor={0} verdicts={[]} />)
    expect(screen.queryByTestId('loss-cursor')).toBeNull()
    rerender(<LossStrip total={0} cursor={0} verdicts={[]} />)
    expect(screen.queryByTestId('loss-strip')).toBeNull()
  })

  it('卡片上的档位标记：三格里亮几格', () => {
    render(<LossPips level={2} />)
    const pips = [...screen.getByTestId('loss-pips').children]
    expect(pips.map((pip) => pip.className.includes('bg-danger'))).toEqual([true, true, false])
  })
})
