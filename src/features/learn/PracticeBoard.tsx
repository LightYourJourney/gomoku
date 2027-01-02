import { useEffect, useMemo, useRef, useState } from 'react'
import { Board, type BoardMark } from '../../components/board/Board'
import { BoardStage } from '../../components/board/BoardStage'
import { FeedbackBanner } from '../../components/panels/FeedbackBanner'
import { Panel } from '../../components/ui/Panel'
import { Button } from '../../components/ui/Button'
import { useFocusHandoff } from '../../components/ui/useFocusHandoff'
import { formatPoint } from '../../lib/coords'
import { cx } from '../../lib/cx'
import { parseBoardLines } from '../../lib/board-lines'
import { goalHint, HINT_LEVELS, solveMove } from '../../learn/hints'
import { boardAfter, goalAfter, solutionLine } from '../../learn/line'
import type { Practice } from '../../learn/types'
import { applyToBoard, judgeMove, winningPoints, type Verdict } from '../../learn/verify'
import { BLACK, type Board as BoardModel, type Player, type Point } from '../../core/types'
import { opponentOf } from '../../core/board'
import { findWinLine } from '../../core/rules'
import { motionClass, REPLY_PAUSE_MS } from '../../lib/motion'
import { useSettingsStore } from '../../store/settingsStore'
import { SIDE_PANEL_CLASS } from '../shell/PageShell'
import { solvePractice } from './solutionCache'

export interface PracticeBoardProps {
  readonly practice: Practice
  /** 判定通过时回调一次。 */
  readonly onSolved: () => void
  /**
   * 这道题**此前已经通过**（进度里记着）。
   *
   * 与组件内部那个 `solved`（本次会话刚判对的）不是一回事：重进一节已完成的课时，
   * 内部的 `solved` 是 false——只有它把关的话，「下一节 / 去残局挑战 / 再来一次」
   * 会一直藏着，直到玩家把这道题**再做一遍**。任务书 §九 要求
   * 「允许再次进入已经完成的课程」，那就得让出口一开始就在。
   */
  readonly alreadySolved?: boolean
  /** 通过之后（或此前已通过时）额外渲染的内容，例如「下一节」按钮。 */
  readonly footer?: React.ReactNode
  /**
   * 挂载时把焦点交给题面。
   *
   * 只给「按钮按下后换出这块棋盘」的调用点用（「进入练习 →」「再做一次」）：
   * 那颗按钮随旧内容一起卸载、外壳不重挂，焦点没人接就掉到 `<body>`。
   * 换页进来时不要开——那时焦点归 `PageShell` 的正文，两处一起抢只会让读屏念两遍。
   */
  readonly focusOnMount?: boolean
}

/** 「看演示」的节奏（毫秒）：开始前停一下让人看清题面，走完停久一点看那五颗。 */
const DEMO_START_MS = 600
const DEMO_STEP_MS = 700
const DEMO_HOLD_MS = 1500

const colorName = (player: Player): string => (player === BLACK ? '黑棋' : '白棋')

/** 攻方走对了一手、还没成五：对方只能挡哪。`before` 是那一手落下之后的盘面。 */
function progressText(before: BoardModel, player: Player): string {
  const wins = winningPoints(before, player)
  const defender = colorName(opponentOf(player))
  // 换题那一次渲染里旧的着法还配着新的题面，这一遍的输出会被丢掉，别在这里抛错
  if (wins[0] === undefined) return ''
  const block = formatPoint(wins[0])
  return wins.length > 1
    ? `两头都能成五，${defender}只挡得住 ${block}，接着走。`
    : `${defender}只能挡在 ${block}，接着走。`
}

/** 演示走到第 `step` 手时的那一句。 */
function demoText(base: BoardModel, player: Player, moves: readonly Point[], step: number): string {
  if (step === 0) return '看一遍怎么走。'
  const move = moves[step - 1]!
  if (step % 2 === 1) {
    const end = step === moves.length ? '，连成五子' : ''
    return `${colorName(player)}下在 ${formatPoint(move)}${end}。`
  }
  const defender = colorName(opponentOf(player))
  return winningPoints(boardAfter(base, moves.slice(0, step - 1), player), player).length > 1
    ? `${defender}挡住 ${formatPoint(move)}，挡不住另一头。`
    : `${defender}只能挡在 ${formatPoint(move)}。`
}

