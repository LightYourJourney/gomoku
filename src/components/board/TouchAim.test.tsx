import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBoard } from '../../core/board'
import { BLACK, WHITE } from '../../core/types'
import { boardFromLines } from '../../test/board-fixtures'
import { Board, type BoardProps } from './Board'

/** 棋盘桩成 320×320、贴在视口左上角：一格 20px，(x, y) 的交叉点在 ((x+1)*20, (y+1)*20)。 */
const at = (x: number, y: number) => ({ clientX: (x + 1) * 20, clientY: (y + 1) * 20 })
const cell = (x: number, y: number) => screen.getByTestId(`intersection-${x}-${y}`)

function setup(overrides: Partial<BoardProps> = {}) {
  const onPlay = vi.fn()
  const onEdit = vi.fn()
  const props: BoardProps = {
    board: createBoard(),
    lastMove: null,
    winLine: null,
    nextPlayer: BLACK,
    showCoords: false,
    interactive: true,
    onPlay,
    onEdit,
    ...overrides,
  }
  const view = render(<Board {...props} />)
  vi.spyOn(screen.getByTestId('board'), 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    right: 320,
    bottom: 320,
    width: 320,
    height: 320,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  })
  return { onPlay, onEdit, props, ...view }
}

type Extra = { pointerType?: string; isPrimary?: boolean; pointerId?: number }
const finger = (extra: Extra = {}) => ({ pointerType: 'touch', isPrimary: true, pointerId: 1, ...extra })
const down = (x: number, y: number, extra?: Extra) => fireEvent.pointerDown(cell(x, y), { ...at(x, y), ...finger(extra) })
const move = (pos: { clientX: number; clientY: number }) =>
  fireEvent.pointerMove(screen.getByTestId('board'), { ...pos, ...finger() })
