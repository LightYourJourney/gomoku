import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { RulesHelp } from './RulesHelp'

function setup() {
  const onOpenLearn = vi.fn()
  return { onOpenLearn, ...render(<RulesHelp onOpenLearn={onOpenLearn} />) }
}

const trigger = () => screen.getByRole('button', { name: '规则与快捷键' })

describe('RulesHelp —— 状态条上的「?」', () => {
  it('收起时只有一颗「?」键，aria-expanded 为 false，且不输出 aria-controls', () => {
    setup()

    expect(trigger()).toHaveTextContent('?')
    expect(trigger()).toHaveAttribute('aria-expanded', 'false')
    expect(trigger()).not.toHaveAttribute('aria-controls')
    expect(screen.queryByText(/连成五子即胜/)).not.toBeInTheDocument()
  })

  it('点开：规则一句、快捷键（键位与 Board 一致）、「去教学」', () => {
    setup()
    fireEvent.click(trigger())

    expect(trigger()).toHaveAttribute('aria-expanded', 'true')
    const panel = document.getElementById(trigger().getAttribute('aria-controls')!)!
    expect(panel).toHaveTextContent('黑先，横、竖、斜任一方向连成五子即胜，不设禁手。')
    expect(panel).toHaveTextContent('方向键移动')
    expect(panel).toHaveTextContent('回车')
    expect(panel).toHaveTextContent('H 求提示')
    expect(panel).toHaveTextContent('U 悔棋')
    expect(screen.getByRole('button', { name: '去教学' })).toBeInTheDocument()
  })

  it('「去教学」调回调', () => {
    const { onOpenLearn } = setup()
    fireEvent.click(trigger())
    fireEvent.click(screen.getByRole('button', { name: '去教学' }))

    expect(onOpenLearn).toHaveBeenCalledTimes(1)
  })

  it('再点一次收起；Escape 收起并把焦点还给「?」', () => {
    setup()
    fireEvent.click(trigger())
    fireEvent.click(trigger())
    expect(screen.queryByText(/连成五子即胜/)).not.toBeInTheDocument()

    fireEvent.click(trigger())
    screen.getByRole('button', { name: '去教学' }).focus()
    fireEvent.keyDown(screen.getByRole('button', { name: '去教学' }), { key: 'Escape' })

    expect(screen.queryByText(/连成五子即胜/)).not.toBeInTheDocument()
    expect(document.activeElement).toBe(trigger())
  })

  it('点在外面收起；点在里面不收', () => {
    setup()
    fireEvent.click(trigger())

    fireEvent.pointerDown(screen.getByText(/连成五子即胜/))
    expect(screen.getByText(/连成五子即胜/)).toBeInTheDocument()

    fireEvent.pointerDown(document.body)
    expect(screen.queryByText(/连成五子即胜/)).not.toBeInTheDocument()
  })

  /*
   * 触屏点击区 ≥44px：键本身 28px（`InfoButton`），粗指针下用 `::after` 各扩 8px；
   * 浮层是绝对定位的，不占状态条的高度。
   */
  it('粗指针下点击区扩到 44px；浮层不占流内版面', () => {
    setup()
    fireEvent.click(trigger())

    expect(trigger().className).toContain('pointer-coarse:after:-inset-[9px]')
    expect(trigger().className).toContain('h-7')
    expect(document.getElementById(trigger().getAttribute('aria-controls')!)!.className).toContain('absolute')
  })
})
