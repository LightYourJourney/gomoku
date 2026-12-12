import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DIFFICULTY_FEEL } from '../../ai/difficulty'
import { BLACK, WHITE } from '../../core/types'
import { MatchIntro, type MatchIntroProps } from './MatchIntro'

function setup(overrides: Partial<MatchIntroProps> = {}) {
  const props: MatchIntroProps = { mode: 'pve', humanColor: BLACK, difficulty: 'medium', ...overrides }
  return render(<MatchIntro {...props} />)
}

describe('MatchIntro —— 「本局」只读信息', () => {
  it('人机、执黑：对手是「AI · 难度名」，执子写「你执黑先行」，难度一句话与设置同源', () => {
    setup({ difficulty: 'hard', humanColor: BLACK })

    expect(screen.getByRole('heading', { name: '本局' })).toBeInTheDocument()
    expect(screen.getByTestId('match-intro-opponent')).toHaveTextContent('AI · 高级')
    expect(screen.getByTestId('match-intro-color')).toHaveTextContent('你执黑先行')
    expect(screen.getByTestId('match-intro-feel')).toHaveTextContent(DIFFICULTY_FEEL.hard)
  })

  it('人机、执白：执子写「你执白后行」', () => {
    setup({ humanColor: WHITE })

    expect(screen.getByTestId('match-intro-color')).toHaveTextContent('你执白后行')
  })

  it('本地双人：对手是「本地双人」，没有执子与难度说明', () => {
    setup({ mode: 'pvp' })

    expect(screen.getByTestId('match-intro-opponent')).toHaveTextContent('本地双人')
    expect(screen.queryByTestId('match-intro-color')).not.toBeInTheDocument()
    expect(screen.queryByTestId('match-intro-feel')).not.toBeInTheDocument()
  })

  it('只读：没有任何按钮（没传 onOpenLearn 时）', () => {
    setup()

    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByText(/不设禁手/)).not.toBeInTheDocument()
  })
})

describe('MatchIntro —— 首访引导', () => {
  it('传了 onOpenLearn：规则一句加「去教学」，点了调回调', () => {
    const onOpenLearn = vi.fn()
    setup({ onOpenLearn })

    expect(screen.getByText('黑先，横、竖、斜任一方向连成五子即胜，不设禁手。')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '去教学' }))
    expect(onOpenLearn).toHaveBeenCalledTimes(1)
  })

  // §7.1：`sm` 只给 `ghost`，也不扩触屏点击区；「去教学」是常规操作
  it('「去教学」是 md 尺寸（粗指针下点击区 44px），不是 sm', () => {
    setup({ onOpenLearn: vi.fn() })

    const button = screen.getByRole('button', { name: '去教学' })
    expect(button.className).toContain('min-h-9')
    expect(button.className).not.toContain('min-h-6')
  })

  // §2.2：faint 是三级信息，不用于正文；引导里的规则、难度说明都是正文，14px
  it('正文 14px、用 text-muted，不用 text-faint', () => {
    setup({ onOpenLearn: vi.fn() })

    const rule = screen.getByText(/连成五子即胜/)
    expect(rule).toHaveClass('text-sm')
    expect(rule.parentElement!.className).toContain('text-muted')
    expect(rule.parentElement!.className).not.toContain('text-faint')
    expect(screen.getByTestId('match-intro-feel')).toHaveClass('text-sm')
    expect(screen.getByTestId('match-intro-feel').className).not.toContain('text-faint')
  })

  it('本地双人也能出引导（规则与「去教学」与对手无关）', () => {
    setup({ mode: 'pvp', onOpenLearn: vi.fn() })

    expect(screen.getByRole('button', { name: '去教学' })).toBeInTheDocument()
  })
})
