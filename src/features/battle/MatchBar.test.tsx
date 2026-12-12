import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { applyMove, createGame, resign } from '../../core/game'
import type { GameState } from '../../core/game'
import { BLACK, WHITE, type Point } from '../../core/types'
import { MatchBar } from './MatchBar'

/** 落几手，做出一个「进行中、该谁走是确定的」局面。 */
function played(points: readonly Point[]): GameState {
  let state = createGame()
  for (const point of points) {
    const result = applyMove(state, point)
    if (!result.ok) throw new Error(`落子失败：${point.x},${point.y}`)
    state = result.state
  }
  return state
}

function setup(overrides: Partial<Parameters<typeof MatchBar>[0]> = {}) {
  const props = {
    game: createGame(),
    mode: 'pve' as const,
    humanColor: BLACK,
    difficulty: 'easy' as const,
    aiThinking: false,
    ...overrides,
  }

  return render(<MatchBar {...props} />)
}

function side(player: 1 | 2): HTMLElement {
  return screen.getByTestId(`match-side-${player}`)
}

describe('MatchBar —— 双方信息', () => {
  it('人机模式：玩家执黑时，黑在左、AI 在右并带出难度', () => {
    setup({ humanColor: BLACK, difficulty: 'medium' })

    expect(side(BLACK)).toHaveTextContent('你')
    expect(side(BLACK)).toHaveTextContent('黑')
    expect(side(WHITE)).toHaveTextContent('AI')
    expect(side(WHITE)).toHaveTextContent('中级')
  })

  it('人机模式：玩家执白时左右跟着换，而不是固定把玩家放左边', () => {
    setup({ humanColor: WHITE, difficulty: 'expert' })

    // 左黑右白是固定的空间映射，换的是「谁在这一侧」
    expect(side(BLACK)).toHaveTextContent('AI')
    expect(side(BLACK)).toHaveTextContent('专家')
    expect(side(WHITE)).toHaveTextContent('你')
    expect(side(WHITE)).toHaveTextContent('白')
  })

  /**
   * 任务书点名的一条：**本地双人时不能沿用单人对 AI 的「你」视角**。
   * 同一块屏幕上坐着两个人，「你」指谁都是错的。
   */
  it('本地双人：说黑方白方，不说「你」', () => {
    setup({ mode: 'pvp' })

    expect(side(BLACK)).toHaveTextContent('黑方')
    expect(side(WHITE)).toHaveTextContent('白方')
    expect(side(BLACK)).not.toHaveTextContent('你')
    expect(side(WHITE)).not.toHaveTextContent('你')
  })

  it('本地双人：不带 AI 难度——那一局里没有 AI', () => {
    setup({ mode: 'pvp', difficulty: 'expert' })

    expect(screen.queryByText('专家')).not.toBeInTheDocument()
  })
})

describe('MatchBar —— 当前回合', () => {
  it('轮到黑棋时只有黑方一侧被标成行动方', () => {
    setup()

    expect(side(BLACK)).toHaveAttribute('data-active', 'true')
    expect(side(WHITE)).not.toHaveAttribute('data-active')
  })

  it('轮到白棋时反过来', () => {
    setup({ game: played([{ x: 7, y: 7 }]) })

    expect(side(WHITE)).toHaveAttribute('data-active', 'true')
    expect(side(BLACK)).not.toHaveAttribute('data-active')
  })

  /*
   * 第七轮 F16：行动方不再铺 `bg-accent-soft` 色块（那是「胶囊」），改成克制的两处——名字变强调色、
   * 罐下一道 2px 的强调色细线。强调色仍是 §2.2「当前所在位置」的既定映射；`surface-2` 同样不用。
   * 非行动方的细线是透明的、不是没有：两种状态占的位置一样高，轮换时状态条不抖。
   */
  it('行动方：名字是强调色、下面一道强调色细线，不铺色块', () => {
    setup()

    const classes = side(BLACK).className.split(/\s+/)
    expect(classes).toContain('text-accent')
    expect(classes).toContain('border-accent')
    expect(classes).not.toContain('bg-accent-soft')
    expect(classes).not.toContain('bg-surface-2')
  })

  it('非行动方：细线透明但仍占位，文字退成次要色', () => {
    setup()

    const classes = side(WHITE).className.split(/\s+/)
    expect(classes).toContain('border-transparent')
    expect(classes).toContain('border-b-2')
    expect(classes).toContain('text-muted')
    expect(classes).not.toContain('border-accent')
  })

  it('没有胶囊底：两侧既没有圆角底色，也没有 bg-* 类', () => {
    setup()

    for (const player of [BLACK, WHITE] as const) {
      expect(side(player).className).not.toMatch(/\brounded-|\bbg-/)
    }
  })

  it('终局之后两侧都不再是行动方', () => {
    setup({ game: resign(played([{ x: 7, y: 7 }]), BLACK) })

    expect(side(BLACK)).not.toHaveAttribute('data-active')
    expect(side(WHITE)).not.toHaveAttribute('data-active')
  })
})

