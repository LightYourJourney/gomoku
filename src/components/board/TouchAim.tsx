import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { idx } from '../../core/board'
import { BOARD_SIZE, type Board as BoardModel, type Player, type Point } from '../../core/types'
import { motionClass } from '../../lib/motion'

export interface TouchAimProps {
  /** 棋盘的 svg：在它上面按下才算，坐标也按它换算 */
  readonly svgRef: RefObject<SVGSVGElement | null>
  readonly board: BoardModel
  /** 该谁走：决定预览子的颜色 */
  readonly player: Player
  /** 松手时瞄准的那个空点 */
  readonly onPick: (point: Point) => void
}

/** 按住这么久不动才算瞄准；没到就抬起是轻点。 */
const HOLD_MS = 200
/** 手指离按下点不超过这么远都算「不动」。 */
const SLOP = 10
const EXTENT = BOARD_SIZE - 1
/** 放大镜直径；样子在 `index.css` 的 `.aim-loupe`，两处要一致 */
const LOUPE = 136
/** 放大镜中心在手指正上方（顶上放不下时改为横移）这么远，手指压不到它。 */
const LIFT = 112
const EDGE = 8
/** 放大镜里看得到的格数 */
const SPAN = 3.6
/** 过 (x, y) 的一横一竖：棋盘线与十字线都是它 */
const lines = (x: number, y: number) => `M0 ${y}H${EXTENT}M${x} 0V${EXTENT}`
const GRID = Array.from({ length: BOARD_SIZE }, (_, i) => lines(i, i)).join('')
/** 星位：零长线段加圆头 */
const STARS = 'M3 3h0M11 3h0M3 11h0M11 11h0M7 7h0'

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)

/** 手指下最近的交叉点；手指不在木板（整个 svg）上就没有目标。viewBox 四周各留一格。 */
function pointAt(svg: SVGSVGElement, x: number, y: number): Point | null {
  const rect = svg.getBoundingClientRect()
  if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return null
  const toCell = (offset: number) => clamp(Math.round((offset / rect.width) * (EXTENT + 2) - 1), 0, EXTENT)
  return { x: toCell(x - rect.left), y: toCell(y - rect.top) }
}

function placeLoupe(node: HTMLElement | null, { x, y }: { x: number; y: number }): void {
  if (node === null) return
  const half = LOUPE / 2
  let cx = x
  let cy = y - LIFT
  if (cy - half < EDGE) {
    cy = half + EDGE
    cx = x + (x < window.innerWidth / 2 ? LIFT : -LIFT)
  }
  cx = clamp(cx, half + EDGE, window.innerWidth - half - EDGE)
  node.style.transform = `translate(${cx - half}px, ${cy - half}px)`
}

const cross = (at: Point) => (
  <path d={lines(at.x, at.y)} stroke="var(--c-mark-accent)" strokeWidth={0.09} />
)

/** 平涂的子；白子靠描边从浅色木纹上分出来。 */
const disc = (x: number, y: number, player: Player, key?: number) => (
  <circle
    key={key}
    cx={x}
    cy={y}
    r={0.43}
    fill={`var(--c-stone-${player === 1 ? 'black-b' : 'white-a'})`}
    stroke="rgba(70,56,30,.5)"
    strokeWidth={0.03}
  />
)

/** 与「落子前确认」的预览子同一种画法：半透明的子，外面反色晕加强调色环。 */
const preview = ({ x, y }: Point, player: Player, testId?: string) => (
  <g data-testid={testId} data-player={player} fill="none">
    <g opacity={0.72}>{disc(x, y, player)}</g>
    <circle cx={x} cy={y} r={0.49} stroke={`var(--c-stone-${player === 1 ? 'white-a' : 'black-b'})`} strokeWidth={0.15} />
    <circle cx={x} cy={y} r={0.49} stroke="var(--c-accent)" strokeWidth={0.075} />
  </g>
)

/**
 * 触屏按住瞄准：十字线、预览子与手指上方的放大镜。
 *
 * 状态住在这里而不是 `Board`：`Board` 一渲染就是 225 格，手指每挪一格都重画整盘会卡。
 * 放大镜挂到 `body`：棋盘容器有 `overflow: hidden` 与 `container-type: size`。
 */
