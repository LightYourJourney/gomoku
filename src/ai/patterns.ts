import { DIRECTIONS, idx } from '../core/board'
import { BOARD_SIZE, WIN_LENGTH, type Board, type Player, type Point } from '../core/types'
import { countCall } from './metrics'
import { WIN_SCORE, type ThreatKind } from './types'

export type { ThreatKind }

export interface DirectionThreat {
  readonly kind: ThreatKind
  /** 该方向上全部能立刻成五的空点 */
  readonly winningPoints: readonly Point[]
}

/**
 * 搜索热路径专用的廉价档：只判成五与活四 / 冲四。
 *
 * 判「三」需要对该方向每个空位试放一子再重数成五点，单点约多出六百次读格；
 * 而 `threatAt` 在每个节点都要对全部候选各算两次，一乘就是十万量级。
 * 所以常规路径不在 `analyzeFast` 里判三；只有 `threatScoreWith` 发现单冲四
 * （`fast.four`）时，才用 `analyzePoint` 精确检查另一方向是否有活三（四三组合）。
 * `analyzeRuns` 的便宜口径（连续三/二）继续用于无四/五的候选。
 */
export interface FastThreat {
  readonly five: boolean
  /** 同一方向上有两个及以上成五点——对手堵不住 */
  readonly openFour: boolean
  /** 有任何方向存在成五点 */
  readonly four: boolean
  /**
   * 全部能立刻成五的空点（跨方向去重）。
   *
   * 这是最权威的信号：长度 ≥2 就说明对手已经堵不住了，无论这来自一个活四
   * 还是两个方向各一个冲四（双四）。`openFour` / `four` 只是方便读的标签。
   */
  readonly winningPoints: readonly Point[]
}

/**
 * 四个方向 ±2 格内都没有己方子时 `analyzeFast` 交出的共用结果（见 `scanDirection` 开头的预检）。
 *
 * 它同时是一个**只提速、不改结论**的记号：`threatScoreWith` 认出它就知道连续口径
 * （`analyzeRuns`）也只会得 0——落点四周紧邻处没有己方子，连二都凑不出——不必再扫。
 * 认不出（调用方自己拼了一个等值的对象）就照常扫，答案相同。
 */
const QUIET: FastThreat = { five: false, openFour: false, four: false, winningPoints: [] }

/** 某一手在四个方向上分别形成的棋型计数。 */
export interface ShapeCount {
  five: number
  openFour: number
  four: number
  openThree: number
  three: number
  openTwo: number
  two: number
}

const SHAPE_VALUE = {
  openFour: 120_000,
  four: 14_000,
  openThree: 10_000,
  three: 700,
  openTwo: 500,
  two: 80,
} as const

/** 以落点为中心、沿某个方向取多长的窗口。两端各 4 格足够覆盖任何五连。 */
const WINDOW_RADIUS = 4
const WINDOW_SIZE = WINDOW_RADIUS * 2 + 1
/** 窗口里第几格是落点本身。 */
const CENTER = WINDOW_RADIUS

/** 窗口内的格子：1 = 己方，0 = 空，-1 = 被堵（对手子或棋盘外面）。 */
type Line = Int8Array

function createShapeCount(): ShapeCount {
  return { five: 0, openFour: 0, four: 0, openThree: 0, three: 0, openTwo: 0, two: 0 }
}

/**
 * 沿 `dir` 取以 `point` 为中心的一行，写入调用方给的 `line`，并**假定
 * `player` 已经落在 `point` 上**。
 *
 * 棋盘外面记为「被堵」而不是「空」——外面放不下棋子，对一条连线来说那和
 * 对手挡着是一回事。这个区别正是「贴边的 mmmm. 是冲四而不是活四」的由来。
 *
 * 这两个函数只展开边界判断、索引仍走 `idx`（不调用 `inBounds`）：逐个候选、逐个方向、
 * 逐个格子的调用点让每次调用都在做同一件事（剖析背景见 `docs/AI_ENGINE.md`
 * 「已知局限」第 5 条）。对**整数坐标**展开后行为完全等价（调用方均传入整数坐标；
 * 本身不检查 `Number.isInteger`，例如 `y = 7.2` 时 `idx(7, 7.2)` 会落成整数下标）。
 */
