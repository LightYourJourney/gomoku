import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BLACK, WHITE, type Point } from '../../core/types'
import { MoveList } from './MoveList'

const FIRST: Point = { x: 7, y: 7 }
const SECOND: Point = { x: 8, y: 8 }

/**
 * 最后一手的高亮用 **accent**，不是 danger（Phase 03 补的一处漏网）。
 *
 * `--c-danger` 是「认输 / 错误 / 判错反馈」的颜色；「最后一手」只是**列表里的当前项**，
 * 归 accent（`DESIGN.md` §2.2：「主操作、当前选中项」）。
 * 棋盘上那圈红环在同阶段被换掉了，这一处当时漏了——两轴代码评审也没抓到，
 * 因为它不在 diff 的行上，是自查「danger 还用在哪」时翻出来的。
 *
 * **这里断的是类名，不是颜色**——jsdom 不解析样式表，`getComputedStyle` 读不出 `var()`
 * 的值，在这一层断颜色只会得到空串。「屏幕上真的是 accent」由真浏览器那条守着：
 * `e2e/battle.spec.ts` 的「棋谱高亮的最后一手是 accent 色，不是 danger 色」，
 * 它读的是算出来的 `rgb()`，改样式表就会红。
 * 这一层管的是**哪一格**被选中——那是 jsdom 能准确回答的问题。
 */
describe('MoveList —— 最后一手的高亮', () => {
  it('用 accent 而不是 danger（danger 是认输 / 错误 / 判错的颜色）', () => {
    render(<MoveList moves={[FIRST, SECOND]} firstPlayer={BLACK} lastMove={SECOND} />)

    const cell = screen.getByTestId(`move-${SECOND.x}-${SECOND.y}`)
    expect(cell.className).toContain('bg-accent-soft')
    expect(cell.className).toContain('text-accent')
    expect(cell.className).not.toContain('danger')
  })

  it('非最后一手的格子不带高亮底色', () => {
    render(<MoveList moves={[FIRST, SECOND]} firstPlayer={BLACK} lastMove={SECOND} />)

    const cell = screen.getByTestId(`move-${FIRST.x}-${FIRST.y}`)
    expect(cell.className).not.toContain('bg-accent-soft')
    expect(cell.className).not.toContain('danger')
  })

  /*
   * 这一条和下面那条**必须分开**。原先它们是一条，标题写着「谁都不高亮」，
   * 但传的是 `moves: []`——那会走空状态的短路返回，一个格子都不渲染，
   * 「谁都不高亮」于是无从谈起（一个格子都没有，当然没有高亮）。
   * 把 `lastMove: null` 和 `moves: []` 拆开，两条才各自测得到东西。
   */
  it('有落子但没有最后一手时，谁都不高亮', () => {
    render(<MoveList moves={[FIRST, SECOND]} firstPlayer={BLACK} lastMove={null} />)

    expect(screen.getByTestId(`move-${FIRST.x}-${FIRST.y}`).className).not.toContain('bg-accent-soft')
    expect(screen.getByTestId(`move-${SECOND.x}-${SECOND.y}`).className).not.toContain('bg-accent-soft')
  })

  it('一手都没有时只给空状态文案，不渲染任何格子', () => {
    render(<MoveList moves={[]} firstPlayer={BLACK} lastMove={null} />)

    expect(screen.getByText('尚未落子')).toBeInTheDocument()
    expect(screen.queryByTestId(`move-${FIRST.x}-${FIRST.y}`)).not.toBeInTheDocument()
  })
})

