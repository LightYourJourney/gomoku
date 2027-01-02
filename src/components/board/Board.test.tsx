import { act, createEvent, fireEvent, render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBoard, idx } from '../../core/board'
import { BLACK, WHITE } from '../../core/types'
import { RESULT_PAUSE_MS, WIN_RING_START_MS, WIN_RING_STEP_MS } from '../../lib/motion'
import { boardFromLines } from '../../test/board-fixtures'
import { Board, type BoardProps } from './Board'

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

  return { onPlay, onEdit, ...render(<Board {...props} />) }
}

describe('Board —— 渲染', () => {
  it('渲染 225 个交叉点', () => {
    setup()

    expect(screen.getAllByTestId(/^intersection-/)).toHaveLength(225)
  })

  it('棋盘上有几颗子就渲染几颗棋子', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.....BWB.......',
    ])
    setup({ board })

    const stones = screen.getAllByTestId(/^stone-/)
    expect(stones).toHaveLength(3)
    expect(screen.getByTestId('stone-5-7')).toHaveAttribute('data-player', '1')
    expect(screen.getByTestId('stone-6-7')).toHaveAttribute('data-player', '2')
    expect(screen.getByTestId('stone-7-7')).toHaveAttribute('data-player', '1')
  })

  it('空盘不渲染任何棋子', () => {
    setup()

    expect(screen.queryAllByTestId(/^stone-/)).toHaveLength(0)
  })
})

describe('Board —— 编辑器模式', () => {
  it('点击已有棋子仍回调 onEdit（放置/覆盖/擦除由工具栏决定）', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.....B.........',
    ])
    const { onEdit, onPlay } = setup({ board, editMode: true })

    expect(screen.getByRole('gridcell', { name: 'F8 黑棋，可编辑' })).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('intersection-5-7'))

    expect(onEdit).toHaveBeenCalledWith({ x: 5, y: 7 })
    expect(onPlay).not.toHaveBeenCalled()
  })

  it('回车在已有棋子上也触发 onEdit', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.....B.........',
    ])
    const { onEdit } = setup({ board, editMode: true })

    const cell = screen.getByTestId('intersection-5-7')
    fireEvent.focus(cell)
    fireEvent.keyDown(cell, { key: 'Enter' })

    expect(onEdit).toHaveBeenCalledWith({ x: 5, y: 7 })
  })
})

describe('Board —— 交互', () => {
  it('点击空交叉点回调对应坐标', () => {
    const { onPlay } = setup()

    fireEvent.click(screen.getByTestId('intersection-3-9'))

    expect(onPlay).toHaveBeenCalledWith({ x: 3, y: 9 })
  })

  it('点击已有棋子的位置不回调', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.....BWB.......',
    ])
    const { onPlay } = setup({ board })

    fireEvent.click(screen.getByTestId('intersection-6-7'))

    expect(onPlay).not.toHaveBeenCalled()
  })

  it('interactive 为 false 时点击不回调', () => {
    const { onPlay } = setup({ interactive: false })

    fireEvent.click(screen.getByTestId('intersection-3-9'))

    expect(onPlay).not.toHaveBeenCalled()
  })

  it('interactive 为 false 时不显示悬停预览', () => {
    setup({ interactive: false })

    fireEvent.mouseEnter(screen.getByTestId('intersection-3-9'))

    expect(screen.queryByTestId('hover-stone')).not.toBeInTheDocument()
  })

  it('悬停空位时显示当前手番的落子预览', () => {
    setup({ nextPlayer: WHITE })

    fireEvent.mouseEnter(screen.getByTestId('intersection-3-9'))

    expect(screen.getByTestId('hover-stone')).toHaveAttribute('data-player', '2')
  })

  it('悬停已有棋子的位置不显示预览', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.....BWB.......',
    ])
    setup({ board })

    fireEvent.mouseEnter(screen.getByTestId('intersection-6-7'))

    expect(screen.queryByTestId('hover-stone')).not.toBeInTheDocument()
  })
})

describe('Board —— 状态标记', () => {
  it('最后一手带 data-last 标记，且只有一颗', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.....BW........',
    ])
    setup({ board, lastMove: { x: 6, y: 7 } })

    const marked = screen.getAllByTestId(/^stone-/).filter((el) => el.hasAttribute('data-last'))
    expect(marked).toHaveLength(1)
    expect(marked[0]).toHaveAttribute('data-testid', 'stone-6-7')
  })

  it('胜利连线上的每颗棋子都带 data-win 标记', () => {
    const board = boardFromLines([
      '...............',
      '...............',
      '...BBBBB.......',
    ])
    const winLine = [3, 4, 5, 6, 7].map((x) => ({ x, y: 2 }))
    setup({ board, lastMove: { x: 7, y: 2 }, winLine })

    const marked = screen.getAllByTestId(/^stone-/).filter((el) => el.hasAttribute('data-win'))
    expect(marked).toHaveLength(5)
  })

  it('最后一子落定之后才开始圈，五个圈一个接一个，末一个在出结果之前画完', () => {
    const board = boardFromLines(['...............', '...............', '...BBBBB.......'])
    setup({ board, lastMove: { x: 7, y: 2 }, winLine: [3, 4, 5, 6, 7].map((x) => ({ x, y: 2 })) })

    const delays = screen.getAllByTestId('win-ring').map((ring) => parseInt(ring.parentElement!.style.animationDelay, 10))
    expect(delays).toEqual([0, 1, 2, 3, 4].map((i) => WIN_RING_START_MS + i * WIN_RING_STEP_MS))
    // 圈自己要 140ms（`--dur-mark`）点出来
    expect(delays[4]! + 140).toBeLessThanOrEqual(RESULT_PAUSE_MS)
    expect(screen.getByTestId('win-line-segment').style.animationDelay).toBe(`${WIN_RING_START_MS}ms`)
  })

  it('没有连线时不渲染胜利高亮', () => {
    setup()

    expect(screen.queryByTestId('win-line')).not.toBeInTheDocument()
  })
})