function buildLine(
  board: Board,
  point: Point,
  player: Player,
  dir: Point,
  line: Line,
): void {
  for (let i = 0; i < WINDOW_SIZE; i++) {
    const step = i - CENTER
    const x = point.x + dir.x * step
    const y = point.y + dir.y * step

    if (x < 0 || x >= BOARD_SIZE || y < 0 || y >= BOARD_SIZE) {
      line[i] = -1
      continue
    }

    // 坐标到索引只经 `idx`（`RULES.md` §棋盘与坐标）。
    const cell = board[idx(x, y)]
    line[i] = cell === 0 ? 0 : cell === player ? 1 : -1
  }

  line[CENTER] = 1
}

/**
 * 枚举全部**包含落点**的五连窗口（共 5 个），把能让这一行凑成五连的空格下标
 * （已去重）写入调用方给的 `winningIndices`，返回是否已成五。
 *
 * 窗口里只要有对手子或棋盘外面就作废——那一段被堵死了。
 * 剩下「恰好 4 己方 + 1 空」的窗口，那个空格就是成五点。隔子型
 * （`mm.mm`）正是靠这个被识别出来的：它的空位就在窗口中间。
 *
 * `winningIndices` 由调用方复用（试放循环与 `analyzePoint` 四方向共用），避免
 * 每次窗口扫描都新建数组。
 */
function scanLineInto(line: Line, winningIndices: number[]): boolean {
  winningIndices.length = 0

  for (let start = 0; start <= CENTER; start++) {
    let own = 0
    let emptyIndex = -1
    let blocked = false

    for (let i = start; i < start + WIN_LENGTH; i++) {
      const cell = line[i]
      if (cell === 1) {
        own++
      } else if (cell === 0) {
        // 一个窗口里出现两个空位就凑不成五连，直接作废。
        if (emptyIndex >= 0) {
          blocked = true
          break
        }
        emptyIndex = i
      } else {
        blocked = true
        break
      }
    }

    if (blocked) continue
    if (own === WIN_LENGTH) {
      winningIndices.length = 0
      return true
    }
    if (own === WIN_LENGTH - 1 && !winningIndices.includes(emptyIndex)) {
      winningIndices.push(emptyIndex)
    }
  }

  return false
}

function indexToPoint(point: Point, dir: Point, index: number): Point {
  const step = index - CENTER
  return { x: point.x + dir.x * step, y: point.y + dir.y * step }
}

interface DirectionScan {
  readonly five: boolean
  readonly winningSteps: readonly number[]
}

/**
 * 与 `buildLine` + `scanLine` 同义，但**不物化那一行**。
 *
 * 搜索热路径只关心「这条线上有没有五、成五点在哪」，中间那 9 格数组没有第二个
 * 读者；而 `analyzeDirection` 要拿它逐格试放，所以那边保留数组版本。
 *
 * 两处必然有重复的窗口逻辑，`patterns.test.ts` 用随机棋盘把两条路径逐项对齐
 * （包括界外落点）。
 */