export function TouchAim({ svgRef, board, player, onPick }: TouchAimProps) {
  const [target, setTarget] = useState<Point | null>(null)
  const finger = useRef({ x: 0, y: 0 })
  const loupe = useRef<HTMLDivElement | null>(null)
  const latest = useRef({ board, onPick })
  const cancel = useRef(() => {})
  // 放大镜刚挂上时还没有下一次 move，位置在画出来之前补上
  useLayoutEffect(() => {
    // 瞄着的时候盘面变了（另一只手点了悔棋、重开）：瞄的是旧盘面，这一下作废
    if (latest.current.board !== board) cancel.current()
    latest.current = { board, onPick }
    placeLoupe(loupe.current, finger.current)
  })

  useEffect(() => {
    const svg = svgRef.current
    if (svg === null) return
    let press: { id: number; x: number; y: number; state: 'wait' | 'aim' | 'slide'; timer: number } | null = null
    // 瞄准或滑动之后浏览器可能补发一次 click，吞掉它
    let swallow = false

    const show = () => {
      const next = pointAt(svg, finger.current.x, finger.current.y)
      setTarget((old) => (old?.x === next?.x && old?.y === next?.y ? old : next))
    }
    const end = () => {
      window.clearTimeout(press?.timer)
      press = null
      setTarget(null)
    }
    cancel.current = () => {
      if (press?.state !== 'aim') return
      press.state = 'slide'
      setTarget(null)
    }
    const onDown = (event: PointerEvent) => {
      swallow = false
      // 已经被别处用掉的一下（例如点棋盘收起规则浮层）不瞄准
      if (event.defaultPrevented) return
      if (!event.isPrimary || (event.pointerType !== 'touch' && event.pointerType !== 'pen')) return
      end()
      const { pointerId: id, clientX: x, clientY: y } = event
      finger.current = { x, y }
      const timer = window.setTimeout(() => {
        if (press === null) return
        press.state = 'aim'
        show()
      }, HOLD_MS)
      press = { id, x, y, state: 'wait', timer }
    }
    const onMove = (event: PointerEvent) => {
      if (press?.id !== event.pointerId) return
      finger.current = { x: event.clientX, y: event.clientY }
      if (press.state === 'aim') {
        placeLoupe(loupe.current, finger.current)
        show()
      } else if (press.state === 'wait' && Math.hypot(event.clientX - press.x, event.clientY - press.y) > SLOP) {
        window.clearTimeout(press.timer)
        press.state = 'slide'
      }
    }
    const onUp = (event: PointerEvent) => {
      if (press?.id !== event.pointerId) return
      const { state } = press
      end()
      if (state === 'wait') return
      swallow = true
      if (state !== 'aim') return
      const point = pointAt(svg, event.clientX, event.clientY)
      if (point !== null && latest.current.board[idx(point.x, point.y)] === 0) latest.current.onPick(point)
    }
    const onCancel = (event: PointerEvent) => {
      if (press?.id === event.pointerId) end()
    }
    const onClick = (event: Event) => {
      if (!swallow) return
      swallow = false
      // React 的 onClick 委托在根节点上，在 svg 这里截住就到不了
      event.stopPropagation()
    }
    // Windows 触屏上，长按菜单是抬手之后才来的，所以刚瞄完那一下也拦
    const onMenu = (event: Event) => {
      if (press !== null || swallow) event.preventDefault()
    }

    const bound = new AbortController()
    const { signal } = bound
    svg.addEventListener('pointerdown', onDown, { signal })
    svg.addEventListener('click', onClick, { signal })
    svg.addEventListener('contextmenu', onMenu, { signal })
    // 挂在 window 上：手写笔不一定像触摸那样把后续事件都留给按下的那一格，拖出棋盘再抬也得收得到
    window.addEventListener('pointermove', onMove, { signal })
    window.addEventListener('pointerup', onUp, { signal })
    window.addEventListener('pointercancel', onCancel, { signal })
    return () => {
      window.clearTimeout(press?.timer)
      bound.abort()
    }
  }, [svgRef])

  if (target === null) return null

  const empty = board[idx(target.x, target.y)] === 0
  const fade = motionClass('aimIn')

  return (
    <g data-testid="aim-cross" className={`aim-cross ${fade}`} aria-hidden="true" pointerEvents="none">
      {cross(target)}
      {empty && preview(target, player, 'aim-stone')}
      {createPortal(
        <div
          ref={loupe}
          data-testid="aim-loupe"
          aria-hidden="true"
          className={`board-ink aim-loupe ${fade}`}
        >
          <svg viewBox={`${target.x - SPAN / 2} ${target.y - SPAN / 2} ${SPAN} ${SPAN}`}>
            <path d={GRID} stroke="var(--c-grid)" strokeWidth={0.032} />
            <path d={STARS} stroke="var(--c-star)" strokeWidth={0.18} strokeLinecap="round" />
            {Array.from(board, (value, i) => value !== 0 && disc(i % BOARD_SIZE, Math.floor(i / BOARD_SIZE), value as Player, i))}
            {cross(target)}
            {empty && preview(target, player)}
          </svg>
        </div>,
        document.body,
      )}
    </g>
  )
}
