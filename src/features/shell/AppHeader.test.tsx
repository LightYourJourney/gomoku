import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useLearnStore } from '../../store/learnStore'
import { useNavigationStore } from '../../store/navigationStore'
import { useSettingsStore } from '../../store/settingsStore'
import { AppHeader } from './AppHeader'

/** store 是单例，改完要还回去，否则会污染后面的用例。 */
afterEach(() => {
  useNavigationStore.getState().navigate({ page: 'battle' }, { replace: true })
})

function navItems(): HTMLElement[] {
  return screen.getAllByRole('button').filter((item) => item.closest('nav') !== null)
}

describe('AppHeader 的品牌', () => {
  it('名称与副标题都在', () => {
    render(<AppHeader />)
    expect(screen.getByText('Gomoku Lab')).toBeInTheDocument()
    expect(screen.getByText('五子棋实验室')).toBeInTheDocument()
  })

  it('品牌标记是内联 SVG，不依赖外部图片或网络资源', () => {
    const { container } = render(<AppHeader />)
    expect(container.querySelector('header svg')).not.toBeNull()
    expect(container.querySelector('header img')).toBeNull()
  })
})

describe('AppHeader 的导航', () => {
  it('四个页面各一项，且只有一个标着 aria-current', () => {
    render(<AppHeader />)

    const current = navItems().filter((item) => item.getAttribute('aria-current') === 'page')
    expect(current).toHaveLength(1)
    expect(current[0]).toHaveTextContent('对战')
    expect(navItems().map((item) => item.textContent)).toEqual(['对战', '教学', '残局', '复盘'])
  })

  it('aria-current 跟着当前页面走', () => {
    useNavigationStore.getState().navigate({ page: 'puzzles', puzzle: null }, { replace: true })
    render(<AppHeader />)

    const current = navItems().find((item) => item.getAttribute('aria-current') === 'page')
    expect(current).toHaveTextContent('残局')
  })

  it('点一下就切页', async () => {
    const user = userEvent.setup()
    render(<AppHeader />)

    await user.click(screen.getByRole('button', { name: '教学' }))
    expect(useNavigationStore.getState().route.page).toBe('learn')
  })

  it('导航项有足够的命中高度（不低于 32px）', () => {
    render(<AppHeader />)
    for (const item of navItems()) {
      expect(item.className, `${item.textContent} 太矮了`).toContain('min-h-8')
    }
  })

  it('窄屏下导航是等宽四列 —— 贴着文字排的话四个按钮挤在左边、右边空出一大片', () => {
    render(<AppHeader />)
    const nav = screen.getByRole('navigation', { name: '主导航' })
    expect(nav.className).toContain('grid-cols-4')
  })
})

/*
 * 长按回车。原生按钮在每个带 `repeat` 的 keydown 上都再点一次（`Button` 已经拦了，见 `preventRepeatedEnter`），
 * 主题键是裸 `<button>`、按下后焦点留在原处（2026-12-20 界面分路审查）：按住就按键盘重复速率在
 * 浅色 / 深色 / 跟随系统之间连环切，整页跟着闪。
 * 导航那四颗不用拦：换页后新页的正文接走焦点（`useFocusOnMount`），重复的回车落不到它们身上；
 * 留在原页的那几种（已在列表、已在对战）重复执行是空操作。
 */
describe('AppHeader —— 长按回车只算一次', () => {
  const originalTheme = useSettingsStore.getState().theme
  afterEach(() => {
    useSettingsStore.setState({ theme: originalTheme })
  })

  it('按住主题键：只切一档', async () => {
    const user = userEvent.setup()
    useSettingsStore.setState({ theme: 'light' })
    render(<AppHeader />)

    screen.getByRole('button', { name: /^主题：/ }).focus()
    await user.keyboard('{Enter>3/}')

    expect(useSettingsStore.getState().theme).toBe('dark')
  })

  it('松手再按仍然有效', async () => {
    const user = userEvent.setup()
    useSettingsStore.setState({ theme: 'light' })
    render(<AppHeader />)

    screen.getByRole('button', { name: /^主题：/ }).focus()
    await user.keyboard('{Enter}{Enter}')

    expect(useSettingsStore.getState().theme).toBe('system')
  })
})

