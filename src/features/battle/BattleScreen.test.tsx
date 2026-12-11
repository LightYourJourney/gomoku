import { act, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyMove, createGame, resign } from '../../core/game'
import type { GameState } from '../../core/game'
import { BLACK } from '../../core/types'
import type { StoneSound } from '../../lib/sound'
import { useSettingsStore } from '../../store/settingsStore'
import { useGameStore } from '../../store/useGameStore'
import { AppHeader } from '../shell/AppHeader'
import { BattleScreen } from './BattleScreen'

function fakeSound(): StoneSound {
  return {
    play: vi.fn(),
    win: vi.fn(),
    lose: vi.fn(),
    arm: vi.fn(() => () => {}),
    dispose: vi.fn(),
  }
}

const sound = fakeSound()

/** 黑棋横向连成五子取胜的九手棋。 */
function wonByBlack(): GameState {
  const points = [
    { x: 0, y: 0 }, { x: 0, y: 1 },
    { x: 1, y: 0 }, { x: 1, y: 1 },
    { x: 2, y: 0 }, { x: 2, y: 1 },
    { x: 3, y: 0 }, { x: 3, y: 1 },
    { x: 4, y: 0 },
  ]
  let state = createGame()
  for (const point of points) {
    const result = applyMove(state, point)
    if (!result.ok) throw new Error(`落子失败：${point.x},${point.y}`)
    state = result.state
  }
  return state
}

function setup(game: GameState = createGame()) {
  useSettingsStore.setState({ soundEnabled: true })
  useGameStore.setState({ game, mode: 'pve', humanColor: BLACK, aiThinking: false })

  return render(<BattleScreen sound={sound} />)
}

/**
 * 与 `App` 一样把顶栏和对战页并排渲染。对局存档的两条提示住在顶栏的提示区里，
 * 第五轮起顶栏不再由对战页自带（全站只建一份，见 V5 方案 A），单独渲染对战页就看不到它们。
 */
function setupWithHeader(game: GameState = createGame()) {
  useSettingsStore.setState({ soundEnabled: true })
  useGameStore.setState({ game, mode: 'pve', humanColor: BLACK, aiThinking: false })

  return render(
    <>
      <AppHeader />
      <BattleScreen sound={sound} />
    </>,
  )
}

