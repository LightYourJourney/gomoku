import { fireEvent, render, screen } from '@testing-library/react'
import { useRef, useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { Modal } from './Modal'

function Harness({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        打开弹窗
      </button>
      <Modal
        open={open}
        title="本局结束"
        onClose={() => {
          setOpen(false)
          onClose?.()
        }}
        footer={
          <>
            <button type="button">第一颗</button>
            <button type="button">第二颗</button>
          </>
        }
      >
        内容
      </Modal>
    </>
  )
}

function openModal(): void {
  fireEvent.click(screen.getByRole('button', { name: '打开弹窗' }))
}

/**
 * 早期终局弹窗不测试关闭还焦（当时触发控件随即被移除/禁用，见 `FINDINGS.md` F-28）。
 * 之后新增了按 `canRestoreFocus` 与 `focusAfterClose` 的还焦逻辑与对应测试（见下文 L228–282）。
 */

function activeText(): string {
  return document.activeElement?.textContent ?? ''
}

/**
 * `Modal` 声明了 `role="dialog" aria-modal="true"`，向读屏软件承诺
 * 「弹窗外的东西是惰性的」。**承诺了就必须做到**——否则是声明了一件假的事。
 *
 * 注意这里能测的只有「Tab 循环处理器的行为」与焦点搬运；**真实的 Tab 顺序
 * 只有浏览器有**，所以另有一条 Playwright 用例（`e2e/a11y.spec.ts`）。
 */
describe('Modal 的焦点管理', () => {
  it('打开时把焦点搬进弹窗', () => {
    render(<Harness />)
    openModal()

    expect(screen.getByRole('dialog')).toHaveFocus()
  })

  it('Escape 关闭弹窗', () => {
    const onClose = vi.fn()
    render(<Harness onClose={onClose} />)
    openModal()

    fireEvent.keyDown(document, { key: 'Escape' })

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('Tab 从最后一个可聚焦元素回到第一个，不逃出弹窗', () => {
    render(<Harness />)
    openModal()

    const last = screen.getByRole('button', { name: '第二颗' })
    last.focus()

    fireEvent.keyDown(document, { key: 'Tab' })

    expect(activeText()).toBe('第一颗')
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true)
  })

  it('刚打开时（焦点还在 dialog 根上）按 Shift+Tab 也留在弹窗里', () => {
    // 首按 Shift+Tab 是最容易被漏掉的那一次：根节点不是 FOCUSABLE 里的成员。
    render(<Harness />)
    openModal()

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })

    expect(activeText()).toBe('第二颗')
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true)
  })

  it('Shift+Tab 从第一个回到最后一个', () => {
    render(<Harness />)
    openModal()

    const first = screen.getByRole('button', { name: '第一颗' })
    first.focus()

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })

    expect(activeText()).toBe('第二颗')
  })

  it('焦点意外落到弹窗外时，下一次 Tab 把它拉回来', () => {
    const { rerender } = render(<Harness />)
    openModal()

    const opener = screen.getByRole('button', { name: '打开弹窗' })
    opener.focus() // 模拟焦点被别的东西抢走

    rerender(<Harness />)
    fireEvent.keyDown(document, { key: 'Tab' })

    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true)
  })

  it('没有可聚焦内容时不抛错，焦点留在弹窗上', () => {
    function Empty() {
      const [open, setOpen] = useState(true)
      return (
        <Modal open={open} title="空的" onClose={() => setOpen(false)}>
          只有文字
        </Modal>
      )
    }
    render(<Empty />)

    expect(() => fireEvent.keyDown(document, { key: 'Tab' })).not.toThrow()
    expect(screen.getByRole('dialog')).toHaveFocus()
  })
})


