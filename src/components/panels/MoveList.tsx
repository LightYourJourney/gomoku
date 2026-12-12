import { useEffect, useRef } from 'react'
import { cx } from '../../lib/cx'
import { formatPoint } from '../../lib/coords'
import { moverAt } from '../../core/game'
import { BLACK, type Player, type Point } from '../../core/types'

export interface MoveListProps {
  moves: readonly Point[]
  firstPlayer: Player
  lastMove: Point | null
}

interface MoveRow {
  readonly turn: number
  readonly black: Point | null
  readonly white: Point | null
}

function buildRows(moves: readonly Point[], firstPlayer: Player): MoveRow[] {
  const rows: MoveRow[] = []

  moves.forEach((point, index) => {
    const turn = Math.floor(index / 2) + 1
    const mover = moverAt(index, firstPlayer)
    const row = rows[turn - 1] ?? { turn, black: null, white: null }

    rows[turn - 1] = mover === BLACK ? { ...row, black: point } : { ...row, white: point }
  })

  return rows
}

function isSamePoint(a: Point | null, b: Point | null): boolean {
  return a !== null && b !== null && a.x === b.x && a.y === b.y
}

export function MoveList({ moves, firstPlayer, lastMove }: MoveListProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const rows = buildRows(moves, firstPlayer)

  useEffect(() => {
    const element = scrollRef.current
    if (element !== null) element.scrollTop = element.scrollHeight
  }, [moves.length])

  if (rows.length === 0) {
    return <p className="px-1 py-6 text-center text-xs text-faint">尚未落子</p>
  }

  /*
    上限从 288px 收到 224px（可视手数 18 → 14）。
    列表本来就自带滚动，这不是「少看几手」，而是**让最后一块面板不再掉到折线以下**
    ——右栏溢出 67px 时，被切掉的正是这一块的底部。
    收紧的条件是两栏（`wide-layout`），与对战页右栏的出现条件一致；原先写的 `lg:`
    在 768–1023 横屏两栏下不命中，那一档列表仍按单列的 256px 算。
  */
  return (
    /*
      棋谱格（第七轮 F16）：「手数 | 黑 | 白」三列、一行一回合，细格线由行下沿与手格左边的边框画出来，
      整块垫在一层纸上（`.move-paper`，渐变画的底纹，浅深各一套）。条纹行去掉了——格线已经分了行。
      列头与行共用同一份栅格（2rem 手数列、两列等宽）；两边都留稳定的滚动条槽（`scrollbar-gutter`），
      经典滚动条出现时列表那一侧会窄一条，不留的话列头与列错位。
    */
    <div data-testid="movelist-paper" className="move-paper overflow-hidden rounded-md border border-paper-rule">
      {/*
        列头：「谁走的」不再只靠圆点的颜色（F10）。放在滚动区**外面**，列表滚动时它还在。
        对读屏是 `aria-hidden`：这是个 `<ol>`，不是表格，没有「列头」的语义可挂；改由每一手自己带一个
        `sr-only` 的「黑」「白」（见 `MoveCell`）——同一信息只念一遍。
        列固定是颜色而不是先后手：白先时第一行的白那一手排在第二列，列头仍然对得上。
      */}
      <div
        aria-hidden="true"
        data-testid="movelist-head"
        className="grid grid-cols-[2rem_1fr_1fr] items-center overflow-y-hidden border-b border-paper-rule text-xs text-faint [scrollbar-gutter:stable]"
      >
        <span />
        <span className="border-l border-paper-rule px-2 py-1">黑</span>
        <span className="border-l border-paper-rule px-2 py-1">白</span>
      </div>
      {/*
        上限从 288px 收到 224px（可视手数 18 → 14）。
        列表本来就自带滚动，这不是「少看几手」，而是**让最后一块面板不再掉到折线以下**
        ——右栏溢出 67px 时，被切掉的正是这一块的底部。
        收紧的条件是两栏（`wide-layout`），与对战页右栏的出现条件一致；原先写的 `lg:`
        在 768–1023 横屏两栏下不命中，那一档列表仍按单列的 256px 算。
      */}
      <div ref={scrollRef} className="max-h-64 overflow-y-auto [scrollbar-gutter:stable] wide-layout:max-h-56">
        <ol className="text-xs">
          {rows.map((row) => (
            <li
              key={row.turn}
              data-testid="movelist-row"
              className="grid grid-cols-[2rem_1fr_1fr] items-stretch border-b border-paper-rule last:border-b-0"
            >
              <span className="py-1 pr-2 text-right text-faint">{row.turn}</span>
              <MoveCell point={row.black} player={BLACK} highlighted={isSamePoint(row.black, lastMove)} />
              <MoveCell point={row.white} player={2} highlighted={isSamePoint(row.white, lastMove)} />
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}

interface MoveCellProps {
  point: Point | null
  player: Player
  highlighted: boolean
}

function MoveCell({ point, player, highlighted }: MoveCellProps) {
  if (point === null) {
    return <span className="border-l border-paper-rule px-2 py-1 text-faint">—</span>
  }

  return (
    <span
      data-testid={`move-${point.x}-${point.y}`}
      className={cx(
        'inline-flex items-center gap-2 border-l border-paper-rule px-2 py-1 tabular-nums',
        /*
         * 最后一手的底色是 **accent**，不是 danger。
         *
         * Phase 03 把棋盘上那圈红环换掉时漏了这一处——同一个毛病、同一个 feature：
         * `--c-danger` 是「认输 / 错误 / 判错反馈」的颜色（`DESIGN.md` §2.2），
         * 而「最后一手」只是**列表里的当前项**，正对 §2.2 给 accent 的定义
         * （「主操作、当前选中项」）。侧栏里一条红杠和原先那圈红环一样扎眼。
         * 与 `MatchBar` 的行动方高亮（`bg-accent-soft text-accent`）也是同一套说法。
         * 现在手格是整格，高亮就是把这一格填满。
         */
        highlighted ? 'bg-accent-soft text-accent' : 'text-muted',
      )}
    >
      <span
        aria-hidden="true"
        // 黑点的底色（浅色纯黑、深色实心中灰）在样式表里（`.stone-dot-black-flat`）；内联 background / box-shadow 会盖掉它，所以黑点不写
        className={cx('inline-block h-2 w-2 shrink-0 rounded-full', player === BLACK && 'stone-dot-black-flat')}
        style={
          player === BLACK
            ? undefined
            : { background: 'var(--c-stone-white-a)', boxShadow: 'inset 0 0 0 1px rgb(0 0 0 / 0.2)' }
        }
      />
      {/* 读屏用：列头是 aria-hidden 的，这一手是谁走的由这里说 */}
      <span className="sr-only">{player === BLACK ? '黑' : '白'}</span>
      {formatPoint(point)}
    </span>
  )
}
