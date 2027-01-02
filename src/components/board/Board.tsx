import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type CSSProperties } from 'react'
import { idx } from '../../core/board'
import { BOARD_SIZE, type Board as BoardModel, type Player, type Point } from '../../core/types'
import { columnLabel, formatPoint, rowLabel } from '../../lib/coords'
import { motionClass, WIN_RING_START_MS, WIN_RING_STEP_MS } from '../../lib/motion'
import { TouchAim } from './TouchAim'

export type MarkTone = 'accent' | 'good' | 'bad'

export interface BoardMark {
  readonly point: Point
  /** 标记上的文字。省略时按数组下标显示 1/2/3… */
  readonly label?: string
  /** 默认 `accent`（强调色，AI 提示用）；`good` / `bad` 用于判题反馈。 */
  readonly tone?: MarkTone
  /**
   * 圆的半径，默认 0.4（一格为 1）。
   *
   * 回放的落子编号用小半径（0.30）：默认尺寸会把棋子整个盖住，
   * 看不出那一手是黑是白——编号的意义就少了一半。
   */
  readonly radius?: number
  /**
   * 文字字号（用户单位）。默认跟半径走（`radius * 1.25`）。
   *
   * **为什么要能单独指定。** 默认系数把字号绑死在半径上，而半径又被
   * 「棋子得露在编号外面」绑死（要 `< STONE_RADIUS = 0.44`）。回放编号于是
   * 卡在 6.91px，够不着 `DESIGN.md` §7.5.2 的 10px 下限。
   * 但徽标的**高度是 `2r`**，字号用满到 `1.7r` 仍装得下——被绑死的这两个量
   * 本来就不必同步。回放编号据此只把半径提到棋子还露得出的 0.30，
   * 字号按 10px 反推，两头都保住。
   *
   * 代价写在 `ReplayBoard` 那边：三位数手数的 pill 会宽到与邻格轻微重叠，
   * 因为 pill 的宽度只取决于字号。
   */
  readonly fontSize?: number
  /**
   * 画法。默认 `badge`：一块带底色的圆牌（提示的 1 / 2 / 3、判题的对错——它们多半落在空点上，要有底）。
   *
   * `ink`：**没有底牌，数字直接印在棋子上**，颜色取所在棋子的反色——印刷棋谱的画法，回放的手数用它。
   * 圆牌压在棋子上会把黑白盖掉大半（原先为此把半径压到 0.30，仍然是一块绿）；印上去的数字不占棋子的颜色。
   * 落在空点上时用坐标字的颜色。`tone` / `radius` 对它不起作用。
   *
   * `ring`：没有底牌也没有字，只在那颗子外面圈一圈（与胜利环、当前手的环同一套画法），颜色按 `tone`——走错的那一手。
   */
  readonly variant?: 'badge' | 'ink' | 'ring'
  /** 只对 `ink` 有意义：这是当前这一手，给它那颗子加一圈环（与胜利环同一套「反色晕 + 强调色」）。 */
  readonly current?: boolean
}

/**
 * 三种色调对应的填充色。按盘面配色（`index.css` 的 `--c-mark-*`，挂在 `.board-ink` 上）：
 * 徽标对木纹要有 3:1，页面的强调色与对错色做不到（见那里的注释）。
 */
const MARK_FILL: Record<MarkTone, string> = {
  accent: 'var(--c-mark-accent)',
  good: 'var(--c-mark-good)',
  bad: 'var(--c-mark-bad)',
}

export interface BoardProps {
  board: BoardModel
  lastMove: Point | null
  winLine: readonly Point[] | null
  /** 下一手是谁，用于悬停预览的棋子颜色 */
  nextPlayer: Player
  showCoords: boolean
  /** 是否允许落子（轮到自己、且对局未结束） */
  interactive: boolean
  /**
   * 棋盘上的标记。AI 提示的候选点、教学里标出的关键点、判题的对错反馈都走它，
   * 按给定顺序画在棋子之上。
   *
   * **标记原样渲染，不做过滤**——包括画在已有棋子的交叉点上。判题反馈正需要这样：
   * 「这一手走错了」的标记就该落在那颗刚落下的子上。这里曾经有一条「跳过已占用点」
   * 的兜底，结果是反馈标记被静默吃掉，什么错都不报。
   *
   * 一致性由调用方负责，而两个调用方本来就满足：提示与练习的标记都在局面变化的
   * 那一刻清空，所以标记永远对应当前局面。
   */
  marks?: readonly BoardMark[]
  /**
   * 编辑器模式：点击/回车作用在**任意交叉点**（包括已有棋子），用于放置/覆盖/擦除。
   * 与正式对战、教学、复盘的 `onPlay` 职责明确分开——那些模式仍然拒绝占用点。
   */
  editMode?: boolean
  /** 编辑模式下的点击/回车回调；未传时 editMode 无实际动作。 */
  onEdit?: (point: Point) => void
  /**
   * 落子前确认（设置里的同名开关，默认关）。
   *
   * 开了以后，点一个空点（或在它上面按回车）只把预览子**放**在那里；再点同一点才真的落子。
   * 点别的空点是把预览挪过去，Esc 取消。手机上一格只有二十来像素，点偏是常事，
   * 这一步把「点偏」从「下错一手」降成「预览放错了地方」。编辑模式不受影响。
   */
  confirmMove?: boolean
  onPlay: (point: Point) => void
  /**
   * 棋盘有焦点时的快捷键：H / h → `'hint'`，U / u → `'undo'`。
   *
   * 棋盘只负责「认出这个键」，**能不能用由调用方判断**（轮不到自己、没有可悔的手时调用方什么都不做）。
   * 带 Ctrl / Meta / Alt 的组合不触发（Ctrl+U 是查看源码、Cmd+H 是隐藏窗口，那是浏览器的），
   * 输入法组合输入中也不触发。传了才生效，可访问名里也才会多说一句。
   */
  onShortcut?: (action: BoardShortcut) => void
}

export type BoardShortcut = 'hint' | 'undo'

/**
 * 被聚焦的元素此刻是不是该画焦点环。
 *
 * 鼠标点一下后浏览器报 `:focus-visible` 为假，键盘 Tab 进来则为真。
 * 不认这个伪类的环境（旧浏览器会抛语法错误）按键盘处理：宁可多画一个环，也不能让键盘用户看不到自己在哪。
 * 返回真只用来**撤销**「指针带进来的」判断，所以抛错时的兜底方向是安全的。
 */
function isFocusVisible(target: EventTarget): boolean {
  if (!(target instanceof Element)) return true
  try {
    return target.matches(':focus-visible')
  } catch {
    return true
  }
}