/**
 * `focusAfterClose`：关闭弹窗之后焦点送到哪里。
 *
 * 本应用里这个目标由 `BattleScreen` 明确指定为「重新开始」按钮。
 * 之所以不做成「自动还给打开弹窗的元素」：终局弹窗不是被某个控件打开的
 * （对局结束就自动弹），而且打开前持有焦点的元素在对局结束时必然不可聚焦
 * ——实测两条路径（五连 / 认输）还原都不生效，见 `Modal` 里的注释。
 *
 * **Phase 02 补上了另一半**：确认弹窗**是**被按钮点开的，触发控件关掉之后仍然有效，
 * 所以「不传 `focusAfterClose` 时把焦点还给打开它的那个控件」对它是成立的、
 * 也是可验证的。下面那组用例证明它。
 */
describe('Modal 的 focusAfterClose', () => {
  function WithTarget() {
    const [open, setOpen] = useState(true)
    const target = useRef<HTMLButtonElement>(null)

    return (
      <>
        <button ref={target} type="button">
          重新开始
        </button>
        <Modal open={open} title="本局结束" onClose={() => setOpen(false)} focusAfterClose={target}>
          内容
        </Modal>
      </>
    )
  }

  it('关闭后焦点落到指定元素上', () => {
    render(<WithTarget />)

    expect(screen.getByRole('dialog')).toHaveFocus()

    fireEvent.keyDown(document, { key: 'Escape' })

    expect(screen.getByRole('button', { name: '重新开始' })).toHaveFocus()
  })

  it('不传这个 prop 时不动焦点（既有行为）', () => {
    function Plain() {
      const [open, setOpen] = useState(true)
      return (
        <>
          <button type="button">别处的按钮</button>
          <Modal open={open} title="本局结束" onClose={() => setOpen(false)}>
            内容
          </Modal>
        </>
      )
    }
    render(<Plain />)
    const other = screen.getByRole('button', { name: '别处的按钮' })
    other.focus()

    fireEvent.keyDown(document, { key: 'Escape' })

    // 焦点留在原处不动——弹窗卸载不会把它「送」去任何地方
    expect(other).toHaveFocus()
  })
})

/**
 * 确认弹窗要的那一条：**取消之后焦点回到打开它的那个控件**。
 *
 * 与上面最后一条并不矛盾，两者管的是不同的事：
 * 那条测的是「弹窗开着的时候焦点被别人拿走了」——关闭时不该抢回来；
 * 这条测的是「焦点还在弹窗里」——弹窗一卸载它就没地方可去了，得还回操作位置。
 * 判据就是「关闭那一刻焦点是不是已经掉到 `<body>`」，见 `Modal` 里的注释。
 */
describe('Modal 关闭时把焦点还给打开它的控件', () => {
  /** 用一个真实可点的按钮打开弹窗——这正是确认弹窗的形态。 */
  function Opened() {
    const [open, setOpen] = useState(false)

    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          认输
        </button>
        <Modal open={open} title="认输？" onClose={() => setOpen(false)}>
          这一局会记为对方获胜。
        </Modal>
      </>
    )
  }

  it('取消之后焦点回到触发它的按钮', () => {
    render(<Opened />)

    // jsdom 派发 click **不会**像真浏览器那样把焦点给按钮，所以这里显式补上这一步
    // ——不补的话下面测的就成了「焦点本来就在 body，还回 body」，等于没测。
    const trigger = screen.getByRole('button', { name: '认输' })
    trigger.focus()
    fireEvent.click(trigger)
    expect(screen.getByRole('dialog')).toHaveFocus()

    fireEvent.keyDown(document, { key: 'Escape' })

    expect(screen.getByRole('button', { name: '认输' })).toHaveFocus()
  })

  it('弹窗开着时焦点被别处拿走，关闭时就不抢回来', () => {
    /**
     * 这条与上面那条管的是两件不同的事，**判据是「关闭那一刻焦点在哪」**：
     *
     * - 焦点还在弹窗里 → 弹窗一卸载它就没地方可去了，还回操作位置；
     * - 焦点已经被别处拿走 → 抢回来是帮倒忙。
     *
     * 这条**有鉴别力**：把 `Modal` 里那句「焦点不是 body 就不动」删掉，它立刻变红
     * （反向验证过）。而先前那条「触发控件已禁用」的写法没有鉴别力——
     * 禁用控件本来就 `focus()` 不动，撤掉判据它照样绿，所以删了。
     */
    function TwoButtons() {
      const [open, setOpen] = useState(false)

      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            打开
          </button>
          <button type="button">别处的按钮</button>
          <Modal open={open} title="确认" onClose={() => setOpen(false)}>
            内容
          </Modal>
        </>
      )
    }
    render(<TwoButtons />)

    const opener = screen.getByRole('button', { name: '打开' })
    opener.focus()
    fireEvent.click(opener)
    expect(screen.getByRole('dialog')).toHaveFocus()

    const other = screen.getByRole('button', { name: '别处的按钮' })
    other.focus()
    fireEvent.keyDown(document, { key: 'Escape' })

    expect(other).toHaveFocus()
  })
})