/**
 * 练习交互：棋盘 + 判定 + 反馈 + 三级提示。课程与残局共用。
 *
 * 三处约定值得留意：
 *
 * 1. **判错不锁盘**：走错的子留在盘上圈红，再点别处就换成新的一手，按没有错子的盘面判。
 *    连续冲四（`forcedWin`）要一手手走到成五，对方来挡；走错只换当前这一手。
 * 2. **提示逐级揭示**：前两级是题目自带的两条点拨（`hints[0]`、`hints[1]`），
 *    第三级才给出目标复述，并由引擎算出具体点位。提前给点位等于剥夺思考的机会。
 * 3. **点位是算出来的**，不是题目里写死的——所以出一道题不必附带答案表，
 *    多解也天然成立。
 */
export function PracticeBoard({
  practice,
  onSolved,
  alreadySolved = false,
  footer,
  focusOnMount = false,
}: PracticeBoardProps) {
  const base = useMemo(() => parseBoardLines(practice.board.lines), [practice])
  /** 已经站住的着法：攻、守、攻…… */
  const [line, setLine] = useState<readonly Point[]>([])
  /** 走错或没算完的那一手，以及这是接连第几次。 */
  const [attempt, setAttempt] = useState<{
    move: Point
    verdict: Exclude<Verdict, { ok: true }>
    count: number
  } | null>(null)
  /** 正在演示的整条，`step` 是已经摆出来几手。 */
  const [demo, setDemo] = useState<{ moves: readonly Point[]; step: number } | null>(null)
  // 「落子前确认」对练习与残局题同样生效：点偏了一样是错一手
  const confirmMove = useSettingsStore((state) => state.confirmMove)
  const [hintLevel, setHintLevel] = useState(0)

  const { player } = practice
  const chained = practice.goal.kind === 'forcedWin'
  const goal = goalAfter(practice.goal, Math.floor(line.length / 2))
  // 站住的盘面（不含错子）：判题、求解都对着它
  const standing = useMemo(() => boardAfter(base, line, player), [base, line, player])
  /** 盘上摆出来的着法：平时是站住的那些，演示时是演到的那几手。 */
  const shownLine = useMemo(() => (demo === null ? line : demo.moves.slice(0, demo.step)), [line, demo])
  // 判题超时：没判对、也不能说判错（`Verdict` 的 inconclusive 形态），这一手不落子
  const inconclusive = attempt?.verdict.inconclusive === true
  const stone = demo === null && attempt !== null && !inconclusive ? attempt.move : null
  // `Board` 按数组是否换了来决定撤不撤「落子前确认」的预览、播不播离场，不能每次渲染都给新的
  const board = useMemo(() => {
    const shown = boardAfter(base, shownLine, player)
    return stone === null ? shown : applyToBoard(shown, stone, player)
  }, [base, shownLine, stone, player])
  // 哪一类题走成五子都圈出来，演示的最后一手也是
  const winLine = shownLine.length % 2 === 1 ? findWinLine(board, shownLine[shownLine.length - 1]!) : null
  // 演示期间 `line` 是空的，所以不会把演示的成五算成通过
  const solved = line.length > 0 && (!chained || winLine !== null)
  // 对方的子还没落下
  const replying = !solved && line.length % 2 === 1

  /*
   * 第三级才求解。第一步走 `solvePractice`（按题目对象缓存，「再做一次」不重新付一遍算杀），
   * 之后的每一步对着当前盘面现算。
   */
  const solution = useMemo(() => {
    if (hintLevel < HINT_LEVELS) return null
    return line.length === 0
      ? solvePractice(practice)
      : solveMove(standing, player, goalAfter(practice.goal, Math.floor(line.length / 2)), Date.now)
  }, [hintLevel, practice, line, standing, player])

  /*
    **这一次该显示的解法标记**，标记与下面那句文案共用这一个值。

    两处曾经各判各的：标记看 `solution !== null && !solved`、文案只看前半句，
    于是「用满提示之后走了**另一头**」——`win-h` 两端都能成五，那是常见走法——
    会判对、棋盘上只剩「对」，而面板还写着「棋盘上标出了其中一种解法」。
    上一轮说「绑在同一个变量上就不可能出现」，那次并没有真的绑在同一处；
    现在只有这一个值，两处不可能再分叉。
  */
  const solutionMark = solution !== null && !solved && !replying ? solution : null

  const marks: BoardMark[] = []
  if (demo === null) {
    if (attempt !== null) {
      // 未定（判题超时）用中性的「?」：判定器自己都说「没法确认对错」，棋盘不能替它圈红。
      marks.push(
        inconclusive
          ? { point: attempt.move, tone: 'accent', label: '?' }
          : { point: attempt.move, tone: 'bad', variant: 'ring' },
      )
    } else if (solved && winLine === null) {
      // 判题标记带明确符号（F-UI-12）：只给 tone 不给 label 时，`Board` 会走序号兜底。
      // 走成五子时由胜利环说话，不再盖牌。
      marks.push({ point: line[0]!, tone: 'good', label: '对' })
    }
  }

  /*
    「解」的标记在**判错之后仍然留着**：提示面板上写着「棋盘上标出了一种解法」，
    文字说在一处、标记就不能消失（任务书 §六）。

    判对时不画：那时解法点必然就是玩家落子的那个点（`solveMove` 与 `judgeMove`
    用的是同一把尺子），画上去只会两个标记叠在一起。
  */
  if (solutionMark !== null) {
    marks.push({ point: solutionMark, label: '解' })
  }

  const handlePlay = (point: Point): void => {
    const verdict = judgeMove(standing, player, point, goal, Date.now)
    if (!verdict.ok) {
      setAttempt({ move: point, verdict, count: (attempt?.count ?? 0) + 1 })
      return
    }
    setAttempt(null)
    setLine([...line, point])
    // 下一步的前两级文字说的是第一手，收起重来
    if (chained) setHintLevel(0)
  }

  /** 回到题面。 */
  const restart = (): void => {
    setLine([])
    setAttempt(null)
    setHintLevel(0)
    setDemo(null)
  }

  const toggleDemo = (): void => {
    const moves = demo === null ? solutionLine(base, player, practice.goal, Date.now) : null
    restart()
    if (moves !== null) setDemo({ moves, step: 0 })
  }

  // 对方应手：挡在攻方能成五的第一个点上
  useEffect(() => {
    if (!replying) return
    const block = winningPoints(standing, player)[0]
    if (block === undefined) return
    const timer = setTimeout(() => setLine([...line, block]), REPLY_PAUSE_MS)
    return () => clearTimeout(timer)
  }, [replying, standing, line, player])

  useEffect(() => {
    if (demo === null) return
    const { moves, step } = demo
    const delay = step === 0 ? DEMO_START_MS : step < moves.length ? DEMO_STEP_MS : DEMO_HOLD_MS
    const timer = setTimeout(() => setDemo(step < moves.length ? { moves, step: step + 1 } : null), delay)
    return () => clearTimeout(timer)
  }, [demo])

  /*
    判对之后棋盘变只读，键盘落子时拿着焦点的那一格不再可聚焦——焦点会掉到 body
    （或在只读的棋盘上悬空），键盘用户得从页面开头重新 Tab。所以判对后把焦点接到
    反馈条上；焦点若已在别的控件上（例如「要提示」）就不抢。判错不锁盘，焦点留在那一格。
  */
  const feedbackRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (!solved) return
    const active = document.activeElement
    const stranded =
      active === null ||
      active === document.body ||
      active === document.documentElement ||
      active.closest('[data-testid="board"]') !== null
    // preventScroll：鼠标 / 触屏落子同样会走到这里，窄屏上不该因此把页面跳到反馈条
    if (stranded) feedbackRef.current?.focus({ preventScroll: true })
  }, [solved])

  // 只看挂载那一刻的值：之后的变化不该把焦点从玩家正在用的控件上拽走。
  const promptRef = useRef<HTMLParagraphElement>(null)
  const focusOnMountRef = useRef(focusOnMount)
  useEffect(() => {
    if (focusOnMountRef.current) promptRef.current?.focus({ preventScroll: true })
  }, [])

  /*
   * 第三次点「要提示」时这颗按钮会自我禁用；按下的那一刻它正握着焦点，
   * 真浏览器会把焦点丢到 body。把焦点交给刚展开的提示文字，键盘用户留在原地，
   * 读屏也直接念出最后一级提示。
   */
  const handoff = useFocusHandoff()
  const hintRef = useRef<HTMLParagraphElement>(null)

  const askHint = (): void => {
    // 走对过一手之后直接给点位：前两级文字说的是第一手
    setHintLevel((level) => (line.length > 0 ? HINT_LEVELS : Math.min(level + 1, HINT_LEVELS)))
  }

  /**
   * 已经为**哪一道题**回调过 `onSolved`。
   *
   * 这道闸门不能少：`onSolved` 由父组件传入，父组件每次渲染都可能给出新的函数
   * 引用，effect 于是反复执行；就算 store 那边幂等，每次 setState 都会让父组件
   * 再渲染一次，两边合起来就是一个无限循环。
   *
   * 存的是 `practice` 而不是布尔值：换题时它自然对不上，**不需要显式复位**，
   * 也就不会出现在渲染期写 ref 这种违反 React 约定的写法。
   */
  const notifiedFor = useRef<unknown>(null)

  // 判定通过时通知外面。放 effect 而不是渲染期间直接调：渲染中触发父组件
  // setState 会让 React 报警。
  useEffect(() => {
    if (!solved || notifiedFor.current === practice) return
    notifiedFor.current = practice
    onSolved()
  }, [solved, practice, onSolved])

  /**
   * 换题（`practice` 换了）时把这一题的状态清干净。
   *
   * `line` / `attempt` / `hintLevel` / `demo` 都是**上一题的**状态：不复位的话，上一题的判定结果
   * 会继续挂在反馈条上。（`notifiedFor` 不用管——它存的是题目本身，换题后
   * 天然对不上。）
   *
   * **渲染期间调整，不放进 effect**：effect 里 setState 会多跑一轮渲染，
   * 而那一帧看到的还是上一题的结果。React 给「props 变了要调 state」这个场景
   * 的写法就是渲染期调整，本仓另有两处同样写法（`BattleScreen.tsx` 的
   * seenStatus、`StepView.tsx` 的 seenStep）。
   *
   * 两个调用点目前都靠外层换 `key` 强制重建组件，所以这段在生产路径上不会走到
   * （`LessonView.tsx` 用 `key={lesson.id}`、`PuzzleScreen.tsx` 用
   * `key={puzzle.id}:{round}`）。但那是**调用方的写法**，不该是组件正确性的前提——
   * 组件测试里直接用新 `practice` 重渲染就走到这里，见 `PracticeBoard.test.tsx`。
   */
  const [seenPractice, setSeenPractice] = useState(practice)
  if (practice !== seenPractice) {
    setSeenPractice(practice)
    restart()
  }

  const hintText =
    hintLevel === 0
      ? null
      : hintLevel === 1
        ? (practice.hints[0] ?? goalHint(goal))
        : hintLevel === 2
          ? (practice.hints[1] ?? goalHint(goal))
          : goalHint(goal)

  return (
    <>
      <BoardStage>
        <Board
          board={board}
          lastMove={stone ?? shownLine[shownLine.length - 1] ?? null}
          winLine={winLine}
          nextPlayer={practice.player}
          showCoords={false}
          interactive={demo === null && !solved && !replying}
          marks={marks}
          confirmMove={confirmMove}
          onPlay={handlePlay}
        />
      </BoardStage>

      <aside className={cx('order-2 space-y-3 px-3 pb-4 wide-layout:order-3', SIDE_PANEL_CLASS)}>
        <Panel title="练习">
          {/* `tabIndex={-1}`：可编程聚焦（见 `focusOnMount`），不进 Tab 顺序 */}
          <p ref={promptRef} tabIndex={-1} className="text-sm leading-relaxed text-fg outline-none">
            {practice.prompt}
          </p>
          <p className="mt-2 flex items-center gap-2 text-xs text-faint">
            <span
              aria-hidden="true"
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{
                background:
                  practice.player === 1
                    ? 'var(--c-stone-black-b)'
                    : 'var(--c-stone-white-a)'
              }}
            />
            {/* 不写「轮到你」：演示时、对方应手前都不轮到玩家 */}
            你走{colorName(practice.player)}
          </p>
        </Panel>

        {/*
          播报区**常驻**，内容按需填入：`role="status"` 若随内容一起挂载，
          部分读屏软件不播报第一次的判题结果（它们只听已在树里的 live region 的变化）。
          空着时 `empty:mb-0` 抵掉外层 `space-y-3` 给它的下边距，免得面板与按钮之间多出一道空隙。
        */}
        <div role="status" className="empty:mb-0">
          {demo !== null ? (
            <p
              data-testid="demo-note"
              className={cx(motionClass('bannerIn'), 'rounded-lg bg-surface-2 px-3 py-2 text-body text-fg')}
            >
              {demoText(base, player, demo.moves, demo.step)}
            </p>
          ) : attempt !== null ? (
            <FeedbackBanner
              // 每走错一次换一条新的：读屏只念变化，理由一样又留着同一个节点的话，第二次什么也听不到
              key={attempt.count}
              ref={feedbackRef}
              ok={false}
              inconclusive={inconclusive}
              message={attempt.verdict.reason}
            />
          ) : (
            line.length > 0 && (
              <FeedbackBanner
                ref={feedbackRef}
                ok
                message={
                  solved
                    ? practice.solution
                    : progressText(boardAfter(base, line.slice(0, line.length - 1 + (line.length % 2)), player), player)
                }
              />
            )
          )}
        </div>

        {/* 一行放不下就换行（右列最窄 214px），「要提示」吃满余下的宽度 */}
        <div className="flex flex-wrap items-center gap-2">
          {chained && !solved && (
            <>
              {demo === null && line.length > 0 && (
                <Button
                  onClick={(event) => {
                    handoff(event.currentTarget, () => promptRef.current)
                    restart()
                  }}
                >
                  重来
                </Button>
              )}
              <Button key="demo" onClick={toggleDemo}>
                {demo === null ? '看演示' : '停止演示'}
              </Button>
            </>
          )}
          <Button
            // 文案会变（「要提示」→「再具体一点（1/3）」），所以按文字定位的调用方
            // 点第二次就选不中了。探针要连点三次，给它一个稳定的抓手。
            data-testid="ask-hint"
            /*
              **重进一道已通过的题时降一档**：那时出口（「下一题 →」）已经在页脚里，
              而它是实心 accent——再给「要提示」一颗，同屏就有两颗可用的主按钮，
              违反 `DESIGN.md` §7.1「一屏最多一个 primary」，读的人也不知道
              该按哪颗。（判对之后自然由 `disabled` 接管，不必再区分。）
            */
            variant={alreadySolved ? 'default' : 'primary'}
            className="flex-1"
            disabled={solved || replying || demo !== null || hintLevel >= HINT_LEVELS}
            onClick={(event) => {
              handoff(event.currentTarget, () => hintRef.current)
              askHint()
            }}
          >
            {hintLevel === 0 ? '要提示' : `再具体一点（${hintLevel}/${HINT_LEVELS}）`}
          </Button>
        </div>

        {hintText !== null && (
          <Panel title="提示">
            {/* `tabIndex={-1}`：提示用满后按钮自我禁用，焦点交接的落点在这里 */}
            <p
              ref={hintRef}
              tabIndex={-1}
              data-testid="hint"
              className="text-xs leading-relaxed text-muted outline-none"
            >
              {hintText}
              {/* 棋盘上的「解」标记读屏拿不到。放在这一段里：提示用满后焦点正落在它上面。 */}
              {solutionMark !== null && <span className="sr-only">解法点：{formatPoint(solutionMark)}。</span>}
            </p>
            {/*
              条件是 `solution !== null`，**不是** `hintLevel >= HINT_LEVELS`。
              两者平时等价（`solution` 只在第三级才算），但题目无解时
              `solveMove` 返回 null，棋盘上就不会有标记——那时若还按级数显示，
              又成了「文字说标出了、棋盘上什么都没有」，正是上面那段注释在修的毛病。
              **绑在同一个变量上，这种不一致就不可能发生**（`solveMove` 与 `judgeMove`
              共用一把尺子，所以能算出来就一定标得出来）。
            */}
            {solutionMark !== null && (
              <p className="mt-2 text-xs text-faint">
                {/*
                  所有题共用这一句，所以只说对每道题都成立的话。不写「别的走法同样算对」：
                  多数题只有一个正确点，算杀题判的也不是棋型。
                */}
                棋盘上标出了一种解法，走上去试试。
              </p>
            )}
          </Panel>
        )}

        {/*
          出口的闸门是「**本次判对了 或 此前就通过了**」。
          只写 `solved` 的话，重进已完成的课时看不到任何出口——
          那正是这个 prop 存在的原因。
        */}
        {(solved || alreadySolved) && footer}
      </aside>
    </>
  )
}