describe('Board —— 标记', () => {
  const MARKS = [
    { point: { x: 7, y: 7 } },
    { point: { x: 6, y: 6 } },
    { point: { x: 8, y: 8 } },
  ]

  it('传入 marks 时按顺序渲染编号标记', () => {
    setup({ marks: MARKS })

    const markers = screen.getAllByTestId(/^board-mark-/)
    expect(markers).toHaveLength(3)
    expect(markers.map((el) => el.getAttribute('data-testid'))).toEqual([
      'board-mark-7-7',
      'board-mark-6-6',
      'board-mark-8-8',
    ])
    // 没给 label 时按数组下标显示序号，顺序就是推荐顺序
    expect(markers.map((el) => el.textContent)).toEqual(['1', '2', '3'])
  })

  it('自己带 label 的标记原样显示，不显示序号', () => {
    setup({ marks: [{ point: { x: 7, y: 7 }, label: '两端' }] })

    expect(screen.getByTestId('board-mark-7-7')).toHaveTextContent('两端')
  })

  it('三种色调都能区分开，默认是强调色', () => {
    setup({
      marks: [
        { point: { x: 1, y: 1 }, tone: 'good' },
        { point: { x: 2, y: 2 }, tone: 'bad' },
        { point: { x: 3, y: 3 } },
      ],
    })

    expect(screen.getByTestId('board-mark-1-1')).toHaveAttribute('data-tone', 'good')
    expect(screen.getByTestId('board-mark-2-2')).toHaveAttribute('data-tone', 'bad')
    expect(screen.getByTestId('board-mark-3-3')).toHaveAttribute('data-tone', 'accent')
  })

  it('marks 为空时不渲染标记', () => {
    setup({ marks: [] })

    expect(screen.queryAllByTestId(/^board-mark-/)).toHaveLength(0)
  })

  it('不传 marks 时不渲染标记', () => {
    setup()

    expect(screen.queryAllByTestId(/^board-mark-/)).toHaveLength(0)
  })

  it('标记原样渲染，画在已有棋子上也不跳过', () => {
    // 判题反馈要的正是「把标记打在这颗刚落下的子上」。这里曾经有一条
    // 「跳过已占用点」的兜底，结果是反馈标记被静默吃掉、什么错都不报。
    const board = boardFromLines([
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '...............',
      '.......B.......',
    ])
    setup({
      board,
      marks: [{ point: { x: 5, y: 7 } }, { point: { x: 7, y: 7 } }, { point: { x: 4, y: 7 } }],
    })

    const markers = screen.getAllByTestId(/^board-mark-/)
    expect(markers.map((el) => el.getAttribute('data-testid'))).toEqual([
      'board-mark-5-7',
      'board-mark-7-7',
      'board-mark-4-7',
    ])
    // 编号按数组下标，与是否落在棋子上无关
    expect(markers.map((el) => el.textContent)).toEqual(['1', '2', '3'])
  })

  it('标记不拦截点击', () => {
    const { onPlay } = setup({ marks: MARKS })

    fireEvent.click(screen.getByTestId('intersection-7-7'))

    expect(onPlay).toHaveBeenCalledWith({ x: 7, y: 7 })
  })
})

describe('Board —— 坐标', () => {
  it('showCoords 打开时渲染坐标标签', () => {
    setup({ showCoords: true })

    const labels = screen.getAllByTestId('coord')
    // 上下各 15 个列标 + 左右各 15 个行号，四条边都有标注，棋盘外框才是均衡的。
    expect(labels).toHaveLength(60)
    expect(labels.map((el) => el.textContent)).toContain('A')
    expect(labels.map((el) => el.textContent)).toContain('O')
    expect(labels.map((el) => el.textContent)).toContain('15')
    expect(labels.map((el) => el.textContent)).toContain('1')
  })

  it('showCoords 关闭时不渲染坐标标签', () => {
    setup({ showCoords: false })

    expect(screen.queryAllByTestId('coord')).toHaveLength(0)
  })
})

describe('Board —— 标记的紧凑尺寸', () => {
  it('radius 自定义时圆与小字号同步缩放（回放编号用，不遮住棋子）', () => {
    const { container } = render(
      <Board
        board={boardFromLines(['...............', '...............', '...............', '...............', '...............', '...............', '...............', '.....B.........'])}
        lastMove={null}
        winLine={null}
        nextPlayer={BLACK}
        showCoords={false}
        interactive={false}
        onPlay={() => {}}
        marks={[{ point: { x: 7, y: 7 }, radius: 0.26 }]}
      />,
    )

    const mark = container.querySelector('[data-testid="board-mark-7-7"]')
    const circle = mark?.querySelector('circle')
    const text = mark?.querySelector('text')

    expect(Number(circle?.getAttribute('r'))).toBeCloseTo(0.26)
    // 字号跟着半径走：0.26 * 1.25 = 0.325
    expect(Number(text?.getAttribute('font-size'))).toBeCloseTo(0.325)
  })

  it('不传 radius 时保持默认 0.4', () => {
    const { container } = render(
      <Board
        board={boardFromLines(['...............', '...............', '...............', '...............', '...............', '...............', '...............', '.....B.........'])}
        lastMove={null}
        winLine={null}
        nextPlayer={BLACK}
        showCoords={false}
        interactive={false}
        onPlay={() => {}}
        marks={[{ point: { x: 7, y: 7 } }]}
      />,
    )

    const circle = container.querySelector('[data-testid="board-mark-7-7"] circle')
    expect(Number(circle?.getAttribute('r'))).toBeCloseTo(0.4)
  })
})

