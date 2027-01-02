import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RulesHelp } from './RulesHelp'

function setup() {
  const onOpenLearn = vi.fn()
  return { onOpenLearn, ...render(<RulesHelp onOpenLearn={onOpenLearn} />) }
}

// 点外面关浮层会挂一个「吞下一次 click」的监听（见组件）；用例之间用一次 pointerdown 把它撤掉，免得吞到下一条用例的点击
afterEach(() => {
  cleanup() // 先卸载：组件还挂着的话，这一下 pointerdown 会让它自己又装一个
  fireEvent.pointerDown(document.body)
})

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

  // 「?」是裸 `<button>`（`InfoButton`）：按住回车时每个重复的 keydown 都会再点一次，浮层跟着一开一合
  it('长按回车只点开一次，不跟着键盘重复一开一合', async () => {
    const user = userEvent.setup()
    setup()

    trigger().focus()
    await user.keyboard('{Enter>4/}')

    expect(trigger()).toHaveAttribute('aria-expanded', 'true')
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

  it('焦点不在「?」上时 Escape 也收起（Safari 点按钮不给按钮焦点，焦点留在 body）', () => {
    setup()
    fireEvent.click(trigger())
    expect(document.activeElement).toBe(document.body)

    fireEvent.keyDown(document.body, { key: 'Escape' })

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

describe('RulesHelp —— 焦点离开时收起', () => {
  function setupWithOutside() {
    const onOutsideClick = vi.fn()
    const view = render(
      <>
        <RulesHelp onOpenLearn={vi.fn()} />
        <button type="button" onClick={onOutsideClick}>
          外面的键
        </button>
      </>,
    )
    return { onOutsideClick, ...view }
  }

  it('焦点移到浮层与按钮之外：收起', () => {
    setupWithOutside()
    fireEvent.click(trigger())
    trigger().focus()
    expect(screen.getByText(/连成五子即胜/)).toBeInTheDocument()

    act(() => screen.getByRole('button', { name: '外面的键' }).focus())
    expect(screen.queryByText(/连成五子即胜/)).not.toBeInTheDocument()
  })

  it('焦点在按钮与浮层之间移动：不收起', () => {
    setupWithOutside()
    fireEvent.click(trigger())
    trigger().focus()

    act(() => screen.getByRole('button', { name: '去教学' }).focus())
    expect(screen.getByText(/连成五子即胜/)).toBeInTheDocument()
    act(() => trigger().focus())
    expect(screen.getByText(/连成五子即胜/)).toBeInTheDocument()
  })

  it('浮层里点在非控件的文字上（焦点落到浮层本身）：不收起', () => {
    setupWithOutside()
    fireEvent.click(trigger())
    trigger().focus()

    const panel = document.getElementById(trigger().getAttribute('aria-controls')!)!
    expect(panel).toHaveAttribute('tabindex', '-1')
    act(() => panel.focus())
    expect(screen.getByText(/连成五子即胜/)).toBeInTheDocument()
  })
})

/*
 * 点外面关浮层时不能顺手触发被点的那个东西（棋盘上点一下关浮层，不能同时落一子）：
 * 外部 pointerdown 关闭浮层的同时，吞掉紧随其后的那一次 click；下一次 pointerdown 或一小会儿之后撤掉，
 * 免得吞掉之后无关的点击。
 */
describe('RulesHelp —— 点外面关闭时吞掉紧随其后的那一次 click', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  function setupWithOutside() {
    const onOutsideClick = vi.fn()
    render(
      <>
        <RulesHelp onOpenLearn={vi.fn()} />
        <button type="button" onClick={onOutsideClick}>
          外面的键
        </button>
      </>,
    )
    fireEvent.click(trigger())
    return { onOutsideClick, outside: screen.getByRole('button', { name: '外面的键' }) }
  }

  it('点外面：浮层关了，那一下 click 没有到达被点的元素；再点一次才生效', () => {
    const { onOutsideClick, outside } = setupWithOutside()

    fireEvent.pointerDown(outside)
    fireEvent.click(outside)
    expect(screen.queryByText(/连成五子即胜/)).not.toBeInTheDocument()
    expect(onOutsideClick).not.toHaveBeenCalled()

    fireEvent.pointerDown(outside)
    fireEvent.click(outside)
    expect(onOutsideClick).toHaveBeenCalledTimes(1)
  })

  /* 棋盘的「按住瞄准」不走 click，靠这个标记知道这一下已经用掉了 */
  it('关浮层的那一下 pointerdown 标成已经用掉；不关的时候不标', () => {
    const { outside } = setupWithOutside()

    expect(fireEvent.pointerDown(screen.getByText(/连成五子即胜/))).toBe(true)
    expect(fireEvent.pointerDown(outside)).toBe(false)
    expect(fireEvent.pointerDown(outside)).toBe(true)
  })

  it('点在浮层里（不关）：click 照常', () => {
    const { onOutsideClick } = setupWithOutside()

    fireEvent.pointerDown(screen.getByText(/连成五子即胜/))
    fireEvent.click(screen.getByRole('button', { name: '去教学' }))
    expect(screen.getByText(/连成五子即胜/)).toBeInTheDocument()
    expect(onOutsideClick).not.toHaveBeenCalled()
  })

  it('只吞一次：紧接着的第二个 click（没有新的 pointerdown，例如键盘回车）不再被吞', () => {
    const { onOutsideClick, outside } = setupWithOutside()

    fireEvent.pointerDown(outside)
    fireEvent.click(outside)
    fireEvent.click(outside)
    expect(onOutsideClick).toHaveBeenCalledTimes(1)
  })

  it('这一次点击没有产生 click（拖动、长按）：下一次 pointerdown 就撤掉，之后的点击不受影响', () => {
    const { onOutsideClick, outside } = setupWithOutside()

    fireEvent.pointerDown(outside)
    // 没有 click
    fireEvent.pointerDown(outside)
    fireEvent.click(outside)
    expect(onOutsideClick).toHaveBeenCalledTimes(1)
  })

  it('一直没有 click 也没有新的 pointerdown：过一会儿自己撤掉', () => {
    vi.useFakeTimers()
    const { onOutsideClick, outside } = setupWithOutside()

    fireEvent.pointerDown(outside)
    vi.advanceTimersByTime(1500)
    fireEvent.click(outside)
    expect(onOutsideClick).toHaveBeenCalledTimes(1)
  })
})