/** 直接落一局新棋局进 store，模拟落子/悔棋/重开造成的状态变化。 */
function setGame(game: GameState): void {
  act(() => {
    useGameStore.setState({ game })
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  useGameStore.setState({ sessionError: null, sessionSaveFailed: false })
})

describe('BattleScreen —— 旧存档提示', () => {
  it('迁移失败时把具体原因说在页面上，而不是静默重开', () => {
    useGameStore.setState({ sessionError: 'v1 存档字段不完整或类型错误' })
    setupWithHeader()

    expect(screen.getByTestId('session-restore-error')).toHaveTextContent(
      'v1 存档字段不完整或类型错误',
    )
  })
})

/*
 * 2026-12-01 第六次审查（所有者裁定 30）：两条对局存档提示原先在棋盘列里、自带 `role="alert"`——
 * 每回一次对战页重念一遍；768×500 这类两栏窗口里还把棋盘从 329 挤到 301（低于 §7.5.1 的 320）。
 * 挪进顶栏的提示区（宽屏不占文档流），读屏播报交给页面之外的 `NoticeAnnouncer`。
 */
describe('BattleScreen —— 对局存档提示住在顶栏里', () => {
  it('两条提示都在顶栏的提示区里，不在棋盘列里，也不自带 live region', () => {
    useGameStore.setState({ sessionError: '存档损坏', sessionSaveFailed: true })
    setupWithHeader()

    const notices = screen.getByTestId('header-notices')
    const column = screen.getByTestId('battle-center-column')
    for (const id of ['session-restore-error', 'session-save-error']) {
      const bar = screen.getByTestId(id)
      expect(notices).toContainElement(bar)
      expect(column).not.toContainElement(bar)
      expect(bar).not.toHaveAttribute('role')
    }
  })
})

describe('BattleScreen —— 切换模式后的焦点', () => {
  /*
   * 键盘路径才会踩到：方向键把选择挪向另一端时 `beforeChange` 拦下并开弹窗，
   * 焦点仍停在**旧**选项上；确认后选中项换成新的，旧选项变成 `tabIndex=-1`。
   * 弹窗关闭会把焦点还给打开它的旧选项，所以必须有地方把它挪到新停靠点。
   */
  it('键盘切换模式并确认后，焦点落在新的选中项上', async () => {
    const playing = applyMove(createGame(), { x: 7, y: 7 })
    if (!playing.ok) throw new Error('构造局面失败')
    setup(playing.state)

    const current = screen.getByRole('radio', { name: '人机对战' })
    current.focus()
    fireEvent.keyDown(current, { key: 'ArrowRight' })

    fireEvent.click(await screen.findByRole('button', { name: '确认切换' }))

    const next = screen.getByRole('radio', { name: '本地双人' })
    expect(next).toHaveAttribute('tabindex', '0')
    expect(document.activeElement).toBe(next)
  })
})

describe('BattleScreen —— 存档写入失败', () => {
  it('存储写不进时明确提示刷新会丢失', () => {
    useGameStore.setState({ sessionSaveFailed: true })
    setupWithHeader()

    expect(screen.getByTestId('session-save-error')).toHaveTextContent('刷新后会丢失')
  })
})

describe('BattleScreen —— 终局音效', () => {
  it('挂载时把音频预热绑到 window 的首次手势上', () => {
    // 预热必须挂在持有实例的这一层：换个地方新建实例预热，暖的是一份
    // 没人播放的上下文，等于没做。
    setup()

    expect(sound.arm).toHaveBeenCalledWith(window)
  })

  it('声音关着时不预热：创建音频上下文是有代价的，不该让不听声的人付', () => {
    // `setup()` 会把声音打开，这里自己渲染
    useSettingsStore.setState({ soundEnabled: false })
    useGameStore.setState({ game: createGame(), mode: 'pve', humanColor: BLACK, aiThinking: false })
    render(<BattleScreen sound={sound} />)

    expect(sound.arm).not.toHaveBeenCalled()
  })

  it('开局不响胜负音', () => {
    setup()

    expect(sound.win).not.toHaveBeenCalled()
    expect(sound.lose).not.toHaveBeenCalled()
  })

  it('分出胜负那一刻响一次胜音', () => {
    setup()
    expect(sound.win).not.toHaveBeenCalled()

    setGame(wonByBlack())

    expect(sound.win).toHaveBeenCalledTimes(1)
    expect(sound.lose).not.toHaveBeenCalled()
  })

  it('终局之后再重渲染不会重复响——边沿触发，不是电平', () => {
    const { rerender } = setup()
    setGame(wonByBlack())
    expect(sound.win).toHaveBeenCalledTimes(1)

    rerender(<BattleScreen sound={sound} />)
    rerender(<BattleScreen sound={sound} />)

    expect(sound.win).toHaveBeenCalledTimes(1)
  })

  it('玩家落败响败音', () => {
    setup()
    setGame({ ...wonByBlack(), winner: 2 })

    expect(sound.lose).toHaveBeenCalledTimes(1)
    expect(sound.win).not.toHaveBeenCalled()
  })

  it('认输也是终局，照样响', () => {
    setup()

    setGame(resign(createGame(), BLACK))

    expect(sound.lose).toHaveBeenCalledTimes(1)
  })

  it('和棋不响：既不是赢也不是输，塞哪个都是说谎', () => {
    setup()

    setGame({ ...createGame(), status: 'draw' })

    expect(sound.win).not.toHaveBeenCalled()
    expect(sound.lose).not.toHaveBeenCalled()
  })

  it('关掉音效后终局不响', () => {
    setup()
    useSettingsStore.setState({ soundEnabled: false })

    setGame(wonByBlack())

    expect(sound.win).not.toHaveBeenCalled()
    expect(sound.lose).not.toHaveBeenCalled()
  })

  it('悔棋回到进行中不响，之后再分出胜负会再响一次', () => {
    setup()
    setGame(wonByBlack())
    expect(sound.win).toHaveBeenCalledTimes(1)

    setGame(createGame()) // 悔棋 / 重开：回到进行中
    expect(sound.win).toHaveBeenCalledTimes(1)
    expect(sound.lose).not.toHaveBeenCalled() // 回到进行中不是终局，一颗音都不该放

    setGame(wonByBlack())
    expect(sound.win).toHaveBeenCalledTimes(2)
  })
})

/**
 * 防误触确认的**取消路径**：任务书 §五 要求「取消之后保留所有棋局状态」。
 *
 * e2e 那边验的是**后果**（棋子还在、AI 那一手照样落下来）；这里验的是**机制**：
 * 取消之后 store 的每一个字段都还是原来那个对象引用。
 * 两者的分工是有意的——e2e 抓「用户看得见的不对」，这条抓「将来有人在取消分支里
 * 加了一行副作用」，而那种改动在界面上可能一时看不出来。
 *
 * §5.2 当初点名要的就是这一条：`pendingRequestId` 与 `aiThinking` 必须原样保留，
 * 否则取消会顺手把 AI 正在飞的那一手作废掉。
 *
 * **关于「组件测试不该断言内部 state」（`AGENTS.md` 的测试一节）**：
 * 那条管的是断言**组件自己的**内部状态（渲染细节、私有字段）——这类断言会随实现
 * 改动而碎，且不证明用户看到什么。这里断言的是 store 的公开状态，
 * 而「取消不碰 store」本身就是一条**规格要求**（它没有可见的等价物：
 * 「没发生的事」看不见）。仓库里已有同样的先例：`AppHeader.test.tsx` 断言
 * `useLearnStore.getState().view`、`learn/screens.test.tsx` 断言
 * `progress.completedLessons`。**可见后果那一半由 e2e 覆盖**
 * （取消之后棋子还在、AI 那一手照样落下来），两条是互补的。
 */
describe('BattleScreen —— 确认弹窗的取消不碰 store', () => {
  const WATCHED = [
    'game',
    'mode',
    'humanColor',
    'difficulty',
    'aiThinking',
    'aiError',
    'aiInfo',
    'pendingRequestId',
    'hint',
    'hintUrgency',
    'hintConfidence',
    'hintThinking',
    'hintError',
    'pendingHintRequestId',
    'recordSaveState',
    'recordedSeq',
  ] as const

  it.each([
    ['重新开始', '重新开始'],
    ['认输', '认输'],
  ])('点「%s」再取消，字段逐个没动', (_label, buttonName) => {
    // 「进行中 + 有落子 + AI 正在思考」：把所有会被拦的条件一次性踩满
    const played = applyMove(createGame(), { x: 7, y: 7 })
    if (!played.ok) throw new Error('落子失败')
    setup(played.state)
    act(() => {
      useGameStore.setState({ aiThinking: true, pendingRequestId: 4242 })
    })

    const before = useGameStore.getState()

    fireEvent.click(screen.getByRole('button', { name: buttonName }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    const after = useGameStore.getState()
    for (const key of WATCHED) {
      // 引用相等：store 是不可变的，没被碰过的字段就是同一个对象
      expect(after[key], `${key} 被改动了`).toBe(before[key])
    }
  })
})

describe('BattleScreen —— 关掉终局弹窗后切页再回来', () => {
  /*
   * `resultDismissed` 原先是组件内 state：顶栏切到别的页面会卸载对战页，
   * 切回来重新挂载，「已关掉」就丢了，弹窗又盖住棋盘。现在它跟着这一局放在 store 里。
   */
  it('卸载再挂载（等价于切页再回对战页）不再自动弹出', () => {
    const first = setup(wonByBlack())
    expect(screen.getByRole('dialog', { name: '本局结束' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '看看棋盘' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    first.unmount()
    render(<BattleScreen sound={sound} />)

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('没关过就切页，回来仍然弹着', () => {
    const first = setup(wonByBlack())
    first.unmount()
    render(<BattleScreen sound={sound} />)

    expect(screen.getByRole('dialog', { name: '本局结束' })).toBeInTheDocument()
  })

  it('关掉之后悔棋再终局，弹窗重新出现', () => {
    const won = wonByBlack()
    setup(won)
    fireEvent.click(screen.getByRole('button', { name: '看看棋盘' }))

    act(() => {
      useGameStore.setState({ game: createGame() })
    })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    setGame(wonByBlack())

    expect(screen.getByRole('dialog', { name: '本局结束' })).toBeInTheDocument()
  })
})

/*
 * 提示的结果与失败由棋盘播报区念（裁定 28）。接线原先只有 e2e 钉着「首选」那一句，
 * 撤掉 `hintError` 的传递单测全绿（2026-12-01 审查）。
 */
describe('BattleScreen —— 提示经棋盘播报区念出', () => {
  afterEach(() => {
    act(() => useGameStore.setState({ hint: null, hintError: null, hintThinking: false }))
  })

  it('提示算完念首选，失败念原因', () => {
    setup()
    act(() =>
      useGameStore.setState({
        hint: [{ move: { x: 7, y: 7 }, score: 10, attack: 'none', defense: 'none' }],
        hintError: null,
      }),
    )
    expect(screen.getByTestId('board-announcer')).toHaveTextContent('提示：首选 H8，共 1 个候选')

    act(() => useGameStore.setState({ hint: null, hintError: '引擎没有响应' }))
    expect(screen.getByTestId('board-announcer')).toHaveTextContent('提示失败：引擎没有响应')
  })

  // 第六次审查：「求提示期间撤掉那句」的接线撤掉后单测全绿（只有 BoardAnnouncer 自己的用例）。
  it('同一局面再求一次提示：算的时候撤掉上一句，算完重新念', () => {
    const hint = [{ move: { x: 7, y: 7 }, score: 10, attack: 'none', defense: 'none' }] as const
    setup()
    act(() => useGameStore.setState({ hint: [...hint], hintError: null }))
    const announcer = screen.getByTestId('board-announcer')
    expect(announcer).toHaveTextContent('提示：首选 H8')

    act(() => useGameStore.setState({ hintThinking: true }))
    expect(announcer).not.toHaveTextContent('提示：')
    act(() => useGameStore.setState({ hintThinking: false }))
    expect(announcer).toHaveTextContent('提示：首选 H8')
  })
})

/*
 * 终局弹窗可能随对战页一起挂载（终局后刷新；AI 思考时去别的页、它赢了之后切回来）。
 * 子组件的 effect 先跑、父的后跑，「换页把焦点交给正文」于是把焦点从弹窗里抢走：
 * 读屏念不到弹窗，回车也没反应。
 */
describe('BattleScreen —— 终局弹窗随页面一起挂载', () => {
  it.each([
    ['普通渲染', false],
    ['StrictMode', true],
  ])('%s：焦点留在弹窗里，不被正文抢走', (_name, strict) => {
    useGameStore.setState({ game: wonByBlack(), mode: 'pve', humanColor: BLACK, aiThinking: false })
    const screenElement = <BattleScreen sound={sound} />
    render(strict ? <StrictMode>{screenElement}</StrictMode> : screenElement)

    const dialog = screen.getByRole('dialog', { name: '本局结束' })
    expect(dialog.contains(document.activeElement)).toBe(true)
  })
})

describe('BattleScreen —— 终局时收起确认框', () => {
  // 对局在别处结束（AI 应手赢下）时，挂着的确认框问的已经是一局不存在的棋。
  it('确认框开着时对局结束：确认框收掉，只剩结果弹窗', () => {
    const playing = applyMove(createGame(), { x: 7, y: 7 })
    if (!playing.ok) throw new Error('构造局面失败')
    setup(playing.state)

    fireEvent.click(screen.getByRole('button', { name: '重新开始' }))
    expect(screen.getByRole('dialog', { name: '重新开始？' })).toBeInTheDocument()

    setGame(wonByBlack())

    expect(screen.queryByRole('dialog', { name: '重新开始？' })).not.toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: '本局结束' })).toBeInTheDocument()
  })
})