describe('Board —— 键盘与 grid 语义', () => {
  it('可交互时是可聚焦的 grid，交叉点有坐标与状态的可读名', () => {
    setup({ interactive: true })

    expect(screen.getByRole('grid')).toBeInTheDocument()
    expect(screen.getByRole('gridcell', { name: 'H8 空位' })).toBeInTheDocument()
  })

  it('只读棋盘不是 grid，退回图片语义', () => {
    setup({ interactive: false })

    expect(screen.queryByRole('grid')).not.toBeInTheDocument()
    expect(screen.getByRole('img')).toBeInTheDocument()
  })

  it('已落子的格子可读名里带颜色，最后一手另有说明', () => {
    setup({
      board: boardFromLines(['...............', '...............', '...............', '...............', '...............', '...............', '...............', '.....B.........']),
      lastMove: { x: 5, y: 7 },
      interactive: true,
    })

    expect(screen.getByRole('gridcell', { name: 'F8 黑棋（最后一手）' })).toBeInTheDocument()
  })

  it('整张盘只有一个 Tab 停靠点，默认在天元', () => {
    setup({ interactive: true })

    const stops = screen.getAllByRole('gridcell').filter((cell) => cell.getAttribute('tabindex') === '0')
    expect(stops).toHaveLength(1)
    expect(stops[0]).toHaveAccessibleName('H8 空位')
    // 容器自己不设 tabIndex——否则盘内会出现第二个停靠点
    expect(screen.getByRole('grid')).not.toHaveAttribute('tabindex')
  })

  it('方向键移动焦点，Enter 落子', () => {
    const { onPlay } = setup({ interactive: true })

    const start = screen.getByRole('gridcell', { name: 'H8 空位' })
    start.focus()
    fireEvent.keyDown(start, { key: 'ArrowRight' })
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' })

    expect(onPlay).toHaveBeenCalledWith({ x: 8, y: 8 }) // 天元 (7,7) → 右一格、下一格
  })

  it('焦点真的搬到了新格上——只改 tabIndex 读屏跟不上', () => {
    setup({ interactive: true })

    const start = screen.getByRole('gridcell', { name: 'H8 空位' })
    start.focus()
    fireEvent.keyDown(start, { key: 'ArrowRight' })

    expect(document.activeElement).toHaveAccessibleName('I8 空位')
  })

  it('Home 与 End 跳到本行两端', () => {
    // 这两个键是实现里就有、使用说明也写了，但一直没人测——终审点出来的。
    setup({ interactive: true })

    const cell = screen.getByRole('gridcell', { name: 'H8 空位' })
    cell.focus()

    fireEvent.keyDown(cell, { key: 'End' })
    expect(document.activeElement).toHaveAccessibleName('O8 空位')
    expect(screen.getByTestId('focus-ring')).toHaveAttribute('cx', '14')

    fireEvent.keyDown(document.activeElement!, { key: 'Home' })
    expect(document.activeElement).toHaveAccessibleName('A8 空位')
    expect(screen.getByTestId('focus-ring')).toHaveAttribute('cx', '0')
  })

  it('边界处停住，不绕回另一头', () => {
    setup({ interactive: true, board: boardFromLines(['B..............']) })

    const corner = screen.getByRole('gridcell', { name: 'A15 黑棋' })
    corner.focus()
    fireEvent.keyDown(corner, { key: 'ArrowUp' })
    fireEvent.keyDown(corner, { key: 'ArrowLeft' })

    expect(document.activeElement).toHaveAccessibleName('A15 黑棋')
  })

  it('空格也能落子；已占用的格子不落子', () => {
    const { onPlay } = setup({
      interactive: true,
      board: boardFromLines(['...............', '...............', '...............', '...............', '...............', '...............', '...............', '.....B.........']),
    })

    const occupied = screen.getByRole('gridcell', { name: /F8 黑棋/ })
    occupied.focus()
    fireEvent.keyDown(occupied, { key: ' ' })
    expect(onPlay).not.toHaveBeenCalled()

    const empty = screen.getByRole('gridcell', { name: 'G8 空位' })
    empty.focus()
    fireEvent.keyDown(empty, { key: ' ' })
    expect(onPlay).toHaveBeenCalledWith({ x: 6, y: 7 })
  })

  it('落子后焦点不丢，仍在同一格上（名字已变成已落子）', () => {
    const { rerender } = setup({ interactive: true })

    const cell = screen.getByRole('gridcell', { name: 'H8 空位' })
    cell.focus()
    fireEvent.keyDown(cell, { key: 'Enter' })

    rerender(
      <Board
        board={boardFromLines(['...............', '...............', '...............', '...............', '...............', '...............', '...............', '.......B.......'])}
        lastMove={{ x: 7, y: 7 }}
        winLine={null}
        nextPlayer={WHITE}
        showCoords={false}
        interactive
        onPlay={vi.fn()}
      />,
    )

    expect(document.activeElement).toHaveAccessibleName('H8 黑棋（最后一手）')
  })

  it('没人碰键盘时不画焦点环——它说的是「焦点在这儿」，不是装饰', () => {
    setup({ interactive: true })

    expect(screen.queryByTestId('focus-ring')).not.toBeInTheDocument()
  })

  it('焦点环跟着真实焦点走，离开棋盘就不画了', () => {
    setup({ interactive: true })

    // jsdom 的 `.focus()` 不发 focusin（React 19 的 onFocus 挂的是它），
    // 所以这里显式驱动事件；真实浏览器里的表现由 e2e 的「焦点指示只占一格」守。
    const cell = screen.getByRole('gridcell', { name: 'H8 空位' })
    fireEvent.focusIn(cell)
    expect(screen.getByTestId('focus-ring')).toHaveAttribute('cx', '7')
    expect(screen.getByTestId('focus-ring')).toHaveAttribute('cy', '7')

    fireEvent.keyDown(cell, { key: 'ArrowRight' })
    expect(screen.getByTestId('focus-ring')).toHaveAttribute('cx', '8')

    fireEvent.focusOut(cell)
    expect(screen.queryByTestId('focus-ring')).not.toBeInTheDocument()
  })

  it('只读棋盘不画焦点环', () => {
    setup({ interactive: false })

    // 就算焦点事件真的打进来也不该画——只读棋盘没有「键盘落点」这回事
    fireEvent.focusIn(screen.getByRole('img'))
    expect(screen.queryByTestId('focus-ring')).not.toBeInTheDocument()
  })

  it('思考结束后焦点回到棋盘上（期间没人接管）', () => {
    const { rerender } = setup({ interactive: true })

    const cell = screen.getByRole('gridcell', { name: 'H8 空位' })
    cell.focus()
    fireEvent.keyDown(cell, { key: 'ArrowRight' })

    // 轮到 AI：棋盘整盘不可聚焦，焦点掉到 body
    renderBoard(rerender, false)
    ;(document.activeElement as HTMLElement | null)?.blur()
    // AI 走完，重新可落子
    renderBoard(rerender, true)

    expect(document.activeElement).toHaveAccessibleName('I8 空位')
  })

  it('只用 Tab 进盘、按回车落子，AI 走完焦点要回到棋盘上', () => {
    // 真浏览器里复现过的失效：Tab 进盘不会置位「键盘动过焦点」那个标记，
    // 于是落子后整盘不可聚焦、焦点掉到 body，AI 走完也不还回来——
    // 键盘玩家要再落一手得从页面最开头重新 Tab。
    const { rerender } = setup({ interactive: true })

    const cell = screen.getByRole('gridcell', { name: 'H8 空位' })
    fireEvent.focusIn(cell) // Tab 进来：有焦点，但没有走 moveFocus
    fireEvent.keyDown(cell, { key: 'Enter' })

    renderBoard(rerender, false) // 轮到 AI，整盘不可聚焦
    ;(document.activeElement as HTMLElement | null)?.blur() // 焦点掉到 body
    renderBoard(rerender, true) // AI 走完

    expect(document.activeElement).toHaveAccessibleName('H8 空位')
  })

  it('思考期间用户把焦点挪走，结束后不抢回来', () => {
    const outside = document.createElement('button')
    outside.textContent = '悔棋'
    document.body.append(outside)

    try {
      const { rerender } = setup({ interactive: true })

      const cell = screen.getByRole('gridcell', { name: 'H8 空位' })
      cell.focus()
      fireEvent.keyDown(cell, { key: 'ArrowRight' })
      expect(document.activeElement).toHaveAccessibleName('I8 空位')

      renderBoard(rerender, false)
      outside.focus()
      renderBoard(rerender, true)

      // 用户自己按 Tab 到的按钮，AI 走完不该把焦点抢回棋盘
      expect(document.activeElement).toBe(outside)
    } finally {
      outside.remove()
    }
  })
})

function renderBoard(rerender: (ui: ReactElement) => void, interactive: boolean): void {
  rerender(
    <Board
      board={boardFromLines(['...............'])}
      lastMove={null}
      winLine={null}
      nextPlayer={BLACK}
      showCoords={false}
      interactive={interactive}
      onPlay={vi.fn()}
    />,
  )
}

describe('Board —— 不可交互期间与之后', () => {
  /**
   * 下面有用例给 `document.body` 临时加了 `tabIndex`（模拟「焦点掉到 body」）。
   * 用完必须还回去：body 是全局的，留着会让这个文件里后面所有用例都跑在
   * 「body 可聚焦」这个假前提上——与 `Worker` / `matchMedia` 那两个桩同一类问题。
   */
  afterEach(() => {
    document.body.removeAttribute('tabindex')
  })

  /**
   * 这条路径此前**没有单测覆盖**：已有的「落子后焦点不丢」在重渲染时
   * `interactive` 一直是 true，走不到「整盘不可聚焦 → 再变回可聚焦」这一段。
   *
   * 真实场景就是 AI 思考：落子那一刻整盘变假、格子的 `tabIndex` 被摘掉，
   * 焦点掉到 body；AI 走完必须把它接回来，否则键盘玩家得从页面最开头重新 Tab。
   */
  const boardAfterAi = boardFromLines([
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '.......B.......',
    '.......W.......',
  ])

  it('AI 思考期间整盘不再是 grid，思考结束后把焦点接回来', () => {
    const { rerender } = setup({ interactive: true })

    const cell = screen.getByRole('gridcell', { name: 'H8 空位' })
    cell.focus()
    expect(document.activeElement).toBe(cell)

    // 轮次交给 AI：整盘不再可聚焦（gridcell 全没了，tabIndex 也摘了）
    rerender(
      <Board
        board={boardFromLines(['.......B.......'])}
        lastMove={{ x: 7, y: 7 }}
        winLine={null}
        nextPlayer={WHITE}
        showCoords={false}
        interactive={false}
        onPlay={vi.fn()}
      />,
    )
    expect(screen.queryAllByRole('gridcell')).toHaveLength(0)

    // 真浏览器里摘掉 tabindex 会让焦点掉到 body。jsdom 的 `blur()` 对 SVG 元素
    // 不改变 `activeElement`，所以给 body 临时一个 tabIndex 再聚焦它来模拟同一状态。
    document.body.tabIndex = -1
    document.body.focus()
    expect(document.activeElement).toBe(document.body)

    // AI 走完，轮次交还玩家
    rerender(
      <Board
        board={boardAfterAi}
        lastMove={{ x: 7, y: 8 }}
        winLine={null}
        nextPlayer={BLACK}
        showCoords={false}
        interactive
        onPlay={vi.fn()}
      />,
    )

    expect(document.activeElement?.getAttribute('role')).toBe('gridcell')
  })

  it('玩家趁 AI 思考把焦点 Tab 到别处时，思考结束不把焦点抢回来', () => {
    const outside = document.createElement('button')
    document.body.append(outside)

    try {
      const { rerender } = setup({ interactive: true })
      screen.getByRole('gridcell', { name: 'H8 空位' }).focus()

      rerender(
        <Board
          board={boardFromLines(['.......B.......'])}
          lastMove={{ x: 7, y: 7 }}
          winLine={null}
          nextPlayer={WHITE}
          showCoords={false}
          interactive={false}
          onPlay={vi.fn()}
        />,
      )

      outside.focus() // 玩家 Tab 到了「悔棋」之类的按钮上

      rerender(
        <Board
          board={boardAfterAi}
          lastMove={{ x: 7, y: 8 }}
          winLine={null}
          nextPlayer={BLACK}
          showCoords={false}
          interactive
          onPlay={vi.fn()}
        />,
      )

      expect(document.activeElement).toBe(outside)
    } finally {
      outside.remove()
    }
  })
})

