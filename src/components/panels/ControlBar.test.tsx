import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ControlBar, type ControlBarProps } from './ControlBar'

function setup(overrides: Partial<ControlBarProps> = {}) {
  const onUndo = vi.fn()
  const onHint = vi.fn()
  const onRestart = vi.fn()
  const onResign = vi.fn()
  const props: ControlBarProps = {
    canUndo: true,
    canHint: true,
    hintThinking: false,
    canResign: true,
    onUndo,
    onHint,
    onRestart,
    onResign,
    ...overrides,
  }

  return { onUndo, onHint, onRestart, onResign, ...render(<ControlBar {...props} />) }
}

const NAMES = ['悔棋', '求提示', '重新开始', '认输'] as const

function button(name: (typeof NAMES)[number]): HTMLElement {
  return screen.getByRole('button', { name })
}

describe('ControlBar 的动作', () => {
  it('四颗按钮各调各的回调', async () => {
    const user = userEvent.setup()
    const spies = setup()

    for (const [name, spy] of [
      ['悔棋', spies.onUndo],
      ['求提示', spies.onHint],
      ['重新开始', spies.onRestart],
      ['认输', spies.onResign],
    ] as const) {
      await user.click(button(name))
      expect(spy).toHaveBeenCalledTimes(1)
    }
  })

  /**
   * 禁用条件**全部沿用 store 的判据**，工具栏自己不发明规则。
   * 这里钉的是「判据有没有接上」，不是判据本身——`canUndo` / `canHumanPlay`
   * 的语义由 `gameStore.test.ts` 守。
   */
  it('悔棋按 canUndo 禁用', () => {
    setup({ canUndo: false })

    expect(button('悔棋')).toBeDisabled()
  })

  /**
   * 「求提示」的两个禁用来源：轮不到自己（`canHumanPlay` 为假），
   * 以及**已经有一个提示请求在飞**（`hintThinking`）。
   * 后者不能漏——漏了就能连点，而提示与落子共用同一只引擎。
   */
  it('求提示按 canHint 禁用', () => {
    setup({ canHint: false })

    expect(button('求提示')).toBeDisabled()
  })

  /*
   * 「正在算」不用原生 `disabled`：按钮被禁用的那一刻焦点掉到 `<body>`，
   * 键盘用户按完回车就丢了位置。改用 `aria-disabled`——读屏照样说「不可用」，
   * 焦点留在原处；连点由 onClick 自己挡。
   * （此前这条断言的是 `toBeDisabled()`；行为变了，断言改成「标为不可用 + 点了不触发」。）
   */
  it('提示正在算的时候求提示标为不可用，再点也不会触发，防止连点', async () => {
    const user = userEvent.setup()
    const { onHint } = setup({ hintThinking: true })

    expect(button('求提示')).toHaveAttribute('aria-disabled', 'true')
    await user.click(button('求提示'))
    await user.keyboard('{Enter}')
    expect(onHint).not.toHaveBeenCalled()
  })

  it('按下求提示进入计算中，焦点仍留在这颗按钮上，不掉到 body', async () => {
    const user = userEvent.setup()
    const { rerender, onUndo, onHint, onRestart, onResign } = setup()
    const props: ControlBarProps = {
      canUndo: true, canHint: true, hintThinking: false, canResign: true,
      onUndo, onHint, onRestart, onResign,
    }

    button('求提示').focus()
    await user.keyboard('{Enter}')
    expect(onHint).toHaveBeenCalledTimes(1)
    rerender(<ControlBar {...props} hintThinking />)

    // jsdom 不做「焦点修正」：被禁用的按钮在这里仍是 activeElement，真浏览器里焦点已经掉到 body。
    // 所以要连「焦点停在一颗被禁用的控件上」一起判掉。
    expect(document.activeElement).not.toBe(document.body)
    expect(document.activeElement).toBe(button('求提示'))
    expect(button('求提示')).toBeEnabled()
  })

  it('终局后认输与悔棋都不可用', () => {
    setup({ canResign: false, canUndo: false })

    expect(button('认输')).toBeDisabled()
    expect(button('悔棋')).toBeDisabled()
  })

  it('重新开始永远可用——终局之后它是棋盘上唯一还有意义的操作', () => {
    setup({ canUndo: false, canResign: false })

    expect(button('重新开始')).toBeEnabled()
  })
})