describe('MatchBar —— 状态与手数', () => {
  it('状态文案来自 describeStatus，人机模式说「轮到你落子」', () => {
    setup()

    expect(screen.getByTestId('status-pill')).toHaveTextContent('轮到你落子')
  })

  it('AI 在思考时药丸转圈', () => {
    const { container } = setup({ game: played([{ x: 7, y: 7 }]), aiThinking: true })

    expect(container.querySelector('.animate-spin')).not.toBeNull()
  })

  /**
   * F-UI-06：「轮到 AI」但没在思考时**不转圈**——那种时候真实情况是
   * 引擎欠着一手或出了错，转圈的语义「正在进行」是假话。
   */
  it('只是轮到 AI、没在思考时不转圈', () => {
    const { container } = setup({ game: played([{ x: 7, y: 7 }]), aiThinking: false })

    expect(screen.getByTestId('status-pill')).toHaveTextContent('轮到 AI')
    expect(container.querySelector('.animate-spin')).toBeNull()
  })

  it('终局显示结果', () => {
    setup({ game: resign(played([{ x: 7, y: 7 }]), BLACK) })

    expect(screen.getByTestId('status-pill')).toHaveTextContent('你认输了')
  })

  it('手数跟着走', () => {
    setup({ game: played([{ x: 7, y: 7 }, { x: 8, y: 8 }, { x: 6, y: 6 }]) })

    expect(screen.getByTestId('match-moves')).toHaveTextContent('3 手')
  })

  it('状态药丸仍然是唯一那一个 status-pill（e2e 与探针都锚在它上面）', () => {
    setup()

    expect(within(screen.getByLabelText('对局状态')).getAllByTestId('status-pill')).toHaveLength(1)
  })
})

describe('MatchBar —— 和棋与认输终局', () => {
  /**
   * 和棋（任务书 §三 要求清楚区分的九种情形之一）。
   * `describeStatus` 那边有单元覆盖，但**界面**这一侧没有：
   * 和棋没有归属方（`player: null`），所以药丸里不该有棋子点——
   * 有的话就是在暗示某一方赢了。
   */
  it('和棋：药丸说「和棋」，且不画任何一方的棋子点', () => {
    const drawn: GameState = { ...createGame(), status: 'draw' }
    const { container } = setup({ game: drawn })

    expect(screen.getByTestId('status-pill')).toHaveTextContent('和棋')
    // 圆点是 aria-hidden 的装饰，这里数的是 DOM
    expect(container.querySelectorAll('[data-testid="status-pill"] span[aria-hidden]')).toHaveLength(0)
  })

  it('本地双人终局说「黑方获胜」，不是「你赢了」', () => {
    const won = played([
      { x: 0, y: 0 }, { x: 0, y: 1 },
      { x: 1, y: 0 }, { x: 1, y: 1 },
      { x: 2, y: 0 }, { x: 2, y: 1 },
      { x: 3, y: 0 }, { x: 3, y: 1 },
      { x: 4, y: 0 },
    ])
    setup({ game: won, mode: 'pvp' })

    expect(screen.getByTestId('status-pill')).toHaveTextContent('黑方获胜')
  })

  it('人机模式同一局面说「你赢了」', () => {
    const won = played([
      { x: 0, y: 0 }, { x: 0, y: 1 },
      { x: 1, y: 0 }, { x: 1, y: 1 },
      { x: 2, y: 0 }, { x: 2, y: 1 },
      { x: 3, y: 0 }, { x: 3, y: 1 },
      { x: 4, y: 0 },
    ])
    setup({ game: won, mode: 'pve', humanColor: BLACK })

    expect(screen.getByTestId('status-pill')).toHaveTextContent('你赢了')
  })
})

describe('MatchBar —— 棋罐（第七轮 F16）', () => {
  it('两侧各画一个棋罐：一只内联 SVG，盖上一颗该色的棋子', () => {
    setup()

    for (const player of [BLACK, WHITE] as const) {
      const jar = within(side(player)).getByTestId(`match-jar-${player}`)
      expect(jar.querySelector('svg')).not.toBeNull()
      expect(jar).toHaveAttribute('aria-hidden', 'true')
      // 盖上的棋子就是面板里那颗小圆点：黑的带 stone-dot-black，白的没有
      expect(jar.querySelector('.stone-dot-black') !== null).toBe(player === BLACK)
    }
  })

  it('读屏不受影响：棋罐是装饰，执哪色仍写在文字里', () => {
    setup({ humanColor: WHITE })

    expect(side(WHITE)).toHaveTextContent('你')
    expect(side(WHITE)).toHaveTextContent('白')
  })
})

describe('MatchBar —— trailing 插槽', () => {
  it('不传时状态条里没有多出来的元素：右侧只有白方与手数', () => {
    setup()

    const right = side(WHITE).parentElement!
    expect(right.children).toHaveLength(2)
    expect(right.lastElementChild).toBe(screen.getByTestId('match-moves'))
  })

  it('传了就渲染在「N 手」之后，状态条最右端', () => {
    setup({ trailing: <button type="button">?</button> })

    const right = side(WHITE).parentElement!
    expect(right.children).toHaveLength(3)
    expect(right.lastElementChild).toBe(screen.getByRole('button', { name: '?' }))
    // 在手数之后
    expect(
      screen.getByTestId('match-moves').compareDocumentPosition(screen.getByRole('button', { name: '?' })) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })
})