function scanDirection(
  board: Board,
  point: Point,
  player: Player,
  dir: Point,
): DirectionScan | null {
  /*
   * 界外落点退回数组版：`base + stride * step` 在 x 越界时仍可能落在 0..224 里，
   * 于是会读到**无关行**的格子。生产调用点全部来自界内的 `candidateMoves`，
   * 但公开函数没有这条前置条件，两条实现就必须对同样的输入给同样的答案。
   * 这个分支在热路径上恒定不成立，成本可忽略。
   */
  if (point.x < 0 || point.x >= BOARD_SIZE || point.y < 0 || point.y >= BOARD_SIZE) {
    const line = new Int8Array(WINDOW_SIZE)
    buildLine(board, point, player, dir, line)
    const winningIndices: number[] = []
    const five = scanLineInto(line, winningIndices)
    return {
      five,
      winningSteps: winningIndices.map((index) => index - CENTER),
    }
  }

  /*
   * 该方向上还能走几格；两个轴取较小者（与棋盘边界的距离，含落点所在格）。
   *
   * 这里用四个局部变量而不是一个结构体：`scanDirection` 在 `analyzeFast` 的
   * 必经路径上，每候选每方向各一次——按方向新建对象会变成每秒上亿次的短命分配，
   * 那是**默认关闭也照付**的代价。
   */
  const dx = dir.x
  const dy = dir.y
  const forwardSteps = Math.min(
    dx > 0 ? BOARD_SIZE - 1 - point.x : dx < 0 ? point.x : BOARD_SIZE,
    dy > 0 ? BOARD_SIZE - 1 - point.y : dy < 0 ? point.y : BOARD_SIZE,
  )
  const backwardSteps = Math.min(
    dx > 0 ? point.x : dx < 0 ? BOARD_SIZE - 1 - point.x : BOARD_SIZE,
    dy > 0 ? point.y : dy < 0 ? BOARD_SIZE - 1 - point.y : BOARD_SIZE,
  )
  const base = idx(point.x, point.y)
  // 行/列方向在索引空间上的步长；换行跨边界由下面的边界检查挡住。
  const stride = dy * BOARD_SIZE + dx

  /*
   * 先看落点两侧各两格：一颗己方子都没有，这个方向就凑不出五连或成五点。
   * 含落点的五格窗口要数出 4 颗己方子，另外四格里至少得有三颗；五个窗口各自的
   * 「另外四格」都至多有两格落在 ±2 之外，所以 ±2 之内必有己方子。稀疏的盘面上
   * 绝大多数「候选 × 方向」在这里就返回，不必再枚举窗口。
   */
  if (
    (backwardSteps < 1 || board[base - stride] !== player) &&
    (forwardSteps < 1 || board[base + stride] !== player) &&
    (backwardSteps < 2 || board[base - stride * 2] !== player) &&
    (forwardSteps < 2 || board[base + stride * 2] !== player)
  ) {
    return null
  }

  const winningSteps: number[] = []

  for (let start = -WINDOW_RADIUS; start <= 0; start++) {
    // 窗口只要有一格在棋盘外就作废——与「棋盘外记为被堵」是同一件事。
    if (start < -backwardSteps || start + WIN_LENGTH - 1 > forwardSteps) continue

    let own = 0
    // 0 是落点自己，永远不是空位，拿它当「还没见过空位」的记号。
    // （原先用 -1，而 -1 … -4 都是合法的步数：落点负方向一侧的空位因此从不触发下面的提前作废。）
    let emptyStep = 0
    let blocked = false

    for (let k = 0; k < WIN_LENGTH; k++) {
      const step = start + k
      // 落点无条件当成己方已落下（`buildLine` 的 `line[CENTER] = 1`）。
      if (step === 0) {
        own++
        continue
      }

      const cell = board[base + stride * step]
      if (cell === player) {
        own++
      } else if (cell === 0) {
        if (emptyStep !== 0) {
          blocked = true
          break
        }
        emptyStep = step
      } else {
        blocked = true
        break
      }
    }

    if (blocked) continue
    if (own === WIN_LENGTH) return { five: true, winningSteps: [] }
    if (own === WIN_LENGTH - 1 && !winningSteps.includes(emptyStep)) {
      winningSteps.push(emptyStep)
    }
  }

  return { five: false, winningSteps }
}

/**
 * 单方向棋型判定。
 *
 * 五与四用成五点计数：两个及以上成五点即活四（对手堵一个还剩一个），
 * 恰好一个即成五点即冲四。
 *
 * 三用「试放一子后重数」：能让该方向出现**两个**成五点的空位就是活三点
 * （补上它能做成活四），只能做出一个的是眠三点。这一步比前两步贵得多，
 * 所以只在 `analyzePoint` 这条路径上跑。
 */
