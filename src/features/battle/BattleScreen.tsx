import { useEffect, useMemo, useRef, useState } from 'react'
import { Board } from '../../components/board/Board'
import { BoardStage } from '../../components/board/BoardStage'
import { AiPanel } from '../../components/panels/AiPanel'
import { ControlBar } from '../../components/panels/ControlBar'
import { HintPanel } from '../../components/panels/HintPanel'
import { MoveList } from '../../components/panels/MoveList'
import { describeAiMove } from '../../components/panels/describeAiMove'
import { ResultDialog, type ResultDialogProps } from '../../components/panels/ResultDialog'
import { SettingsPanel } from '../../components/panels/SettingsPanel'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { Panel } from '../../components/ui/Panel'
import { opponentOf } from '../../core/board'
import { moverAt } from '../../core/game'
import type { GameMode, Player } from '../../core/types'
import { cx } from '../../lib/cx'
import { createStoneSound, type StoneSound } from '../../lib/sound'
import { useFocusOnMount } from '../../lib/useFocusOnMount'
import { useInView } from '../../lib/useInView'
import { usePageEnter } from '../../lib/usePageEnter'
import { useMediaQuery } from '../../lib/useMediaQuery'
import { canHumanPlay, canUndo, isResultDismissed, resignerFor, shouldAiMove } from '../../store/gameStore'
import { useNavigationStore } from '../../store/navigationStore'
import { useSettingsStore } from '../../store/settingsStore'
import { useGameStore } from '../../store/useGameStore'
import { aiMoveShape } from './aiMoveShape'
import { BoardAnnouncer } from './BoardAnnouncer'
import { HintSummary } from './HintSummary'
import { MatchBar } from './MatchBar'
import { MatchIntro } from './MatchIntro'
import { RulesHelp } from './RulesHelp'
import { describeStatus, playerName } from './status'

/**
 * 三栏的起点。**这个值全仓只允许出现在这里一处**——CSS 里再写一个 1440 的媒体查询，
 * 两处就会分叉。为什么布局这件事要用 JS 判媒体查询（而 `lib/motion.ts` 明令不许），
 * 理由写在 `lib/useMediaQuery.ts` 与 `docs/ui-redesign/PHASE_02.md` §2.2。
 */
const WIDE_QUERY = '(min-width: 1440px)'
/**
 * **两个栅格模板必须互斥，用三元择一。**
 *
 * 不能写成 `cx(base, wide && THREE)`——Tailwind 的同名工具类之间没有优先级，
 * 谁在生成的 CSS 里靠后谁赢，实测两栏那条排在后面：两条同时挂上去，
 * ≥1440 会**静默**退回两栏，而 JS 以为自己在宽档，左栏就不见了。
 * 先例见 `Panel.tsx` 的 `bodyClassName` 注释。
 *
 * **`ultra-wide` 是叠在两条模板之上的第三个变体**（≥1920 收窄中列、加宽侧栏），
 * 不是第三种模板：它只在 wide 模板生效的同一屏上覆盖 `grid-cols`，命中与否由媒体
 * 查询决定，JS 不需要知道。依赖的是 Tailwind 的变体顺序（`ultra-wide` 声明在
 * `wide-layout` 之后）——所以它不是「靠 CSS 巧合」而是有判据的：`e2e/layout.spec.ts`
 * 的「超宽屏 @1920」会实测中列 900px。变体顺序若被改动，那条用例会红。
 */
const THREE_COLUMNS =
  'wide-layout:grid-cols-[clamp(240px,18vw,300px)_minmax(0,1fr)_clamp(300px,24vw,380px)] ultra-wide:grid-cols-[minmax(280px,1fr)_minmax(0,900px)_minmax(320px,1fr)]'
const TWO_COLUMNS =
  'wide-layout:grid-cols-[minmax(0,1fr)_clamp(300px,24vw,380px)] ultra-wide:grid-cols-[minmax(0,1fr)_clamp(400px,26vw,520px)]'

/** 待确认的操作。同一时刻只可能有一个——弹窗是模态的。 */
type PendingConfirm =
  | { readonly kind: 'restart' }
  | { readonly kind: 'resign' }
  | { readonly kind: 'mode'; readonly next: GameMode }
  | { readonly kind: 'color'; readonly next: Player }

export interface BattleScreenProps {
  /**
   * 注入音效实例（测试用）。生产不传，组件自己建——
   * 预热绑的就是这个实例的音频上下文，所以注入点必须在这一层。
   */
  readonly sound?: StoneSound
}