/** 棋盘外留一圈空白：坐标标签有地方放，棋盘也不至于顶到边框。 */
const MARGIN = 1
const EXTENT = BOARD_SIZE - 1
const VIEW_SIZE = EXTENT + MARGIN * 2
const VIEW_BOX = `${-MARGIN} ${-MARGIN} ${VIEW_SIZE} ${VIEW_SIZE}`

const STONE_RADIUS = 0.44

/**
 * 最后一手用一颗**与所在棋子反色的小点**标出，而不是一圈红环。
 *
 * 为什么换掉红环：`--c-danger` 是「认输 / 错误 / 判错」的颜色，
 * 而最后一手只是一次正常的落子——语义错位。更要紧的是量：
 * 环的着墨 `2π × 0.47 × 0.075 ≈ 0.22` 格²（相当于一颗棋子的 36%），
 * 却是整块棋盘上**唯一带色相**的东西，于是 30 手的局面里眼睛第一眼落在它身上。
 * 点在 0.13 半径下着墨 `π × 0.13² ≈ 0.053` 格²，**少 76%**，
 * 而且永远与所在棋子反色，黑白子上都清楚。
 *
 * 尺寸下限：最小支持棋盘 320px 时一格 20px，点直径 `0.26 × 20 = 5.2px`。
 * 这个数不许再降——再小就找不着了（用例里钉着）。
 */
const LAST_MOVE_DOT_RADIUS = 0.13

/** 标记徽标两侧的内边距（用户单位）。 */
const BADGE_PADDING = 0.12

/**
 * 标记外沿的一圈暗线。第五轮起徽标按盘面配色（`--c-mark-*`），对木纹已经 ≥ 3:1，
 * 这圈线不再是「认得出」的前提，只是再勾一道边：胡桃上的浅色徽标、青石上的深色徽标，边缘都更利落。
 * 徽标里的字对徽标底色 ≥ 4.5:1（`lib/contrast.test.tsx`「盘上标记的徽标」与探针判据 7 守着）。
 */
const MARK_OUTLINE = { stroke: 'rgb(0 0 0 / 0.42)', strokeWidth: 0.04 } as const

/** 可交互棋盘上不超过这个数的标记按次序错开点出（提示最多三个）；更多时一起出现。 */
const STAGGERED_MARKS = 5

/** 标记里的数字等宽：1 与 8 一样宽，两位数的 pill 才不会忽宽忽窄。 */
const TABULAR: CSSProperties = { fontVariantNumeric: 'tabular-nums' }

/** 两位以上的纯数字标签（回放编号的 10 起）。它们的宽度要压到估宽，理由见 `labelWidth`。 */
const MULTI_DIGIT = /^\d{2,}$/

/**
 * 印在棋子上的数字（`variant: 'ink'`）的字号与宽度，用户单位。
 *
 * 约束是「整串字落在棋子的圆里」（半径 `STONE_RADIUS = 0.44`）和「390 宽的棋盘上不小于 10px」
 * （一格约 21.25px，`DESIGN.md` §7.5.2）：
 * - 一、二位：字号 0.51（10.8px）。两位数压到估宽 0.632，字高一半约 0.18 处的弦长 0.80，装得下。
 * - 三位：按 0.51 估宽 0.95，比棋子直径还宽。字号取 0.5（最小支持的 360 视口下一格约 20.4px，
 *   正好 10.2px），整串横向压到 0.72——印刷棋谱里的三位数也是窄体。
 *   数字上下沿那一高度的弦长约 0.80；给不同系统的字形外伸量留出余量。
 *
 * **怎么压窄**：先用 `textLength` + `lengthAdjust="spacing"` 把这串字钉在估宽上（各家在小字号下自动加的
 * 字距不一样，这一步把它们拉齐，第二轮就是这么做的），再用 `transform` 横向缩到目标宽度。
 * 不用 `lengthAdjust="spacingAndGlyphs"` 一步到位：Firefox 画出来是对的，但它的 `getBBox()` 与
 * `getBoundingClientRect()` 报的仍是没压之前的宽度（实测 0.92 格对 Chrome 的 0.74），
 * 「字有没有出圆」在它那儿量不出来——守卫量不了的东西等于没守。
 */
const INK_FONT_SIZE = 0.51
const INK_FONT_SIZE_3 = 0.5
const INK_WIDTH_3 = 0.72
const THREE_DIGITS = /^\d{3,}$/

/**
 * 按标签估算文字宽度，用来决定底色徽标要多大。
 *
 * 全角按 1 em、半角按 0.62 em 估，宁可在两侧多留一点白，
 * 也不让字出框——出框的白字会落到木纹上，直接看不见。
 * 0.62 em 原是按等宽族定的。现在标记用正文字族的等宽数字（`tabular-nums`、600 字重），
 * 它**比 0.62 em 宽，而且各家不一样宽**：系统字体在很小的标称字号下会自动加大字距
 *（SVG 里的字号是 0.5 上下的用户单位，浏览器按这个标称值选字距，之后才整体放大）。
 * 实测三位数的回放编号（字号 0.51）比估宽每侧多出：Chrome 0.059 格、Firefox 0.122 格——
 * 后者已经超过每侧 0.12 的内边距，字会顶出 pill（`e2e/review.spec.ts`「三位数的回放编号」
 * 在 Firefox 上红过）。
 *
 * 所以多位数字不再赌字体：渲染时用 `textLength` 把这串字**压到估宽**（见 `MULTI_DIGIT`），
 * 只收字距、不压字形。估宽于是对数字重新成立，pill 的宽度不用动
 *（系数调大的话相邻两个三位数编号的重叠会从 0.19 格涨到 0.31 格）。
 * 中文标签不做这层约束：全角按 1 em 估本来就够，那条「标记的文字完全落在底色里」一直是绿的。
 */
function labelWidth(label: string, fontSize: number): number {
  let em = 0
  for (const ch of label) em += (ch.codePointAt(0) ?? 0) > 0x2e80 ? 1 : 0.62
  return em * fontSize
}

/**
 * 徽标的宽度：**贴着标签生长**。
 *
 * 一个字时它小于「直径 2r 的圆」，于是仍然画圆；两个字以上超过圆的直径，改画 pill。
 *
 * **边界要说准**：回放编号在半径 0.30 / 字号 0.51 下，**1–9 手仍是圆、
 * 第 10 手起变成 pill**（`badgeWidth('10', 0.30, 0.51) = 0.872 > 0.60`）。
 * 这不是意外——两位数塞进 0.6 宽的圆里本来就贴着边，pill 反而更好读；
 * 但别在别处写「编号外观零变化」，那句只对一位数成立。
 * 判题标记（「对」/「错」）与提示编号（1/2/3）不受影响，它们走默认的 `radius * 1.25`。
 *
 * 硬约束（用例钉着）：**半宽必须 < 1 格**。相邻交叉点在 1 格外，
 * 半宽不到一格就永远盖不到相邻棋子的**中心**——被压住的棋子至少还看得出黑白。
 *
 * - 默认字号（`radius * 1.25`，`radius = 0.4`）：3 个汉字 1.74（半宽 0.87，安全），
 *   4 个字 2.24（半宽 1.12，破线）。
 * - 回放编号（字号 0.51）：三位数是 1.189（半宽 0.594）——仍在「半宽 < 1 格」线上，
 *   但相邻两个三位数编号会各伸 0.594、**重叠 0.1886 单位**（@390 约 4px）。
 *   这个重叠**比每侧 0.12 的内边距还大**，所以后画的那个会盖住前一格**文字的右缘**
 *   （约 0.069 单位）。完整的代价写在 `ReplayBoard` 的常量注释里。
 */