describe('AppHeader 不抢导航空间', () => {
  it('右侧附加内容（状态条）与主题按钮同组，且不会被压缩', () => {
    const { container } = render(
      <AppHeader>
        <span data-testid="status">轮到你落子</span>
      </AppHeader>,
    )

    expect(screen.getByTestId('status')).toBeInTheDocument()
    // 主题按钮始终在
    expect(screen.getByRole('button', { name: /^主题：/ })).toBeInTheDocument()
    // 右侧那一组不许被 flex 压扁
    expect(container.querySelector('header > div:last-child')!.className).toContain('shrink-0')
  })
})

describe('AppHeader —— 主题键按当前偏好画图标并写明状态（F21）', () => {
  const original = useSettingsStore.getState().theme
  afterEach(() => {
    useSettingsStore.setState({ theme: original })
  })

  it.each([
    ['light', 'sun', '主题：当前浅色，点按切换到深色'],
    ['dark', 'moon', '主题：当前深色，点按切换到跟随系统'],
    ['system', 'half', '主题：当前跟随系统，点按切换到浅色'],
  ] as const)('偏好是 %s：画 %s，名字与悬停提示是「%s」', (theme, icon, name) => {
    useSettingsStore.setState({ theme })
    render(<AppHeader />)

    const button = screen.getByRole('button', { name: /^主题：/ })
    expect(button).toHaveAccessibleName(name)
    expect(button).toHaveAttribute('title', name)
    const svg = button.querySelector('svg')!
    expect(svg).toHaveAttribute('data-theme-icon', icon)
    // 装饰图标：名字已经说了状态，读屏不必再念一遍
    expect(svg).toHaveAttribute('aria-hidden', 'true')
  })

  it('点一下按「浅色 → 深色 → 跟随系统 → 浅色」循环，图标随之换', () => {
    useSettingsStore.setState({ theme: 'light' })
    render(<AppHeader />)

    const icons: (string | null)[] = []
    for (let i = 0; i < 3; i++) {
      fireEvent.click(screen.getByRole('button', { name: /^主题：/ }))
      icons.push(screen.getByRole('button', { name: /^主题：/ }).querySelector('svg')!.getAttribute('data-theme-icon'))
    }

    expect(icons).toEqual(['moon', 'half', 'sun'])
  })
})

describe('AppHeader —— 偏好写入失败', () => {
  afterEach(() => {
    useSettingsStore.setState({ persistFailed: false })
  })

  it('主题按钮在每一页都能点，写不进存储时它的名字里如实说出来', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      render(<AppHeader />)
      fireEvent.click(screen.getByRole('button', { name: /^主题：/ }))

      expect(screen.getByRole('button', { name: /^主题：/ })).toHaveAccessibleName(/刷新后会恢复原样/)
    } finally {
      setItem.mockRestore()
    }
  })

  it('没失败时不提', () => {
    render(<AppHeader />)

    expect(screen.getByRole('button', { name: /^主题：/ })).not.toHaveAccessibleName(/刷新后会恢复原样/)
  })

  /*
   * 用户裁定：失败要在**每一页**都看得见。原先只有两处——主题按钮的名字（看不见）
   * 与对战页设置面板「显示与声音」里的一行（默认折叠，也看不见）。
   * 提示条长在顶栏下方：`AppHeader` 是四个页面与分享预览共用的那一份。
   * （SettingsPanel 里那行与它重复，已删；原先那两条断言改到这里。）
   */
  it('写不进存储时顶栏里出现一行可见提示（窄屏另起一行），用 danger 色', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      render(<AppHeader />)
      expect(screen.queryByTestId('prefs-save-failed')).toBeNull()

      fireEvent.click(screen.getByRole('button', { name: /^主题：/ }))

      const bar = screen.getByTestId('prefs-save-failed')
      expect(bar).toHaveTextContent('设置没能保存到浏览器')
      expect(bar).toHaveTextContent('刷新后会恢复原样')
      expect(bar).toHaveClass('text-danger')
      // 看得见的条不自带 live region（播报由 App 里的 `NoticeAnnouncer` 负责，见 NoticeAnnouncer.test）
      expect(bar).not.toHaveAttribute('role')
      // 窄屏另起一整行（`order-last w-full`，在导航之下），不挤进品牌那一行；
      // 宽屏落进顶栏那一行的空闲处（真实几何由 e2e 量）
      expect(bar.closest('header')).not.toBeNull()
      expect(screen.getByTestId('header-notices')).toHaveClass('order-last', 'w-full')
    } finally {
      setItem.mockRestore()
    }
  })

  /*
   * 提示条与顶栏必须一起吸顶。原先提示条是 sticky 顶栏之后的**静态兄弟节点**：
   * 窄屏滚到下半屏再点主题按钮，提示条出现在负坐标（生产实测 barTop=-391），
   * 用户看不到任何反馈。包进同一个 sticky 容器后，两者不会再走散。
   */
  it('提示条与顶栏在同一个 sticky 容器里', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      render(<AppHeader />)
      fireEvent.click(screen.getByRole('button', { name: /^主题：/ }))

      const bar = screen.getByTestId('prefs-save-failed')
      const header = screen.getByRole('banner')
      // 提示条在顶栏的 sticky 容器里（中间隔着一层 `header-notices`），不在容器外
      expect(header.parentElement).toContainElement(bar)
      expect(header.parentElement).toHaveClass('sticky')
      expect(header.parentElement).toHaveClass('top-0')
    } finally {
      setItem.mockRestore()
    }
  })

  it('写入恢复（persistFailed 变回 false）后提示条消失', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    render(<AppHeader />)
    fireEvent.click(screen.getByRole('button', { name: /^主题：/ }))
    expect(screen.getByTestId('prefs-save-failed')).toBeInTheDocument()

    // 存储恢复：再写一次就成功，store 自己把 persistFailed 清掉
    setItem.mockRestore()
    fireEvent.click(screen.getByRole('button', { name: /^主题：/ }))

    expect(useSettingsStore.getState().persistFailed).toBe(false)
    expect(screen.queryByTestId('prefs-save-failed')).toBeNull()
    expect(screen.queryByText(/设置没能保存到浏览器/)).toBeNull()
  })

  it('分享预览这类不带导航的页面也有提示条', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      render(<AppHeader showNav={false} />)
      fireEvent.click(screen.getByRole('button', { name: /^主题：/ }))

      expect(screen.getByTestId('prefs-save-failed')).toBeVisible()
    } finally {
      setItem.mockRestore()
    }
  })
})

