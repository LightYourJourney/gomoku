import { useEffect, useRef, useState, type MouseEvent, type ReactNode, type Ref } from 'react'
import { useStore } from 'zustand'
import { Board } from '../../components/board/Board'
import { BoardStage } from '../../components/board/BoardStage'
import { Button } from '../../components/ui/Button'
import { Panel } from '../../components/ui/Panel'
import { useFocusHandoff } from '../../components/ui/useFocusHandoff'
import type { UseBoundStore, StoreApi } from 'zustand'
import { cx } from '../../lib/cx'
import { REPLAY_SPEED_LABELS, type ReplaySpeed, type ReplayStore } from '../../store/replayStore'
import { SIDE_PANEL_CLASS } from '../shell/PageShell'
import { ReplayTimeline } from './ReplayTimeline'
import { ShareLinkDialog } from '../sharing/ShareLinkDialog'
import type { ShareLinkResult } from '../../sharing/link'

export interface ReplayBoardProps {
  readonly store: UseBoundStore<StoreApi<ReplayStore>>
  readonly onExit: () => void
  /** 右侧栏追加内容（分析面板）。 */
  readonly extraPanel?: ReactNode
  /** 从当前游标创建探索分支；未接线时不渲染入口。 */
  readonly onContinue?: (cursor: number) => void
  /** 生成分享链接；未接线时不渲染分享入口。 */
  readonly onShare?: (scope: 'game' | 'current', cursor: number) => ShareLinkResult
}

/**
 * 回放编号的半径与字号（用户单位）。
 *
 * **半径**受两条约束：`Board.tsx` 的注释解释了编号为什么要小（大半径会把棋子
 * 整个盖住，就看不出那一手是黑是白），而棋子半径是 `STONE_RADIUS = 0.44`。
 * 取 0.30、当前手略大到 0.34——390 视口（棋盘约 340px，1 单位 ≈ 21.25px）下
 * 棋子外露 2.98px / 2.13px，都还看得出黑白，当前手则是个更实的块。
 *
 * **字号与半径解绑了**（`BoardMark.fontSize`）。原先字号恒等于 `radius × 1.25`，
 * 于是半径被「棋子要露在外面」卡住的同时字号也被连带卡在 6.91px，
 * 够不着 `DESIGN_SYSTEM` §8.2 的 10px 下限（F-UI-14）。徽标的高度是 `2r`，
 * 装得下更大的字，所以按 10px 反推：`10 / 21.25 = 0.4706`，取 **0.51**
 * （≈ 10.84px）留 8% 余量。
 *
 * **代价，如实记**：pill 的宽度只取决于字号，所以三位数手数（≥100 手）的徽标
 * 会宽到 1.189 单位，相邻两个各伸 0.594、**重叠 0.1886 单位**
 * （@390 约 4px；棋盘越大绝对值越大——778 的棋盘上是 9.2px，相对比例不变）。
 *
 * 这比「底色相叠」更麻烦一点：0.1886 **超过了每侧 0.12 的内边距**，
 * 后画的 pill（`Board.tsx` 按 marks 顺序绘制）会盖住前一格**文字的右缘**
 * 约 0.069 单位，@390 约 1.5px。「半宽 < 1 格」的硬约束仍满足（0.594 < 1），
 * 手顺**总数也没减少**；但「三位数密排时数字仍读得出」这句
 * **我没有实测**（手上没有 ≥100 手的真实棋谱），只能说大概率，不是结论。
 */
/** 导出给测试：断言「渲染出来的半径就是这两个值」，而不只是「一大一小」。 */
export const CURRENT_STEP_RADIUS = 0.34
export const PLAIN_STEP_RADIUS = 0.3
const STEP_FONT_SIZE = 0.51

/**
 * 回放视图：棋盘 + 游标控制。
 *
 * 自动播放的定时器由 store 自己持有（**单一入口**，见 `replayStore` 的
 * `startTimer`），本组件只负责：卸载时如果还在播就停掉，
 * 以及把「手动定位」的意图转给 store。
 */