/**
 * 对话框的**后果描述**必须能被念出来。
 *
 * 只有 `aria-label` 的话，读屏软件念完标题就停了；确认弹窗的意义恰恰在那句
 * 「会发生什么」上（任务书 §五 要求「清楚的标题与后果描述」）。
 */
describe('Modal 的对话框语义', () => {
  it('正文用 aria-describedby 挂在对话框上', () => {
    render(
      <Modal open title="重新开始？" onClose={() => {}}>
        当前这局还没结束，已经下的 12 手会被清空。
      </Modal>,
    )

    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveAccessibleName('重新开始？')
    expect(dialog).toHaveAccessibleDescription('当前这局还没结束，已经下的 12 手会被清空。')
  })

  it('从底部侧停切换为居中定位且保持打开时，清除侧停内联样式', () => {
    const anchor = document.createElement('div')
    anchor.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 500, bottom: 500, width: 500, height: 500, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
    const { rerender } = render(
      <Modal open title="侧停测试" placement="bottom" beside={() => anchor} onClose={() => {}}>
        内容
      </Modal>,
    )

    const dialog = screen.getByRole('dialog')
    expect(dialog.style.marginLeft).not.toBe('')

    rerender(
      <Modal open title="侧停测试" placement="center" beside={() => anchor} onClose={() => {}}>
        内容
      </Modal>,
    )

    expect(dialog.style.marginLeft).toBe('')
    expect(dialog.style.width).toBe('')
  })

  it('beside 锚点宽为 0 时不按 0 侧停，回退到底部居中', () => {
    const zeroAnchor = document.createElement('div')
    zeroAnchor.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
    render(
      <Modal open title="零宽锚点" placement="bottom" beside={() => zeroAnchor} onClose={() => {}}>
        内容
      </Modal>,
    )

    const dialog = screen.getByRole('dialog')
    expect(dialog.style.marginLeft).toBe('')
  })
})