/**
 * Phase 03：最后一手与标记的视觉。
 *
 * 这几条防的都是**具体的复发**，不是「看起来对」：
 * 红环曾经是整块棋盘上唯一带色相的元素（见 PHASE_03.md §3.1），
 * 多字标签曾经比底色圆宽 87%、白字直接落在木纹上（§3.2）。
 */
describe('Board —— 最后一手标记（Phase 03）', () => {
  /** 一格等于棋盘宽的 1/16（`DESIGN.md` §7.5.2 的换算基准）。 */
  const UNIT = (boardPx: number) => boardPx / 16

  it.each([
    ['黑子', 'B', 'var(--c-stone-white-a)'],
    ['白子', 'W', 'var(--c-stone-black-b)'],
  ])('最后一手落在%s上时，点用与棋子反色的填充', (_name, stone, expected) => {
    const board = boardFromLines([`..............${stone}`])
    setup({ board, lastMove: { x: 14, y: 0 } })

    const dot = screen.getByTestId('last-move-dot')
    expect(dot).toHaveAttribute('fill', expected)
    expect(dot).toHaveAttribute('cx', '14')
    expect(dot).toHaveAttribute('cy', '0')
  })

  it('最后一手不再用 danger 色（红环曾经是棋盘上唯一带色相的元素）', () => {
    const board = boardFromLines(['..............B'])
    const { container } = setup({ board, lastMove: { x: 14, y: 0 } })

    // 只留这一条：点**根本没有** stroke 属性，拿它当断言是恒真的
    // （`not.toHaveAttribute` 对不存在的属性永远通过）。
    expect(container.querySelectorAll('[stroke="var(--c-danger)"]')).toHaveLength(0)
  })

  it('点在最小支持棋盘（320px）下的直径不小于 5px，且比那圈环省得多', () => {
    const board = boardFromLines(['..............B'])
    setup({ board, lastMove: { x: 14, y: 0 } })

    const r = Number(screen.getByTestId('last-move-dot').getAttribute('r'))
    expect(r * 2 * UNIT(320)).toBeGreaterThanOrEqual(5)
    // 环的着墨 2π·0.47·0.075；点的着墨 π·r²。点必须显著更克制。
    expect(Math.PI * r * r).toBeLessThan(2 * Math.PI * 0.47 * 0.075 * 0.5)
  })
})

describe('Board —— 标记底色随文字生长（Phase 03）', () => {
  it('单字符标记仍是圆（数字编号与「解」这一档外观零变化）', () => {
    setup({ marks: [{ point: { x: 7, y: 7 } }] })

    const mark = screen.getByTestId('board-mark-7-7')
    expect(mark).toHaveAttribute('data-shape', 'circle')
  })

  it('多字符标记的底色宽于文字，不再让白字落到木纹上', () => {
    setup({ marks: [{ point: { x: 6, y: 7 }, label: '补这里' }] })

    const mark = screen.getByTestId('board-mark-6-7')
    expect(mark).toHaveAttribute('data-shape', 'pill')

    const badge = mark.querySelector('rect')
    expect(badge).not.toBeNull()
    // 全角按 1em 估：3 字 × 0.5 + 两侧 0.12 = 1.74
    expect(Number(badge?.getAttribute('width'))).toBeCloseTo(1.74, 5)
    // 高度仍是整格内的一颗徽标
    expect(Number(badge?.getAttribute('height'))).toBeCloseTo(0.8, 5)
  })

  it('两字标记也走 pill，但半宽不到一格——永远盖不到相邻交叉点的中心', () => {
    setup({
      marks: [
        { point: { x: 5, y: 7 }, label: '活四' },
        { point: { x: 9, y: 7 }, label: '补这里' },
      ],
    })

    for (const id of ['board-mark-5-7', 'board-mark-9-7']) {
      const mark = screen.getByTestId(id)
      const width = Number(mark.querySelector('rect')?.getAttribute('width'))
      expect(width / 2).toBeLessThan(1)
    }
  })

  it('标记的文本原样渲染，一个字都不改（业务含义不许变）', () => {
    setup({
      marks: [
        { point: { x: 1, y: 1 }, label: '可长' },
        { point: { x: 3, y: 3 }, label: '冲四' },
        { point: { x: 5, y: 5 }, label: '补这里' },
        { point: { x: 7, y: 7 }, label: '解' },
      ],
    })

    expect(screen.getByTestId('board-mark-1-1')).toHaveTextContent('可长')
    expect(screen.getByTestId('board-mark-3-3')).toHaveTextContent('冲四')
    expect(screen.getByTestId('board-mark-5-5')).toHaveTextContent('补这里')
    expect(screen.getByTestId('board-mark-7-7')).toHaveTextContent('解')
  })

  it('标记压在棋子上时，棋子信息没被吃掉（标记层不吃指针）', () => {
    const board = boardFromLines(['...............', '...............', '.......B.......'])
    setup({ board, marks: [{ point: { x: 7, y: 2 }, tone: 'bad' }] })

    const stone = screen.getByTestId('stone-7-2')
    expect(stone).toHaveAttribute('data-player', '1')
    expect(screen.getByTestId('board-marks')).toHaveAttribute('pointer-events', 'none')
  })
})

describe('Board —— 落子动画只标注最新一手（Phase 03）', () => {
  it('只有最后一手带落下动效，其余棋子不带（重渲染不会整盘一起闪）', () => {
    const board = boardFromLines(['...............', '...............', '.....BBB.......'])
    const { container } = setup({ board, lastMove: { x: 7, y: 2 } })

    expect(container.querySelectorAll('.motion-stone-drop')).toHaveLength(1)
    expect(screen.getByTestId('stone-7-2')).toHaveClass('motion-stone-drop')
  })
})