export function ReplayBoard({ store, onExit, extraPanel, onContinue, onShare }: ReplayBoardProps) {
  const {
    record, cursor, playing, speed, position,
    hasPrev, hasNext, stepPrev, stepNext, goTo, play, pause, setSpeed,
  } = useReplay(store)
  const [shareOpen, setShareOpen] = useState(false)

  /*
   * 走到头的那颗按钮当场被禁用，焦点掉到 `<body>`。落点是**反方向**那颗——
   * 到了终局还能往回走，回到开局还能往前走。自动播放播到头同理，落到「上一步」。
   */
  const handoff = useFocusHandoff()
  const startRef = useRef<HTMLButtonElement>(null)
  const endRef = useRef<HTMLButtonElement>(null)
  const prevRef = useRef<HTMLButtonElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)

  // 卸载时若还在播放，停掉 store 的定时器
  useEffect(() => {
    return () => {
      if (store.getState().playing) store.getState().pause()
    }
  }, [store])

  if (record === null) return null

  const total = record.moves.length

  /*
   * 落子编号：已走的每一手按顺序编号（label 省略时 Board 按下标显示 1/2/3…）。
   * 当前手（`cursor - 1`）那一枚半径略大——cursor 为 0 时没有当前手，
   * `-1` 不会命中任何下标，自然全是常规半径。
   */
  const marks = position.moves.map((point, index) => ({
    point,
    radius: index === cursor - 1 ? CURRENT_STEP_RADIUS : PLAIN_STEP_RADIUS,
    fontSize: STEP_FONT_SIZE,
  }))

  return (
    <>
      {/* 两栏栅格由 `PageShell` 的 flush 正文提供，这里只出棋盘与侧栏两块 */}
      <BoardStage>
        <Board
          board={position.board}
          lastMove={position.lastMove}
          winLine={position.winLine}
          nextPlayer={position.current}
          showCoords
          // 回放棋盘只读：interactive=false 时 Board 不会触发 onPlay，
          // 但仍要传一个满足签名的空实现
          interactive={false}
          onPlay={() => {}}
          marks={marks}
        />
      </BoardStage>

      <aside className={cx('order-2 space-y-3 px-3 pb-4 wide-layout:order-2', SIDE_PANEL_CLASS)}>
        <Panel title="回放" bodyClassName="space-y-3">
          {/*
            第几手是这块面板的题目：16px 半粗，紧挨着的时间轴不再重复一行计数
            （`ReplayTimeline` 里那一行留给读屏，见那边的注释）。
          */}
          <div className="flex items-baseline justify-between">
            <span className="text-sm text-muted">
              <span data-testid="move-counter" className="text-base font-semibold tabular-nums text-fg">
                {cursor} / {total}
              </span>{' '}
              手
            </span>
            {/*
              「还在下」是 `status === 'playing'`，**不是**「没赢也没认输」。
              `GameStatus` 有四态（`core/types.ts`）：`playing | won | draw | resigned`——
              早先这里列的是 `'won' || 'resigned'`，于是满盘和棋（`'draw'`）落进
              else，这一栏写着「对局中」，而它上面那条列表行明明写着「和棋」。
            */}
            <span data-testid="replay-status" className="text-xs text-faint">
              {position.status === 'playing'
                ? '对局中'
                : record.winner === null
                  ? '和棋'
                  : `${record.winner === 1 ? '黑' : '白'}方胜`}
            </span>
          </div>

          <ReplayTimeline cursor={cursor} total={total} onSeek={goTo} />

          {/*
            传输条：开局 · 上一步 · 播放 · 下一步 · 终局，一行五颗，紧贴时间轴。

            原先这五颗各占半行或一整行，与「继续对弈」「分享」一起堆成七行同等权重的通栏按钮，
            找「下一步」要在一堵墙里读字。播放控制是一组、而且是这块面板里用得最多的一组，
            所以收成一行图标——次序就是时间的方向。

            **名字一个字没变**：文字还在按钮里（`sr-only`），可访问名与 `textContent`
            同原来一样，读屏、语音控制、`getByRole('button', { name })` 都照旧；
            `title` 给鼠标用户一个悬停可见的说明。
          */}
          <div role="group" aria-label="回放控制" className="grid grid-cols-5 gap-1">
            <TransportButton
              ref={startRef}
              icon="start"
              label="开局"
              disabled={!hasPrev}
              onClick={(event) => {
                handoff(event.currentTarget, () => endRef.current)
                goTo(0)
              }}
            />
            <TransportButton
              ref={prevRef}
              icon="prev"
              label="上一步"
              disabled={!hasPrev}
              onClick={(event) => {
                handoff(event.currentTarget, () => nextRef.current)
                stepPrev()
              }}
            />
            {/*
              到尾之后「自动播放」没有可播的东西，禁用掉。
              原先它只按 `total === 0` 禁用，于是终局上按下去会先把按钮变成
              「暂停」、等一个 tick 才发现到头——现在 store 里也拦了一道。
            */}
            <TransportButton
              icon={playing ? 'pause' : 'play'}
              label={playing ? '暂停' : '自动播放'}
              disabled={!hasNext}
              onClick={(event) => {
                handoff(event.currentTarget, () => prevRef.current)
                if (playing) pause()
                else play()
              }}
            />
            <TransportButton
              ref={nextRef}
              icon="next"
              label="下一步"
              disabled={!hasNext}
              onClick={(event) => {
                handoff(event.currentTarget, () => prevRef.current)
                stepNext()
              }}
            />
            <TransportButton
              ref={endRef}
              icon="end"
              label="终局"
              disabled={!hasNext}
              onClick={(event) => {
                handoff(event.currentTarget, () => startRef.current)
                goTo(total)
              }}
            />
          </div>

          {/*
            速度是三选一，但用 `aria-pressed` 的切换按钮而不是 `role="radio"`：
            原生 radio 的方向键行为要自己实现，而这里三颗按钮本来就能逐个 Tab 到，
            语义上「按下去了哪一个」比「一组单选」更贴近事实。
            外观与分段控件同一套（槽 + 浮起的滑块）——它们在界面上是同一种东西。
          */}
          <div className="flex items-center gap-2">
            <span className="shrink-0 text-xs text-muted">速度</span>
            <div className="flex flex-1 gap-1 rounded-lg bg-surface-2 p-1" role="group" aria-label="播放速度">
              {(Object.keys(REPLAY_SPEED_LABELS) as readonly ReplaySpeed[]).map(
                (value) => (
                  <button
                    key={value}
                    type="button"
                    data-testid={`replay-speed-${value}`}
                    aria-pressed={speed === value}
                    onClick={() => setSpeed(value)}
                    className={cx(
                      // `h-7`：探针的命中区判据把 <24px 的可交互元素判红，留足余量
                      'h-7 flex-1 rounded-md text-xs transition',
                      speed === value
                        ? 'bg-raised font-medium text-fg shadow-panel'
                        : 'text-muted hover:text-fg',
                    )}
                  >
                    {REPLAY_SPEED_LABELS[value]}
                  </button>
                ),
              )}
            </div>
          </div>

          {/* 从这一手出发的两件事。放得下就并排，放不下（窄栏、文字放大）各占一行 */}
          {(onContinue !== undefined || onShare !== undefined) && (
            <div className="flex flex-wrap gap-2">
              {onContinue !== undefined && (
                <Button
                  className="flex-1"
                  onClick={() => {
                    if (playing) pause()
                    onContinue(cursor)
                  }}
                >
                  从这里继续对弈
                </Button>
              )}

              {onShare !== undefined && (
                <Button
                  className="flex-1"
                  onClick={() => {
                    if (playing) pause()
                    setShareOpen(true)
                  }}
                >
                  分享棋谱
                </Button>
              )}
            </div>
          )}

          {/*
            这一颗是**导航**，不是本页的主操作——同屏的主操作是右边分析面板的
            「开始分析」。页面工具栏里已经有一颗「← 棋谱列表」，这里降成文字入口（`ghost`）：
            留着是因为单列堆叠时工具栏在一屏之外，看完回放的人就在这里。
          */}
          <Button variant="ghost" size="sm" onClick={onExit}>
            ← 回到棋谱列表
          </Button>
        </Panel>

        {extraPanel}
      </aside>

      {shareOpen && onShare !== undefined && (
        <ShareLinkDialog
          open={shareOpen}
          title="分享棋谱"
          onClose={() => setShareOpen(false)}
          options={[
            {
              id: 'game',
              label: '分享整盘',
              description: `完整 ${total} 手棋谱；接收者可保存到棋谱库`,
              generate: () => onShare('game', cursor),
            },
            {
              id: 'current',
              label: `分享第 ${cursor} 手局面`,
              description: '接收者只会看到当前回合，并可保存为自定义局面',
              generate: () => onShare('current', cursor),
            },
          ]}
        />
      )}
    </>
  )
}