function badgeWidth(label: string, radius: number, fontSize: number): number {
  return Math.max(radius * 2, labelWidth(label, fontSize) + BADGE_PADDING * 2)
}

/**
 * 命中区是边长一整格的正方形，相邻格子严丝合缝地铺满棋盘。
 *
 * 不用圆形热区：半径半格的圆只会在相邻交叉点处相切，格与格之间留下死区，
 * 手指点偏一点就没反应。整格命中意味着「点在哪一格就下在哪一个交叉点」。
 *
 * 必须同时把 strokeWidth 置 0：`pointer-events: all` 的命中范围是「内部 + 周界」，
 * 而未指定 stroke 时 stroke-width 的初始值是 1，每个格子会向外多出半格，
 * 于是点在交叉点正中反而会落到右下相邻的那一格去。
 */
const HALF_CELL = 0.5

/** 天元与四个星位，棋盘的定位参照。 */
const STAR_POINTS: readonly Point[] = [
  { x: 3, y: 3 },
  { x: 11, y: 3 },
  { x: 3, y: 11 },
  { x: 11, y: 11 },
  { x: 7, y: 7 },
]

const AXIS = Array.from({ length: BOARD_SIZE }, (_, i) => i)

/**
 * 顺纹：几条横贯盘面的浅弧线，粗细不一。
 *
 * 画成路径而不是滤镜（`feTurbulence`）：滤镜要按像素算，225 个命中区每次重绘都得跟着重算，
 * 而且在高分屏上会糊。十三条固定的三次曲线是一次性的矢量，缩放不失真、也不随渲染变化——
 * 截图对照时不会因为噪声种子不同而每次不一样。
 *
 * 每项是 `[起点 y, 三个控制点相对起点的 y 偏移, 线宽]`，单位都是格。
 */
const GRAIN: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [-0.62, 0.2, -0.1, 0.08, 0.05],
  [0.42, -0.14, 0.2, -0.06, 0.09],
  [1.7, 0.24, 0.04, 0.18, 0.04],
  [2.86, -0.08, -0.22, 0.1, 0.11],
  [4.18, 0.2, 0.14, -0.1, 0.05],
  [5.4, -0.2, 0.08, 0.16, 0.08],
  [6.72, 0.1, -0.18, -0.04, 0.04],
  [7.9, 0.22, 0.16, 0.24, 0.1],
  [9.16, -0.12, 0.1, -0.08, 0.05],
  [10.44, 0.16, -0.14, 0.12, 0.08],
  [11.6, -0.22, 0.06, -0.12, 0.04],
  [12.82, 0.12, 0.2, 0.06, 0.1],
  [14.1, -0.1, -0.16, 0.14, 0.05],
]

/** 键盘焦点的默认起点：天元。五子棋的第一手，也是个好记的坐标。 */
const CENTER_POINT: Point = { x: 7, y: 7 }

function pointKey(point: Point): string {
  return `${point.x},${point.y}`
}

/**
 * touch-action 必须锁死。
 *
 * 只用 `manipulation` 的话只禁掉双击缩放，手指在棋盘上稍微带一点拖动就会变成
 * 滚页面，落子被取消——这正是「页面滚动干扰棋盘操作」。棋盘在页面里最多占
 * 半屏高，下面的面板仍然可以滚动，锁住棋盘不牺牲可滚动的区域。
 */
const SVG_STYLE: CSSProperties = { display: 'block', touchAction: 'none' }

/**
 * 标记里那串字共用的排版属性：正文字族、半粗、等宽数字、以所在点为中心。
 * 多位数字压到估宽——`spacing` 只收字距、不压字形（理由见 `labelWidth`）；一位数与中文不加这层约束。
 * 圆牌上的字与印在棋子上的字是同一套，差别只在颜色与位置。
 */
function markTextProps(label: string, fontSize: number) {
  return {
    fontSize,
    fontFamily: 'var(--font-sans)',
    fontWeight: '600',
    style: TABULAR,
    textAnchor: 'middle' as const,
    dominantBaseline: 'central' as const,
    ...(MULTI_DIGIT.test(label)
      ? { textLength: labelWidth(label, fontSize), lengthAdjust: 'spacing' as const }
      : null),
  }
}

/** 刚被拿掉的一颗子：只为播一段离场动画而多画一帧的影子。 */
interface Ghost {
  readonly x: number
  readonly y: number
  readonly player: Player
}

/**
 * 两个盘面之间被拿掉的子（前一盘有、这一盘空）。`null` = 两盘一模一样（只是换了个数组）。
 * 被换成另一种颜色的点不算：那里现在有子，影子会和它叠在一起。
 */
function removedStones(previous: BoardModel, next: BoardModel): Ghost[] | null {
  let same = true
  const removed: Ghost[] = []
  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      const before = previous[idx(x, y)]
      const after = next[idx(x, y)]
      if (before === after) continue
      same = false
      if (before !== 0 && after === 0) removed.push({ x, y, player: before as Player })
    }
  }
  return same ? null : removed
}