const up = (pos: { clientX: number; clientY: number }) =>
  fireEvent.pointerUp(screen.getByTestId('board'), { ...pos, ...finger() })
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms))
const hold = (x: number, y: number) => {
  down(x, y)
  wait(200)
}
const aiming = () => screen.queryByTestId('aim-cross') !== null
/** 十字线穿过的点；一横一竖都从棋盘线的一头到另一头 */
const target = () => {
  const d = screen.getByTestId('aim-cross').querySelector('path')?.getAttribute('d')
  const [, y, x] = /^M0 (\d+)H14M(\d+) 0V14$/.exec(d ?? '') ?? []
  return [Number(x), Number(y)]
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('按住瞄准 —— 进入', () => {
  it('按住满 200ms 才进入瞄准：199ms 还没有，200ms 出十字线、预览子与放大镜', () => {
    setup()
    down(7, 7)
    wait(199)
    expect(aiming()).toBe(false)
    expect(screen.queryByTestId('aim-loupe')).toBeNull()

    wait(1)
    expect(target()).toEqual([7, 7])
    expect(screen.getByTestId('aim-stone')).toHaveAttribute('data-player', '1')
    const loupe = screen.getByTestId('aim-loupe')
    expect(loupe.parentElement).toBe(document.body)
    expect(loupe).toHaveAttribute('aria-hidden', 'true')
    expect(loupe).toHaveClass('board-ink', 'motion-aim-in')
    expect(screen.getByTestId('aim-cross')).toHaveClass('motion-aim-in')
  })

  it('200ms 之前抬起是轻点，走原来的 click 路径', () => {
    const { onPlay } = setup()
    down(7, 7)
    wait(199)
    up(at(7, 7))
    fireEvent.click(cell(7, 7))
    wait(500)

    expect(aiming()).toBe(false)
    expect(onPlay).toHaveBeenCalledExactlyOnceWith({ x: 7, y: 7 })
  })

  it('移开 10px 仍算不动，超过 10px 是滑动：不进瞄准、什么也不落', () => {
    const { onPlay } = setup()
    const start = at(7, 7)
    down(7, 7)
    move({ clientX: start.clientX + 10, clientY: start.clientY })
    wait(200)
    expect(aiming()).toBe(true)
    fireEvent.pointerCancel(screen.getByTestId('board'), finger())

    down(7, 7)
    move({ clientX: start.clientX + 11, clientY: start.clientY })
    wait(500)
    expect(aiming()).toBe(false)
    up(start)
    // 浏览器的轻点容差可能比 10px 宽，补来的 click 也不能落子
    fireEvent.click(cell(7, 7))
    expect(onPlay).not.toHaveBeenCalled()
  })

  it('鼠标与非主指针不触发，手写笔触发', () => {
    const { onPlay } = setup()
    down(7, 7, { pointerType: 'mouse' })
    wait(500)
    expect(aiming()).toBe(false)
    down(7, 7, { isPrimary: false })
    wait(500)
    expect(aiming()).toBe(false)
    fireEvent.click(cell(7, 7))
    expect(onPlay).toHaveBeenCalledTimes(1)

    down(7, 7, { pointerType: 'pen' })
    wait(200)
    expect(aiming()).toBe(true)
  })

  /* 规则浮层开着时，点棋盘的那一下只负责收起它；按久一点也不能变成落子 */
  it('这一下已经被别处用掉（preventDefault）：按再久也不瞄准', () => {
    const { onPlay } = setup()
    const use = (event: Event) => event.preventDefault()
    document.addEventListener('pointerdown', use, { capture: true, once: true })
    down(7, 7)
    wait(500)

    expect(aiming()).toBe(false)
    up(at(7, 7))
    expect(onPlay).not.toHaveBeenCalled()
  })

  it.each([
    ['编辑模式', { editMode: true }],
    ['只读棋盘', { interactive: false }],
  ])('%s不启用', (_, overrides) => {
    setup(overrides)
    down(7, 7)
    wait(500)

    expect(aiming()).toBe(false)
  })

  it('手指按在棋盘上期间拦下长按菜单，轻点抬起之后不拦', () => {
    setup()
    const board = screen.getByTestId('board')
    expect(fireEvent.contextMenu(board)).toBe(true)
    down(7, 7)
    expect(fireEvent.contextMenu(board)).toBe(false)
    up(at(7, 7))
    expect(fireEvent.contextMenu(board)).toBe(true)
  })

  /* Windows 触屏上，长按菜单是抬手之后才来的 */
  it('瞄准松手之后迟到的长按菜单也拦下；下一次按下之后恢复正常', () => {
    setup({ confirmMove: true })
    const board = screen.getByTestId('board')
    hold(7, 7)
    up(at(7, 7))
    expect(fireEvent.contextMenu(board)).toBe(false)

    down(3, 3, { pointerType: 'mouse' })
    expect(fireEvent.contextMenu(board)).toBe(true)
  })
})

describe('按住瞄准 —— 挪动与松手', () => {
  it('手指挪到哪，目标跟到最近的交叉点（含夹到边线）；松手落在那里且只落一子', () => {
    const { onPlay } = setup()
    hold(7, 7)
    move({ clientX: at(9, 7).clientX + 9, clientY: at(9, 7).clientY - 9 })
    expect(target()).toEqual([9, 7])
    move({ clientX: 2, clientY: 318 })
    expect(target()).toEqual([0, 14])

    move(at(9, 7))
    up(at(9, 7))
    expect(aiming()).toBe(false)
    expect(screen.queryByTestId('aim-loupe')).toBeNull()
    expect(onPlay).toHaveBeenCalledExactlyOnceWith({ x: 9, y: 7 })
    // Tab 停靠点跟到落子的那一格
    expect(cell(9, 7)).toHaveAttribute('tabindex', '0')
  })

  it('放大镜跟手：在手指上方 112px；顶上放不下就贴上沿、挪到空的那一侧', () => {
    setup()
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390)
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(844)
    hold(7, 11)
    const loupe = () => screen.getByTestId('aim-loupe')
    // 手指 (160, 240)：中心 (160, 128)，直径 136
    expect(loupe().style.transform).toBe('translate(92px, 60px)')
    move({ clientX: 165, clientY: 240 })
    expect(loupe().style.transform).toBe('translate(97px, 60px)')
    // 手指 (20, 240)：左边夹在视口内 8px
    move({ clientX: 20, clientY: 240 })
    expect(loupe().style.transform).toBe('translate(8px, 60px)')
    // 手指靠上：贴上沿，左半屏的往右挪、右半屏的往左挪
    move({ clientX: 100, clientY: 20 })
    expect(loupe().style.transform).toBe('translate(144px, 8px)')
    move({ clientX: 300, clientY: 20 })
    expect(loupe().style.transform).toBe('translate(120px, 8px)')
  })

  it('目标上已有子：只有十字线，松手什么也不做', () => {
    const board = boardFromLines(['...............', '...............', '.......W.......'])
    const { onPlay } = setup({ board })
    hold(6, 2)
    move(at(7, 2))

    expect(target()).toEqual([7, 2])
    expect(screen.queryByTestId('aim-stone')).toBeNull()
    up(at(7, 2))
    fireEvent.click(cell(6, 2))
    expect(onPlay).not.toHaveBeenCalled()
  })

  it('预览子跟该谁走同色', () => {
    setup({ nextPlayer: WHITE })
    hold(7, 7)

    expect(screen.getByTestId('aim-stone')).toHaveAttribute('data-player', '2')
  })

  it('拖出棋盘全消失、松手不落；拖回来接着瞄', () => {
    const { onPlay } = setup()
    hold(7, 7)
    move({ clientX: 160, clientY: 340 })
    expect(aiming()).toBe(false)
    expect(screen.queryByTestId('aim-loupe')).toBeNull()
    move(at(3, 3))
    expect(target()).toEqual([3, 3])

    move({ clientX: -5, clientY: 100 })
    up({ clientX: -5, clientY: 100 })
    fireEvent.click(cell(7, 7))
    expect(onPlay).not.toHaveBeenCalled()
  })

  /* 手写笔不一定像触摸那样把后续事件都留给按下的那个元素 */
  it('抬起的那一下落在棋盘外面：照样收掉，什么也不落', () => {
    const { onPlay } = setup()
    hold(7, 7)
    fireEvent.pointerMove(document.body, { clientX: 500, clientY: 500, ...finger() })
    expect(aiming()).toBe(false)
    fireEvent.pointerMove(screen.getByTestId('board'), { ...at(5, 5), ...finger() })
    fireEvent.pointerUp(document.body, { clientX: 500, clientY: 500, ...finger() })

    expect(aiming()).toBe(false)
    expect(screen.queryByTestId('aim-loupe')).toBeNull()
    expect(onPlay).not.toHaveBeenCalled()
  })

  /* 一只手按着，另一只手点了悔棋或重开：瞄的是旧盘面 */
  it('瞄着的时候盘面变了：这一下作废，松手与补发的 click 都不落子；下一次按住照常', () => {
    const { onPlay, props, rerender } = setup({ board: boardFromLines(['.'.repeat(15), '..B' + '.'.repeat(12)]) })
    hold(7, 7)
    rerender(<Board {...props} board={createBoard()} />)
    expect(aiming()).toBe(false)
    expect(screen.queryByTestId('aim-loupe')).toBeNull()

    move(at(8, 8))
    expect(aiming()).toBe(false)
    up(at(8, 8))
    fireEvent.click(cell(8, 8))
    expect(onPlay).not.toHaveBeenCalled()

    hold(5, 5)
    up(at(5, 5))
    expect(onPlay).toHaveBeenCalledExactlyOnceWith({ x: 5, y: 5 })
  })

  it('pointercancel 立即结束，什么也不落', () => {
    const { onPlay } = setup()
    hold(7, 7)
    fireEvent.pointerCancel(screen.getByTestId('board'), finger())
    expect(aiming()).toBe(false)
    up(at(7, 7))
    expect(onPlay).not.toHaveBeenCalled()
  })

  it('棋盘中途变成不可落子、或被卸载：瞄准结束，什么也不落', () => {
    const { onPlay, props, rerender, unmount } = setup()
    hold(7, 7)
    rerender(<Board {...props} interactive={false} />)
    expect(aiming()).toBe(false)
    expect(screen.queryByTestId('aim-loupe')).toBeNull()
    up(at(7, 7))
    expect(onPlay).not.toHaveBeenCalled()

    rerender(<Board {...props} />)
    hold(7, 7)
    unmount()
    expect(document.querySelector('[data-testid="aim-loupe"]')).toBeNull()
    expect(onPlay).not.toHaveBeenCalled()
  })
})