/** 「对局设置」的锚点。窄屏与两栏布局里操作栏的那颗键滚到这里（见 `ControlBar` 的 `onOpenSettings`）。 */
const SETTINGS_ANCHOR_ID = 'battle-settings'

/** 中文里夹的西文词两侧各留一个空格（「记为 AI 获胜」），纯中文的称呼不加（「记为黑方获胜」）。 */
function spaced(name: string): string {
  return /^[A-Za-z]/.test(name) ? ` ${name} ` : name
}

function openSettings(): void {
  const target = document.getElementById(SETTINGS_ANCHOR_ID)
  target?.scrollIntoView({ block: 'start' })
  target?.focus({ preventScroll: true })
}

export function BattleScreen({ sound: injectedSound }: BattleScreenProps = {}) {
  const settings = useSettingsStore()
  const game = useGameStore((state) => state.game)
  const mode = useGameStore((state) => state.mode)
  const humanColor = useGameStore((state) => state.humanColor)
  const difficulty = useGameStore((state) => state.difficulty)
  const aiThinking = useGameStore((state) => state.aiThinking)
  const aiError = useGameStore((state) => state.aiError)
  const aiInfo = useGameStore((state) => state.aiInfo)
  const recordSaveState = useGameStore((state) => state.recordSaveState)
  const recordedSeq = useGameStore((state) => state.recordedSeq)
  const branch = useGameStore((state) => state.branch)
  const newGame = useGameStore((state) => state.newGame)
  const playHuman = useGameStore((state) => state.playHuman)
  const undoMove = useGameStore((state) => state.undoMove)
  const resign = useGameStore((state) => state.resign)
  const setMode = useGameStore((state) => state.setMode)
  const setHumanColor = useGameStore((state) => state.setHumanColor)
  const setDifficulty = useGameStore((state) => state.setDifficulty)
  const retryAiMove = useGameStore((state) => state.retryAiMove)
  const dismissAiError = useGameStore((state) => state.dismissAiError)
  const resultDismissed = useGameStore(isResultDismissed)
  const dismissResult = useGameStore((state) => state.dismissResult)
  const hint = useGameStore((state) => state.hint)
  const hintUrgency = useGameStore((state) => state.hintUrgency)
  const hintConfidence = useGameStore((state) => state.hintConfidence)
  const hintThinking = useGameStore((state) => state.hintThinking)
  const hintError = useGameStore((state) => state.hintError)
  const requestHint = useGameStore((state) => state.requestHint)
  const clearHint = useGameStore((state) => state.clearHint)

  const hasHint = hint !== null && hint.length > 0
  const wide = useMediaQuery(WIDE_QUERY)
  // 设置区已经在视口里时，工具栏上的「跳到对局设置」没有意义（第七轮 F20）。宽档设置在左栏、本来就没有这颗键
  const settingsInView = useInView(SETTINGS_ANCHOR_ID, !wide)
  // 换页时把焦点交给正文——对战页不用 `PageShell`，那层处理得在这儿自己来
  const mainRef = useFocusOnMount<HTMLElement>()
  const enter = usePageEnter()

  /**
   * 「重新开始」按钮。终局弹窗关闭时把焦点送到它——对局结束后它是唯一还有意义的
   * 操作，而在此之前焦点会掉到 `<body>`，键盘用户得从页面最开头重新 Tab。
   * 为什么不能「还给打开弹窗的那个元素」：见 `Modal` 的 `focusAfterClose` 注释。
   */
  const restartRef = useRef<HTMLButtonElement>(null)
  /** 「求提示」按钮。提示面板的「收起」把焦点交还到这里——收起的正是它要来的东西。 */
  const hintButtonRef = useRef<HTMLButtonElement>(null)
  // 棋盘舞台：终局弹窗靠它找到棋盘（舞台的第一个子节点是包着棋盘的正方形容器，`BoardStage` 里 `aspect-square` 那一层），两栏时停靠到棋盘右侧。
  const stageRef = useRef<HTMLElement>(null)

  const ownSound = useMemo(() => createStoneSound(), [])
  const sound = injectedSound ?? ownSound
  useEffect(() => () => sound.dispose(), [sound])

  // 浏览器不允许在手势之前启动音频，所以第一次手势之后就把上下文创建并 resume 好
  // （时机见 `sound.arm`）。声音关着就不预热——创建上下文是有代价的。
  const soundOn = settings.soundEnabled
  useEffect(() => (soundOn ? sound.arm(window) : undefined), [sound, soundOn])

  const status = describeStatus({ game, mode, humanColor, aiThinking })
  const moveCount = game.moves.length
  const interactive = canHumanPlay({ game, mode, humanColor, aiThinking })
  // AI 欠着一手又没在思考，说明它卡住了（例如引擎报错后停在半路）。
  // 这时必须给出重试入口，否则玩家既不能落子也不能让它继续，只剩重开或认输两条路。
  const aiStuck = shouldAiMove({ game, mode, humanColor }) && !aiThinking

  // 对局结束时自动弹出结果弹窗；玩家关掉后不再自动弹，直到下一次分出胜负。
  // 「已关掉」记在 store 里、随这一局走（`isResultDismissed`）：它原先是组件内 state，
  // 切到别的页面再回来会丢，弹窗又盖住棋盘。
  // 在渲染期间调整状态而不是放进 effect：effect 里 setState 会白白多触发一轮渲染。
  const [confirm, setConfirm] = useState<PendingConfirm | null>(null)
  const [seenStatus, setSeenStatus] = useState(game.status)
  if (game.status !== seenStatus) {
    setSeenStatus(game.status)
    // 对局在别处结束了（AI 应手赢下、或引擎那手把局面走完），
    // 挂着的确认框问的已经是一局不存在的棋——收掉它，
    // 否则结果弹窗会叠在它上面，关掉之后底下还留着一个措辞过时的框。
    setConfirm(null)
  }
  const resultOpen = game.status !== 'playing' && !resultDismissed

  // 终局音效：只在「进行中 → 终局」这条边上响一次。
  // 判据必须是 `game.status`——上面那个 `status` 是显示描述对象，拿它比字符串
  // 恒为真，会在每次状态变化时都放一遍。
  const soundedStatus = useRef(game.status)
  useEffect(() => {
    const previous = soundedStatus.current
    soundedStatus.current = game.status
    if (previous === game.status) return
    if (game.status === 'playing' || game.status === 'draw') return
    if (!settings.soundEnabled) return

    // 本地双人是同一块屏幕上的两个人，没有「玩家视角」可言：
    // 有人赢了就报「终局落定」的上行音。
    const won = mode === 'pvp' || game.winner === humanColor
    if (won) sound.win()
    else sound.lose()
  }, [game.status, game.winner, mode, humanColor, settings.soundEnabled, sound])

  // 用落子数而不是状态对象来判断「刚刚落了一手」，悔棋与刷新恢复都不会误响。
  const soundedCount = useRef(moveCount)
  useEffect(() => {
    if (moveCount > soundedCount.current && settings.soundEnabled) {
      sound.play(moverAt(moveCount - 1, game.firstPlayer))
    }
    soundedCount.current = moveCount
  }, [moveCount, settings.soundEnabled, game.firstPlayer, sound])

  /*
   * ── 防误触确认 ───────────────────────────────────────────────
   *
   * 拦截条件只跟「有没有东西可丢」有关：
   * - 重新开始 / 切模式 / 切执子：进行中**且已有落子**（空盘没什么可丢的，
   *   任务书对重新开始明确写了「空棋盘无需不必要的二次确认」）；
   * - 认输：只要进行中就拦。一手都没下时干脆不可按（第六轮，所有者定：空盘认输只会多出一局 0 手的棋谱）。
   *
   * **被拦下时一次都不碰 store。** 选中项由 store 驱动，所以「取消后选中项不变」
   * 与「取消不打断 AI 请求」都是结构性成立的，不靠回滚。
   */
  const playing = game.status === 'playing'
  const hasMoves = moveCount > 0
  const guardSwitch = playing && hasMoves

  /*
   * 新手引导（第六轮 F14，所有者定：只在第一次打开时显示）。落下第一颗子之后永久不再出现——
   * 不论这一子是谁下的（AI 执黑时它先走，用户已经看见棋局开始了）。偏好只存本机，不进备份。
   */
  const introSeen = settings.battleIntroSeen
  const markIntroSeen = settings.markBattleIntroSeen
  useEffect(() => {
    if (hasMoves && !introSeen) markIntroSeen()
  }, [hasMoves, introSeen, markIntroSeen])

  /*
   * AI 这一手的棋型事实（第六轮 F12）：在它落子之前的盘面上做静态棋型分析，与提示候选同一套算法。
   * 只陈述「做成了什么 / 挡住了什么」，不解释「为什么选它」——那是引擎没有说过的话。
   */
  const moveShape = useMemo(
    () => (aiInfo === null ? null : aiMoveShape(game.moves, game.firstPlayer, aiInfo.move)),
    [aiInfo, game.moves, game.firstPlayer],
  )

  const { navigate, stayInBattle } = useNavigationStore.getState()
  const openLearn = () => navigate({ page: 'learn', lesson: null })
  // 横屏右列要说的 AI 那一句（第七轮 F6）；与 AI 面板默认层同一个函数
  // AI 想着下一手或出错时不说：这时 aiInfo 还是上一手的，AI 面板默认层那一刻说的是「正在分析局面…」/ 错误
  const aiLine = aiInfo === null || aiThinking || aiError !== null ? null : describeAiMove(aiInfo, moveShape)
  /*
   * 终局去复盘（第六轮 F3）。**有可能复盘**就给这颗键，拿到入库编号才启用：
   * - 正在入库（`saving`）：`pending`。弹窗常以这个状态打开，存完才冒出一颗键的话主按钮会在手指下换位；
   *   这时就算 store 里还留着上一次终局的编号也不用——重新入库会替换掉那一条；
   * - 存下了（棋谱库 `saved` 或本次会话 `session`）且有编号：`ready`；
   * - 其余都不给：没存上（`failed`）、不在库里（`absent`）、没有入库动作（`idle`），
   *   以及刷新后恢复的终局——查得到「在库里」（`saved`）却不知道编号，给一颗打不开的键不如不给。
   */
  const review: ResultDialogProps['review'] =
    recordSaveState === 'saving'
      ? { state: 'pending' }
      : recordedSeq !== null && (recordSaveState === 'saved' || recordSaveState === 'session')
        ? {
            state: 'ready',
            onReview: () => {
              // 先记下「这一局的弹窗已关」：从复盘页回来对战页重新挂载，不然终局弹窗又盖住棋盘
              dismissResult()
              navigate({ page: 'review', sub: { kind: 'record', seq: recordedSeq } })
            },
          }
        : undefined
  // 悔棋说明（`ResultDialog` 的 `undoNote`）：这局有入库编号（= 上面 `ready` 同一条件）且此刻悔得了棋
  const undoNote = review?.state === 'ready' && canUndo({ game, mode, humanColor })
  // 主次只由输赢定，不随存档状态变（`ResultDialog` 的 `reviewPrimary` 注释）
  const lostToAi = mode === 'pve' && game.status !== 'playing' && game.winner !== null && game.winner !== humanColor

  /**
   * 拦截钩子：**「拦下」这件事整个写在这里**。
   *
   * 它返回 `false` 时 `Segmented` 不会调 `onChange`，所以「顺手打开确认弹窗」
   * 必须由它自己完成——一半写在这里、一半写在 `onChange` 里的话，
   * 被拦下时两边都不动，点下去什么都不会发生。
   */
  function beforeModeChange(next: GameMode): boolean {
    if (!guardSwitch) return true
    setConfirm({ kind: 'mode', next })
    return false
  }

  function beforeHumanColorChange(next: Player): boolean {
    if (!guardSwitch) return true
    setConfirm({ kind: 'color', next })
    return false
  }

  function handleRestart(): void {
    if (!playing || !hasMoves) {
      // 空盘、以及终局后的「再来一局」，直接开新局
      newGame()
      return
    }
    setConfirm({ kind: 'restart' })
  }

  function runConfirm(): void {
    const pending = confirm
    setConfirm(null)
    if (pending === null) return

    // 确认之后走的就是原来那条 store action——requestId / gameVersion
    // 的安全语义一行没动（「旧响应不得进入新棋局」由 newGame 清 pendingRequestId 保证）。
    switch (pending.kind) {
      case 'restart':
        newGame()
        break
      case 'resign':
        resign()
        break
      case 'mode':
        setMode(pending.next)
        break
      case 'color':
        setHumanColor(pending.next)
        break
    }
  }

  /*
   * 设置面板**只在这里拼一次**，渲染在左栏还是右栏由 `wide` 决定。
   * 此前那 14 个 prop 在 JSX 里写了两遍：加一个 prop 就得改两处，
   * 而漏掉其中一处**不会报错**（同一个组件的另一份照常渲染，只是行为不同）。
   */
  const settingsPanel = (
    <SettingsPanel
      mode={mode}
      humanColor={humanColor}
      difficulty={difficulty}
      theme={settings.theme}
      showCoords={settings.showCoords}
      soundEnabled={settings.soundEnabled}
      boardMaterial={settings.boardMaterial}
      confirmMove={settings.confirmMove}
      onModeChange={setMode}
      onHumanColorChange={setHumanColor}
      onDifficultyChange={setDifficulty}
      onThemeChange={settings.setTheme}
      onShowCoordsChange={settings.setShowCoords}
      onSoundEnabledChange={settings.setSoundEnabled}
      onBoardMaterialChange={settings.setBoardMaterial}
      onConfirmMoveChange={settings.setConfirmMove}
      beforeModeChange={beforeModeChange}
      beforeHumanColorChange={beforeHumanColorChange}
      anchorId={SETTINGS_ANCHOR_ID}
    />
  )

  /** 当前这一档确认的全部文案。`null` 表示没有待确认的操作。 */
  const dialog = confirm === null ? null : CONFIRM[confirm.kind]

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      onPointerDownCapture={stayInBattle}
      onKeyDownCapture={stayInBattle}
      onClickCapture={stayInBattle}
    >
      {/*
        顶栏（`App` 里那一份）与药丸**不在一起**：任务书要求「状态紧邻」棋盘，而顶栏是全站共用的导航。
        状态挪下来之后顶栏在四个页面之间长得一样，状态也不跟导航抢位置。
      */}
      <main
        ref={mainRef}
        tabIndex={-1}
        className={cx(
          'flex min-h-0 flex-1 flex-col outline-none wide-layout:grid',
          wide ? THREE_COLUMNS : TWO_COLUMNS,
          enter,
        )}
      >
        {/*
          页面级标题，视觉隐藏。`DESIGN.md` §排版要求「每个页面有且只有一个
          `h1`」，而这页是棋盘优先布局——顶栏的「对战」已经是可见的页面标识，
          再摆一行 20px 标题只会把棋盘往下推。`sr-only` 让读屏用户按标题跳转时
          有落点，视觉上零占位。FINDINGS 的 F-UI-11 记的就是这一页缺 h1。
        */}
        <h1 className="sr-only">对战</h1>
        {/*
          「跳到棋盘」（第七轮 F18，所有者定）：主区域第一个 Tab 停靠点，平时在视口上方之外，获得焦点时落到左上角。
          DOM 次序不变（它只是最前面多一个），回车把焦点交给棋盘那个唯一的 Tab 停靠点——
          不然键盘用户要先 Tab 过设置栏 / 状态条的「?」/ 工具栏才到棋盘。
          **不用 `sr-only`**：那是 1×1 的框，探针的命中区判据（§8.3 第 5 条）把它当成一颗太小的控件；
          移到视口之外则保持完整尺寸。`fixed` 不占版面；`href` 是个占位，点击不改地址（路由不吃 hash）。
        */}
        {/* 只在棋盘可落子时渲染：不可落子（终局、AI 思考中）时棋盘没有 tabindex=0 的格子，链接点了什么也交不出去 */}
        {interactive && (
          <a
            href="#battle-board"
            className="fixed top-16 left-3 z-50 -translate-y-[300%] rounded-lg border border-border bg-raised px-3 py-2 text-sm font-medium text-fg shadow-panel focus:translate-y-0"
            onClick={(event) => {
              event.preventDefault()
              stageRef.current?.querySelector<HTMLElement>('[role="gridcell"][tabindex="0"]')?.focus()
            }}
          >
            跳到棋盘
          </a>
        )}
        {/*
          左栏**只在宽桌面存在**。窄档把设置并进右栏底部，靠 JS 决定渲染在哪一边，
          而不是 CSS 各写一份——两份 DOM 意味着两组 `radiogroup`，
          而 jsdom 里没有样式表，`hidden` 根本不生效（见 `useMediaQuery` 的注释）。
        */}
        {wide && (
          <aside
            data-testid="battle-settings-column"
            className="rail overflow-y-auto border-r border-border bg-surface px-4 py-4"
          >
            {settingsPanel}
          </aside>
        )}

        {/*
          中列：状态 → 棋盘 → 操作。棋盘吃掉剩余高度。

          **这里的每一处分寸都直接压棋盘**：棋盘在 ≥1440 是被高度卡住的，
          实测 1440×700 下每多 15px 开销就跌破判据要求的 35%
          （`DESIGN.md` §8.3 第 3 条）。当前值：列上下的 4、间隙 4、
          状态条 30、工具栏 38、棋盘容器自身的 8（在 `BoardStage` 里）。
          **改任何一个都要重跑 `yarn ui:probe`**（它会自己判那五条判据）。

          `gap-1` / `py-1` 而不是 `gap-1.5` / `py-1.5`：后者在
          `DESIGN.md` §4.1 的「明确禁止」名单里（4px 栅格之外的值），
          而且**在这里是双输**——6px 既不合规，又比 4px 多吃 8px 棋盘。
        */}
        <div
          data-testid="battle-center-column"
          /*
            手机横屏（`phone-landscape`）改成两列的网格：棋盘占左列、跨三行；状态条自动落在右列第一行、
            贴顶，提示摘要（有时）在第二行，操作栏钉在第三行、贴底（第六轮：不钉的话没有摘要时它会被自动排进中间那行）。DOM 次序不变（状态 → 棋盘 → 操作），读屏与 Tab 次序照旧。
          */
          // 横屏大字：状态与工具栏换行后允许中列独立滚动，不能把棋盘挤到 0。
          // 舞台至少容纳 320px 棋盘、2px 边框和 py-2；两侧边距不随字号放大挤掉棋盘宽度。
          className="flex min-h-0 flex-col gap-1 px-3 py-1 wide-layout:overflow-y-auto wide-layout:px-[16px] wide-layout:[--board-stage-min:calc(322px+1rem)] phone-landscape:grid phone-landscape:grid-cols-[auto_minmax(0,1fr)] phone-landscape:grid-rows-[auto_minmax(0,1fr)_auto] phone-landscape:items-start phone-landscape:gap-x-4 phone-landscape:gap-y-2"
        >
          <MatchBar
            game={game}
            mode={mode}
            humanColor={humanColor}
            difficulty={difficulty}
            aiThinking={aiThinking}
            trailing={<RulesHelp onOpenLearn={openLearn} />}
          />

          {/*
            手机横屏下棋盘容器是正方形，边长 = 视口高减 66px（顶栏 61 + 中列上沿 4 + 1px 余量）；
            容器上下内边距在这一档收到 8px（平时 12px），棋盘 = 边长 − 16 − 2（边框）：
            844×390 → 306、863×360 → 276、915×412 → 328。
            变体规则生成在无变体的工具类之后，这里的 `h-` / `py-` 能盖过 `BoardStage` 自己那一档
            （它注释里说「调用方传没用」指的是同一变体下的同名工具类，不是这里）。
          */}
          <BoardStage
            ref={stageRef}
            className="wide-layout:flex-1 phone-landscape:col-start-1 phone-landscape:row-span-3 phone-landscape:row-start-1 phone-landscape:h-[calc(100dvh-4.125rem)] phone-landscape:w-[calc(100dvh-4.125rem)] phone-landscape:py-2"
          >
            <Board
              board={game.board}
              lastMove={game.lastMove}
              winLine={game.winLine}
              nextPlayer={game.current}
              showCoords={settings.showCoords}
              interactive={interactive}
              marks={hint?.map((suggestion) => ({ point: suggestion.move }))}
              confirmMove={settings.confirmMove}
              onPlay={playHuman}
              // 焦点在棋盘上时 H 求提示、U 悔棋（第六轮 F23，所有者定）。能不能用与工具栏上那两颗键同一个判断。
              onShortcut={(action) => {
                if (action === 'hint') {
                  if (interactive && !hintThinking) requestHint()
                } else if (canUndo({ game, mode, humanColor })) {
                  undoMove()
                }
              }}
            />
          </BoardStage>

          <ControlBar
            canUndo={canUndo({ game, mode, humanColor })}
            canHint={interactive}
            hintThinking={hintThinking}
            canResign={playing && hasMoves}
            onUndo={undoMove}
            onHint={requestHint}
            onRestart={handleRestart}
            onResign={() => setConfirm({ kind: 'resign' })}
            restartButtonRef={restartRef}
            hintButtonRef={hintButtonRef}
            // 宽桌面的设置就在左栏，用不着跳；其余布局里它排在右栏最底下
            onOpenSettings={wide || settingsInView ? undefined : openSettings}
            // 终局后「求提示」那一格换成「复盘这一局」，与终局弹窗里那颗同一个入口（第七轮 F2）
            gameOver={!playing}
            review={review}
            reviewPrimary={lostToAi}
            // 手机横屏钉在右列第三行（见上面中列网格的注释）。自己带定位类，不靠父级按 role 去够它
            className="phone-landscape:col-start-2 phone-landscape:row-start-3"
          />

          {/*
            手机上的提示摘要（第六轮 F7 / F8）。单列布局里提示面板排在棋盘下面一屏远，
            这一行让编号与棋型就在棋盘旁边；宽布局右栏就在旁边，不出这一行。
            手机横屏时它落在右列状态条与操作栏之间（见上面的网格）。
          */}
          {(hasHint || aiLine !== null) && (
            /*
              两样同住右列第二行（第七轮 F6）：提示摘要照旧（宽布局不出）；AI 这一手的那一句只在手机横屏出——
              其他布局里 AI 面板就在旁边或下面。没有摘要时整块平时 `hidden`，不在单列的纵向里占一个 flex 项（多出 4px 间隙）。
            */
            <div
              className={cx(
                'phone-landscape:col-start-2 phone-landscape:row-start-2 phone-landscape:self-start',
                hasHint ? 'wide-layout:hidden' : 'hidden phone-landscape:block',
              )}
            >
              {hasHint && <HintSummary candidates={hint} />}
              {aiLine !== null && (
                <p data-testid="landscape-ai-move" className="hidden text-sm text-muted phone-landscape:block">
                  {aiLine}
                </p>
              )}
            </div>
          )}
        </div>

        <BoardAnnouncer
          game={game}
          mode={mode}
          humanColor={humanColor}
          aiThinking={aiThinking}
          hint={hint}
          hintError={hintError}
          hintThinking={hintThinking}
        />

        {/* 右栏：按信息优先级 —— 概要 → 提示 → 分析 → 棋谱 →（窄档的）设置 */}
        {/*
          面板间距 8px 而不是 12px：右栏在 battle-hint 那个状态下会多出三颗候选，
          12px 的间距正好把它顶出折线 67px（实测 scrollHeight 898 / clientHeight 831）。
          收紧间距是这里最便宜的一档，不损失任何内容。

          **注释必须用大括号包起来。** 裸的块注释写在 JSX 子元素位置是**字面文本**，
          会变成 `main` 网格里的一个额外项——棋盘当场从 729px 塌到 358px（1024 下 42px），
          探针的「棋盘 ≥320px」判据立刻红。类型检查抓不到这一类错误。
        */}
        <aside className="rail order-2 mt-2 space-y-2 border-t border-border bg-surface px-3 pt-3 pb-4 sm:px-[max(0.75rem,calc(50%-18rem))] wide-layout:order-3 wide-layout:mt-0 wide-layout:overflow-y-auto wide-layout:border-t-0 wide-layout:border-l wide-layout:px-4 wide-layout:py-4">
          {branch !== null && (
            <div
              data-testid="branch-banner"
              role="note"
              className="rounded-lg bg-accent-soft px-3 py-2 text-xs text-accent"
            >
              <p className="font-medium">棋谱探索 · 从第 {branch.cursor} 手继续</p>
              <p className="mt-1 text-muted">
                原库编号 #{branch.sourceSeq} · 原局 {branch.sourceMoves} 手 · 原棋谱不会被修改
              </p>
            </div>
          )}

          {/* 空盘时的「本局」（第七轮 F15）：落子之后消失；首访引导住在里面，条件仍是 `battleIntroSeen` */}
          {!hasMoves && (
            <MatchIntro
              mode={mode}
              humanColor={humanColor}
              difficulty={difficulty}
              onOpenLearn={introSeen ? undefined : openLearn}
            />
          )}

          {/* 终局且没有候选、不在算、没出错时整块不出：那时它只剩一个教「求提示」的空状态，而终局后求提示已换成复盘（每条结束对局的路径都先清空提示，所以 `HintPanel` 不需要知道终局） */}
          {(playing || hint !== null || hintThinking || hintError !== null) && (
            <HintPanel
              candidates={hint}
              urgency={hintUrgency}
              confidence={hintConfidence}
              thinking={hintThinking}
              error={hintError}
              onClear={clearHint}
              focusAfterClear={hintButtonRef}
              onOpenLesson={(lesson) => navigate({ page: 'learn', lesson })}
            />
          )}

          {/*
            空盘时不出这两块：它们此时只有一句空话（第六轮 F25）。AI 先手出错或正在想时照样出现。
            **`aiStuck` 不能漏**：AI 执黑、空盘、引擎报错，玩家点「知道了」之后 `aiError` 已清、AI 仍欠着一手，
            而「重试」只长在这块面板里；其余三个条件此刻全假，面板一消失对局就卡死了。
          */}
          {mode === 'pve' && (hasMoves || aiThinking || aiError !== null || aiStuck) && (
            <AiPanel
              thinking={aiThinking}
              info={aiInfo}
              error={aiError}
              canRetry={aiStuck}
              onRetry={retryAiMove}
              onDismissError={dismissAiError}
              moveShape={moveShape}
            />
          )}

          {hasMoves && (
            <Panel title="棋谱" padding="tight">
              <MoveList moves={game.moves} firstPlayer={game.firstPlayer} lastMove={game.lastMove} />
            </Panel>
          )}

          {/*
            窄档（<1440）的设置并进右栏底部。它**不再按宽度改默认展开状态**：
            折叠的对象是「显示与声音」那组显示偏好——任务书 §二 要求低频设置
            「移至可打开的侧边面板、折叠区域或类似控件」，而模式/执子/难度按 §六
            是「需要经常调整的基础对战设置」，折起来等于给高频操作加一次点击。
          */}
          {!wide && settingsPanel}
        </aside>
      </main>

      <ConfirmDialog
        open={confirm !== null}
        title={dialog?.title ?? ''}
        description={
          dialog === null
            ? ''
            : dialog.describe({
                moves: moveCount,
                mode,
                humanColor,
                // **与 store 同源**：认输的是谁由 `resignerFor` 判，这里不自己推一遍
                resigner: resignerFor({ mode, humanColor, game }),
              })
        }
        confirmLabel={dialog?.label ?? ''}
        tone={dialog?.tone ?? 'default'}
        onConfirm={runConfirm}
        onCancel={() => setConfirm(null)}
      />

      <ResultDialog
        open={resultOpen}
        status={status}
        moves={moveCount}
        saveState={recordSaveState}
        // 终局后的「再来一局」直接开新局，不再问一次——已经结束了，没有可丢的东西
        onRestart={() => newGame()}
        onClose={dismissResult}
        // 输给 AI 时「复盘这一局」是主按钮（第六轮 F3，所有者定）：最常见的结尾引向「哪里下错了」
        review={review}
        reviewPrimary={lostToAi}
        undoNote={undoNote}
        focusAfterClose={restartRef}
        beside={() => stageRef.current?.firstElementChild ?? null}
      />
    </div>
  )
}