/**
 * 任务书 §五 的红线快照：**不许把棋盘换成 225 个原生按钮，也不许引入并行的交互系统。**
 *
 * 这十五条不是「顺手记一下」，是 `PHASE_03.md` §2.4 那张表变成会红的东西——
 * 清单靠人记得就等于没有。改动任何一条都会红，改的人必须显式改这张表。
 *
 * 为什么它们值得单独守：本阶段**动了 `Board.tsx` 的渲染层**（最后一手标记、标记底色）。
 * 渲染层的改动最容易顺手把装饰层挪到命中区之后、或者给棋子层加上 `pointer-events`——
 * 那会让整块棋盘点不动，而**只有 e2e 抓得到**（jsdom 不做命中测试）。
 */
describe('Board —— 不动的清单（任务书 §五）', () => {
  it('1/2/6：ARIA grid、roving tabindex、单一 Tab 入口', () => {
    setup()

    expect(screen.getAllByRole('row')).toHaveLength(15)
    const cells = screen.getAllByRole('gridcell')
    expect(cells).toHaveLength(225)
    expect(document.querySelectorAll('[tabindex="0"]')).toHaveLength(1)
    expect(cells.filter((cell) => cell.getAttribute('tabindex') === '0')).toHaveLength(1)
  })

  it('3/4：方向键移动焦点，Enter 与空格都落子', () => {
    const { onPlay } = setup()
    const center = screen.getByTestId('intersection-7-7')
    center.focus()

    fireEvent.keyDown(center, { key: 'ArrowRight' })
    const right = screen.getByTestId('intersection-8-7')
    expect(right).toHaveAttribute('tabindex', '0')

    fireEvent.keyDown(right, { key: 'Enter' })
    fireEvent.keyDown(right, { key: ' ' })
    expect(onPlay).toHaveBeenCalledTimes(2)
    expect(onPlay).toHaveBeenNthCalledWith(1, { x: 8, y: 7 })
  })

  it('5：非交互态点不动（不是自己的回合就落不了子）', () => {
    const { onPlay } = setup({ interactive: false })

    fireEvent.click(screen.getByTestId('intersection-7-7'))

    expect(onPlay).not.toHaveBeenCalled()
  })

  it('9：已占用点的 aria-label 说得出是谁的子、是不是最后一手', () => {
    const board = boardFromLines(['...............', '...............', '.......B.......'])
    setup({ board, lastMove: { x: 7, y: 2 } })

    expect(screen.getByTestId('intersection-7-2')).toHaveAttribute(
      'aria-label',
      'H13 黑棋（最后一手）',
    )
  })

  it('13/15：命中区是整格、且不吃装饰的亏', () => {
    setup()
    const cell = screen.getByTestId('intersection-7-7')

    expect(cell).toHaveAttribute('width', '1')
    expect(cell).toHaveAttribute('height', '1')
    expect(cell).toHaveAttribute('stroke-width', '0')
    expect(cell).toHaveAttribute('pointer-events', 'all')
    expect(screen.getByTestId('board')).toHaveStyle({ touchAction: 'none' })
  })

  it('7/12：焦点环独立于棋子层，焦点与悬停是两个互不干扰的状态', () => {
    setup()
    const cell = screen.getByTestId('intersection-7-7')

    fireEvent.focus(cell)
    expect(screen.getByTestId('focus-ring')).toBeInTheDocument()

    // 悬停另一格不会把焦点格挪走
    fireEvent.mouseEnter(screen.getByTestId('intersection-3-3'))
    expect(screen.getByTestId('focus-ring')).toBeInTheDocument()
    expect(screen.getByTestId('hover-stone')).toHaveAttribute('cx', '3')
    expect(screen.getByTestId('intersection-7-7')).toHaveAttribute('tabindex', '0')
  })
})

/**
 * 徽标形状的**边界**（Phase 03）。
 *
 * 这条把「什么时候还是圆、什么时候变成 pill」钉成一个可读的数——
 * 免得日后有人在别处写「编号外观零变化」而它其实只对一位数成立。
 */
describe('Board —— 标记形状的边界', () => {
  it('回放编号：1–9 手是圆，第 10 手起是 pill（半径 0.26 太窄，两位数塞不进圆）', () => {
    const marks = Array.from({ length: 12 }, (_, i) => ({ point: { x: i, y: 0 }, radius: 0.26 }))
    setup({ marks })

    const shapeOf = (index: number): string | null =>
      screen.getByTestId(`board-mark-${index}-0`).getAttribute('data-shape')

    expect(shapeOf(0)).toBe('circle') // 第 1 手
    expect(shapeOf(8)).toBe('circle') // 第 9 手
    expect(shapeOf(9)).toBe('pill') // 第 10 手
    expect(shapeOf(11)).toBe('pill') // 第 12 手
  })

  it('默认半径下，一位编号是圆（对战页的提示编号与判题标记都在这一档）', () => {
    setup({ marks: [{ point: { x: 0, y: 0 } }, { point: { x: 1, y: 0 } }] })

    expect(screen.getByTestId('board-mark-0-0')).toHaveAttribute('data-shape', 'circle')
    expect(screen.getByTestId('board-mark-1-0')).toHaveAttribute('data-shape', 'circle')
  })

  it('悬停空点后在不触发 mouseleave 时该点落子、不可交互或进入编辑模式，hover-stone 消失', () => {
    const empty = createBoard()
    const baseProps: BoardProps = {
      board: empty,
      lastMove: null,
      winLine: null,
      nextPlayer: BLACK,
      showCoords: false,
      interactive: true,
      onPlay: vi.fn(),
    }
    const { rerender } = render(<Board {...baseProps} />)

    fireEvent.mouseEnter(screen.getByTestId('intersection-7-7'))
    expect(screen.getByTestId('hover-stone')).toBeInTheDocument()

    const occupied = createBoard()
    occupied[7 * 15 + 7] = BLACK
    rerender(<Board {...baseProps} board={occupied} />)
    expect(screen.queryByTestId('hover-stone')).not.toBeInTheDocument()

    rerender(<Board {...baseProps} board={empty} interactive={false} />)
    expect(screen.queryByTestId('hover-stone')).not.toBeInTheDocument()

    rerender(<Board {...baseProps} board={empty} interactive editMode />)
    expect(screen.queryByTestId('hover-stone')).not.toBeInTheDocument()
  })
})

describe('Board —— 点已有棋子', () => {
  // 鼠标按下时浏览器已经把 DOM 焦点给了被点的格；停靠点与焦点环必须跟过去。
  it('焦点环与 Tab 停靠点跟到被点的那一格，且不落子', () => {
    const board = createBoard()
    board[idx(3, 3)] = BLACK
    const { onPlay } = setup({ board })
    const center = screen.getByTestId('intersection-7-7')
    const occupied = screen.getByTestId('intersection-3-3')
    act(() => center.focus())

    act(() => occupied.focus())
    fireEvent.click(occupied)

    expect(onPlay).not.toHaveBeenCalled()
    expect(occupied).toHaveAttribute('tabindex', '0')
    expect(screen.getByTestId('focus-ring')).toHaveAttribute('cx', '3')
    expect(screen.getByTestId('focus-ring')).toHaveAttribute('cy', '3')
    expect(document.activeElement).toBe(occupied)
  })
})

