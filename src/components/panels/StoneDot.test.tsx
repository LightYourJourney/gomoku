import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { StoneDot } from './StoneDot'

describe('StoneDot', () => {
  it('黑点带 stone-dot-black：深色下的实心盘由样式表给', () => {
    const { container } = render(<StoneDot player={1} />)

    expect(container.firstElementChild).toHaveClass('stone-dot-black')
  })

  it('黑点不写内联 box-shadow 与 background——内联优先级更高，会盖掉样式表里深色下的实心盘', () => {
    const { container } = render(<StoneDot player={1} />)
    const style = (container.firstElementChild as HTMLElement).style

    expect(style.boxShadow).toBe('')
    expect(style.background).toBe('')
  })

  it('白点没有这个类，外观不变', () => {
    const { container } = render(<StoneDot player={2} />)

    expect(container.firstElementChild).not.toHaveClass('stone-dot-black')
    expect((container.firstElementChild as HTMLElement).style.boxShadow).not.toBe('')
  })
})
