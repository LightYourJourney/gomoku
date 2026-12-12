import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { MoveSuggestion } from '../../ai/types'
import { HintSummary } from './HintSummary'

function suggestion(
  x: number,
  y: number,
  attack: MoveSuggestion['attack'],
  defense: MoveSuggestion['defense'],
): MoveSuggestion {
  return { move: { x, y }, score: 0, attack, defense }
}

describe('HintSummary', () => {
  it('每个候选一项：编号、坐标、棋型', () => {
    render(
      <HintSummary
        candidates={[
          suggestion(8, 7, 'openThree', 'none'), // I8
          suggestion(5, 9, 'four', 'none'), // F6
          suggestion(4, 10, 'none', 'four'), // E5
        ]}
      />,
    )
    const text = screen.getByTestId('hint-summary').textContent
    expect(text).toContain('I8')
    expect(text).toContain('活三')
    expect(text).toContain('F6')
    expect(text).toContain('E5')
    // 进攻写「成X」，防守写「堵X」（F1）
    expect(screen.getByTestId('hint-summary')).toHaveTextContent(/1\s*I8\s*成活三.*2\s*F6\s*成冲四.*3\s*E5\s*堵冲四/)
  })

  it('动词的颜色与提示面板里「进攻 / 防守」标签一致：成 = text-accent，堵 = text-warn', () => {
    render(
      <HintSummary
        candidates={[
          suggestion(8, 7, 'openThree', 'none'),
          suggestion(4, 10, 'none', 'four'),
        ]}
      />,
    )
    expect(screen.getByText('成')).toHaveClass('text-accent')
    expect(screen.getByText('堵')).toHaveClass('text-warn')
  })

  it('成五：进攻写「成五」（不写「成成五」），防守写「堵五」', () => {
    render(<HintSummary candidates={[suggestion(7, 7, 'five', 'none'), suggestion(8, 7, 'none', 'five')]} />)
    const text = screen.getByTestId('hint-summary').textContent
    expect(text).toContain('成五')
    expect(text).not.toContain('成成')
    expect(text).toContain('堵五')
  })

  it('棋型取进攻与防守里更强的一个，强弱 five > openFour > four > openThree > three', () => {
    render(
      <HintSummary
        candidates={[
          suggestion(7, 7, 'three', 'openFour'), // 防守更强
          suggestion(8, 7, 'openThree', 'four'), // 防守的冲四强于进攻的活三
          suggestion(9, 7, 'five', 'openFour'),
        ]}
      />,
    )
    const text = screen.getByTestId('hint-summary').textContent
    // 带上更强那一边对应的动词：防守更强写「堵」，进攻更强写「成」
    expect(text).toContain('堵活四')
    expect(text).toContain('堵冲四')
    expect(text).toContain('成五')
    expect(text).not.toContain('眠三')
    expect(text).not.toContain('活三')
  })

  it('进攻与防守一样强时取进攻的（同一个名字，不会写两遍）', () => {
    render(<HintSummary candidates={[suggestion(7, 7, 'four', 'four')]} />)
    expect(screen.getByTestId('hint-summary').textContent?.match(/冲四/g)).toHaveLength(1)
    expect(screen.getByTestId('hint-summary')).toHaveTextContent('成冲四')
  })

  it('进攻与防守都没有棋型时只写坐标', () => {
    render(<HintSummary candidates={[suggestion(7, 7, 'none', 'none')]} />)
    const summary = screen.getByTestId('hint-summary')
    expect(summary).toHaveTextContent('H8')
    expect(summary).not.toHaveTextContent('无')
    expect(summary).not.toHaveTextContent(/[成堵]/)
  })

  it('最多显示 3 个', () => {
    render(
      <HintSummary
        candidates={[
          suggestion(1, 1, 'none', 'none'),
          suggestion(2, 2, 'none', 'none'),
          suggestion(3, 3, 'none', 'none'),
          suggestion(4, 4, 'none', 'none'),
        ]}
      />,
    )
    const text = screen.getByTestId('hint-summary').textContent
    expect(text).toContain('C13')
    expect(text).not.toContain('E11')
  })

  it('不是 live region：播报归 BoardAnnouncer', () => {
    render(<HintSummary candidates={[suggestion(7, 7, 'none', 'none')]} />)
    const summary = screen.getByTestId('hint-summary')
    expect(summary).not.toHaveAttribute('aria-live')
    expect(summary).not.toHaveAttribute('role')
  })

  it('没有候选时什么也不画', () => {
    const { container } = render(<HintSummary candidates={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})
