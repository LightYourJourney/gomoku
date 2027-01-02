import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyMove, createGame, resign } from '../../core/game'
import type { GameState } from '../../core/game'
import { BLACK, WHITE, type Point } from '../../core/types'
import { RESULT_PAUSE_MS } from '../../lib/motion'
import type { StoneSound } from '../../lib/sound'
import { useNavigationStore } from '../../store/navigationStore'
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

it('恢复探索分支时说明来源是原库编号，不指向当前设备的同号棋谱', () => {
  useGameStore.getState().restore({
    schemaVersion: 3, mode: 'pvp', firstPlayer: BLACK, humanColor: BLACK,
    moves: [{ x: 7, y: 7 }], difficulty: 'easy', resignedBy: null,
    branch: { sourceSeq: 42, sourceContentKey: 'old-source', sourceMoves: 9, cursor: 1 },
  })
  const view = render(<BattleScreen sound={sound} />)
  try {
    expect(screen.getByTestId('branch-banner')).toHaveTextContent('原库编号 #42')
  } finally {
    view.unmount()
    useGameStore.getState().newGame({ mode: 'pvp' })
  }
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

  it('认输没有五子可圈，不敲那五下', () => {
    setup()

    setGame(resign(createGame(), BLACK))

    expect(sound.win).not.toHaveBeenCalled()
    expect(sound.lose).not.toHaveBeenCalled()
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
    vi.useFakeTimers()
    try {
      const won = wonByBlack()
      setup(won)
      fireEvent.click(screen.getByRole('button', { name: '看看棋盘' }))

      act(() => {
        useGameStore.setState({ game: createGame() })
      })
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      setGame(wonByBlack())
      act(() => vi.advanceTimersByTime(RESULT_PAUSE_MS))

      expect(screen.getByRole('dialog', { name: '本局结束' })).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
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
  it('确认框开着时对局结束：确认框当场收掉，之后只剩结果弹窗', () => {
    vi.useFakeTimers()
    try {
      const playing = applyMove(createGame(), { x: 7, y: 7 })
      if (!playing.ok) throw new Error('构造局面失败')
      setup(playing.state)

      fireEvent.click(screen.getByRole('button', { name: '重新开始' }))
      expect(screen.getByRole('dialog', { name: '重新开始？' })).toBeInTheDocument()

      setGame(wonByBlack())
      expect(screen.queryByRole('dialog', { name: '重新开始？' })).not.toBeInTheDocument()

      act(() => vi.advanceTimersByTime(RESULT_PAUSE_MS))
      expect(screen.getByRole('dialog', { name: '本局结束' })).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })
})

/*
 * 第九轮（所有者定）：五颗子先一颗颗圈出来，约 0.7 秒后才说谁赢了。弹窗、状态条、读屏、工具栏一起等，
 * 不许有哪一处先把结果说出来。
 */
describe('BattleScreen —— 先看五子连成，再出结果', () => {
  beforeEach(() => {
    resetStores()
    vi.useFakeTimers()
    return () => vi.useRealTimers()
  })
  const dialog = () => screen.queryByRole('dialog', { name: '本局结束' })
  const pill = () => screen.getByTestId('status-pill')
  const announcer = () => screen.getByTestId('board-announcer')
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms))

  it('圈的时候只说「连成五子」，到点才一起说结果', () => {
    setup()
    act(() => useGameStore.setState({ recordSaveState: 'saved', recordedSeq: 7 }))
    setGame(wonByBlack())

    wait(RESULT_PAUSE_MS - 1)
    expect(dialog()).not.toBeInTheDocument()
    expect(pill()).toHaveTextContent('连成五子')
    expect(announcer()).toHaveTextContent('连成五子，共 9 手')
    expect(screen.getByRole('button', { name: '求提示' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: '复盘这一局' })).not.toBeInTheDocument()
    expect(screen.queryByText(/你赢了/)).not.toBeInTheDocument()

    wait(1)
    expect(dialog()).toBeInTheDocument()
    expect(pill()).toHaveTextContent('你赢了')
    expect(announcer()).toHaveTextContent('你赢了，共 9 手')
  })

  it.each([
    ['认输', () => resign(gameOf(TWO_MOVES), BLACK)],
    ['和棋', (): GameState => ({ ...createGame(), status: 'draw' })],
  ])('%s：没有五子可看，马上出结果', (_name, ended) => {
    setup(gameOf(TWO_MOVES))
    setGame(ended())

    expect(dialog()).toBeInTheDocument()
  })

  it('等的时候悔棋：不再弹；重新连成五子，照样先圈再说', () => {
    setup()
    setGame(wonByBlack())
    wait(RESULT_PAUSE_MS / 2)
    setGame(gameOf(TWO_MOVES))
    wait(RESULT_PAUSE_MS)
    expect(dialog()).not.toBeInTheDocument()
    expect(pill()).toHaveTextContent('轮到你落子')

    setGame(wonByBlack())
    wait(RESULT_PAUSE_MS - 1)
    expect(dialog()).not.toBeInTheDocument()
    wait(1)
    expect(dialog()).toBeInTheDocument()
  })

  it('等的时候去了别的页再回来：直接是结果，不从头再等', () => {
    const first = setup()
    setGame(wonByBlack())
    first.unmount()
    render(<BattleScreen sound={sound} />)

    expect(dialog()).toBeInTheDocument()
  })
})

// ── 第六轮新接线 ─────────────────────────────────────────────────────

/** 依次落子（黑先）得到的局面。 */
function gameOf(points: readonly Point[]): GameState {
  let state = createGame()
  for (const point of points) {
    const result = applyMove(state, point)
    if (!result.ok) throw new Error(`落子失败：${point.x},${point.y}`)
    state = result.state
  }
  return state
}

/** 一黑一白两手：人机、人执黑时轮到玩家，且悔得了。 */
const TWO_MOVES = [
  { x: 7, y: 7 },
  { x: 8, y: 8 },
]

/** 这一组用例共用的初始状态：没有存档结果、没有 AI 错误、没有提示。 */
function resetStores(): void {
  useSettingsStore.setState({ soundEnabled: true, battleIntroSeen: true })
  useGameStore.setState({
    recordSaveState: 'idle',
    recordedSeq: null,
    aiError: null,
    aiInfo: null,
    aiThinking: false,
    hint: null,
    hintUrgency: null,
    hintConfidence: null,
    hintThinking: false,
    hintError: null,
  })
  act(() => useNavigationStore.getState().navigate({ page: 'battle' }, { replace: true }))
}

/** 按局面与存档结果摆好终局，渲染对战页。 */
function renderEnded(options: {
  game?: GameState
  mode?: 'pve' | 'pvp'
  humanColor?: typeof BLACK | typeof WHITE
  save?: 'idle' | 'saving' | 'saved' | 'session' | 'failed' | 'absent'
  seq?: number | null
}) {
  resetStores()
  useGameStore.setState({
    game: options.game ?? wonByBlack(),
    mode: options.mode ?? 'pve',
    humanColor: options.humanColor ?? BLACK,
    recordSaveState: options.save ?? 'saved',
    recordedSeq: options.seq === undefined ? 7 : options.seq,
  })
  return render(<BattleScreen sound={sound} />)
}

// 主按钮 = 带 `bg-accent` 这一整个类名（次要按钮的 `aria-pressed:bg-accent-soft` 不算）
const isPrimary = (el: HTMLElement) => el.className.split(' ').includes('bg-accent')
const dialogButton = (name: string) => within(screen.getByRole('dialog', { name: '本局结束' })).getByRole('button', { name })
const queryDialogButton = (name: string) =>
  within(screen.getByRole('dialog', { name: '本局结束' })).queryByRole('button', { name })

/*
 * 评审 #1：AI 执黑、空盘、引擎报错、点「知道了」之后 `aiError` 为空，但 AI 仍欠着一手。
 * 「重试」只长在 AI 面板里；面板原先靠 `hasMoves || aiThinking || aiError !== null` 显示，
 * 三个条件此刻都假——重试入口消失，对局彻底卡死。
 */
describe('BattleScreen —— AI 先手出错之后重试入口不消失', () => {
  beforeEach(resetStores)

  it('AI 执黑、引擎报错：面板在，重试在；点「知道了」之后重试仍在', () => {
    useGameStore.setState({ game: createGame(), mode: 'pve', humanColor: WHITE, aiError: '引擎没有响应' })
    render(<BattleScreen sound={sound} />)
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '知道了' }))

    expect(useGameStore.getState().aiError).toBeNull()
    expect(screen.getByRole('heading', { name: 'AI 引擎' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument()
  })

  it('点「重试」交给 store 的 retryAiMove', () => {
    const retryAiMove = vi.fn()
    const original = useGameStore.getState().retryAiMove
    useGameStore.setState({ game: createGame(), mode: 'pve', humanColor: WHITE, aiError: null, retryAiMove })
    try {
      render(<BattleScreen sound={sound} />)
      fireEvent.click(screen.getByRole('button', { name: '重试' }))
      expect(retryAiMove).toHaveBeenCalledTimes(1)
    } finally {
      useGameStore.setState({ retryAiMove: original })
    }
  })
})

/*
 * F25：空盘时「AI 引擎」「棋谱」两块面板都只有一句空话，不出；有落子才出。
 * 例外：AI 先手正在想、或出了错，面板要在（里面有「正在分析」与重试）。
 */
describe('BattleScreen —— 空盘不出引擎与棋谱面板', () => {
  beforeEach(resetStores)
  const aiPanel = () => screen.queryByRole('heading', { name: 'AI 引擎' })
  const movePanel = () => screen.queryByRole('heading', { name: '棋谱' })

  it('人机、空盘：两块都不出', () => {
    setup()
    expect(aiPanel()).not.toBeInTheDocument()
    expect(movePanel()).not.toBeInTheDocument()
  })

  it('落下第一手之后两块都出', () => {
    setup()
    setGame(gameOf([{ x: 7, y: 7 }]))
    expect(aiPanel()).toBeInTheDocument()
    expect(movePanel()).toBeInTheDocument()
  })

  it('空盘但 AI 先手正在想：引擎面板出，棋谱仍不出', () => {
    setup()
    act(() => useGameStore.setState({ humanColor: WHITE, aiThinking: true }))
    expect(aiPanel()).toBeInTheDocument()
    expect(movePanel()).not.toBeInTheDocument()
  })

  it('本地双人没有 AI 面板，但有落子就有棋谱', () => {
    useGameStore.setState({ game: gameOf([{ x: 7, y: 7 }]), mode: 'pvp', humanColor: BLACK })
    render(<BattleScreen sound={sound} />)
    expect(aiPanel()).not.toBeInTheDocument()
    expect(movePanel()).toBeInTheDocument()
  })
})

/*
 * F3：终局弹窗的「复盘这一局」。有可能复盘（正在入库，或已有入库编号）就一直在，入库完才启用；
 * 最终没存上、不在库里、或刷新恢复出的终局（知道在库里却不知道编号）就没有。
 */
describe('BattleScreen —— 终局弹窗的复盘按钮', () => {
  it.each([
    ['saved', 7],
    ['session', 3],
  ] as const)('存档 %s 且有入库编号：有，且可点', (save, seq) => {
    renderEnded({ save, seq })
    expect(dialogButton('复盘这一局')).toBeEnabled()
  })

  it('存档 saving：按钮已经在，只是禁用（不等存完才冒出来）', () => {
    renderEnded({ save: 'saving', seq: null })
    expect(dialogButton('复盘这一局')).toBeDisabled()
  })

  it.each(['failed', 'absent', 'idle'] as const)('存档 %s：没有', (save) => {
    renderEnded({ save, seq: null })
    expect(queryDialogButton('复盘这一局')).not.toBeInTheDocument()
  })

  it('刷新恢复出的终局（存档状态 saved，但不知道编号）：没有，而不是给一颗打不开的键', () => {
    renderEnded({ save: 'saved', seq: null })
    expect(queryDialogButton('复盘这一局')).not.toBeInTheDocument()
  })

  it('重新入库（saving）时旧编号不算数：按钮禁用，不指向会被替换掉的那条', () => {
    renderEnded({ save: 'saving', seq: 7 })
    expect(dialogButton('复盘这一局')).toBeDisabled()
  })

  it('点「复盘这一局」：去 /review/<编号>', () => {
    renderEnded({ save: 'saved', seq: 7 })
    fireEvent.click(dialogButton('复盘这一局'))
    expect(useNavigationStore.getState().route).toEqual({ page: 'review', sub: { kind: 'record', seq: 7 } })
  })

  /*
   * 评审 #4：`onReview` 先 `dismissResult()` 再 `navigate`。少了前一步，从复盘页回来对战页重新挂载，
   * 「已关掉」没记下，终局弹窗又盖住棋盘。
   */
  it('去复盘之前先记下「弹窗已关」：回到对战页不再自动弹出', () => {
    const first = renderEnded({ save: 'saved', seq: 7 })
    fireEvent.click(dialogButton('复盘这一局'))
    expect(isResultDismissedNow()).toBe(true)

    first.unmount()
    render(<BattleScreen sound={sound} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('存档状态变化时，弹窗里的按钮不重新挂载、主次不变：saving → saved', () => {
    renderEnded({ save: 'saving', seq: null, humanColor: WHITE }) // 玩家执白、黑棋赢：输给 AI
    const review = dialogButton('复盘这一局')
    const restart = dialogButton('再来一局')
    restart.focus()
    expect(isPrimary(review)).toBe(true)

    act(() => useGameStore.setState({ recordSaveState: 'saved', recordedSeq: 7 }))

    expect(dialogButton('复盘这一局')).toBe(review)
    expect(dialogButton('再来一局')).toBe(restart)
    expect(review).toBeEnabled()
    expect(isPrimary(review)).toBe(true)
    expect(document.activeElement).toBe(restart)
  })

  it('saving → failed：复盘键去掉，另两颗还是原来的节点', () => {
    renderEnded({ save: 'saving', seq: null })
    const close = dialogButton('看看棋盘')
    const restart = dialogButton('再来一局')

    act(() => useGameStore.setState({ recordSaveState: 'failed' }))

    expect(queryDialogButton('复盘这一局')).not.toBeInTheDocument()
    expect(dialogButton('看看棋盘')).toBe(close)
    expect(dialogButton('再来一局')).toBe(restart)
  })
})

function isResultDismissedNow(): boolean {
  const { game, resultDismissedFor } = useGameStore.getState()
  return resultDismissedFor === game
}

/*
 * F3 的主次（所有者定）：人机输给 AI 时「复盘这一局」是主按钮、「再来一局」退为常规；
 * 赢了、和棋、双人模式都是「再来一局」为主。
 */
describe('BattleScreen —— 终局主按钮', () => {
  it('人机、玩家输（对手连成五子）：复盘为主', () => {
    renderEnded({ humanColor: WHITE })
    expect(isPrimary(dialogButton('复盘这一局'))).toBe(true)
    expect(isPrimary(dialogButton('再来一局'))).toBe(false)
  })

  it('人机、玩家认输也是输：复盘为主', () => {
    renderEnded({ game: resign(gameOf(TWO_MOVES), BLACK), humanColor: BLACK })
    expect(isPrimary(dialogButton('复盘这一局'))).toBe(true)
  })

  it('人机、玩家赢：再来一局为主', () => {
    renderEnded({ humanColor: BLACK })
    expect(isPrimary(dialogButton('再来一局'))).toBe(true)
    expect(isPrimary(dialogButton('复盘这一局'))).toBe(false)
  })

  it('人机、和棋：再来一局为主', () => {
    renderEnded({ game: { ...createGame(), status: 'draw' }, humanColor: BLACK })
    expect(isPrimary(dialogButton('再来一局'))).toBe(true)
  })

  it('本地双人：不论谁赢，再来一局为主', () => {
    renderEnded({ mode: 'pvp', humanColor: WHITE }) // 黑棋赢；`humanColor` 在双人里没有意义
    expect(isPrimary(dialogButton('再来一局'))).toBe(true)
    expect(isPrimary(dialogButton('复盘这一局'))).toBe(false)
  })
})

/*
 * F14：新手引导只在第一次打开、棋盘为空时出现；落下第一颗子之后永不再出现。
 */
describe('BattleScreen —— 新手引导', () => {
  let originalMark: () => void
  beforeEach(() => {
    resetStores()
    originalMark = useSettingsStore.getState().markBattleIntroSeen
  })
  afterEach(() => {
    useSettingsStore.setState({ markBattleIntroSeen: originalMark, battleIntroSeen: true })
  })

  it('没看过 + 空盘：出现在右栏「本局」里，「去教学」去教学页', () => {
    useSettingsStore.setState({ battleIntroSeen: false })
    setup()

    const intro = screen.getByTestId('match-intro')
    expect(within(intro).getByText(/黑先，横、竖、斜任一方向连成五子即胜/)).toBeInTheDocument()
    fireEvent.click(within(intro).getByRole('button', { name: '去教学' }))
    expect(useNavigationStore.getState().route).toEqual({ page: 'learn', lesson: null })
  })

  it('提示面板的空状态不再放引导：只剩「求提示」那两句，整页只有一颗「去教学」', () => {
    useSettingsStore.setState({ battleIntroSeen: false })
    setup()

    expect(screen.getAllByRole('button', { name: '去教学' })).toHaveLength(1)
    const hintHeading = screen.getByRole('heading', { name: 'AI 提示' })
    expect(within(hintHeading.closest('section')!).queryByText(/连成五子即胜/)).not.toBeInTheDocument()
    expect(within(hintHeading.closest('section')!).getByText(/不会替你落子/)).toBeInTheDocument()
  })

  it('看过了：空盘也不出现', () => {
    useSettingsStore.setState({ battleIntroSeen: true })
    setup()
    expect(screen.queryByRole('button', { name: '去教学' })).not.toBeInTheDocument()
  })

  it('没看过但棋盘已有落子：不出现', () => {
    useSettingsStore.setState({ battleIntroSeen: false })
    setup(gameOf([{ x: 7, y: 7 }]))
    expect(screen.queryByRole('button', { name: '去教学' })).not.toBeInTheDocument()
  })

  it('空盘不记；落下第一颗子之后记一次，且不再出现', () => {
    const mark = vi.fn()
    useSettingsStore.setState({ battleIntroSeen: false, markBattleIntroSeen: mark })
    setup()
    expect(mark).not.toHaveBeenCalled()

    setGame(gameOf([{ x: 7, y: 7 }]))

    expect(mark).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: '去教学' })).not.toBeInTheDocument()
  })

  it('已经看过：落子不再写偏好', () => {
    const mark = vi.fn()
    useSettingsStore.setState({ battleIntroSeen: true, markBattleIntroSeen: mark })
    setup()
    setGame(gameOf([{ x: 7, y: 7 }]))
    expect(mark).not.toHaveBeenCalled()
  })

  it('真实的 markBattleIntroSeen：落子之后偏好变成已看过', () => {
    useSettingsStore.setState({ battleIntroSeen: false })
    setup()
    setGame(gameOf([{ x: 7, y: 7 }]))
    expect(useSettingsStore.getState().battleIntroSeen).toBe(true)
  })
})

/*
 * F23：焦点在棋盘上时 H 求提示、U 悔棋。「按不按得了」与工具栏上那两颗键同一个判断：
 * 轮到 AI、提示正在算、没有可悔的手时都不生效。
 */
describe('BattleScreen —— 棋盘快捷键的门控', () => {
  const requestHint = vi.fn()
  const undoMove = vi.fn()
  let originals: { requestHint: () => void; undoMove: () => void }

  beforeEach(() => {
    resetStores()
    requestHint.mockClear()
    undoMove.mockClear()
    originals = { requestHint: useGameStore.getState().requestHint, undoMove: useGameStore.getState().undoMove }
    useGameStore.setState({ requestHint, undoMove })
  })
  afterEach(() => {
    useGameStore.setState(originals)
  })

  const press = (key: string) => fireEvent.keyDown(screen.getByTestId('intersection-7-7'), { key })

  it('轮到自己、没在算提示：H 求提示', () => {
    setup()
    press('h')
    expect(requestHint).toHaveBeenCalledTimes(1)
  })

  it('提示正在算：H 不再发第二个请求', () => {
    setup()
    act(() => useGameStore.setState({ hintThinking: true }))
    press('h')
    expect(requestHint).not.toHaveBeenCalled()
  })

  it('轮到 AI：H、U 都不生效', () => {
    useGameStore.setState({ game: gameOf([{ x: 7, y: 7 }]), mode: 'pve', humanColor: BLACK, aiThinking: true })
    render(<BattleScreen sound={sound} />)
    press('h')
    press('u')
    expect(requestHint).not.toHaveBeenCalled()
    expect(undoMove).not.toHaveBeenCalled()
  })

  it('没有可悔的手（空盘）：U 不生效', () => {
    setup()
    press('u')
    expect(undoMove).not.toHaveBeenCalled()
  })

  it('有可悔的手：U 悔棋', () => {
    setup(gameOf(TWO_MOVES))
    press('u')
    expect(undoMove).toHaveBeenCalledTimes(1)
  })

  it('按住不放只算一下', () => {
    setup(gameOf(TWO_MOVES))
    press('u')
    fireEvent.keyDown(screen.getByTestId('intersection-7-7'), { key: 'u', repeat: true })
    expect(undoMove).toHaveBeenCalledTimes(1)
  })
})

/*
 * 评审 #13：横屏时操作栏钉在右列第三行，靠的是它自己的类名（`ControlBar` 的 `className`），
 * 不是中列容器上 `[&>[role=group]]` 这类够得着任何 `role=group` 子元素的结构选择器。
 */
describe('BattleScreen —— 横屏操作栏的定位', () => {
  it('操作栏自带定位类，中列容器上没有按 role 找子元素的选择器', () => {
    resetStores()
    setup()

    const bar = screen.getByRole('group', { name: '对局操作' })
    expect(bar.className).toContain('phone-landscape:row-start-3')
    expect(screen.getByTestId('battle-center-column').className).not.toContain('role=group')
  })
})


/*
 * F15（D4）：空盘时右栏上方是「本局」——对手、执子、难度一句话（只读）；首访引导住在里面。
 * 「本局」本身空盘总显示、落子后消失；引导的显示条件仍由 `battleIntroSeen` 管（上面「新手引导」那组）。
 */
describe('BattleScreen —— 右栏「本局」（F15）', () => {
  beforeEach(resetStores)

  it('空盘总显示（引导看过也在），只读信息与设置同源', () => {
    useGameStore.setState({ difficulty: 'hard' })
    setup()

    const intro = screen.getByTestId('match-intro')
    expect(within(intro).getByRole('heading', { name: '本局' })).toBeInTheDocument()
    expect(screen.getByTestId('match-intro-opponent')).toHaveTextContent('AI · 高级')
    expect(screen.getByTestId('match-intro-color')).toHaveTextContent('你执黑先行')
    // 设置面板里的那一句（窄档并在右栏底部）与这里是同一句
    expect(screen.getByTestId('match-intro-feel').textContent).toBe(screen.getByTestId('difficulty-feel').textContent)
    expect(within(intro).queryByRole('button', { name: '去教学' })).not.toBeInTheDocument()
  })

  it('玩家执白、本地双人：执子与对手跟着变', () => {
    // `setup()` 会把执子重置成黑，这里自己设
    useGameStore.setState({ game: createGame(), mode: 'pve', humanColor: WHITE, difficulty: 'easy' })
    const first = render(<BattleScreen sound={sound} />)
    expect(screen.getByTestId('match-intro-color')).toHaveTextContent('你执白后行')
    first.unmount()

    useGameStore.setState({ game: createGame(), mode: 'pvp', humanColor: BLACK })
    render(<BattleScreen sound={sound} />)
    expect(screen.getByTestId('match-intro-opponent')).toHaveTextContent('本地双人')
    expect(screen.queryByTestId('match-intro-feel')).not.toBeInTheDocument()
  })

  it('落下第一手之后消失', () => {
    setup()
    expect(screen.getByTestId('match-intro')).toBeInTheDocument()

    setGame(gameOf([{ x: 7, y: 7 }]))

    expect(screen.queryByTestId('match-intro')).not.toBeInTheDocument()
  })

  it('排在「AI 提示」之前（右栏上方）', () => {
    setup()

    const intro = screen.getByTestId('match-intro')
    const hint = screen.getByRole('heading', { name: 'AI 提示' })
    expect(Boolean(intro.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
  })
})

/* F8（D4）：状态条右端常驻的「?」，点开是规则、快捷键与「去教学」。 */
describe('BattleScreen —— 状态条的「规则与快捷键」（F8）', () => {
  beforeEach(resetStores)

  it('「?」在「对局状态」条里，有落子时也在', () => {
    setup(gameOf(TWO_MOVES))

    const bar = screen.getByRole('region', { name: '对局状态' })
    expect(within(bar).getByRole('button', { name: '规则与快捷键' })).toBeInTheDocument()
  })

  it('点开后「去教学」去教学页', () => {
    setup(gameOf(TWO_MOVES))

    fireEvent.click(screen.getByRole('button', { name: '规则与快捷键' }))
    fireEvent.click(screen.getByRole('button', { name: '去教学' }))

    expect(useNavigationStore.getState().route).toEqual({ page: 'learn', lesson: null })
  })
})

/* F18（D2）：主区域第一个 Tab 停靠点是「跳到棋盘」，回车把焦点交给棋盘。 */
describe('BattleScreen —— 跳到棋盘（F18）', () => {
  beforeEach(resetStores)

  it('是 main 里 DOM 上第一个可聚焦元素，平时在视口上方之外（不是 1×1 的 sr-only），聚焦时才落进视口', () => {
    setup()

    const main = screen.getByRole('main')
    const first = main.querySelector<HTMLElement>('a[href], button, [tabindex="0"]')!
    expect(first).toBe(screen.getByRole('link', { name: '跳到棋盘' }))
    // jsdom 不解析样式表，断的是类名；真实位置由 e2e 量
    expect(first.className.split(/\s+/)).toContain('fixed')
    expect(first.className).toContain('-translate-y-[300%]')
    expect(first.className).toContain('focus:translate-y-0')
    expect(first.className.split(/\s+/)).not.toContain('sr-only')
  })

  it('回车（点击）把焦点交给棋盘的那个 Tab 停靠点，且不改地址', () => {
    setup()
    const before = window.location.href

    const link = screen.getByRole('link', { name: '跳到棋盘' })
    link.focus()
    fireEvent.click(link)

    const stop = document.activeElement as HTMLElement
    expect(stop.getAttribute('role')).toBe('gridcell')
    expect(stop.getAttribute('tabindex')).toBe('0')
    expect(screen.getByTestId('board')).toContainElement(stop)
    expect(window.location.href).toBe(before)
  })

  /*
   * 棋盘不可落子时没有 tabindex=0 的格子（`Board` 只在可交互时给），点它什么也交不出去——是条死链，不渲染。
   */
  it('终局：不渲染', () => {
    setup(wonByBlack())
    expect(screen.queryByRole('link', { name: '跳到棋盘' })).not.toBeInTheDocument()
  })

  it('AI 思考中：不渲染；思考完回到可落子时又出现', () => {
    setup()
    expect(screen.getByRole('link', { name: '跳到棋盘' })).toBeInTheDocument()

    act(() => useGameStore.setState({ aiThinking: true }))
    expect(screen.queryByRole('link', { name: '跳到棋盘' })).not.toBeInTheDocument()

    act(() => useGameStore.setState({ aiThinking: false }))
    expect(screen.getByRole('link', { name: '跳到棋盘' })).toBeInTheDocument()
  })

  it('DOM 次序不变：它只是在最前面多了一个，其余照旧（状态条仍在棋盘之前）', () => {
    setup()

    const bar = screen.getByRole('region', { name: '对局状态' })
    const board = screen.getByTestId('board')
    expect(Boolean(bar.compareDocumentPosition(board) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
  })
})

/* F20：设置区已经在视口里时，工具栏的「跳到对局设置」没有意义。 */
describe('BattleScreen —— 设置区可见时隐藏「跳到对局设置」（F20）', () => {
  type Callback = (entries: Array<{ isIntersecting: boolean; intersectionRatio: number }>) => void
  let callbacks: Callback[]
  const original = globalThis.IntersectionObserver

  beforeEach(() => {
    resetStores()
    callbacks = []
    class FakeObserver {
      constructor(callback: Callback) {
        callbacks.push(callback)
      }
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    globalThis.IntersectionObserver = FakeObserver as unknown as typeof IntersectionObserver
  })
  afterEach(() => {
    globalThis.IntersectionObserver = original
  })

  const jump = () => screen.queryByRole('button', { name: '跳到对局设置' })

  it('设置区不可见（或还没报告）：键照旧在', () => {
    setup()
    expect(jump()).toBeInTheDocument()

    act(() => callbacks.forEach((cb) => cb([{ isIntersecting: false, intersectionRatio: 0 }])))
    expect(jump()).toBeInTheDocument()
  })

  it('设置区进入视口：键隐藏；滚出去又回来', () => {
    setup()

    act(() => callbacks.forEach((cb) => cb([{ isIntersecting: true, intersectionRatio: 1 }])))
    expect(jump()).not.toBeInTheDocument()

    act(() => callbacks.forEach((cb) => cb([{ isIntersecting: false, intersectionRatio: 0 }])))
    expect(jump()).toBeInTheDocument()
  })

  it('只露出一小部分不算可见', () => {
    setup()

    act(() => callbacks.forEach((cb) => cb([{ isIntersecting: true, intersectionRatio: 0.4 }])))
    expect(jump()).toBeInTheDocument()
  })

  it('没有 IntersectionObserver（jsdom、老浏览器）：退回「显示」', () => {
    // @ts-expect-error 模拟环境里没有这个全局
    delete globalThis.IntersectionObserver
    setup()

    expect(jump()).toBeInTheDocument()
  })
})

/* F21：单栏布局右栏不再 `flex-1`，底部不留空白。 */
describe('BattleScreen —— 单栏右栏不撑满（F21）', () => {
  it('右栏 aside 没有 flex-1', () => {
    resetStores()
    const { container } = setup()

    expect(container.querySelector('aside')!.className.split(/\s+/)).not.toContain('flex-1')
  })
})

/* F6：手机横屏右列第二行，在提示摘要之外再放 AI 这一手的那一句；其他布局不出。 */
describe('BattleScreen —— 横屏右列的 AI 那一句（F6）', () => {
  // 白方 H8 I8 J8 连成活三：AI 这一手（J8）做成了活三
  const AI_THREE = [
    { x: 0, y: 0 }, { x: 7, y: 7 },
    { x: 0, y: 2 }, { x: 8, y: 7 },
    { x: 0, y: 4 }, { x: 9, y: 7 },
  ]
  const info = {
    depth: 4, nodes: 100, elapsedMs: 20, score: 0, confidence: 'complete' as const, reason: 'search' as const,
    move: { x: 9, y: 7 },
  }

  beforeEach(resetStores)

  it('有可说的：只在手机横屏显示（hidden + phone-landscape:block），落在右列第二行', async () => {
    useGameStore.setState({ aiInfo: info })
    setup(gameOf(AI_THREE))

    const line = await screen.findByTestId('landscape-ai-move')
    expect(line).toHaveTextContent('这一手做成了活三。')
    expect(line.className.split(/\s+/)).toContain('hidden')
    expect(line.className).toContain('phone-landscape:block')
    expect(line.parentElement!.className).toContain('phone-landscape:row-start-2')
  })

  it('没有可说的（没有 aiInfo、或这一手没有棋型）：不占位', () => {
    setup(gameOf(AI_THREE))
    expect(screen.queryByTestId('landscape-ai-move')).not.toBeInTheDocument()
    expect(screen.queryByTestId('hint-summary')).not.toBeInTheDocument()
  })

  it('棋型分析那个分块没下来：不说这一句，其余照常', async () => {
    const load = vi.fn(() => Promise.reject(new Error('分块没下来')))
    vi.resetModules()
    vi.doMock('./aiMoveShape', load)
    useGameStore.setState({ aiInfo: info })
    setup(gameOf(AI_THREE))

    await vi.waitFor(() => expect(load).toHaveBeenCalled())
    await act(async () => {})
    expect(screen.queryByTestId('landscape-ai-move')).not.toBeInTheDocument()
    expect(screen.getByTestId('board')).toBeInTheDocument()

    vi.doUnmock('./aiMoveShape')
    vi.resetModules()
  })

  /* 与 `AiPanel` 默认层一致：思考中那里说的是「AI 正在分析局面…」，这一句不能还停在上一手 */
  it('AI 思考中：不出（那句说的是上一手）', async () => {
    useGameStore.setState({ aiInfo: info })
    setup(gameOf(AI_THREE))
    expect(await screen.findByTestId('landscape-ai-move')).toBeInTheDocument()

    act(() => useGameStore.setState({ aiThinking: true }))
    expect(screen.queryByTestId('landscape-ai-move')).not.toBeInTheDocument()
  })

  /* 第八轮（所有者定，L-20）：两处一致——右栏出错时照样留着上一手，这一句也留着 */
  it('AI 出错：照旧显示上一手那一句', async () => {
    useGameStore.setState({ aiInfo: info })
    setup(gameOf(AI_THREE))

    act(() => useGameStore.setState({ aiError: '引擎出错了' }))
    expect(await screen.findByTestId('landscape-ai-move')).toHaveTextContent('这一手做成了活三。')
  })

  it('与提示摘要同在第二行：摘要照旧在，不因此换位', async () => {
    useGameStore.setState({
      aiInfo: info,
      hint: [{ move: { x: 3, y: 3 }, score: 100, attack: 'none', defense: 'none' }],
      hintUrgency: 'normal',
      hintConfidence: 'complete',
    })
    setup(gameOf(AI_THREE))

    const line = await screen.findByTestId('landscape-ai-move')
    const summary = screen.getByTestId('hint-summary')
    expect(line.parentElement).toBe(summary.parentElement)
  })
})

/* F2（D5）：终局后工具栏里「求提示」那一格换成「复盘这一局」，行为与弹窗里那颗完全一样。 */
describe('BattleScreen —— 终局后工具栏的复盘入口（F2）', () => {
  const toolbar = () => within(screen.getByRole('group', { name: '对局操作' }))

  it('输给 AI、已入库：工具栏里是主按钮「复盘这一局」，求提示不在；点它与弹窗里那颗去同一个复盘', () => {
    renderEnded({ humanColor: WHITE, save: 'saved', seq: 7 })

    expect(toolbar().queryByRole('button', { name: '求提示' })).not.toBeInTheDocument()
    const review = toolbar().getByRole('button', { name: '复盘这一局' })
    expect(isPrimary(review)).toBe(true)

    fireEvent.click(review)
    expect(useNavigationStore.getState().route).toEqual({ page: 'review', sub: { kind: 'record', seq: 7 } })
    expect(isResultDismissedNow()).toBe(true)
  })

  it('赢了、双人：是常规键', () => {
    const first = renderEnded({ humanColor: BLACK, save: 'saved', seq: 7 })
    expect(isPrimary(toolbar().getByRole('button', { name: '复盘这一局' }))).toBe(false)
    first.unmount()

    renderEnded({ mode: 'pvp', save: 'saved', seq: 7 })
    expect(isPrimary(toolbar().getByRole('button', { name: '复盘这一局' }))).toBe(false)
  })

  it('存档中：禁用；存完变可用', () => {
    renderEnded({ humanColor: WHITE, save: 'saving', seq: null })
    expect(toolbar().getByRole('button', { name: '复盘这一局' })).toBeDisabled()

    act(() => useGameStore.setState({ recordSaveState: 'saved', recordedSeq: 7 }))
    expect(toolbar().getByRole('button', { name: '复盘这一局' })).toBeEnabled()
  })

  it('存档失败、没有可复盘的局：仍是禁用的「求提示」', () => {
    renderEnded({ humanColor: WHITE, save: 'failed', seq: null })

    expect(toolbar().queryByRole('button', { name: '复盘这一局' })).not.toBeInTheDocument()
    expect(toolbar().getByRole('button', { name: '求提示' })).toBeDisabled()
  })

  it('关掉终局弹窗之后，工具栏里的复盘入口还在（F2 的初衷）', () => {
    renderEnded({ humanColor: WHITE, save: 'saved', seq: 7 })
    fireEvent.click(dialogButton('看看棋盘'))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(toolbar().getByRole('button', { name: '复盘这一局' })).toBeEnabled()
  })

  it('进行中：工具栏里没有复盘键', () => {
    resetStores()
    setup(gameOf(TWO_MOVES))

    expect(toolbar().queryByRole('button', { name: '复盘这一局' })).not.toBeInTheDocument()
    expect(toolbar().getByRole('button', { name: '求提示' })).toBeEnabled()
  })
})

/* F3 接线：终局后提示面板空状态不再教求提示。 */
/*
 * 终局且没有候选时，「AI 提示」整块不出（F3 接线）：终局后求提示已换成复盘，面板只剩一个教求提示的空状态（第七轮整合时发现）。
 * 因此 `HintPanel` 没有 `gameOver` 这个入参：每条结束对局的路径都先清空提示，传进去恒为假。
 */
describe('BattleScreen —— 终局时的 AI 提示面板', () => {
  it('终局、没有候选：不出「AI 提示」', () => {
    renderEnded({ save: 'saved', seq: 7 })
    expect(screen.queryByRole('heading', { name: 'AI 提示' })).not.toBeInTheDocument()
  })

  it('对局中：照常有「AI 提示」', () => {
    resetStores()
    useGameStore.setState({ mode: 'pvp' })
    act(() => useGameStore.getState().newGame())
    render(<BattleScreen sound={sound} />)
    expect(screen.getByRole('heading', { name: 'AI 提示' })).toBeInTheDocument()
  })
})

/*
 * 终局弹窗里「想重下哪一步可以悔棋……换成新的结果」只在真的成立时说：
 * 有入库编号（同「复盘这一局」`ready` 的条件）且此刻悔得了棋。
 */
describe('BattleScreen —— 终局弹窗的悔棋说明', () => {
  const NOTE = '想重下哪一步可以悔棋，再下完时棋谱库里这一局会换成新的结果。'

  it.each(['saved', 'session'] as const)('有入库编号（%s）且悔得了棋：显示', (save) => {
    renderEnded({ save, seq: 7 })
    expect(screen.getByRole('dialog', { name: '本局结束' })).toHaveTextContent(NOTE)
  })

  it('刷新恢复出的终局（存档状态 saved 但没有编号）：不显示——悔棋重下会多出一条而不是替换', () => {
    renderEnded({ save: 'saved', seq: null })
    expect(screen.getByRole('dialog', { name: '本局结束' })).not.toHaveTextContent('想重下哪一步')
  })

  it('悔不了棋（执白、AI 只走了第一手你就认输）：不显示', () => {
    renderEnded({
      game: resign(gameOf([{ x: 7, y: 7 }]), WHITE),
      humanColor: WHITE,
      save: 'saved',
      seq: 7,
    })
    // 前提：这局确实悔不了
    expect(screen.getByRole('button', { name: '悔棋' })).toBeDisabled()
    expect(screen.getByRole('dialog', { name: '本局结束' })).not.toHaveTextContent('想重下哪一步')
  })

  it.each(['saving', 'failed', 'absent', 'idle'] as const)('存档 %s：不显示', (save) => {
    renderEnded({ save, seq: save === 'saving' ? 7 : null })
    expect(screen.getByRole('dialog', { name: '本局结束' })).not.toHaveTextContent('想重下哪一步')
  })
})
