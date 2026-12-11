import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyMove, createGame, resign } from '../../core/game'
import type { GameState } from '../../core/game'
import { BLACK, WHITE, type Point } from '../../core/types'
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

  it('没看过 + 空盘：出现，「去教学」去教学页', () => {
    useSettingsStore.setState({ battleIntroSeen: false })
    setup()

    expect(screen.getByText(/黑先，横、竖、斜任一方向连成五子即胜/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '去教学' }))
    expect(useNavigationStore.getState().route).toEqual({ page: 'learn', lesson: null })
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
    expect(bar.className).toContain('phone-landscape:col-start-2')
    expect(bar.className).toContain('phone-landscape:row-start-3')
    expect(screen.getByTestId('battle-center-column').className).not.toContain('role=group')
  })
})
