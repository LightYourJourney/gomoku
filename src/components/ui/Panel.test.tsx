import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { Panel } from './Panel'

function bodyOf(container: HTMLElement): HTMLElement {
  const body = container.querySelector('section > div')
  if (body === null) throw new Error('面板没有内容区')
  return body as HTMLElement
}

describe('Panel 的结构', () => {
  it('有标题时渲染成二级标题——它是区块标题，不是页面标题', () => {
    render(
      <Panel title="对局">
        <p>内容</p>
      </Panel>,
    )
    expect(screen.getByRole('heading', { level: 2, name: '对局' })).toBeInTheDocument()
  })

  it('没有标题时不留空标题栏', () => {
    const { container } = render(
      <Panel>
        <p>内容</p>
      </Panel>,
    )
    expect(container.querySelector('header')).toBeNull()
    expect(screen.queryByRole('heading')).toBeNull()
  })
})

describe('Panel 的内边距档位', () => {
  /*
   * 这一组守的是一个**真实发生过的静默失效**：内边距原先只能靠 `bodyClassName`
   * 传，而 Tailwind 的同名工具类没有优先级——`p-2.5` 排在 `p-3.5` 前面，
   * 于是「棋谱」面板想要的 10px 被面板自带的 14px 盖掉，界面上一直按 14px 渲染。
   * 现在内边距有独立入口，档位之间必须真的不同。
   */
  it('三档渲染出三种不同的内边距', () => {
    const seen = new Set<string>()
    for (const padding of ['normal', 'tight', 'roomy'] as const) {
      const { container, unmount } = render(
        <Panel padding={padding}>
          <p>内容</p>
        </Panel>,
      )
      seen.add(bodyOf(container).className)
      unmount()
    }
    expect(seen.size).toBe(3)
  })

  it('默认档是 normal', () => {
    const { container: withDefault } = render(
      <Panel>
        <p>内容</p>
      </Panel>,
    )
    const { container: explicit } = render(
      <Panel padding="normal">
        <p>内容</p>
      </Panel>,
    )
    expect(bodyOf(withDefault).className).toBe(bodyOf(explicit).className)
  })

  it('排布类仍然生效，且不会被内边距吃掉', () => {
    const { container } = render(
      <Panel bodyClassName="space-y-2 text-center" padding="tight">
        <p>内容</p>
      </Panel>,
    )
    const classes = bodyOf(container).className.split(/\s+/)
    expect(classes).toContain('space-y-2')
    expect(classes).toContain('text-center')
    expect(classes).toContain('p-2')
  })
})

/**
 * 可折叠。给对战页左栏那两组设置用（`SettingsPanel`），**默认关闭**——
 * 未传 `collapsible` 的调用点行为必须逐字不变。
 */
describe('Panel 的折叠', () => {
  it('默认不折叠：标题是纯文本，不是按钮', () => {
    render(
      <Panel title="对局">
        <p>内容</p>
      </Panel>,
    )

    expect(screen.getByRole('heading', { level: 2, name: '对局' })).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('可折叠时标题变成带 aria-expanded 的按钮，且仍在 h2 里', () => {
    render(
      <Panel title="对局设置" collapsible defaultOpen>
        <p>内容</p>
      </Panel>,
    )

    const toggle = screen.getByRole('button', { name: /对局设置/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    // `<button><h2>` 不合法（button 只接受短语内容），层级必须是 `<h2><button>`
    expect(screen.getByRole('heading', { level: 2 }).contains(toggle)).toBe(true)
  })

  it('点击把内容收起来，且 aria-expanded 跟着翻', () => {
    render(
      <Panel title="对局设置" collapsible defaultOpen>
        <p>内容</p>
      </Panel>,
    )

    const toggle = screen.getByRole('button', { name: /对局设置/ })
    fireEvent.click(toggle)

    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('内容')).not.toBeInTheDocument()

    fireEvent.click(toggle)

    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('内容')).toBeInTheDocument()
  })

  it('展开动效只在用户点开时播：一上来就开着的内容不带动效类，收起再点开才带', () => {
    const { container } = render(
      <Panel title="对局设置" collapsible defaultOpen>
        <p>内容</p>
      </Panel>,
    )
    expect(bodyOf(container)).not.toHaveClass('motion-panel-expand')

    const toggle = screen.getByRole('button', { name: /对局设置/ })
    fireEvent.click(toggle)
    fireEvent.click(toggle)

    expect(bodyOf(container)).toHaveClass('motion-panel-expand')
  })

  /**
   * `aria-controls` 必须解析到文档里的元素。内容区在折叠时会被卸载，
   * 那个 IDREF 就会悬空（无效 ARIA，axe 的 `aria-valid-attr-value` 会报）——
   * 「显示与声音」默认折叠，所以对战页首屏就是这个状态。
   */
  it('折叠时不输出悬空的 aria-controls', () => {
    render(
      <Panel title="显示与声音" collapsible>
        <p>内容</p>
      </Panel>,
    )

    const toggle = screen.getByRole('button', { name: /显示与声音/ })
    expect(toggle).not.toHaveAttribute('aria-controls')

    fireEvent.click(toggle)
    const controls = toggle.getAttribute('aria-controls')
    expect(controls).not.toBeNull()
    expect(document.getElementById(controls!)).not.toBeNull()
  })

  it('defaultOpen=false 时一开始就是收起的', () => {
    render(
      <Panel title="显示与声音" collapsible>
        <p>内容</p>
      </Panel>,
    )

    expect(screen.getByRole('button', { name: /显示与声音/ })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    expect(screen.queryByText('内容')).not.toBeInTheDocument()
  })

  /*
   * 原生按钮在每个带 `repeat` 的 keydown 上都再点一次：按住回车，面板按键盘重复速率开合，
   * 松手时是开是合全凭运气（`Button` 已经拦了，这里的折叠头是裸 `<button>`）。
   */
  it('长按回车只开合一次；松手再按仍然有效', async () => {
    const user = userEvent.setup()
    render(
      <Panel title="显示与声音" collapsible>
        <p>内容</p>
      </Panel>,
    )

    const toggle = screen.getByRole('button', { name: /显示与声音/ })
    toggle.focus()
    await user.keyboard('{Enter>4/}')
    expect(toggle).toHaveAttribute('aria-expanded', 'true')

    await user.keyboard('{Enter}')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
  })
})
