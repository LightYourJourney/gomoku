import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { StoneDot } from './StoneDot'

describe('StoneDot', () => {
  it('黑点带 stone-dot-black：深色下的浅描边由样式表给', () => {
    const { container } = render(<StoneDot player={1} />)

    expect(container.firstElementChild).toHaveClass('stone-dot-black')
  })

  it('黑点不写内联 box-shadow——内联优先级更高，会盖掉样式表里的深色描边', () => {
    const { container } = render(<StoneDot player={1} />)

    expect((container.firstElementChild as HTMLElement).style.boxShadow).toBe('')
  })

  it('白点没有这个类，外观不变', () => {
    const { container } = render(<StoneDot player={2} />)

    expect(container.firstElementChild).not.toHaveClass('stone-dot-black')
    expect((container.firstElementChild as HTMLElement).style.boxShadow).not.toBe('')
  })
})