export function analyzeDirection(
  board: Board,
  point: Point,
  player: Player,
  dir: Point,
): DirectionThreat {
  return analyzeDirectionOnLine(
    board,
    point,
    player,
    dir,
    new Int8Array(WINDOW_SIZE),
    [],
  )
}

/** `analyzeDirection` 的内部实现；`line` / `winningIndices` 由调用方复用（`analyzePoint` 四方向共用）。 */
function analyzeDirectionOnLine(
  board: Board,
  point: Point,
  player: Player,
  dir: Point,
  line: Int8Array,
  winningIndices: number[],
): DirectionThreat {
  buildLine(board, point, player, dir, line)
  if (scanLineInto(line, winningIndices)) return { kind: 'five', winningPoints: [] }

  if (winningIndices.length > 0) {
    const winningPoints = winningIndices.map((index) => indexToPoint(point, dir, index))
    if (winningPoints.length >= 2) return { kind: 'openFour', winningPoints }
    return { kind: 'four', winningPoints }
  }

  let hasOpenThree = false
  let hasThree = false

  for (let i = 0; i < WINDOW_SIZE; i++) {
    if (line[i] !== 0) continue

    line[i] = 1
    const fiveAfter = scanLineInto(line, winningIndices)
    line[i] = 0
    if (fiveAfter) continue

    if (winningIndices.length >= 2) {
      hasOpenThree = true
      break
    }
    if (winningIndices.length === 1) {
      hasThree = true
    }
  }

  if (hasOpenThree) return { kind: 'openThree', winningPoints: [] }
  if (hasThree) return { kind: 'three', winningPoints: [] }
  return { kind: 'none', winningPoints: [] }
}

/**
 * 「在 `point` 落下 `player` 是否立刻成五」——**只判这一件事**。
 *
 * 与 `analyzeFast` 的区别：后者为了排序顺带算出全部成五点、活四与四，一次
 * 单点约 4×9 格读加窗口枚举；这里只做四个方向的定长扫描，一发现成五就返回。
 * 候选预筛要在完整打分**之前**跑一遍，所以它必须便宜，且必须与
 * `analyzeFast(...).five` **逐点等价**（`patterns.test.ts` 用 5,000+ 局面差分钉住）。
 *
 * 语义与 `analyzeFast` 一致：落点无条件当成己方已落下，不检查该点是否已有棋子
 * ——生产调用点（`candidateMoves`）只给空点，等价性测试对已占点也要求逐点相同。
 */
export function completesFive(board: Board, point: Point, player: Player): boolean {
  /*
   * 直接复用 `scanDirection`，不再自己枚举窗口。
   *
   * 第一版为了「便宜」把窗口循环抄了一遍，结果同一个语义有两份实现：
   * 「落点视为己方」「界外作废」「命中即返」这三条必须永远同构，分叉了只能靠
   * 差分测试兜底。而 `scanDirection` 本身已经是无物化的版本（不建 9 格缓冲），
   * 它省下的正是这里想省的那部分——多写一份只是把同一段逻辑多维护一次。
   */
  return DIRECTIONS.some((dir) => scanDirection(board, point, player, dir)?.five)
}

/**
 * **只对空点调用。**
 *
 * 内部按「`player` 已经落在 `point` 上」来算（见 `buildLine`），所以对一颗
 * **已有棋子**的点调用，得到的是「假如这里是空的、落了会怎样」——
 * 一个看起来合理但毫无意义的答案，不会抛错也不会返回空。
 *
 * 除 `learn/verify.ts` 的判题外，生产调用点都满足这个前提：取点来源只有 `candidateMoves`
 * （它只收 `board[index] === 0` 的空位）与 `threat.ts` 的 `isForcedWinStart` 开头那个显式的
 * `!== 0` 守卫。`learn/verify.ts` 的 `judgeMove` 是唯一例外：它在落子后的盘面上
 * 对己方已占的落点调用 `analyzePoint(after, move, player)`——`buildLine` 把落点当己方子，
 * 等价于落子前试放，语义正好成立。`patterns.test.ts` 里有一条用例把这个行为钉住——
 * 将来若真要改语义，会因为那条用例变红而变成一次刻意决定。
 */
