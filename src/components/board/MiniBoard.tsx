import { idx } from '../../core/board'
import { BOARD_SIZE, type Board as BoardModel, type Point } from '../../core/types'
import { cx } from '../../lib/cx'

export interface MiniBoardProps {
  readonly board: BoardModel
  /** 成五的那一线；有的话画一道强调色，一眼看得出是怎么赢的。 */
  readonly winLine?: readonly Point[] | null
  readonly className?: string
}

/** 取景窗至少这么多路：只有三五颗子的局面不该被放大成满屏的几个圆。 */
const MIN_SPAN = 7
/** 棋子群外面留几路。 */
const PADDING = 1
const LAST = BOARD_SIZE - 1

interface Frame {
  readonly x: number
  readonly y: number
  readonly span: number
}

/**
 * 取景：正方形，包住所有棋子再各留一路，至少七路，不出棋盘。
 *
 * 缩略盘只有四五十像素，整张十五路画进去一颗子不到 4px；棋子通常聚在一处，
 * 按它们取景能把一颗子放大到 5–7px，棋形才认得出。空盘取中间七路。
 */
function frameOf(board: BoardModel): Frame {
  let minX = BOARD_SIZE
  let minY = BOARD_SIZE
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      if (board[idx(x, y)] === 0) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  if (maxX < 0) {
    const start = (BOARD_SIZE - MIN_SPAN) / 2
    return { x: start, y: start, span: MIN_SPAN - 1 }
  }
  const span = Math.min(LAST, Math.max(maxX - minX, maxY - minY, MIN_SPAN - 1 - PADDING * 2) + PADDING * 2)
  // 以棋子群为中心，再夹回棋盘里：贴边的棋形就让它贴边，边线本身是信息
  const clamp = (center: number): number => Math.max(0, Math.min(LAST - span, Math.round(center - span / 2)))
  return { x: clamp((minX + maxX) / 2), y: clamp((minY + maxY) / 2), span }
}

/**
 * 缩略盘：列表里指代「这一盘棋」的小图。
 *
 * 与 `Board` 是两回事——没有木纹、坐标、命中区与动效，一颗子就是一个平涂的圆，
 * 五十行的列表里画五十张也不费事。纯装饰：旁边的文字已经说了是哪一局，读屏跳过它。
 */
export function MiniBoard({ board, winLine = null, className }: MiniBoardProps) {
  const frame = frameOf(board)
  const lines: number[] = []
  for (let i = 0; i <= frame.span; i++) lines.push(i)
  // 窗口外半路也画出来：线伸到图的边上，看得出棋盘还在延续；真到了盘边，线就停在边线上
  const lineStart = (origin: number): number => (origin === 0 ? 0 : -0.5)
  const lineEnd = (origin: number): number => (origin + frame.span === LAST ? frame.span : frame.span + 0.5)

  const stones: Array<{ readonly x: number; readonly y: number; readonly black: boolean }> = []
  for (let y = frame.y; y <= frame.y + frame.span; y++) {
    for (let x = frame.x; x <= frame.x + frame.span; x++) {
      const cell = board[idx(x, y)]
      if (cell !== 0) stones.push({ x: x - frame.x, y: y - frame.y, black: cell === 1 })
    }
  }

  const first = winLine?.[0]
  const last = winLine?.[winLine.length - 1]

  return (
    <svg
      aria-hidden="true"
      data-testid="mini-board"
      viewBox={`-0.75 -0.75 ${frame.span + 1.5} ${frame.span + 1.5}`}
      className={cx('board-ink block shrink-0 rounded-md border border-board-edge/50 bg-board-a', className)}
    >
      <g stroke="var(--c-grid)" strokeWidth={0.06} opacity={0.7}>
        {lines.map((i) => (
          <line key={`h${i}`} x1={lineStart(frame.x)} y1={i} x2={lineEnd(frame.x)} y2={i} />
        ))}
        {lines.map((i) => (
          <line key={`v${i}`} x1={i} y1={lineStart(frame.y)} x2={i} y2={lineEnd(frame.y)} />
        ))}
      </g>
      {/*
        成五的那一线：垫在棋子**下面**的一条色带，比棋子宽一圈。
        画成压在棋子上的细线试过——强调色压在黑子上只有 1.25:1，五颗黑子连成的线上等于没画。
      */}
      {first !== undefined && last !== undefined && winLine !== null && winLine.length >= 2 && (
        <line
          data-testid="mini-board-win"
          x1={first.x - frame.x}
          y1={first.y - frame.y}
          x2={last.x - frame.x}
          y2={last.y - frame.y}
          stroke="var(--c-accent)"
          strokeWidth={1.3}
          strokeLinecap="round"
          opacity={0.55}
        />
      )}
      {stones.map((stone) => (
        <circle
          key={`${stone.x}-${stone.y}`}
          cx={stone.x}
          cy={stone.y}
          r={0.44}
          fill={stone.black ? 'var(--c-stone-black-b)' : 'var(--c-stone-white-a)'}
          // 白子在浅色木纹上只有 1.5:1，这么小的尺寸下没有描边就是木板上的一个洞
          stroke={stone.black ? 'none' : 'rgb(48 34 12 / 0.8)'}
          strokeWidth={0.1}
        />
      ))}
    </svg>
  )
}