describe('Board —— 带修饰键的按键交还浏览器', () => {
  // Alt+← / Cmd+← 是浏览器后退：棋盘不能 preventDefault，也不能移动焦点。
  it.each(['altKey', 'ctrlKey', 'metaKey'] as const)('%s + 方向键 / Home / End 不拦、焦点不动', (modifier) => {
    setup()
    const center = screen.getByTestId('intersection-7-7')
    act(() => center.focus())

    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']) {
      const event = createEvent.keyDown(center, { key, [modifier]: true })
      fireEvent(center, event)

      expect(event.defaultPrevented, key).toBe(false)
      expect(document.activeElement, key).toBe(center)
      expect(center).toHaveAttribute('tabindex', '0')
    }
  })

  it.each(['altKey', 'ctrlKey', 'metaKey'] as const)('%s + 回车 / 空格不落子', (modifier) => {
    const { onPlay } = setup()
    const center = screen.getByTestId('intersection-7-7')
    act(() => center.focus())

    for (const key of ['Enter', ' ']) {
      const event = createEvent.keyDown(center, { key, [modifier]: true })
      fireEvent(center, event)

      expect(event.defaultPrevented, key).toBe(false)
    }
    expect(onPlay).not.toHaveBeenCalled()
  })
})

describe('Board —— 印在棋子上的编号（variant: ink）', () => {
  const board = boardFromLines([
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '.....BW........',
  ])

  it('没有底牌；数字取所在棋子的反色，空点上用坐标字的颜色', () => {
    setup({
      board,
      marks: [
        { point: { x: 5, y: 7 }, variant: 'ink' },
        { point: { x: 6, y: 7 }, variant: 'ink' },
        { point: { x: 9, y: 9 }, variant: 'ink', label: 'A' },
      ],
    })

    const fill = (x: number, y: number) =>
      screen.getByTestId(`board-mark-${x}-${y}`).querySelector('text')?.getAttribute('fill')
    expect(fill(5, 7)).toBe('var(--c-stone-white-a)')
    expect(fill(6, 7)).toBe('var(--c-stone-black-b)')
    expect(fill(9, 9)).toBe('var(--c-coord)')
    for (const mark of screen.getAllByTestId(/^board-mark-/)) {
      expect(mark).toHaveAttribute('data-shape', 'ink')
      expect(mark.querySelector('rect')).toBeNull()
      expect(mark.querySelector('circle')).toBeNull()
    }
  })

  it('当前手那颗加一圈环；成五的子已经有胜利环，不叠第二圈', () => {
    const { rerender } = setup({
      board,
      marks: [
        { point: { x: 5, y: 7 }, variant: 'ink' },
        { point: { x: 6, y: 7 }, variant: 'ink', current: true },
      ],
    })
    expect(screen.getAllByTestId('current-move-ring')).toHaveLength(1)
    expect(screen.getByTestId('board-mark-6-7').querySelector('[data-testid="current-move-ring"]')).not.toBeNull()

    rerender(
      <Board
        board={board}
        lastMove={{ x: 6, y: 7 }}
        winLine={[{ x: 6, y: 7 }]}
        nextPlayer={BLACK}
        showCoords={false}
        interactive={false}
        onPlay={vi.fn()}
        marks={[{ point: { x: 6, y: 7 }, variant: 'ink', current: true }]}
      />,
    )
    expect(screen.queryByTestId('current-move-ring')).toBeNull()
    expect(screen.getAllByTestId('win-ring')).toHaveLength(1)
  })

  it('印了数字的那颗子不再画「最后一手」的点——两样东西不能挤在同一个圆心', () => {
    setup({ board, lastMove: { x: 6, y: 7 }, marks: [{ point: { x: 6, y: 7 }, variant: 'ink' }] })
    expect(screen.queryByTestId('last-move-dot')).toBeNull()
  })

  it('三位数降一档字号并整串压窄，落在棋子的圆里；一、二位数不压字形', () => {
    setup({
      board,
      marks: [
        { point: { x: 5, y: 7 }, variant: 'ink', label: '7' },
        { point: { x: 6, y: 7 }, variant: 'ink', label: '42' },
        { point: { x: 9, y: 9 }, variant: 'ink', label: '120' },
      ],
    })
    const text = (x: number, y: number) => screen.getByTestId(`board-mark-${x}-${y}`).querySelector('text')!
    expect(text(5, 7)).not.toHaveAttribute('textLength')
    expect(text(6, 7)).toHaveAttribute('lengthAdjust', 'spacing')
    expect(text(6, 7)).not.toHaveAttribute('transform')
    const three = text(9, 9)
    // 先钉在估宽上（只收字距），再整串横向缩：不用 spacingAndGlyphs，Firefox 量不出它压过之后的宽度
    expect(three).toHaveAttribute('lengthAdjust', 'spacing')
    expect(three.getAttribute('transform')).toMatch(/^translate\(9 9\) scale\(0\.\d+ 1\)$/)
    const fontSize = Number(three.getAttribute('font-size'))
    const width = Number(three.getAttribute('textLength')) * Number(three.getAttribute('data-squeeze'))
    expect(width).toBeCloseTo(0.72, 5)
    // 数字上下沿（约 0.36 em）那一高度的弦长要装得下整串字；棋子半径 0.44
    expect(width / 2).toBeLessThanOrEqual(Math.sqrt(0.44 ** 2 - (0.36 * fontSize) ** 2))
    // 最小支持的 360 视口下一格约 20.4px：不小于 10px
    expect(fontSize * 20.4).toBeGreaterThanOrEqual(10)
  })
})

describe('Board —— 被拿掉的子有离场的影子', () => {
  const full = boardFromLines([
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '.....BWB.......',
  ])
  const afterUndo = boardFromLines([
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '.....BW........',
  ])
  const props = (board: BoardProps['board']): BoardProps => ({
    board,
    lastMove: null,
    winLine: null,
    nextPlayer: BLACK,
    showCoords: false,
    interactive: true,
    onPlay: vi.fn(),
  })

  it('悔掉一手：棋子数立刻是对的，影子在自己的一层里、不带棋子标识', () => {
    const { rerender } = render(<Board {...props(full)} />)
    expect(screen.queryByTestId('board-ghosts')).toBeNull()

    rerender(<Board {...props(afterUndo)} />)

    expect(screen.getAllByTestId(/^stone-/)).toHaveLength(2)
    const layer = screen.getByTestId('board-ghosts')
    expect(layer).toHaveAttribute('aria-hidden', 'true')
    expect(layer).toHaveAttribute('pointer-events', 'none')
    const ghosts = layer.querySelectorAll('circle')
    expect(ghosts).toHaveLength(1)
    expect(ghosts[0]).toHaveClass('motion-stone-lift')
    expect(ghosts[0]).toHaveAttribute('cx', '7')
    expect(layer.querySelector('[data-testid^="stone-"]')).toBeNull()
  })

  it('动画播完影子就清掉；下一手落下时也清掉，不攒着', () => {
    const { rerender } = render(<Board {...props(full)} />)
    rerender(<Board {...props(afterUndo)} />)
    // jsdom 没有 `AnimationEvent`，React 在这种环境里只认带前缀的事件名（`getVendorPrefixedEventName`）；
    // 真浏览器里是标准的 `animationend`，由 e2e「悔棋后影子自己消失」那条守着。
    fireEvent(
      screen.getByTestId('board-ghosts').querySelector('circle')!,
      new Event('webkitAnimationEnd', { bubbles: true }),
    )
    expect(screen.queryByTestId('board-ghosts')).toBeNull()

    rerender(<Board {...props(full)} />)
    rerender(<Board {...props(afterUndo)} />)
    expect(screen.getByTestId('board-ghosts')).toBeInTheDocument()
    rerender(<Board {...props(full)} />)
    expect(screen.queryByTestId('board-ghosts')).toBeNull()
  })

  it('盘面内容没变、只是换了个数组：影子不动（父组件重渲染不该掐掉动画）', () => {
    const { rerender } = render(<Board {...props(full)} />)
    rerender(<Board {...props(afterUndo)} />)
    rerender(<Board {...props(afterUndo.slice())} />)
    expect(screen.getByTestId('board-ghosts').querySelectorAll('circle')).toHaveLength(1)
  })

  it('被换成另一种颜色的点不留影子（那里现在有子）', () => {
    const recolored = full.slice()
    recolored[idx(7, 7)] = WHITE
    const { rerender } = render(<Board {...props(full)} />)
    rerender(<Board {...props(recolored)} />)
    expect(screen.queryByTestId('board-ghosts')).toBeNull()
  })
})