export function Board({
  board,
  lastMove,
  winLine,
  nextPlayer,
  showCoords,
  interactive,
  marks,
  editMode = false,
  onEdit,
  confirmMove = false,
  onPlay,
  onShortcut,
}: BoardProps) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const [hovered, setHovered] = useState<Point | null>(null)
  // 键盘焦点所在格。默认天元——那是五子棋的第一手，也是个合理的起点。
  const [focused, setFocused] = useState<Point>(CENTER_POINT)
  const focusCellRef = useRef<SVGRectElement | null>(null)
  const svgRef = useRef<SVGSVGElement | null>(null)

  /**
   * 棋盘此刻是否真的握着 DOM 焦点。
   *
   * 焦点环按它显隐，而不是按 `focused`——`focused` 是「Tab 会落在哪一格」的
   * roving 停靠点，开局就有一个（天元），拿它当焦点指示会在空盘上凭空画一个环。
   *
   * 监听挂在 `<svg>` 上一对，**不是每格一个**：225 个 focus 处理器会让每次
   * 焦点变化都重建整盘，实测把用例耗时翻了一倍（14s → 24s）。
   */
  const [hasFocus, setHasFocus] = useState(false)
  /**
   * 焦点是不是被**指针**带进来的。是就不画焦点环：鼠标点一下落子后，深绿双环若一直挂在那颗子上，
   * 与胜利环几乎同形，会被当成「赢了」或「选中了」。只有键盘聚焦才画。
   *
   * 与 `hasFocus` 分开记：`hasFocus` 管「棋盘握着焦点」（接管焦点的 effect 要用），这个只管画不画。
   * - 指针按下 → 置位；按键 → 清掉（点的正是已聚焦那一格时不会再有 focus 事件，所以不能只在 focus 里判）；
   * - 焦点进来时问浏览器的 `:focus-visible`：为真（Tab 进盘）就清掉，为假不改——
   *   默认值是「键盘」，也让不支持该伪类（`matches` 抛语法错）的环境仍然画环。
   *   jsdom 对聚焦的 SVG 格子说真（实测 `matches(':focus-visible')` 为 true），所以组件测试里
   *   要模拟「鼠标点进来」得自己把 `matches` 桩成假，见 `Board.test.tsx` 的 `mouseFocusIsNotVisible`。
   */
  const [pointerFocus, setPointerFocus] = useState(false)

  /*
   * 离场的影子。悔棋、回放后退、重开时，被拿掉的子提起、淡出（`motion-stone-lift`），
   * 而不是凭空消失——「这颗子是被拿走的」与「它落下」是一对。
   *
   * 「记住上一盘、渲染时比对」是 React 文档里「随 props 调整 state」的写法：不用 effect，
   * 所以没有「先画出没有影子的一帧、再补一帧」的闪动。盘面一有别的变化（比如下一手落下），
   * 影子就清掉，不攒着；动画播完也自己清（`onAnimationEnd`）。
   * 影子在自己的一层里：不带 `stone-*` 标识、不接点击、读屏不可见——它已经不在盘上了。
   */
  const [seenBoard, setSeenBoard] = useState(board)
  const [ghosts, setGhosts] = useState<readonly Ghost[]>([])
  // 等待确认的那一点（`confirmMove`）。盘面一变就作废：它是对着上一个局面选的。
  const [pendingPoint, setPendingPoint] = useState<Point | null>(null)
  if (seenBoard !== board) {
    setSeenBoard(board)
    const removed = removedStones(seenBoard, board)
    if (removed !== null) setGhosts(removed)
    // 空盘重开时棋子完全相同，但预选只属于上一局，不能沿用。
    setPendingPoint(null)
  }
  // 开关被关掉、轮到对方、进了编辑模式：预览作废，连状态一起清掉。只是不显示的话，
  // 等棋盘重新可落子时它会原地「复活」，下一次点在那里就成了没看过预览的直接落子。
  const confirming = confirmMove && interactive && !editMode
  if (!confirming && pendingPoint !== null) setPendingPoint(null)
  const pending = confirming ? pendingPoint : null

  /**
   * 把 DOM 焦点搬到某一格上。
   *
   * roving tabindex 只改 `tabIndex` 是不够的——读屏软件跟的是**真实的焦点**，
   * 不搬它就等于键盘用户在原地打转。真正的 `focus()` 放在 effect 里：
   * 那时 React 已经把新的 tabIndex 落到 DOM 上了（组件测试里也是同步的，
   * 用 rAF 会和断言抢时间）。
   */
  const moveFocus = (point: Point): void => {
    setFocused(point)
  }

  /**
   * 棋盘**曾经**拿到过 DOM 焦点。
   *
   * 它只用来挡住「挂载时抢焦点」——页面一加载就把焦点拽到棋盘上，对读屏用户
   * 是一种绑架。除此之外不该拿它当条件：早先记的是「键盘动过焦点」（只在方向键
   * 路径置位），于是**只用 Tab 进盘、按回车落子**这条路在落子后焦点掉到 body
   * 就再没回来（真浏览器里复现过），键盘玩家要再落一手得从页面最开头重新 Tab。
   * 记「棋盘拿到过焦点」就没有这个缺口：Tab 进盘同样算。
   */
  const hasEverFocusedRef = useRef(false)

  useEffect(() => {
    if (hasFocus) hasEverFocusedRef.current = true
  }, [hasFocus])

  useEffect(() => {
    if (!interactive || !hasEverFocusedRef.current) return
    // 只在焦点还留在棋盘上、或已经掉到 body 时才接管。轮到 AI 时整盘不可聚焦，
    // 焦点会掉到 body，这时必须把它接回来；但玩家也可能趁这段时间 Tab 到
    // 「悔棋」上——那时把焦点抢回棋盘是帮倒忙。
    const active = document.activeElement
    const onCell = active?.getAttribute('role') === 'gridcell'
    const unclaimed =
      active === null || active === document.body || active === document.documentElement || onCell
    if (!unclaimed) return
    // 从 body 接回焦点时不滚页面（玩家可能正看着别处）；方向键在格子间移焦点时
    // 必须照常滚动，否则高倍缩放下焦点格会移出视口。
    const cell = focusCellRef.current
    if (cell === null) return
    cell.focus(onCell ? undefined : { preventScroll: true })
    // 浏览器认为吸顶栏后面也在视口内。只在格间移动时按顶栏实际下沿补滚，
    // 不影响 AI 思考后接回焦点，也不把换行或告警条的高度写死。
    // 顶栏与格子横向不重叠就盖不住它（手机横屏时顶栏在棋盘右边），补滚只会把页面往回拉。
    if (onCell && active !== cell && window.scrollY > 0) {
      const header = document.querySelector('[data-sticky-header]')
      if (header === null) return
      // 焦点环的外晕会超出格子，给它留四分之一格的余量。
      const rect = cell.getBoundingClientRect()
      const bar = header.getBoundingClientRect()
      if (bar.right <= rect.left || bar.left >= rect.right) return
      const offset = rect.top - rect.height / 4 - bar.bottom
      if (offset < 0) window.scrollBy(0, Math.floor(offset))
    }
  }, [focused, interactive])

  const handleKeyDown = (event: ReactKeyboardEvent, point: Point): void => {
    if (!interactive) return
    // 带修饰键的按键是浏览器的（Alt+← / Cmd+← 是后退），不拦
    if (event.altKey || event.ctrlKey || event.metaKey) return

    // 输入法正在组合时，按键属于输入法（`key` 可能还是 'h'）；快捷键也不例外
    if (onShortcut !== undefined && !event.nativeEvent.isComposing) {
      const letter = event.key.toLowerCase()
      if (letter === 'h' || letter === 'u') {
        event.preventDefault()
        // 按住不放会连发 keydown：连续悔棋会一路退回开局，所以只认第一下（仍拦下默认行为，免得浏览器接手）
        if (event.repeat) return
        onShortcut(letter === 'h' ? 'hint' : 'undo')
        return
      }
    }

    const step: Record<string, Point> = {
      ArrowUp: { x: 0, y: -1 },
      ArrowDown: { x: 0, y: 1 },
      ArrowLeft: { x: -1, y: 0 },
      ArrowRight: { x: 1, y: 0 },
    }

    const delta = step[event.key]
    if (delta !== undefined) {
      event.preventDefault()
      // 越界即停，不绕回另一头——棋盘不是环面
      const next = { x: point.x + delta.x, y: point.y + delta.y }
      if (next.x >= 0 && next.x < BOARD_SIZE && next.y >= 0 && next.y < BOARD_SIZE) {
        moveFocus(next)
      }
      return
    }

    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      moveFocus({ x: event.key === 'Home' ? 0 : BOARD_SIZE - 1, y: point.y })
      return
    }

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      // 长按不能算第二次确认；方向键照常连发。
      if (!event.repeat) handleClick(point)
      return
    }

    // 只在真有一颗待确认的预览时才接 Esc——否则它是弹窗、浏览器的
    if (event.key === 'Escape' && pending !== null) {
      event.preventDefault()
      setPendingPoint(null)
    }
  }

  /**
   * 焦点环画成 SVG 元素，而不是靠 CSS 的 outline。
   *
   * SVG 里 outline-width / outline-offset 按**用户坐标**算：1 单位 = 一整格，
   * 于是 `outline: 2px` 变成两个格子宽的边框，焦点框能横跨半个棋盘（实测踩到，
   * 只有截图看得见）。自己画一枚环，单位就是棋盘自己的坐标系，多大就是多大。
   */
  const focusRing = interactive && hasFocus && !pointerFocus ? (
    // 主色环 + 反色晕：它可能压在木纹两端或黑白棋子上，单色环总有一种底色
    // 会糊掉（浅色主题的深绿压在黑子上 2.25，暗色主题的浅绿压在白子上 2.4）。
    // 判据是两者之中至少有一个对当前底色有 3:1，见 lib/contrast.test.tsx。
    <g pointerEvents="none">
      <circle
        // testid 挂最外圈的晕上：它是环的最外沿，量尺寸量的就是它
        data-testid="focus-ring"
        cx={focused.x}
        cy={focused.y}
        r={0.56}
        fill="none"
        stroke="var(--c-focus-halo)"
        strokeWidth={0.16}
      />
      <circle
        cx={focused.x}
        cy={focused.y}
        r={0.56}
        fill="none"
        stroke="var(--c-focus-ring)"
        strokeWidth={0.08}
      />
    </g>
  ) : null

  /** 一格的可读名：坐标 + 状态。键盘用户靠它知道自己在哪、这一格有什么。 */
  const cellLabel = (point: Point): string => {
    const cell = board[idx(point.x, point.y)]
    const base = formatPoint(point)
    if (editMode) {
      const who = cell === 0 ? '空位' : cell === 1 ? '黑棋' : '白棋'
      return `${base} ${who}，可编辑`
    }
    if (cell === 0) {
      const chosen = pending !== null && pending.x === point.x && pending.y === point.y
      return chosen ? `${base} 空位，已选，再按一次落子` : `${base} 空位`
    }
    const who = cell === 1 ? '黑棋' : '白棋'
    const isLast = lastMove !== null && lastMove.x === point.x && lastMove.y === point.y
    return isLast ? `${base} ${who}（最后一手）` : `${base} ${who}`
  }

  const winKeys = new Set((winLine ?? []).map(pointKey))
  const lastKey = lastMove === null ? null : pointKey(lastMove)

  const handleEnter = (point: Point): void => {
    if (!interactive || editMode || board[idx(point.x, point.y)] !== 0) {
      setHovered(null)
      return
    }
    setHovered(point)
  }

  const handleClick = (point: Point): void => {
    if (!interactive) return
    if (editMode) {
      setHovered(null)
      setFocused(point)
      onEdit?.(point)
      return
    }
    // 点过哪一格，Tab 停靠点就跟到哪一格——否则点完再按方向键会从旧格继续。
    // 占用点也要跟：浏览器已经把 DOM 焦点给了它，不跟的话焦点环还画在旧格上。
    // 不走 moveFocus：那是键盘路径，不该让鼠标也开启「AI 走完自动还焦点」。
    setFocused(point)
    if (board[idx(point.x, point.y)] !== 0) return
    setHovered(null)
    if (confirmMove && !(pending !== null && pending.x === point.x && pending.y === point.y)) {
      // 第一下（或换了一处）：只放预览
      setPendingPoint(point)
      return
    }
    setPendingPoint(null)
    onPlay(point)
  }

  /** 按住瞄准松手：焦点停靠点与确认模式同点按一样，只是永远不算第二次确认。 */
  const handleAimed = (point: Point): void => {
    setFocused(point)
    setHovered(null)
    setPendingPoint(confirmMove ? point : null)
    if (!confirmMove) onPlay(point)
  }

  const visibleMarks = marks ?? []
  // 印了数字的子：数字压在正中，「最后一手」那颗反色点得让位（当前手改由一圈环标出）
  const inkKeys = new Set(visibleMarks.filter((mark) => mark.variant === 'ink').map((mark) => pointKey(mark.point)))

  const stones: Point[] = []
  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      if (board[idx(x, y)] !== 0) stones.push({ x, y })
    }
  }

  return (
    <>
    <svg
      ref={svgRef}
      data-testid="board"
      viewBox={VIEW_BOX}
      style={SVG_STYLE}
      // `board-ink`：盘上标记的颜色跟盘面走，不跟页面主题走（见 `index.css`）
      className="board-ink h-full w-full select-none"
      role={interactive ? 'grid' : 'img'}
      // H / U 只在焦点于棋盘时生效，快捷键声明在这里（不在工具栏的按钮上）；不接 `onShortcut` 就没有
      aria-keyshortcuts={interactive && onShortcut !== undefined ? 'H U' : undefined}
      aria-label={
        interactive
          ? editMode
            ? `五子棋棋盘，已落子 ${stones.length} 手。用方向键移动、回车编辑。`
            : `五子棋棋盘，已落子 ${stones.length} 手。用方向键移动、回车落子。${onShortcut === undefined ? '' : '按 H 求提示、U 悔棋。'}`
          : `五子棋棋盘，已落子 ${stones.length} 手${lastMove ? `，最后一手在 ${formatPoint(lastMove)}` : ''}`
      }
      onMouseLeave={() => setHovered(null)}
      // 焦点进出整盘各一次；格与格之间移动会成对触发，React 会合并成一次更新
      onFocus={(event) => {
        setHasFocus(true)
        if (isFocusVisible(event.target)) setPointerFocus(false)
      }}
      onBlur={() => setHasFocus(false)}
      onPointerDown={() => setPointerFocus(true)}
      onKeyDown={() => setPointerFocus(false)}
    >
      <defs>
        <linearGradient id={`${uid}-wood`} x1="0" y1="0" x2="0.85" y2="1">
          <stop offset="0%" stopColor="var(--c-board-a)" />
          <stop offset="100%" stopColor="var(--c-board-b)" />
        </linearGradient>

        {/* 暗角。坐标字就压在它最深的那一圈上——对比度守卫按这里的最大值核算，别调深了不看守卫 */}
        <radialGradient id={`${uid}-vignette`} cx="50%" cy="42%" r="78%">
          <stop offset="55%" stopColor="#000000" stopOpacity="0" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.12" />
        </radialGradient>

        {/*
          黑子是哑光的石：亮部是一团很宽的暗灰，高光只有淡淡一抹。
          白子是贝：通体亮，只在背光的右下收一点暖灰。两种材质靠这一处区分，
          不是同一个球换了颜色。
        */}
        <radialGradient id={`${uid}-black`} cx="34%" cy="28%" r="78%">
          <stop offset="0%" stopColor="var(--c-stone-black-a)" />
          <stop offset="100%" stopColor="var(--c-stone-black-b)" />
        </radialGradient>

        <radialGradient id={`${uid}-white`} cx="36%" cy="30%" r="74%">
          <stop offset="0%" stopColor="var(--c-stone-white-a)" />
          <stop offset="42%" stopColor="var(--c-stone-white-a)" />
          <stop offset="100%" stopColor="var(--c-stone-white-b)" />
        </radialGradient>

        {/*
          投影与高光都是「中心实、边缘化开」的径向渐变，不用 `filter`
          （`DESIGN.md` §7.5.3：滤镜按像素算，225 颗子太贵）。
          原先两者都是硬边的实心形状：投影像一枚偏移的黑币，高光像贴上去的椭圆。
        */}
        <radialGradient id={`${uid}-shadow`}>
          <stop offset="62%" stopColor="#000000" stopOpacity="0.42" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0" />
        </radialGradient>

        <radialGradient id={`${uid}-gloss`}>
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect
        x={-MARGIN}
        y={-MARGIN}
        width={VIEW_SIZE}
        height={VIEW_SIZE}
        fill={`url(#${uid}-wood)`}
      />

      <g aria-hidden="true" fill="none" stroke="var(--c-grain)" strokeLinecap="round" pointerEvents="none">
        {GRAIN.map(([y, a, b, c, width]) => (
          <path
            key={y}
            d={`M ${-MARGIN} ${y} C ${EXTENT * 0.3} ${y + a}, ${EXTENT * 0.65} ${y + b}, ${EXTENT + MARGIN} ${y + c}`}
            strokeWidth={width}
          />
        ))}
      </g>

      {/* `data-testid` 是给探针的把手：网格线的设备像素宽度要单独量（避免线条模糊）。 */}
      <g data-testid="board-grid" stroke="var(--c-grid)" strokeWidth={0.032} strokeLinecap="round">
        {AXIS.map((i) => (
          <line key={`h${i}`} x1={0} y1={i} x2={EXTENT} y2={i} />
        ))}
        {AXIS.map((i) => (
          <line key={`v${i}`} x1={i} y1={0} x2={i} y2={EXTENT} />
        ))}
        <rect x={0} y={0} width={EXTENT} height={EXTENT} fill="none" strokeWidth={0.06} />
      </g>

      <g fill="var(--c-star)">
        {STAR_POINTS.map((point) => (
          <circle key={pointKey(point)} cx={point.x} cy={point.y} r={0.09} />
        ))}
      </g>

      <rect
        x={-MARGIN}
        y={-MARGIN}
        width={VIEW_SIZE}
        height={VIEW_SIZE}
        fill={`url(#${uid}-vignette)`}
        pointerEvents="none"
      />

      {showCoords && (
        <g
          aria-hidden="true"
          // 小字，按 4.5:1 单独配色（`lib/contrast.test.tsx` 守着）；别再压 opacity。
          // 字号由 `.board-coord` 按棋盘尺寸分六档（见 `index.css`）；这里的 0.52 是没有
          // 样式表时的兜底，也是最小那一档的值。
          className="board-coord"
          fill="var(--c-coord)"
          fontSize={0.52}
          fontFamily="var(--font-sans)"
          textAnchor="middle"
          dominantBaseline="central"
        >
          {AXIS.map((x) => (
            <text key={`colTop${x}`} data-testid="coord" x={x} y={-0.6}>
              {columnLabel(x)}
            </text>
          ))}
          {AXIS.map((x) => (
            <text key={`colBottom${x}`} data-testid="coord" x={x} y={EXTENT + 0.6}>
              {columnLabel(x)}
            </text>
          ))}
          {AXIS.map((y) => (
            <text key={`rowLeft${y}`} data-testid="coord" className="board-coord-row-left" x={-0.6} y={y}>
              {rowLabel(y)}
            </text>
          ))}
          {AXIS.map((y) => (
            <text key={`rowRight${y}`} data-testid="coord" className="board-coord-row-right" x={EXTENT + 0.6} y={y}>
              {rowLabel(y)}
            </text>
          ))}
        </g>
      )}

      {/* 连线画在棋子下面：压在棋子上会把棋子的质感糊掉。 */}
      {winLine !== null && winLine.length >= 2 && (
        <line
          aria-hidden="true"
          data-testid="win-line-segment"
          x1={winLine[0].x}
          y1={winLine[0].y}
          x2={winLine[winLine.length - 1].x}
          y2={winLine[winLine.length - 1].y}
          stroke="var(--c-accent)"
          strokeWidth={0.2}
          strokeLinecap="round"
          opacity={0.5}
          pointerEvents="none"
          // 最后一子落定之后，从第一子画到第五子。动效要一段与线等长的虚线，线长在这里算好交给 CSS
          className={motionClass('winLine')}
          style={
            {
              animationDelay: `${WIN_RING_START_MS}ms`,
              '--win-length': Math.hypot(
                winLine[winLine.length - 1].x - winLine[0].x,
                winLine[winLine.length - 1].y - winLine[0].y,
              ),
            } as CSSProperties
          }
        />
      )}

      <g aria-hidden="true" pointerEvents="none">
        {stones.map((point) => {
          const player = board[idx(point.x, point.y)] as Player
          const key = pointKey(point)
          const isBlack = player === 1

          return (
            <g
              key={key}
              data-testid={`stone-${point.x}-${point.y}`}
              data-player={player}
              data-last={key === lastKey || undefined}
              data-win={winKeys.has(key) || undefined}
              // 只有最新一手播落下动效——每颗子都播会让整盘一起闪
              className={key === lastKey ? motionClass('stoneDrop') : undefined}
            >
              <circle
                cx={point.x + 0.03}
                cy={point.y + 0.07}
                r={STONE_RADIUS + 0.07}
                fill={`url(#${uid}-shadow)`}
                opacity={isBlack ? 1 : 0.7}
              />
              <circle
                cx={point.x}
                cy={point.y}
                r={STONE_RADIUS}
                fill={`url(#${uid}-${isBlack ? 'black' : 'white'})`}
                stroke={isBlack ? 'rgba(255,255,255,0.08)' : 'rgba(70,56,30,0.3)'}
                strokeWidth={0.02}
              />
              <ellipse
                cx={point.x - 0.14}
                cy={point.y - 0.17}
                rx={0.2}
                ry={0.12}
                fill={`url(#${uid}-gloss)`}
                opacity={isBlack ? 0.34 : 0.85}
                transform={`rotate(-34 ${point.x - 0.14} ${point.y - 0.17})`}
              />
              {/*
                最后一手：与所在棋子**反色**的点。黑子上用浅点、白子上用深点，
                所以两种棋子上都看得见（任务书 §四：「标记应当适用于黑棋和白棋」）。
                脉冲动效动的是 opacity，与形状无关，点照样能用。
              */}
              {key === lastKey && !inkKeys.has(key) && (
                <circle
                  data-testid="last-move-dot"
                  className={motionClass('lastMovePulse')}
                  cx={point.x}
                  cy={point.y}
                  r={LAST_MOVE_DOT_RADIUS}
                  fill={isBlack ? 'var(--c-stone-white-a)' : 'var(--c-stone-black-b)'}
                />
              )}
            </g>
          )
        })}
      </g>

      {ghosts.length > 0 && (
        <g aria-hidden="true" pointerEvents="none" data-testid="board-ghosts">
          {ghosts.map((ghost, index) => (
            <circle
              key={`${ghost.x}-${ghost.y}`}
              className={motionClass('stoneLift')}
              cx={ghost.x}
              cy={ghost.y}
              r={STONE_RADIUS}
              fill={`url(#${uid}-${ghost.player === 1 ? 'black' : 'white'})`}
              // 一批影子同时播完，清一次就够
              onAnimationEnd={index === 0 ? () => setGhosts([]) : undefined}
            />
          ))}
        </g>
      )}

      {/*
        胜利环是**双色**的：反色晕（宽）+ 强调色环（窄）盖在上面。
        与焦点环同一套 recipe，理由也是同一个——单色环总有一种棋子会糊掉。
        实测：`--c-accent` 压在黑子上只有 **1.25:1**（亮色主题），
        而它压在白子上有 5.32:1。反色晕正好补上黑子那一侧。
        判据是**两者之中至少有一个**对所在棋子达到 3:1（探针判据 7 守）。
      */}
      {winLine !== null && (
        <g data-testid="win-line" pointerEvents="none">
          {winLine.map((point, index) => {
            const isBlack = board[idx(point.x, point.y)] === 1

            return (
              // 跟着连线依次点亮；落子声那边的五下轻敲按同一组数值走
              <g
                key={pointKey(point)}
                className={motionClass('winRing')}
                style={{ animationDelay: `${WIN_RING_START_MS + index * WIN_RING_STEP_MS}ms` }}
              >
                <circle
                  data-testid="win-ring-halo"
                  cx={point.x}
                  cy={point.y}
                  r={0.49}
                  fill="none"
                  stroke={isBlack ? 'var(--c-stone-white-a)' : 'var(--c-stone-black-b)'}
                  strokeWidth={0.15}
                />
                <circle
                  data-testid="win-ring"
                  cx={point.x}
                  cy={point.y}
                  r={0.49}
                  fill="none"
                  stroke="var(--c-accent)"
                  strokeWidth={0.075}
                />
              </g>
            )
          })}
        </g>
      )}

      {/*
        标记压在最后一手环与胜利连线之上、命中区之下。
        配色与最后一手的反色点分得开；命中区在最后，点击照常落到交叉点上。
      */}
      {visibleMarks.length > 0 && (
        <g aria-hidden="true" data-testid="board-marks" pointerEvents="none">
          {visibleMarks.map((mark, index) => {
            if (mark.variant === 'ink') {
              const label = mark.label ?? String(index + 1)
              const cell = board[idx(mark.point.x, mark.point.y)]
              const narrow = THREE_DIGITS.test(label)
              const fontSize = mark.fontSize ?? (narrow ? INK_FONT_SIZE_3 : INK_FONT_SIZE)
              const key = pointKey(mark.point)
              // 三位数横向缩到 `INK_WIDTH_3`；其余不缩。缩放以棋子中心为原点，所以文字自己画在原点上
              const squeeze = narrow ? INK_WIDTH_3 / labelWidth(label, fontSize) : 1

              return (
                <g
                  key={key}
                  data-testid={`board-mark-${mark.point.x}-${mark.point.y}`}
                  data-shape="ink"
                  data-current={mark.current || undefined}
                  className={motionClass('markIn')}
                >
                  {/* 成五的那几颗已经各有一圈胜利环，画法相同，不叠第二圈 */}
                  {mark.current && cell !== 0 && !winKeys.has(key) && (
                    <>
                      <circle
                        cx={mark.point.x}
                        cy={mark.point.y}
                        r={0.49}
                        fill="none"
                        stroke={cell === 1 ? 'var(--c-stone-white-a)' : 'var(--c-stone-black-b)'}
                        strokeWidth={0.15}
                      />
                      <circle
                        data-testid="current-move-ring"
                        cx={mark.point.x}
                        cy={mark.point.y}
                        r={0.49}
                        fill="none"
                        stroke="var(--c-accent)"
                        strokeWidth={0.075}
                      />
                    </>
                  )}
                  <text
                    x={narrow ? 0 : mark.point.x}
                    y={narrow ? 0 : mark.point.y}
                    transform={
                      narrow ? `translate(${mark.point.x} ${mark.point.y}) scale(${squeeze} 1)` : undefined
                    }
                    // 给用例的把手：量文字宽度时要乘上它（`getBBox()` 报的是缩放之前的）
                    data-squeeze={narrow ? squeeze : undefined}
                    {...markTextProps(label, fontSize)}
                    fill={
                      cell === 1
                        ? 'var(--c-stone-white-a)'
                        : cell === 2
                          ? 'var(--c-stone-black-b)'
                          : 'var(--c-coord)'
                    }
                  >
                    {label}
                  </text>
                </g>
              )
            }

            const tone = mark.tone ?? 'accent'
            if (mark.variant === 'ring') {
              const halo =
                board[idx(mark.point.x, mark.point.y)] === 1 ? 'var(--c-stone-white-a)' : 'var(--c-stone-black-b)'

              return (
                <g
                  key={pointKey(mark.point)}
                  data-testid={`board-mark-${mark.point.x}-${mark.point.y}`}
                  data-tone={tone}
                  data-shape="ring"
                  className={motionClass('markIn')}
                >
                  <circle cx={mark.point.x} cy={mark.point.y} r={0.49} fill="none" stroke={halo} strokeWidth={0.15} />
                  <circle
                    cx={mark.point.x}
                    cy={mark.point.y}
                    r={0.49}
                    fill="none"
                    stroke={MARK_FILL[tone]}
                    strokeWidth={0.075}
                  />
                </g>
              )
            }

            const radius = mark.radius ?? 0.4
            // 字号默认跟着半径走（历史行为）；回放编号单独指定——理由见 `BoardMark.fontSize`
            const fontSize = mark.fontSize ?? radius * 1.25
            const label = mark.label ?? String(index + 1)
            const width = badgeWidth(label, radius, fontSize)
            const isPill = width > radius * 2

            return (
              <g
                key={pointKey(mark.point)}
                data-testid={`board-mark-${mark.point.x}-${mark.point.y}`}
                data-tone={tone}
                data-shape={isPill ? 'pill' : 'circle'}
                // 标记是按坐标挂键的：已经在盘上的不会重播，只有新出现的那几个点出来。
                // 错开只给**能落子的棋盘**上的少量标记——那是提示的 1 / 2 / 3，三个一起来，按次序点出。
                // 回放与讲解的棋盘是只读的：那里编号一步只多一个，按下标延时的话第五手要白等 240ms。
                className={motionClass('markIn')}
                style={
                  interactive && visibleMarks.length <= STAGGERED_MARKS
                    ? { animationDelay: `${index * 60}ms` }
                    : undefined
                }
              >
                {isPill ? (
                  <rect
                    x={mark.point.x - width / 2}
                    y={mark.point.y - radius}
                    width={width}
                    height={radius * 2}
                    rx={radius}
                    fill={MARK_FILL[tone]}
                    opacity={0.92}
                    {...MARK_OUTLINE}
                  />
                ) : (
                  <circle
                    cx={mark.point.x}
                    cy={mark.point.y}
                    r={radius}
                    fill={MARK_FILL[tone]}
                    opacity={0.92}
                    {...MARK_OUTLINE}
                  />
                )}
                <text
                  x={mark.point.x}
                  y={mark.point.y}
                  {...markTextProps(label, fontSize)}
                  fill="var(--c-mark-fg)"
                >
                  {label}
                </text>
              </g>
            )
          })}
        </g>
      )}

      {/*
        待确认的预览子：比悬停预览实（0.72 对 0.45），外面一圈强调色的环——
        它是「已经选好、等你再点一次」，不是鼠标路过。读屏的说法在那一格的名字里（`cellLabel`），
        并由下面的播报区念出来。
      */}
      {pending !== null && board[idx(pending.x, pending.y)] === 0 && (
        <g data-testid="pending-stone" className="pending-stone" data-player={nextPlayer} pointerEvents="none">
          <circle
            cx={pending.x}
            cy={pending.y}
            r={STONE_RADIUS * 0.92}
            fill={`url(#${uid}-${nextPlayer === 1 ? 'black' : 'white'})`}
            opacity={0.72}
          />
          <circle
            cx={pending.x}
            cy={pending.y}
            r={0.49}
            fill="none"
            stroke={nextPlayer === 1 ? 'var(--c-stone-white-a)' : 'var(--c-stone-black-b)'}
            strokeWidth={0.15}
          />
          <circle cx={pending.x} cy={pending.y} r={0.49} fill="none" stroke="var(--c-accent)" strokeWidth={0.075} />
        </g>
      )}

      {interactive &&
        !editMode &&
        hovered !== null &&
        board[idx(hovered.x, hovered.y)] === 0 &&
        !(pending !== null && pending.x === hovered.x && pending.y === hovered.y) && (
        <circle
          data-testid="hover-stone"
          data-player={nextPlayer}
          cx={hovered.x}
          cy={hovered.y}
          r={STONE_RADIUS * 0.92}
          // 与真棋子同一套渐变，半透明：预览的是「这颗子落在这里的样子」，不是一个色块
          fill={`url(#${uid}-${nextPlayer === 1 ? 'black' : 'white'})`}
          opacity={0.45}
          pointerEvents="none"
        />
      )}

      {focusRing}

      {interactive && !editMode && (
        <TouchAim svgRef={svgRef} board={board} player={nextPlayer} onPick={handleAimed} />
      )}

      {/*
        命中区。可交互时按 ARIA grid 组织：每行是一个 role="row"，
        每格是 role="gridcell"——gridcell 必须有 row 作上下文，
        平铺 225 个 cell 是无主的。只读（回放）时不加这些语义。
      */}
      <g>
        {AXIS.map((y) => (
          <g key={y} role={interactive ? 'row' : undefined}>
            {AXIS.map((x) => {
              const point = { x, y }
              const occupied = board[idx(x, y)] !== 0
              const playable = interactive && (editMode || !occupied)
              const isFocusStop = focused.x === x && focused.y === y

              return (
                <rect
                  key={pointKey(point)}
                  ref={isFocusStop ? focusCellRef : undefined}
                  data-testid={`intersection-${x}-${y}`}
                  role={interactive ? 'gridcell' : undefined}
                  aria-label={interactive ? cellLabel(point) : undefined}
                  tabIndex={interactive ? (isFocusStop ? 0 : -1) : undefined}
                  x={x - HALF_CELL}
                  y={y - HALF_CELL}
                  width={HALF_CELL * 2}
                  height={HALF_CELL * 2}
                  fill="transparent"
                  strokeWidth={0}
                  pointerEvents="all"
                  className={playable ? 'cursor-pointer' : undefined}
                  onClick={() => handleClick(point)}
                  onMouseEnter={() => handleEnter(point)}
                  onKeyDown={(event) => handleKeyDown(event, point)}
                />
              )
            })}
          </g>
        ))}
      </g>
    </svg>
    {/*
      「已选，等你再按一次」得念出来：焦点没动，光改那一格的名字，读屏多半不会重念。
      播报区在开关打开时常驻（内容变了才会念），关着就不渲染。绝对定位，不占棋盘容器的版面。
    */}
    {confirmMove && (
      <span role="status" data-testid="pending-announcer" className="sr-only">
        {pending === null ? '' : `已选 ${formatPoint(pending)}，再按一次落子`}
      </span>
    )}
    </>
  )
}