export function analyzeFast(board: Board, point: Point, player: Player): FastThreat {
  countCall('analyzeFast')

  const winningPoints: Point[] = []
  let five = false
  let maxWinningInOneDirection = 0
  let quiet = true

  for (const dir of DIRECTIONS) {
    const scan = scanDirection(board, point, player, dir)
    if (scan === null) continue
    quiet = false

    if (scan.five) {
      five = true
      break
    }

    if (scan.winningSteps.length > maxWinningInOneDirection) {
      maxWinningInOneDirection = scan.winningSteps.length
    }

    for (const step of scan.winningSteps) {
      const candidate = { x: point.x + dir.x * step, y: point.y + dir.y * step }
      if (!winningPoints.some((q) => q.x === candidate.x && q.y === candidate.y)) {
        winningPoints.push(candidate)
      }
    }
  }

  if (quiet) return QUIET
  if (five) {
    return { five: true, openFour: false, four: false, winningPoints: [] }
  }

  // openFour 与 four 互斥：活四本身就是一种四，两个都为真会让调用方
  // 在 switch 式的分支里把它算两次。
  const openFour = maxWinningInOneDirection >= 2

  return {
    five: false,
    openFour,
    four: !openFour && winningPoints.length > 0,
    winningPoints,
  }
}

/**
 * 便宜的连续口径：只数「连续同色 + 两端可延展」，**不判五与四**。
 *
 * 五与四已经由精确口径负责，这里重复计一遍会让同一个形状算两次分。
 * 三及以下仍然用它——排序只需要知道「这里有个活三」，不需要知道它是
 * 连续三还是跳三，为此付出精确判定的代价不划算。
 */
function analyzeRuns(board: Board, point: Point, player: Player): ShapeCount {
  const counts = createShapeCount()

  // 沿 `dir` 走 `step` 格读到什么；棋盘外面读成 -1——既不是空位，也不是己方子。
  // 只展开边界判断（同 `buildLine`）：这里每个候选每个方向都要读四格以上。
  const at = (dir: Point, step: number): number => {
    const x = point.x + dir.x * step
    const y = point.y + dir.y * step
    return x < 0 || x >= BOARD_SIZE || y < 0 || y >= BOARD_SIZE ? -1 : board[idx(x, y)]!
  }

  for (const dir of DIRECTIONS) {
    let forward = 1
    while (at(dir, forward) === player) forward++

    let backward = -1
    while (at(dir, backward) === player) backward--

    const total = forward - backward - 1
    // 只有二和三才计数：孤子（最常见）与四以上不必再读两端。
    if (total < 2 || total > 3) continue
    const openEnds = (at(dir, forward) === 0 ? 1 : 0) + (at(dir, backward) === 0 ? 1 : 0)

    if (total === 3) {
      if (openEnds === 2) counts.openThree++
      else if (openEnds === 1) counts.three++
    } else if (openEnds === 2) counts.openTwo++
    else if (openEnds === 1) counts.two++
  }

  return counts
}

/**
 * 完整棋型计数，含隔子型的三。
 *
 * 比 `analyzeFast` 贵数倍（判三要对每个方向逐空位试放并新建窗口数组），
 * 常规搜索热路径仍只在不判三的 `analyzeFast` 上运行；仅当 `threatScoreWith()`
 * 发现单个冲四（`fast.four`）时，才调用它精确核对四三组合。
 * 提示/威胁展示路径也使用它。
 *
 * **同样只对空点调用**，理由见 `analyzeFast`。
 */