describe('ControlBar 的层级', () => {
  /**
   * `DESIGN.md` §7.1：`primary` 是「当前唯一的下一步」，**一屏最多一个**。
   * 四颗按钮里只有「求提示」该是它（它是主动去问引擎的那颗）。
   */
  it('四颗里恰好一颗是 primary，且是求提示', () => {
    setup()

    const primaries = NAMES.map(button).filter((el) =>
      el.className.split(/\s+/).includes('bg-accent'),
    )

    expect(primaries).toHaveLength(1)
    expect(primaries[0]).toHaveAccessibleName('求提示')
  })

  /**
   * 认输是破坏性操作：**保持可发现，但与普通操作分开**（任务书 §四）。
   * `ml-auto` 把它推到行的另一端，窄屏换行时它落在自己那一行的右端。
   */
  it('认输被推到另一端，不与普通操作挤在一起', () => {
    setup()

    expect(button('认输').className.split(/\s+/)).toContain('ml-auto')
    expect(button('悔棋').className.split(/\s+/)).not.toContain('ml-auto')
  })

  it('认输用 danger 档，不靠文案吓人', () => {
    setup()

    expect(button('认输').className).toContain('bg-danger-soft')
  })
})

/*
 * 2026-12-01 审查：悔到不能再悔，「悔棋」被原生禁用，焦点没人接（Chrome 掉到 body）——
 * 棋盘的接管只在「可交互 / 焦点」变化时才跑，这里两者都没变。交给同组下一颗还能按的按钮。
 */
it('悔到不能再悔时，焦点交给同组下一颗还能按的按钮', async () => {
  function Harness() {
    const [canUndo, setCanUndo] = useState(true)
    return (
      <ControlBar
        canUndo={canUndo}
        canHint
        hintThinking={false}
        canResign
        onUndo={() => setCanUndo(false)}
        onHint={vi.fn()}
        onRestart={vi.fn()}
        onResign={vi.fn()}
      />
    )
  }
  render(<Harness />)
  const undo = screen.getByRole('button', { name: '悔棋' })
  undo.focus()
  await userEvent.click(undo)

  expect(undo).toBeDisabled()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: '求提示' }))
})

describe('ControlBar —— 设置键（F22）', () => {
  it('没传 onOpenSettings 就没有这颗键', () => {
    setup()

    expect(screen.queryByRole('button', { name: '跳到对局设置' })).not.toBeInTheDocument()
  })

  it('可访问名仍是「跳到对局设置」，点了调回调', async () => {
    const user = userEvent.setup()
    const onOpenSettings = vi.fn()
    setup({ onOpenSettings })

    await user.click(screen.getByRole('button', { name: '跳到对局设置' }))

    expect(onOpenSettings).toHaveBeenCalledTimes(1)
  })

  it('图标在前、「设置」两个字在后；字只在 sm（640px）及以上显示', () => {
    setup({ onOpenSettings: vi.fn() })

    const key = screen.getByRole('button', { name: '跳到对局设置' })
    const label = screen.getByText('设置')
    // jsdom 不解析样式表，断的是类名：`hidden` 收起、`sm:inline` 在 640 起放出来；
    // 真实视口下的显隐由 e2e 量
    expect(label).toHaveClass('hidden', 'sm:inline')
    expect(key.firstElementChild?.tagName.toLowerCase()).toBe('svg')
    expect(key.lastElementChild).toBe(label)
  })
})

// 调用方要定位这一栏（对战页手机横屏时钉在右列第三行）：传类名进来，不靠 `[role=group]` 这类结构选择器去够它。
describe('ControlBar 的 className', () => {
  it('合进根元素，自带的排布类仍在', () => {
    setup({ className: 'phone-landscape:col-start-2 phone-landscape:row-start-3' })

    const root = screen.getByRole('group', { name: '对局操作' })
    expect(root.className).toContain('phone-landscape:col-start-2')
    expect(root.className).toContain('phone-landscape:row-start-3')
    expect(root.className).toContain('flex-wrap')
  })

  it('不传也行', () => {
    setup()
    expect(screen.getByRole('group', { name: '对局操作' }).className).toContain('flex-wrap')
  })
})

// F9：H / U 只在焦点于棋盘时生效，工具栏上的两颗键只用悬停提示说出来。
// `aria-keyshortcuts` 声明的是「焦点在这颗键上时按它」，对这两颗键是假话，改挂在棋盘 grid 上（见 `Board`）。
describe('ControlBar —— 快捷键可发现（F9）', () => {
  it('对局中：求提示、悔棋有悬停提示，没有 aria-keyshortcuts', () => {
    setup()

    expect(button('求提示')).toHaveAttribute('title', '求提示（棋盘上按 H）')
    expect(button('悔棋')).toHaveAttribute('title', '悔棋（棋盘上按 U）')
    expect(button('求提示')).not.toHaveAttribute('aria-keyshortcuts')
    expect(button('悔棋')).not.toHaveAttribute('aria-keyshortcuts')
    // 可访问名仍是按钮自己的字，不被 title 顶掉
    expect(button('求提示')).toHaveAccessibleName('求提示')
  })

  // 终局后棋盘不接键，「棋盘上按 U」不成立
  it('终局后：两颗键都没有「棋盘上按…」的提示', () => {
    setup({ gameOver: true, canHint: false, canUndo: true })

    expect(button('悔棋')).not.toHaveAttribute('title')
    expect(button('求提示')).not.toHaveAttribute('title')
    expect(button('悔棋')).not.toHaveAttribute('aria-keyshortcuts')
    expect(button('求提示')).not.toHaveAttribute('aria-keyshortcuts')
  })

  it('重新开始、认输没有快捷键', () => {
    setup()

    expect(button('重新开始')).not.toHaveAttribute('aria-keyshortcuts')
    expect(button('认输')).not.toHaveAttribute('aria-keyshortcuts')
  })
})