describe('按住瞄准 —— 松手之后', () => {
  it('补发的 click 只吞一次，下一次点击照常', () => {
    const { onPlay } = setup()
    hold(7, 7)
    up(at(7, 7))
    fireEvent.click(cell(7, 7))
    expect(onPlay).toHaveBeenCalledTimes(1)

    fireEvent.click(cell(8, 8))
    expect(onPlay).toHaveBeenLastCalledWith({ x: 8, y: 8 })
  })

  it('没有补发 click 时，下一次按下之后恢复正常', () => {
    const { onPlay } = setup()
    hold(7, 7)
    up(at(7, 7))
    down(8, 8)
    up(at(8, 8))
    fireEvent.click(cell(8, 8))

    expect(onPlay).toHaveBeenLastCalledWith({ x: 8, y: 8 })
    expect(onPlay).toHaveBeenCalledTimes(2)
  })

  it('落子前确认：松手只放预览，松在预览上也不算第二次确认，补发的 click 也不算', () => {
    const { onPlay } = setup({ confirmMove: true })
    hold(7, 7)
    up(at(7, 7))
    fireEvent.click(cell(7, 7))
    expect(screen.getByTestId('pending-stone')).toBeInTheDocument()

    hold(7, 7)
    up(at(7, 7))
    fireEvent.click(cell(7, 7))
    expect(screen.getByTestId('pending-stone')).toBeInTheDocument()
    expect(onPlay).not.toHaveBeenCalled()

    // 轻点预览那一格仍是第二次确认
    down(7, 7)
    up(at(7, 7))
    fireEvent.click(cell(7, 7))
    expect(onPlay).toHaveBeenCalledExactlyOnceWith({ x: 7, y: 7 })
  })

  it('落子前确认：瞄到别处松手，旧的点按处不留悬停子', () => {
    setup({ confirmMove: true })
    fireEvent.click(cell(3, 3))
    // 触屏点按之后浏览器补发的鼠标事件会把悬停留在那一格
    fireEvent.mouseEnter(cell(3, 3))
    hold(3, 3)
    move(at(5, 5))
    up(at(5, 5))

    expect(screen.queryByTestId('hover-stone')).toBeNull()
  })
})