export function analyzePoint(board: Board, point: Point, player: Player): ShapeCount {
  const counts = createShapeCount()
  const line = new Int8Array(WINDOW_SIZE)
  const winningIndices: number[] = []

  for (const dir of DIRECTIONS) {
    switch (analyzeDirectionOnLine(board, point, player, dir, line, winningIndices).kind) {
      case 'five':
        counts.five++
        break
      case 'openFour':
        counts.openFour++
        break
      case 'four':
        counts.four++
        break
      case 'openThree':
        counts.openThree++
        break
      case 'three':
        counts.three++
        break
      case 'none':
        break
    }
  }

  // 二沿用便宜口径：它只影响排序与展示的细节，不值得为它做窗口枚举。
  const runs = analyzeRuns(board, point, player)
  counts.openTwo = runs.openTwo
  counts.two = runs.two

  return counts
}

/** 把四个方向的棋型计数压成「最高的那一档」，供提示界面显示。 */
export function dominantThreat(counts: ShapeCount): ThreatKind {
  if (counts.five > 0) return 'five'
  if (counts.openFour > 0) return 'openFour'
  if (counts.four > 0) return 'four'
  if (counts.openThree > 0) return 'openThree'
  if (counts.three > 0) return 'three'
  return 'none'
}

/**
 * 双重威胁的组合形态。
 *
 * 这是**领域概念**，不是打分细节：双四、四三、双活三才是真正决定胜负的
 * 组合，单看某一个方向会严重低估它们。教学里也按这三类讲，所以抽出来单独
 * 定义，让「打分」与「判题」对它们的理解不可能分叉。
 *
 * 注意「一个活四」不算双四——活四已经必胜，但它只出现在一个方向上；
 * 把它算成双四会让「构造活四」和「构造双四」两类题混为一谈。
 */
export interface DoubleThreat {
  readonly doubleFour: boolean
  readonly fourThree: boolean
  readonly doubleThree: boolean
}

export function doubleThreat(counts: ShapeCount): DoubleThreat {
  const fours = counts.openFour + counts.four

  return {
    doubleFour: fours >= 2,
    fourThree: fours >= 1 && counts.openThree >= 1,
    doubleThree: counts.openThree >= 2,
  }
}

export function hasDoubleThreat(counts: ShapeCount): boolean {
  const threat = doubleThreat(counts)
  return threat.doubleFour || threat.fourThree || threat.doubleThree
}

/**
 * 把棋型计数折算成可直接比较的分值。
 *
 * 除逐方向累加外，还对双重威胁加成——三类组合的分值可以叠加（双四同时
 * 又有活三），所以这里是三个独立的加法，而不是三选一。
 */
export function shapeScore(counts: ShapeCount): number {
  if (counts.five > 0) return WIN_SCORE

  let score =
    counts.openFour * SHAPE_VALUE.openFour +
    counts.four * SHAPE_VALUE.four +
    counts.openThree * SHAPE_VALUE.openThree +
    counts.three * SHAPE_VALUE.three +
    counts.openTwo * SHAPE_VALUE.openTwo +
    counts.two * SHAPE_VALUE.two

  const threat = doubleThreat(counts)
  if (threat.doubleFour) score += 110_000
  if (threat.fourThree) score += 100_000
  if (threat.doubleThree) score += 90_000

  return score
}

/**
 * 着法排序用的分值：先用精确口径判五与四（能看见隔子型且很便宜），
 * 都没命中时退回便宜口径看三与二。
 *
 * 单冲四不能直接按 `SHAPE_VALUE.four` 返回：它可能同时是「冲四 + 另一方向活三」
 * （四三）。四三只有一个成五点，`winningPoints` 看不出来；若继续用便宜口径，
 * 跨方向的活三会被跳过、四三只值 14,000，排在防守活四的 120,000 之后并被宽度截断。
 * 因此仅在 `fast.four` 时调用精确的 `analyzePoint` 检查其余方向，命中 `fourThree`
 * 就沿用 `shapeScore` 的现有组合分（四三 124,000）。无活三时仍返回 14,000，
 * 不改变普通单冲四的排序行为；成五与活四/双四的快速分支保持不变。
 *
 * 搜索内部请用 `threatScoreWith` 并把已经算好的 `FastThreat` 传进来——
 * 那里每个节点都要对全部候选各算两次，重复扫描是主要的开销来源。
 */
