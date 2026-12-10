import { useEffect, useRef, useState } from 'react'
import { Board } from '../../components/board/Board'
import { BoardStage } from '../../components/board/BoardStage'
import { Button } from '../../components/ui/Button'
import { useFocusHandoff } from '../../components/ui/useFocusHandoff'
import { Panel } from '../../components/ui/Panel'
import { cx } from '../../lib/cx'
import { parseBoardLines } from '../../lib/board-lines'
import { replay } from '../../core/game'
import { BLACK } from '../../core/types'
import type { LessonStep } from '../../learn/types'
import { SIDE_PANEL_CLASS } from '../shell/PageShell'

/**
 * 没有棋盘的那一步：讲解不进右栏，而是铺满两栏、收成一条居中的阅读列（36rem）。
 * 宽屏时若仍留在右栏，左边是一块 1000px 宽的空桌面，看着像没载出来。
 * 单列时与侧栏同一套（上沿一条线、`sm:` 起居中）；`rail` 保留，里面的面板仍不各自成卡。
 * 不在 `SIDE_PANEL_CLASS` 上追加覆盖类：同一属性的两个工具类谁赢看生成顺序，不可靠。
 */
const TEXT_ONLY_CLASS =
  'rail flex-1 border-t border-border bg-surface pt-3 sm:px-[max(0.75rem,calc(50%-18rem))] wide-layout:col-span-2 wide-layout:overflow-y-auto wide-layout:border-t-0 wide-layout:px-[max(1rem,calc(50%-18rem))] wide-layout:py-8'

export interface StepViewProps {
  readonly step: LessonStep
  readonly index: number
  readonly total: number
  /**
   * 挂载时把焦点交给这一页的标题。只给「回到讲解」用：那颗按钮随练习一起卸载、
   * 外壳不重挂，焦点没人接就掉到 `<body>`。换页进来时不开，焦点归 `PageShell` 的正文。
   */
  readonly focusOnMount?: boolean
}

/**
 * 讲解的一页。有 `sequence` 时渲染成可以一步一步看的棋盘演示。
 *
 * 演示的每一帧都用 `replay(手顺.slice(0, k))` 还原，**不另写一套摆子逻辑**——
 * `replay` 已经在 core 里且经过完整测试，重写一遍只会多一处会走样的地方。
 */
export function StepView({ step, index, total, focusOnMount = false }: StepViewProps) {
  const [frame, setFrame] = useState(0)
  const [seenStep, setSeenStep] = useState(step)
  if (step !== seenStep) {
    setSeenStep(step)
    setFrame(0)
  }
  // 演示走到头（第 0 手 / 末手），按下的那颗拿着焦点被禁用：交给反方向那颗。
  const handoff = useFocusHandoff()
  const prevFrameRef = useRef<HTMLButtonElement>(null)
  const nextFrameRef = useRef<HTMLButtonElement>(null)

  // 只看挂载那一刻的值：翻页不重挂这个组件，不该每翻一页都把焦点拽到标题上。
  const titleRef = useRef<HTMLHeadingElement>(null)
  const focusOnMountRef = useRef(focusOnMount)
  useEffect(() => {
    if (focusOnMountRef.current) titleRef.current?.focus({ preventScroll: true })
  }, [])
  const sequence = step.sequence

  const frameCount = sequence?.moves.length ?? 0
  const shownFrame = Math.min(frame, frameCount)
  const shownMoves = sequence?.moves.slice(0, shownFrame) ?? []

  const game = sequence === undefined ? null : replay(shownMoves, sequence.firstPlayer)
  const board =
    game?.board ?? (step.board === undefined ? null : parseBoardLines(step.board.lines))

  const marks = step.marks ?? []
  const lastMove = game?.lastMove ?? null

  return (
    <>
      {/*
        纯文字的一步不画棋盘框（所有者定，V5 方案第四节）。原先这里是一块棋盘大小的空框，
        写着「这一页没有棋盘」——30 步里 13 步是这样，手机上它占着 340px，正文被推到下半屏。
        宽屏也不留一块空桌面：讲解铺满两栏、收成居中的阅读列（`TEXT_ONLY_CLASS`）。
      */}
      {board !== null && (
        <BoardStage>
          <Board
            // 每一步是另一张图：换步时重挂棋盘，上一步的棋子不该被当成「拿走」而播离场。
            // 同一步里的手顺演示（一手一手摆出来）不换 key，往回退一手仍然有离场。
            key={index}
            board={board}
            lastMove={lastMove}
            winLine={game?.winLine ?? null}
            nextPlayer={sequence?.firstPlayer ?? BLACK}
            showCoords={false}
            interactive={false}
            marks={marks}
            onPlay={() => {}}
          />
        </BoardStage>
      )}

      <aside
        data-testid="lesson-step"
        className={cx(
          'order-2 space-y-3 px-3 pb-4 wide-layout:order-3',
          board === null ? TEXT_ONLY_CLASS : SIDE_PANEL_CLASS,
        )}
      >
        <Panel title={`讲解 ${index + 1} / ${total}`}>
          {/*
        这一页的 h1 在工具栏上（课名），所以这里只能是 h2——
        原先它是 h1，于是「讲解 2 / 3」那个 h2 之后又冒出一个 h1（层级倒着走）。
      */}
        <h2 ref={titleRef} tabIndex={-1} className="text-base font-semibold text-fg outline-none">
          {step.title}
        </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">{step.body}</p>
        </Panel>

        {sequence !== undefined && (
          <Panel title="棋盘演示">
            <div className="flex items-center gap-2">
              <Button
                ref={prevFrameRef}
                disabled={shownFrame === 0}
                onClick={(event) => {
                  handoff(event.currentTarget, () => nextFrameRef.current)
                  setFrame((value) => Math.max(0, value - 1))
                }}
              >
                上一手
              </Button>
              <Button
                ref={nextFrameRef}
                variant="primary"
                disabled={shownFrame >= frameCount}
                onClick={(event) => {
                  handoff(event.currentTarget, () => prevFrameRef.current)
                  setFrame((value) => Math.min(frameCount, value + 1))
                }}
              >
                下一手
              </Button>
              <span
                data-testid="sequence-progress"
                className="ml-auto text-xs tabular-nums text-faint"
              >
                {shownFrame} / {frameCount}
              </span>
            </div>
            <p className="mt-2 text-xs text-faint">
              一步一步看这盘棋怎么走完——手数顺序就是获胜的过程。
            </p>
          </Panel>
        )}
      </aside>
    </>
  )
}