describe('Modal 的 spotlight —— 压暗时把锚点留在亮处', () => {
  function anchorAt(rect: { left: number; top: number; width: number; height: number }): HTMLElement {
    const anchor = document.createElement('div')
    anchor.getBoundingClientRect = () =>
      ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height, x: rect.left, y: rect.top, toJSON: () => ({}) }) as DOMRect
    return anchor
  }

  it('洞压在锚点上（底边多留 4px 给棋盘露出来的侧面），遮罩本体不再压暗', () => {
    const anchor = anchorAt({ left: 20, top: 10, width: 300, height: 300 })
    render(
      <Modal open title="终局" placement="bottom" beside={() => anchor} spotlight onClose={() => {}}>
        内容
      </Modal>,
    )

    const light = screen.getByTestId('modal-spotlight')
    expect(light.style.top).toBe('10px')
    expect(light.style.left).toBe('20px')
    expect(light.style.width).toBe('300px')
    expect(light.style.height).toBe('304px')
    // 压暗只能有一层：洞那一层负责，遮罩本体透明（否则洞里照样是暗的）
    expect(light.parentElement).not.toHaveClass('bg-scrim')
    // 洞不接点击：点击由遮罩接住，落不到棋盘上
    expect(light).toHaveClass('pointer-events-none')
    expect(light).toHaveAttribute('aria-hidden', 'true')
  })

  it('页面滚动后洞跟着锚点走', () => {
    let top = 10
    const anchor = document.createElement('div')
    anchor.getBoundingClientRect = () =>
      ({ left: 20, top, right: 320, bottom: top + 300, width: 300, height: 300, x: 20, y: top, toJSON: () => ({}) }) as DOMRect
    render(
      <Modal open title="终局" placement="bottom" beside={() => anchor} spotlight onClose={() => {}}>
        内容
      </Modal>,
    )

    top = -40
    fireEvent.scroll(window)

    expect(screen.getByTestId('modal-spotlight').style.top).toBe('-40px')
  })

  it('不传 spotlight 时没有洞，遮罩照旧整页压暗（其他弹窗不受影响）', () => {
    const anchor = anchorAt({ left: 20, top: 10, width: 300, height: 300 })
    render(
      <Modal open title="确认" placement="bottom" beside={() => anchor} onClose={() => {}}>
        内容
      </Modal>,
    )

    expect(screen.queryByTestId('modal-spotlight')).toBeNull()
    expect(screen.getByRole('dialog').parentElement).toHaveClass('bg-scrim')
  })

  it('量不到锚点时退回整页压暗，不留一个没有遮罩的弹窗', () => {
    render(
      <Modal open title="终局" placement="bottom" beside={() => null} spotlight onClose={() => {}}>
        内容
      </Modal>,
    )

    expect(screen.queryByTestId('modal-spotlight')).toBeNull()
    expect(screen.getByRole('dialog').parentElement).toHaveClass('bg-scrim')
  })
})

describe('Modal 贴着棋盘右侧时与棋盘底边对齐（第七轮 F24）', () => {
  function anchorAt(rect: { left: number; top: number; width: number; height: number }): HTMLElement {
    const anchor = document.createElement('div')
    anchor.getBoundingClientRect = () =>
      ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height, x: rect.left, y: rect.top, toJSON: () => ({}) }) as DOMRect
    return anchor
  }

  /** jsdom 不排版，`offsetHeight` 恒为 0；这里给对话框一个确定的高度。 */
  function withDialogHeight(height: number, run: () => void): void {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => height })
    try {
      run()
    } finally {
      if (descriptor === undefined) Reflect.deleteProperty(HTMLElement.prototype, 'offsetHeight')
      else Object.defineProperty(HTMLElement.prototype, 'offsetHeight', descriptor)
    }
  }

  it('放得下：弹窗底边落在棋盘底边上（遮罩底留 16px，所以下外边距 = 视口高 − 16 − 棋盘底）', () => {
    const innerHeight = window.innerHeight
    // 棋盘 top 100、高 500 → 底边 600；视口 768 → 下外边距 768 − 16 − 600 = 152
    const anchor = anchorAt({ left: 20, top: 100, width: 500, height: 500 })
    withDialogHeight(200, () => {
      render(
        <Modal open title="终局" placement="bottom" beside={() => anchor} onClose={() => {}}>
          内容
        </Modal>,
      )

      const dialog = screen.getByRole('dialog')
      expect(dialog.style.marginBottom).toBe(`${innerHeight - 16 - 600}px`)
      expect(dialog.parentElement).toHaveClass('items-end')
      expect(dialog.parentElement).not.toHaveClass('items-center')
      // 水平方向照旧：贴在棋盘右侧
      expect(dialog.style.marginLeft).not.toBe('')
    })
  })

  it('放不下（对齐后顶边会出视口）：退回原来的竖直居中，不留下外边距', () => {
    const anchor = anchorAt({ left: 20, top: 10, width: 200, height: 140 })
    withDialogHeight(300, () => {
      render(
        <Modal open title="终局" placement="bottom" beside={() => anchor} onClose={() => {}}>
          内容
        </Modal>,
      )

      const dialog = screen.getByRole('dialog')
      expect(dialog.style.marginBottom).toBe('')
      expect(dialog.parentElement).toHaveClass('items-center')
      expect(dialog.style.marginLeft).not.toBe('')
    })
  })

  it('单栏（放不下侧停）时不受影响：仍贴下沿，没有下外边距', () => {
    const anchor = anchorAt({ left: 0, top: 10, width: window.innerWidth, height: 300 })
    withDialogHeight(200, () => {
      render(
        <Modal open title="终局" placement="bottom" beside={() => anchor} onClose={() => {}}>
          内容
        </Modal>,
      )

      const dialog = screen.getByRole('dialog')
      expect(dialog.style.marginBottom).toBe('')
      expect(dialog.style.marginLeft).toBe('')
      expect(dialog.parentElement).toHaveClass('items-end')
    })
  })
})