export interface ThreatScoreDetail {
  readonly score: number
  /** 该点落子是否形成「单个冲四 + 另一方向活三」的四三组合。 */
  readonly fourThree: boolean
}

/** 可选输出对象：避免搜索热路径上每次调用都新建返回对象。 */
export interface ThreatScoreOut {
  score: number
  fourThree: boolean
}

/**
 * 便宜的必要条件预筛：除冲四所在方向外，是否还有某个方向在 ±4 步内已有
 * 至少两颗己方棋子？形成活三（落点 + 至少两颗已有己方子 + 试放一子成活四）
 * 必须有这两颗子；不满足时无需调用昂贵的精确 `analyzePoint`。
 */
function hasOtherDirectionWithTwoStones(
  board: Board,
  point: Point,
  player: Player,
  winningPoint: Point,
): boolean {
  const fx = winningPoint.x - point.x
  const fy = winningPoint.y - point.y
  for (const dir of DIRECTIONS) {
    // 找出冲四所在方向（与 point→winningPoint 同向的直线）并跳过；同一方向不可能同时是四和活三。
    if (dir.x * fy === dir.y * fx) continue
    let own = 0
    for (let step = -WINDOW_RADIUS; step <= WINDOW_RADIUS; step++) {
      if (step === 0) continue
      const x = point.x + dir.x * step
      const y = point.y + dir.y * step
      if (x < 0 || x >= BOARD_SIZE || y < 0 || y >= BOARD_SIZE) continue
      if (board[idx(x, y)] === player) {
        own++
        if (own >= 2) return true
      }
    }
  }
  return false
}

export function threatScoreWith(
  board: Board,
  point: Point,
  player: Player,
  fast: FastThreat,
  out?: ThreatScoreOut,
): number {
  countCall('threatScoreWith')

  let score: number
  let fourThree = false
  if (fast.five) {
    score = WIN_SCORE
  } else if (fast.winningPoints.length >= 2) {
    // 两个不同的成五点同样堵不住，无论来自一个活四还是跨方向的双四。
    score = SHAPE_VALUE.openFour
  } else if (fast.four) {
    countCall('fourThreePrechecks')
    const winningPoint = fast.winningPoints[0]
    // 单个冲四 + 另一方向的活三 = 四三；隔子型/边角由 analyzePoint 的精确口径覆盖。
    // 先过零分配必要条件下预筛，普通局面绝大多数单冲四候选不会进入精确检查。
    score = SHAPE_VALUE.four
    if (winningPoint === undefined || hasOtherDirectionWithTwoStones(board, point, player, winningPoint)) {
      countCall('fourThreeChecks')
      const counts = analyzePoint(board, point, player)
      if (doubleThreat(counts).fourThree) {
        countCall('fourThreeHits')
        score = shapeScore(counts)
        fourThree = true
      }
    }
  } else {
    score = fast === QUIET ? 0 : shapeScore(analyzeRuns(board, point, player))
  }

  if (out !== undefined) {
    out.score = score
    out.fourThree = fourThree
  }
  return score
}

/** 与 `threatScoreWith` 同结果，用于测试/基准/诊断需要同时拿到四三标志的调用点。 */
export function threatScoreDetail(
  board: Board,
  point: Point,
  player: Player,
  fast: FastThreat,
): ThreatScoreDetail {
  const out: ThreatScoreOut = { score: 0, fourThree: false }
  threatScoreWith(board, point, player, fast, out)
  return { score: out.score, fourThree: out.fourThree }
}

export function threatAt(board: Board, point: Point, player: Player): number {
  return threatScoreWith(board, point, player, analyzeFast(board, point, player))
}

/** 这一手是否让 `player` 立刻连成五子。**只对空点调用**，理由同 `analyzeFast`。 */
export function isWinningPoint(board: Board, point: Point, player: Player): boolean {
  return analyzeFast(board, point, player).five
}