/** 传输条上的五种图标。同一个 24 格画布、同一条线宽，换的只有路径。 */
const TRANSPORT_ICONS = {
  start: 'M7 6v12M18 6.5v11L10 12Z',
  prev: 'M16 6.5v11L8 12Z',
  play: 'M9 6.5v11l9-5.5Z',
  pause: 'M9 6.5v11M15 6.5v11',
  next: 'M8 6.5v11l8-5.5Z',
  end: 'M17 6v12M6 6.5v11l8-5.5Z',
} as const

interface TransportButtonProps {
  readonly icon: keyof typeof TRANSPORT_ICONS
  /** 按钮的名字。画面上看不见（`sr-only`），读屏与测试读到的仍是它。 */
  readonly label: string
  readonly disabled: boolean
  readonly onClick: (event: MouseEvent<HTMLButtonElement>) => void
  readonly ref?: Ref<HTMLButtonElement>
}

function TransportButton({ icon, label, disabled, onClick, ref }: TransportButtonProps) {
  return (
    <Button ref={ref} title={label} disabled={disabled} onClick={onClick} className="px-0">
      {/* 图标是装饰：名字由下面那段文字给。别往 svg 里加 `<title>`——它会进 `textContent` */}
      <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5">
        <path
          d={TRANSPORT_ICONS[icon]}
          fill="currentColor"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="sr-only">{label}</span>
    </Button>
  )
}

function useReplay(store: UseBoundStore<StoreApi<ReplayStore>>): ReplayStore {
  return useStore(store)
}