describe('Board —— 落子前确认（confirmMove）', () => {
  it('默认关：点一下就落子，没有预览也没有播报区', () => {
    const { onPlay } = setup()
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    expect(onPlay).toHaveBeenCalledWith({ x: 7, y: 7 })
    expect(screen.queryByTestId('pending-stone')).toBeNull()
    expect(screen.queryByTestId('pending-announcer')).toBeNull()
  })

  it('开了以后：第一下只放预览，再点同一点才落子', () => {
    const { onPlay } = setup({ confirmMove: true })

    fireEvent.click(screen.getByTestId('intersection-7-7'))
    expect(onPlay).not.toHaveBeenCalled()
    expect(screen.getByTestId('pending-stone')).toHaveAttribute('data-player', '1')
    expect(screen.getByTestId('intersection-7-7')).toHaveAttribute('aria-label', 'H8 空位，已选，再按一次落子')
    expect(screen.getByTestId('pending-announcer')).toHaveTextContent('已选 H8，再按一次落子')

    fireEvent.click(screen.getByTestId('intersection-7-7'))
    expect(onPlay).toHaveBeenCalledTimes(1)
    expect(onPlay).toHaveBeenCalledWith({ x: 7, y: 7 })
    expect(screen.queryByTestId('pending-stone')).toBeNull()
    expect(screen.getByTestId('pending-announcer')).toBeEmptyDOMElement()
  })

  it('点别的空点是把预览挪过去，不落子；点已有的子不动预览', () => {
    const board = createBoard()
    board[idx(3, 3)] = WHITE
    const { onPlay } = setup({ board, confirmMove: true })

    fireEvent.click(screen.getByTestId('intersection-7-7'))
    fireEvent.click(screen.getByTestId('intersection-8-8'))
    expect(onPlay).not.toHaveBeenCalled()
    expect(screen.getByTestId('pending-announcer')).toHaveTextContent('已选 I7，再按一次落子')

    fireEvent.click(screen.getByTestId('intersection-3-3'))
    expect(onPlay).not.toHaveBeenCalled()
    expect(screen.getByTestId('pending-announcer')).toHaveTextContent('已选 I7，再按一次落子')
  })

  it('键盘同理：回车放预览、再回车落子，Esc 取消；没有预览时 Esc 不被拦下', () => {
    const { onPlay } = setup({ confirmMove: true })
    const cell = screen.getByTestId('intersection-7-7')

    const idle = createEvent.keyDown(cell, { key: 'Escape' })
    fireEvent(cell, idle)
    expect(idle.defaultPrevented).toBe(false)

    fireEvent.keyDown(cell, { key: 'Enter' })
    expect(screen.getByTestId('pending-stone')).toBeInTheDocument()
    const cancel = createEvent.keyDown(cell, { key: 'Escape' })
    fireEvent(cell, cancel)
    expect(cancel.defaultPrevented).toBe(true)
    expect(screen.queryByTestId('pending-stone')).toBeNull()

    fireEvent.keyDown(cell, { key: 'Enter' })
    fireEvent.keyDown(cell, { key: ' ' })
    expect(onPlay).toHaveBeenCalledTimes(1)
  })

  it('盘面变了（对方落子、悔棋）预览作废；轮不到自己时不显示', () => {
    const { rerender, onPlay } = setup({ confirmMove: true })
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    expect(screen.getByTestId('pending-stone')).toBeInTheDocument()

    const next = createBoard()
    next[idx(0, 0)] = BLACK
    const base: BoardProps = {
      board: next,
      lastMove: null,
      winLine: null,
      nextPlayer: WHITE,
      showCoords: false,
      interactive: true,
      confirmMove: true,
      onPlay,
    }
    rerender(<Board {...base} />)
    expect(screen.queryByTestId('pending-stone')).toBeNull()
    // 作废之后再点原来那一点，是重新放预览，不是直接落子
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    expect(onPlay).not.toHaveBeenCalled()

    rerender(<Board {...base} interactive={false} />)
    expect(screen.queryByTestId('pending-stone')).toBeNull()

    // 重新轮到自己（盘面没变）：刚才那颗预览不能原地复活——否则下一次点在那里就是没看过预览的直接落子
    rerender(<Board {...base} />)
    expect(screen.queryByTestId('pending-stone')).toBeNull()
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    expect(onPlay).not.toHaveBeenCalled()
    expect(screen.getByTestId('pending-stone')).toBeInTheDocument()
  })

  it('编辑模式不受影响：点一下就是一次编辑', () => {
    const { onEdit } = setup({ confirmMove: true, editMode: true })
    fireEvent.click(screen.getByTestId('intersection-7-7'))
    expect(onEdit).toHaveBeenCalledWith({ x: 7, y: 7 })
    expect(screen.queryByTestId('pending-stone')).toBeNull()
  })
})

describe('Board —— 焦点环只在键盘聚焦时画（F1）', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  /** 真实浏览器里鼠标点一下后 `:focus-visible` 为假；jsdom 对任何聚焦元素都说真，所以这里按浏览器的口径桩出来。 */
  function mouseFocusIsNotVisible(): void {
    const original = Element.prototype.matches
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
      return selector === ':focus-visible' ? false : original.call(this, selector)
    })
  }

  it('鼠标点一下落子：焦点进来但 :focus-visible 为假，不画环', () => {
    setup({ interactive: true })
    mouseFocusIsNotVisible()

    const cell = screen.getByTestId('intersection-3-3')
    fireEvent.pointerDown(cell)
    cell.focus()
    fireEvent.focusIn(cell)
    fireEvent.click(cell)

    expect(screen.queryByTestId('focus-ring')).not.toBeInTheDocument()
  })

  it('键盘用户 Tab 进盘：环出现', () => {
    setup({ interactive: true })

    const cell = screen.getByRole('gridcell', { name: 'H8 空位' })
    cell.focus()
    fireEvent.focusIn(cell)

    expect(screen.getByTestId('focus-ring')).toBeInTheDocument()
  })

  it('键盘环已经在时再按下指针：环收起（点的正是已聚焦的那格，不会有新的 focus 事件）', () => {
    setup({ interactive: true })

    const cell = screen.getByRole('gridcell', { name: 'H8 空位' })
    cell.focus()
    fireEvent.focusIn(cell)
    expect(screen.getByTestId('focus-ring')).toBeInTheDocument()

    fireEvent.pointerDown(cell)
    expect(screen.queryByTestId('focus-ring')).not.toBeInTheDocument()
  })

  it('指针之后再按方向键：环回来，并跟着焦点走（即便浏览器对脚本搬焦点仍报 :focus-visible 为假）', () => {
    setup({ interactive: true })
    mouseFocusIsNotVisible()

    const cell = screen.getByRole('gridcell', { name: 'H8 空位' })
    cell.focus()
    fireEvent.focusIn(cell)
    fireEvent.pointerDown(cell)
    expect(screen.queryByTestId('focus-ring')).not.toBeInTheDocument()

    fireEvent.keyDown(cell, { key: 'ArrowRight' })

    expect(screen.getByTestId('focus-ring')).toHaveAttribute('cx', '8')
  })

  it('浏览器不认 :focus-visible（matches 抛错）时按键盘处理：环照常画', () => {
    setup({ interactive: true })
    const original = Element.prototype.matches
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
      if (selector === ':focus-visible') throw new SyntaxError('unsupported selector')
      return original.call(this, selector)
    })

    const cell = screen.getByRole('gridcell', { name: 'H8 空位' })
    cell.focus()
    fireEvent.focusIn(cell)
    // 先让环因指针按下而关掉：下面再聚焦时，环要回来只能靠 catch 分支返回 true。
    // 不先关掉的话环本来就开着（默认值是「键盘」），catch 分支改成返回 false 也照样通过。
    fireEvent.pointerDown(cell)
    expect(screen.queryByTestId('focus-ring')).not.toBeInTheDocument()

    cell.blur()
    fireEvent.focusOut(cell)
    cell.focus()
    fireEvent.focusIn(cell)

    expect(screen.getByTestId('focus-ring')).toBeInTheDocument()
  })
})