describe('MoveList —— 列头（F10）', () => {
  it('两列有「黑」「白」列头，谁走的不只靠圆点颜色', () => {
    render(<MoveList moves={[FIRST, SECOND]} firstPlayer={BLACK} lastMove={SECOND} />)

    const heads = screen.getByTestId('movelist-head')
    expect(heads).toHaveTextContent('黑')
    expect(heads).toHaveTextContent('白')
  })

  it('读屏：列头是视觉的，改由每一手自己说是谁走的——同一信息只念一遍', () => {
    render(<MoveList moves={[FIRST, SECOND]} firstPlayer={BLACK} lastMove={SECOND} />)

    expect(screen.getByTestId('movelist-head')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByTestId(`move-${FIRST.x}-${FIRST.y}`)).toHaveTextContent(/^黑\s*H8$/)
    expect(screen.getByTestId(`move-${SECOND.x}-${SECOND.y}`)).toHaveTextContent(/^白\s*I7$/)
  })

  it('白先时列的含义不变：白的第一手落在「白」列，读屏也说「白」', () => {
    render(<MoveList moves={[FIRST, SECOND]} firstPlayer={WHITE} lastMove={SECOND} />)

    const first = screen.getByTestId(`move-${FIRST.x}-${FIRST.y}`)
    const second = screen.getByTestId(`move-${SECOND.x}-${SECOND.y}`)
    expect(first).toHaveTextContent(/^白\s*H8$/)
    expect(second).toHaveTextContent(/^黑\s*I7$/)
    // 同一行里黑在前、白在后（列顺序固定），白先走的那一手排在第二列
    expect(second.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('一手都没有时不画列头', () => {
    render(<MoveList moves={[]} firstPlayer={BLACK} lastMove={null} />)

    expect(screen.queryByTestId('movelist-head')).not.toBeInTheDocument()
  })
})

/**
 * 棋谱格（第七轮 F16，所有者定「加纸质与棋罐」）：去掉条纹行，改成「手数 | 黑 | 白」的细格线表，
 * 底下垫一层纸质底纹（`.move-paper`，样式表里的渐变）。几何与算出来的样式由 `e2e/refresh7-visual.spec.ts` 验。
 */
describe('MoveList —— 棋谱格与纸质底纹（F16）', () => {
  const FIVE: Point[] = [FIRST, SECOND, { x: 6, y: 6 }]

  it('列头、每一行都落在同一层纸上', () => {
    render(<MoveList moves={FIVE} firstPlayer={BLACK} lastMove={null} />)

    const paper = screen.getByTestId('movelist-paper')
    expect(paper).toHaveClass('move-paper')
    expect(paper).toContainElement(screen.getByTestId('movelist-head'))
    for (const row of screen.getAllByTestId('movelist-row')) expect(paper).toContainElement(row)
  })

  it('一行一回合：3 手 = 2 行，每行三格（手数、黑、白）', () => {
    render(<MoveList moves={FIVE} firstPlayer={BLACK} lastMove={null} />)

    const rows = screen.getAllByTestId('movelist-row')
    expect(rows).toHaveLength(2)
    for (const row of rows) expect(row.children).toHaveLength(3)
    expect(rows[0]!.children[0]).toHaveTextContent('1')
    expect(rows[1]!.children[0]).toHaveTextContent('2')
  })

  it('不再有条纹行：行上没有隔行底色', () => {
    render(<MoveList moves={FIVE} firstPlayer={BLACK} lastMove={null} />)

    for (const row of screen.getAllByTestId('movelist-row')) {
      expect(row.className).not.toMatch(/odd:|even:|bg-surface-2/)
    }
  })

  it('每一行下沿都有格线，每个手格左边也有（细格线靠这两条类名画出来）', () => {
    render(<MoveList moves={FIVE} firstPlayer={BLACK} lastMove={null} />)

    const row = screen.getAllByTestId('movelist-row')[0]!
    expect(row).toHaveClass('border-b', 'border-paper-rule')
    expect(screen.getByTestId(`move-${FIRST.x}-${FIRST.y}`)).toHaveClass('border-l', 'border-paper-rule')
  })

  it('黑点不写内联 background：深色下的实心盘由样式表给（内联优先级更高）', () => {
    render(<MoveList moves={[FIRST]} firstPlayer={BLACK} lastMove={null} />)

    const dot = screen.getByTestId(`move-${FIRST.x}-${FIRST.y}`).querySelector('.stone-dot-black-flat') as HTMLElement
    expect(dot).not.toBeNull()
    expect(dot.style.background).toBe('')
    expect(dot.style.boxShadow).toBe('')
  })
})
