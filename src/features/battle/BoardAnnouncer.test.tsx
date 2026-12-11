import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { GameState } from '../../core/game'
import { applyMove, createGame, resign } from '../../core/game'
import { BLACK } from '../../core/types'
import type { MoveSuggestion } from '../../ai/types'
import { BoardAnnouncer } from './BoardAnnouncer'

function playMoves(points: readonly { x: number; y: number }[]): GameState {
  let state = createGame()
  for (const point of points) {
    const result = applyMove(state, point)
    if (!result.ok) throw new Error(`落子失败：${point.x},${point.y}`)
    state = result.state
  }
  return state
}

function renderAnnouncer(overrides: Partial<Parameters<typeof BoardAnnouncer>[0]> = {}) {
  return render(
    <BoardAnnouncer game={createGame()} aiThinking={false} mode="pve" humanColor={BLACK} {...overrides} />,
  )
}

describe('BoardAnnouncer', () => {
  it('是可被读屏播报的状态区', () => {
    renderAnnouncer()

    const region = screen.getByTestId('board-announcer')
    expect(region).toHaveAttribute('role', 'status')
    expect(region).toHaveAttribute('aria-live', 'polite')
  })

  it('开局时说明棋盘是空的、轮到玩家', () => {
    renderAnnouncer()

    expect(screen.getByTestId('board-announcer')).toHaveTextContent('开局，棋盘是空的')
    expect(screen.getByTestId('board-announcer')).toHaveTextContent('轮到你落子')
  })

  it('AI 思考中要说出来——键盘玩家按 Enter 没反应时，这是唯一的原因来源', () => {
    renderAnnouncer({ aiThinking: true })

    expect(screen.getByTestId('board-announcer')).toHaveTextContent('AI 正在思考')
  })

  it('落子后播报最新一手的位置', () => {
    const first = applyMove(createGame(), { x: 7, y: 7 })
    if (!first.ok) throw new Error('落子失败')

    // 人执黑、黑棋刚落子 → 轮到白棋（AI），对玩家来说是「等待对手」
    renderAnnouncer({ game: first.state, humanColor: BLACK })

    expect(screen.getByTestId('board-announcer')).toHaveTextContent('最后一手在 H8')
    expect(screen.getByTestId('board-announcer')).toHaveTextContent('等待对手落子')
  })

  /**
   * 本地双人**按颜色播报**，不套用单人对 AI 的「你」视角
   * （任务书 §三 点名，且要求与可见状态条一致）。
   *
   * 这条用例原先断言的是「两方都算『轮到你』」——那是**故意的旧行为**，
   * 但它与状态条分叉，也与任务书的视角要求冲突。Phase 02 的验收自审时改正，
   * 断言换成更强的那一条：颜色要说出来。
   */
  it('本地双人按颜色播报，与状态条同一句话', () => {
    const first = applyMove(createGame(), { x: 7, y: 7 })
    if (!first.ok) throw new Error('落子失败')

    renderAnnouncer({ game: first.state, mode: 'pvp' })

    // 黑先落子之后轮到白方
    expect(screen.getByTestId('board-announcer')).toHaveTextContent('轮到白方')
    expect(screen.getByTestId('board-announcer')).not.toHaveTextContent('你')
  })

  it('认输终局播报结果，且用界面上的同一句话', () => {
    // 人执黑认输。播报说的是状态条上那句「你认输了」，
    // 不是另造一句「白棋获胜（对手认输）」——同一个屏幕两种说法像两件事。
    renderAnnouncer({ game: resign(createGame(), BLACK) })

    expect(screen.getByTestId('board-announcer')).toHaveTextContent('你认输了，共 0 手')
  })

  it('成五终局播报结果与手数', () => {
    const played = playMoves([
      { x: 0, y: 0 }, { x: 0, y: 1 },
      { x: 1, y: 0 }, { x: 1, y: 1 },
      { x: 2, y: 0 }, { x: 2, y: 1 },
      { x: 3, y: 0 }, { x: 3, y: 1 },
      { x: 4, y: 0 },
    ])

    renderAnnouncer({ game: played })

    expect(screen.getByTestId('board-announcer')).toHaveTextContent('你赢了，共 9 手')
  })

  it('和棋也播报手数', () => {
    renderAnnouncer({ game: { ...createGame(), status: 'draw' } })

    expect(screen.getByTestId('board-announcer')).toHaveTextContent('和棋，共 0 手')
  })

  describe('提示结果', () => {
    const SUGGESTIONS: readonly MoveSuggestion[] = [
      { move: { x: 7, y: 7 }, score: 120_000, attack: 'openFour', defense: 'none' },
      { move: { x: 8, y: 8 }, score: 10_000, attack: 'openThree', defense: 'none' },
      { move: { x: 6, y: 6 }, score: 5_000, attack: 'none', defense: 'openThree' },
    ]

    /*
     * 键盘按「求提示」后焦点留在按钮上（设计如此），候选出来时页面上唯一的 live region
     * 内容不变，读屏什么也不念。用户裁定：借用这个播报区，不新增 live region。
     */
    it('提示算完时念出首选坐标与候选数', () => {
      renderAnnouncer({ hint: SUGGESTIONS })

      expect(screen.getByTestId('board-announcer')).toHaveTextContent('提示：首选 H8，共 3 个候选')
    })

    it('没有求过提示时不念任何提示', () => {
      renderAnnouncer({ hint: null, hintError: null })

      expect(screen.getByTestId('board-announcer')).not.toHaveTextContent('提示')
      expect(screen.queryByTestId('hint-announcement')).toBeNull()
    })

    it('引擎没给出候选时也要说一句', () => {
      renderAnnouncer({ hint: [] })

      expect(screen.getByTestId('board-announcer')).toHaveTextContent('提示：没有可用的候选着法')
    })

    it('提示失败时说出原因', () => {
      renderAnnouncer({ hint: null, hintError: '引擎没有响应' })

      expect(screen.getByTestId('board-announcer')).toHaveTextContent('提示失败：引擎没有响应')
    })

    it('提示放在独立节点里：局面播报那一段的文字节点不被改写，两句话不互相吞掉', () => {
      const { rerender } = renderAnnouncer()
      const region = screen.getByTestId('board-announcer')
      const base = region.firstElementChild
      expect(base).toHaveTextContent('开局，棋盘是空的')

      rerender(
        <BoardAnnouncer game={createGame()} aiThinking={false} mode="pve" humanColor={BLACK} hint={SUGGESTIONS} />,
      )

      expect(screen.getByTestId('board-announcer').firstElementChild).toBe(base)
      expect(base).toHaveTextContent('开局，棋盘是空的')
      expect(screen.getByTestId('hint-announcement')).toHaveTextContent('提示：首选 H8，共 3 个候选')
      expect(screen.getByTestId('hint-announcement')).not.toBe(base)
    })

    it('收起提示后那句话撤掉，局面播报原样，不重复念', () => {
      const { rerender } = renderAnnouncer({ hint: SUGGESTIONS })
      expect(screen.getByTestId('hint-announcement')).toBeInTheDocument()

      rerender(
        <BoardAnnouncer game={createGame()} aiThinking={false} mode="pve" humanColor={BLACK} hint={null} />,
      )

      expect(screen.queryByTestId('hint-announcement')).toBeNull()
      expect(screen.getByTestId('board-announcer')).toHaveTextContent('开局，棋盘是空的')
      expect(screen.getByTestId('board-announcer')).not.toHaveTextContent('提示')
    })

    /*
     * 2026-12-01 审查：同一局面再求一次提示，候选相同时播报区一个字都没变，读屏什么也不念。
     * 求提示期间撤掉那句、算完再插回：插入新节点才会被念。
     */
    it('再求一次、结果相同：算的时候撤掉那句，算完重新插入', () => {
      const props = { game: createGame(), aiThinking: false, mode: 'pve' as const, humanColor: BLACK }
      const { rerender } = render(<BoardAnnouncer {...props} hint={SUGGESTIONS} />)
      const first = screen.getByTestId('hint-announcement')

      rerender(<BoardAnnouncer {...props} hint={SUGGESTIONS} hintThinking />)
      expect(screen.queryByTestId('hint-announcement')).toBeNull()

      rerender(<BoardAnnouncer {...props} hint={SUGGESTIONS} hintThinking={false} />)
      expect(screen.getByTestId('hint-announcement')).toHaveTextContent('提示：首选 H8，共 3 个候选')
      expect(screen.getByTestId('hint-announcement')).not.toBe(first)
    })
  })
})