describe('Board —— 快捷键（F23）', () => {
  // H / U 只在焦点于棋盘时生效：`aria-keyshortcuts` 声明在棋盘 grid 上，不在工具栏的按钮上
  it('收到 onShortcut 且可落子：grid 上有 aria-keyshortcuts="H U"', () => {
    setup({ interactive: true, onShortcut: vi.fn() })
    expect(screen.getByRole('grid')).toHaveAttribute('aria-keyshortcuts', 'H U')
  })

  it('没传 onShortcut：没有（编辑器等不接这两个键）', () => {
    setup({ interactive: true })
    expect(screen.getByRole('grid')).not.toHaveAttribute('aria-keyshortcuts')
  })

  it('焦点在棋盘上，H 求提示、U 悔棋（大小写都认）', () => {
    const onShortcut = vi.fn()
    setup({ interactive: true, onShortcut })

    const cell = screen.getByRole('gridcell', { name: 'H8 空位' })
    cell.focus()
    fireEvent.keyDown(cell, { key: 'h' })
    fireEvent.keyDown(cell, { key: 'H' })
    fireEvent.keyDown(cell, { key: 'u' })
    fireEvent.keyDown(cell, { key: 'U' })

    expect(onShortcut.mock.calls).toEqual([['hint'], ['hint'], ['undo'], ['undo']])
  })

  // 按住不放会不断产生 keydown（`repeat: true`）：连续悔棋会一路退到开局，连续求提示也没有意义。
  it('按住不放（repeat）只算第一下，不连发', () => {
    const onShortcut = vi.fn()
    setup({ interactive: true, onShortcut })

    const cell = screen.getByRole('gridcell', { name: 'H8 空位' })
    fireEvent.keyDown(cell, { key: 'u' })
    fireEvent.keyDown(cell, { key: 'u', repeat: true })
    fireEvent.keyDown(cell, { key: 'u', repeat: true })

    expect(onShortcut.mock.calls).toEqual([['undo']])
  })

  it('带 Ctrl / Meta / Alt 不触发：那是浏览器的（Ctrl+U 查看源码、Cmd+H 隐藏窗口）', () => {
    const onShortcut = vi.fn()
    setup({ interactive: true, onShortcut })

    const cell = screen.getByRole('gridcell', { name: 'H8 空位' })
    fireEvent.keyDown(cell, { key: 'u', ctrlKey: true })
    fireEvent.keyDown(cell, { key: 'h', metaKey: true })
    fireEvent.keyDown(cell, { key: 'h', altKey: true })

    expect(onShortcut).not.toHaveBeenCalled()
  })

  it('输入法组合输入中不触发', () => {
    const onShortcut = vi.fn()
    setup({ interactive: true, onShortcut })

    const cell = screen.getByRole('gridcell', { name: 'H8 空位' })
    fireEvent.keyDown(cell, { key: 'h', isComposing: true })

    expect(onShortcut).not.toHaveBeenCalled()
  })

  it('没传 onShortcut 时 H / U 什么都不做，也不拦按键', () => {
    setup({ interactive: true })

    const cell = screen.getByRole('gridcell', { name: 'H8 空位' })
    const event = createEvent.keyDown(cell, { key: 'h' })
    fireEvent(cell, event)

    expect(event.defaultPrevented).toBe(false)
  })

  it('不挤占方向键与回车', () => {
    const onShortcut = vi.fn()
    const { onPlay } = setup({ interactive: true, onShortcut })

    const cell = screen.getByRole('gridcell', { name: 'H8 空位' })
    cell.focus()
    fireEvent.keyDown(cell, { key: 'ArrowRight' })
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' })

    expect(onPlay).toHaveBeenCalledWith({ x: 8, y: 7 })
    expect(onShortcut).not.toHaveBeenCalled()
  })

  it('传了 onShortcut 时，棋盘的可访问名补一句快捷键；没传则保持原样', () => {
    const { unmount } = setup({ interactive: true })
    expect(screen.getByRole('grid')).toHaveAccessibleName('五子棋棋盘，已落子 0 手。用方向键移动、回车落子。')
    unmount()

    setup({ interactive: true, onShortcut: vi.fn() })
    expect(screen.getByRole('grid')).toHaveAccessibleName(
      '五子棋棋盘，已落子 0 手。用方向键移动、回车落子。按 H 求提示、U 悔棋。',
    )
  })
})

/* 吸顶顶栏盖住焦点格时补滚；手机横屏的顶栏在棋盘右边，盖不住格子，不许把页面往回拉。 */
describe('Board —— 移动焦点时按吸顶顶栏补滚', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.querySelector('[data-sticky-header]')?.remove()
  })

  function rect(left: number, top: number, width: number, height: number): DOMRect {
    return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top } as DOMRect
  }

  /** 顶栏下沿在 y=61，目标格上沿在 y=30：纵向上一定「够得着」，只看横向。 */
  function moveUpUnderHeader(headerLeft: number, headerWidth: number) {
    const scrollBy = vi.fn()
    vi.stubGlobal('scrollY', 200)
    vi.stubGlobal('scrollBy', scrollBy)
    const header = document.createElement('div')
    header.setAttribute('data-sticky-header', '')
    header.getBoundingClientRect = () => rect(headerLeft, 0, headerWidth, 61)
    document.body.append(header)

    setup()
    const start = screen.getByTestId('intersection-7-7')
    screen.getByTestId('intersection-7-6').getBoundingClientRect = () => rect(180, 30, 24, 24)
    act(() => start.focus())
    fireEvent.keyDown(start, { key: 'ArrowUp' })
    expect(screen.getByTestId('intersection-7-6')).toHaveFocus()
    return scrollBy
  }

  it('顶栏与格子横向重叠：照旧补滚到格子露出来', () => {
    // 30 − 24/4 − 61 = −37
    expect(moveUpUnderHeader(0, 400)).toHaveBeenCalledWith(0, -37)
  })

  it('顶栏整个在格子右边：不滚', () => {
    expect(moveUpUnderHeader(204, 400)).not.toHaveBeenCalled()
  })
})
