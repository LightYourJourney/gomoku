import { describe, expect, it } from 'vitest'
import { applyMove, createGame, resign, type GameState } from '../../core/game'
import { BLACK, WHITE, type Point } from '../../core/types'
import { describeStatus, playerName, type StatusInput } from './status'

function play(state: GameState, ...points: readonly Point[]): GameState {
  let next = state
  for (const point of points) {
    const outcome = applyMove(next, point)
    if (!outcome.ok) throw new Error(`落子失败：${outcome.error}`)
    next = outcome.state
  }
  return next
}

function input(overrides: Partial<StatusInput> = {}): StatusInput {
  return {
    game: createGame(),
    mode: 'pve',
    humanColor: BLACK,
    aiThinking: false,
    ...overrides,
  }
}

const WINNING: readonly Point[] = [
  { x: 3, y: 7 },
  { x: 3, y: 8 },
  { x: 4, y: 7 },
  { x: 4, y: 8 },
  { x: 5, y: 7 },
  { x: 5, y: 8 },
  { x: 6, y: 7 },
  { x: 6, y: 8 },
  { x: 7, y: 7 },
]

describe('describeStatus —— 进行中', () => {
  it('人机模式下轮到玩家时提示落子', () => {
    expect(describeStatus(input())).toEqual({
      tone: 'playing',
      label: '轮到你落子',
      player: BLACK,
    })
  })

  it('人机模式下轮到 AI 且正在思考', () => {
    const status = describeStatus(input({ game: play(createGame(), { x: 7, y: 7 }), aiThinking: true }))

    expect(status.tone).toBe('thinking')
    expect(status.label).toBe('AI 思考中…')
    expect(status.player).toBe(WHITE)
  })

  it('轮到 AI 但尚未开始思考时也提示在等 AI', () => {
    const status = describeStatus(input({ game: play(createGame(), { x: 7, y: 7 }) }))

    expect(status.tone).toBe('thinking')
    expect(status.player).toBe(WHITE)
  })

  it('本地双人模式按颜色提示手番', () => {
    expect(describeStatus(input({ mode: 'pvp' })).label).toBe('轮到黑方')

    const afterOne = play(createGame(), { x: 7, y: 7 })
    expect(describeStatus(input({ mode: 'pvp', game: afterOne })).label).toBe('轮到白方')
  })
})

describe('describeStatus —— 终局', () => {
  it('人机模式下玩家取胜', () => {
    const game = play(createGame(), ...WINNING)

    expect(describeStatus(input({ game }))).toEqual({
      tone: 'result',
      label: '你赢了',
      player: BLACK,
    })
  })

  it('人机模式下玩家执白取胜同样算「你赢了」', () => {
    // 白先时，WINNING 里第 1、3、5、7、9 手归白棋，正好连成 y = 7 的五连。
    const game = play(createGame(WHITE), ...WINNING)

    expect(game.winner).toBe(WHITE)
    expect(describeStatus(input({ game, humanColor: WHITE })).label).toBe('你赢了')
  })

  it('本地双人模式按颜色报胜方', () => {
    const game = play(createGame(), ...WINNING)

    expect(describeStatus(input({ game, mode: 'pvp' })).label).toBe('黑方获胜')
  })

  it('人机模式下玩家认输', () => {
    const game = resign(createGame(), BLACK)

    expect(describeStatus(input({ game }))).toEqual({
      tone: 'result',
      label: '你认输了',
      // 圆点是这句话的主语：认输的是「你」，画你的颜色（原先画获胜方 AI 的颜色）
      player: BLACK,
    })
  })

  it('人机模式下玩家执白认输，圆点是白色（认输方）', () => {
    const game = resign(createGame(WHITE), WHITE)

    expect(describeStatus(input({ game, humanColor: WHITE }))).toEqual({
      tone: 'result',
      label: '你认输了',
      player: WHITE,
    })
  })

  it('人机模式下 AI 认输时圆点仍是获胜的玩家', () => {
    const game = resign(createGame(), WHITE)

    expect(describeStatus(input({ game }))).toEqual({
      tone: 'result',
      label: '对方认输，你赢了',
      player: BLACK,
    })
  })

  it('本地双人模式报出认输方与获胜方，一律称「黑方 / 白方」', () => {
    expect(describeStatus(input({ game: resign(createGame(), WHITE), mode: 'pvp' })).label).toBe(
      '白方认输，黑方获胜',
    )
    expect(describeStatus(input({ game: resign(createGame(), BLACK), mode: 'pvp' })).label).toBe(
      '黑方认输，白方获胜',
    )
  })

  it('和棋没有归属方', () => {
    const game: GameState = { ...createGame(), status: 'draw' }

    expect(describeStatus(input({ game }))).toEqual({
      tone: 'result',
      label: '和棋',
      player: null,
    })
  })
})

describe('playerName', () => {
  it('本地双人只按颜色称呼——「你」在两个人面前没有意义', () => {
    expect(playerName(BLACK, 'pvp', BLACK)).toBe('黑方')
    expect(playerName(WHITE, 'pvp', BLACK)).toBe('白方')
    // 就算玩家执黑，白方也不能被叫成「对手」或「你」
    expect(playerName(WHITE, 'pvp', WHITE)).toBe('白方')
  })

  it('人机模式分「你」与「AI」，与执哪一方无关', () => {
    expect(playerName(BLACK, 'pve', BLACK)).toBe('你')
    expect(playerName(WHITE, 'pve', BLACK)).toBe('AI')
    expect(playerName(WHITE, 'pve', WHITE)).toBe('你')
    expect(playerName(BLACK, 'pve', WHITE)).toBe('AI')
  })
})