describe('AppHeader —— 提示条的布局（吸顶、宽屏不占文档流）', () => {
  const learnInitial = useLearnStore.getState()
  afterEach(() => {
    useSettingsStore.setState({ persistFailed: false })
    useLearnStore.setState({ persistState: 'idle', retryPersist: learnInitial.retryPersist })
  })

  /*
   * 学习进度保存失败的提示条原先由 `App` 渲染在根容器里、各页面之前，是静态节点；
   * 顶栏是 sticky。390×844 下滚动 500 后它的 top=-500，看不到。
   * 现在它和偏好失败提示条一样长在顶栏的 sticky 容器里。
   */
  it('学习进度保存失败时，提示条与顶栏在同一个 sticky 容器里', () => {
    useLearnStore.setState({ persistState: 'failed' })
    render(<AppHeader />)

    const bar = screen.getByTestId('progress-persist-error')
    const header = screen.getByRole('banner')
    expect(bar).not.toHaveAttribute('role')
    expect(header.parentElement).toContainElement(bar)
    expect(header.parentElement).toHaveClass('sticky', 'top-0')
  })

  it('「重试」仍然接到 learnStore 的 retryPersist', () => {
    const retry = vi.fn()
    useLearnStore.setState({ persistState: 'failed', retryPersist: retry })
    render(<AppHeader />)

    fireEvent.click(screen.getByRole('button', { name: '重试' }))

    expect(retry).toHaveBeenCalledOnce()
  })

  /*
   * 2026-12-01 审查：点「重试」状态立刻变成 saving，整条提示被卸载，焦点掉到 body；
   * 失败了又重新插入、alert 再念一遍。重试期间提示条留着，按钮说明正在重试。
   */
  it('点「重试」后提示条不卸载，焦点留在按钮上；写成功才消失', () => {
    const retry = vi.fn(() => useLearnStore.setState({ persistState: 'retrying' }))
    useLearnStore.setState({ persistState: 'failed', retryPersist: retry })
    render(<AppHeader />)

    const button = screen.getByRole('button', { name: '重试' })
    button.focus()
    act(() => button.click())

    expect(screen.getByTestId('progress-persist-error')).toBeInTheDocument()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '正在重试…' }))
    expect(screen.getByRole('button', { name: '正在重试…' })).toHaveAttribute('aria-disabled', 'true')

    act(() => useLearnStore.setState({ persistState: 'failed' }))
    expect(screen.getByRole('button', { name: '重试' })).not.toHaveAttribute('aria-disabled')

    act(() => useLearnStore.setState({ persistState: 'idle' }))
    expect(screen.queryByTestId('progress-persist-error')).not.toBeInTheDocument()
  })

  // 2026-12-01 第六次审查：粘滞状态原先每个组件实例各记一份，换页时新页顶栏挂载时状态已是写入中，提示条闪掉。
  it('失败之后的写入进行中才挂载（换页）：提示条照样在，按钮说正在重试', () => {
    useLearnStore.setState({ persistState: 'retrying' })
    render(<AppHeader />)

    expect(screen.getByTestId('progress-persist-error')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '正在重试…' })).toHaveAttribute('aria-disabled', 'true')
  })

  it('平常的写入（之前没失败过）不显示提示条', () => {
    useLearnStore.setState({ persistState: 'saving' })
    render(<AppHeader />)

    expect(screen.queryByTestId('progress-persist-error')).toBeNull()
  })

  it('没失败时两条提示都不渲染', () => {
    render(<AppHeader />)

    expect(screen.queryByTestId('progress-persist-error')).toBeNull()
    expect(screen.queryByTestId('prefs-save-failed')).toBeNull()
  })

  /*
   * 两栏且高度刚过 500 的窗口（768×500 / 900×500）里，33px 的提示条挤进文档流，
   * 棋盘从 329 掉到 296，违反 §7.5.1 的 320。宽屏下提示落进顶栏那一行的空闲处、不增加顶栏高度；
   * 窄屏仍在顶栏里另起一行（占位吸顶）。真实几何由 e2e 量，这里钉住结构承诺。
   * （试过「绝对定位悬在顶栏下沿」：盖住教学页工具栏右侧的「下一步」，点不到，放弃。）
   */
  it('两条提示共用顶栏里的一个容器：窄屏整行、宽屏占顶栏那一行的空闲处，不是绝对定位的悬浮层', () => {
    // 只能真让写入失败：直接 setState({ persistFailed: true }) 会被 store 的持久化订阅立刻写成功、清掉
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    try {
      useLearnStore.setState({ persistState: 'failed' })
      render(<AppHeader />)
      fireEvent.click(screen.getByRole('button', { name: /^主题：/ }))

      const notices = screen.getByTestId('header-notices')
      expect(screen.getByRole('banner')).toContainElement(notices)
      expect(notices).toContainElement(screen.getByTestId('progress-persist-error'))
      expect(notices).toContainElement(screen.getByTestId('prefs-save-failed'))
      expect(notices).toHaveClass('order-last', 'w-full', 'wide-layout:order-none', 'wide-layout:flex-1')
      expect(notices.className).not.toMatch(/absolute|fixed/)
      // 同时出现时各只留一行，顶栏不被撑高
      expect(screen.getByTestId('prefs-save-failed')).toHaveClass('wide-layout:line-clamp-1')
    } finally {
      setItem.mockRestore()
    }
  })

  it('只有一条时最多两行', () => {
    useLearnStore.setState({ persistState: 'failed' })
    render(<AppHeader />)

    expect(screen.getByTestId('progress-persist-error').firstElementChild).toHaveClass('wide-layout:line-clamp-2')
  })

  it('没有提示时容器不渲染（空的 flex 项在换行布局里也会多占一行间距）', () => {
    render(<AppHeader />)

    expect(screen.queryByTestId('header-notices')).toBeNull()
  })

  it('点「重试」并恢复 idle 卸载提示条后，焦点交给正文 main（与换页同一落点）', () => {
    const retry = vi.fn(() => useLearnStore.setState({ persistState: 'retrying' }))
    useLearnStore.setState({ persistState: 'failed', retryPersist: retry })
    render(
      <>
        <AppHeader />
        <main tabIndex={-1} data-testid="page-main" />
      </>,
    )

    const retryBtn = screen.getByRole('button', { name: '重试' })
    retryBtn.focus()
    fireEvent.click(retryBtn)

    act(() => useLearnStore.setState({ persistState: 'idle' }))
    expect(screen.queryByTestId('progress-persist-error')).toBeNull()
    expect(screen.getByTestId('page-main')).toHaveFocus()
  })
})