// F2（D5）：终局后「求提示」那一格换成「复盘这一局」
describe('ControlBar —— 终局后的复盘入口（F2）', () => {
  const ENDED = { gameOver: true, canHint: false, canUndo: true, canResign: false } as const

  it('没终局：照旧是求提示，即使传了 review', () => {
    setup({ review: { state: 'ready', onReview: vi.fn() } })

    expect(button('求提示')).toBeEnabled()
    expect(screen.queryByRole('button', { name: '复盘这一局' })).not.toBeInTheDocument()
  })

  it('终局 + 能复盘：那一格是「复盘这一局」，求提示不在了，按钮总数不变', async () => {
    const user = userEvent.setup()
    const onReview = vi.fn()
    const { onHint } = setup({ ...ENDED, review: { state: 'ready', onReview } })

    expect(screen.queryByRole('button', { name: '求提示' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button')).toHaveLength(4)
    const review = screen.getByRole('button', { name: '复盘这一局' })
    expect(review).toBeEnabled()
    // 复盘键没有 H 快捷键，不能把提示的说明带过来
    expect(review).not.toHaveAttribute('aria-keyshortcuts')
    expect(review).not.toHaveAttribute('title')

    await user.click(review)
    expect(onReview).toHaveBeenCalledTimes(1)
    expect(onHint).not.toHaveBeenCalled()
  })

  it('输给 AI（reviewPrimary）：复盘是主按钮；其余情形是常规键', () => {
    const first = setup({ ...ENDED, review: { state: 'ready', onReview: vi.fn() }, reviewPrimary: true })
    expect(screen.getByRole('button', { name: '复盘这一局' }).className.split(/\s+/)).toContain('bg-accent')
    first.unmount()

    setup({ ...ENDED, review: { state: 'ready', onReview: vi.fn() }, reviewPrimary: false })
    expect(screen.getByRole('button', { name: '复盘这一局' }).className.split(/\s+/)).not.toContain('bg-accent')
  })

  it('只有一颗主按钮：终局输给 AI 时工具栏里恰好一颗 primary，就是复盘', () => {
    setup({ ...ENDED, review: { state: 'ready', onReview: vi.fn() }, reviewPrimary: true })

    const primaries = screen.getAllByRole('button').filter((el) => el.className.split(/\s+/).includes('bg-accent'))
    expect(primaries).toHaveLength(1)
    expect(primaries[0]).toHaveAccessibleName('复盘这一局')
  })

  it('存档进行中（pending）：复盘键在，但禁用，点了不触发任何回调', async () => {
    const user = userEvent.setup()
    const { onHint } = setup({ ...ENDED, review: { state: 'pending' }, reviewPrimary: true })

    const review = screen.getByRole('button', { name: '复盘这一局' })
    expect(review).toBeDisabled()
    await user.click(review)
    expect(onHint).not.toHaveBeenCalled()
  })

  it('终局但没有可复盘的局（review 没传）：那一格仍是禁用的「求提示」', () => {
    setup({ ...ENDED })

    expect(button('求提示')).toBeDisabled()
    expect(screen.queryByRole('button', { name: '复盘这一局' })).not.toBeInTheDocument()
  })

  it('同一个节点：终局前后不重新挂载，hintButtonRef 一直指向它', () => {
    const ref = { current: null as HTMLButtonElement | null }
    const props: ControlBarProps = {
      canUndo: true, canHint: true, hintThinking: false, canResign: true,
      onUndo: vi.fn(), onHint: vi.fn(), onRestart: vi.fn(), onResign: vi.fn(),
      hintButtonRef: ref,
    }
    const { rerender } = render(<ControlBar {...props} />)
    const before = ref.current
    expect(before).toBe(button('求提示'))

    rerender(<ControlBar {...props} {...ENDED} review={{ state: 'ready', onReview: vi.fn() }} />)

    expect(ref.current).toBe(before)
    expect(before).toHaveAccessibleName('复盘这一局')
  })
})