describe('Modal 关闭时的退场影子', () => {
  /** jsdom 没有动画引擎；装一个空的 `getAnimations`，表示「这里有」 */
  function withAnimations(run: () => void): void {
    Object.defineProperty(HTMLElement.prototype, 'getAnimations', { configurable: true, value: () => [] })
    vi.useFakeTimers()
    try {
      run()
    } finally {
      vi.useRealTimers()
      Reflect.deleteProperty(HTMLElement.prototype, 'getAnimations')
      document.querySelectorAll('.motion-leave').forEach((node) => node.remove())
    }
  }

  function ShareLike() {
    const [open, setOpen] = useState(true)
    return (
      <Modal open={open} title="分享" onClose={() => setOpen(false)} footer={<button type="button">复制</button>}>
        <input data-testid="share-link" id="share-input" defaultValue="https://example.test" />
      </Modal>
    )
  }

  it('影子不可交互、读屏不可见，不带任何能被当成弹窗找到的标识', () => {
    withAnimations(() => {
      render(<ShareLike />)

      fireEvent.keyDown(document, { key: 'Escape' })

      // 真正的弹窗已经走了
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(screen.queryByTestId('share-link')).toBeNull()

      const ghost = document.querySelector<HTMLElement>('.motion-leave')
      expect(ghost).not.toBeNull()
      expect(ghost?.inert).toBe(true)
      expect(ghost).toHaveAttribute('aria-hidden', 'true')
      expect(ghost?.querySelector('[role], [id], [data-testid], [aria-modal]')).toBeNull()
      // 入场动画不能跟着克隆重放一遍
      expect(ghost?.querySelector('.motion-panel-in')).toBeNull()
      expect(ghost).not.toHaveClass('motion-scrim-in')
    })
  })

  it('动画结束后影子从文档里拿掉；结束事件丢了也有兜底', () => {
    withAnimations(() => {
      render(<ShareLike />)
      fireEvent.keyDown(document, { key: 'Escape' })
      expect(document.querySelector('.motion-leave')).not.toBeNull()

      vi.advanceTimersByTime(400)

      expect(document.querySelector('.motion-leave')).toBeNull()
    })
  })

  it('没有动画引擎的环境不出影子', () => {
    render(<ShareLike />)

    fireEvent.keyDown(document, { key: 'Escape' })

    expect(document.querySelector('.motion-leave')).toBeNull()
  })

  it('弹窗开着的时候不出影子（开发模式下 effect 的模拟清理不算关闭）', () => {
    withAnimations(() => {
      render(<ShareLike />)

      expect(document.querySelector('.motion-leave')).toBeNull()
    })
  })
})