interface ConfirmFacts {
  readonly moves: number
  readonly mode: GameMode
  readonly humanColor: Player
  readonly resigner: Player
}

/**
 * 「会开一局新的」那三档共用的后果描述框。
 *
 * 三条 `describe` 复述同一句话（只有中间那句不一样）——合成一个构造函数，
 * 文案改一处就够。**这是上一轮整改自己引入的重复**：整改前是一处模板 +
 * 一个小 switch，为了消灭「`kind` 排三遍」反而把模板写了三遍。
 */
function resetDescription(what: string): (facts: ConfirmFacts) => string {
  return (facts) => `当前这局还没结束，${what}，已经下的 ${facts.moves} 手会被清空。`
}

/** 一处确认的全部文案与后果描述，按 `kind` 索引。 */
const CONFIRM: Record<
  PendingConfirm['kind'],
  {
    readonly title: string
    readonly label: string
    readonly tone?: 'danger'
    readonly describe: (facts: ConfirmFacts) => string
  }
> = {
  restart: {
    title: '重新开始？',
    label: '确认重新开始',
    describe: resetDescription('重新开始会开一局新的'),
  },
  resign: {
    title: '认输？',
    label: '确认认输',
    tone: 'danger',
    // 认输的是谁由 `resignerFor` 判（与 store 同源），赢家是它的对手。
    // **不写「认输不能撤销」**：终局可悔棋是 Phase 1 起保留的既有行为
    // （`gameStore.test.ts`「恢复认输存档后可以悔棋回到进行中」），认输后悔棋会回到
    // 进行中——那句话是假的。
    describe: (facts) =>
      `这一局会立刻结束，记为${spaced(playerName(opponentOf(facts.resigner), facts.mode, facts.humanColor))}获胜。`,
  },
  mode: {
    title: '切换对战模式？',
    label: '确认切换',
    describe: resetDescription('切换对战模式会开一局新的'),
  },
  color: {
    title: '切换执子？',
    label: '确认切换',
    describe: resetDescription('切换执子会开一局新的'),
  },
}
