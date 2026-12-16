import { BLACK, CELL_COUNT, WHITE, WIN_LENGTH, type Board, type Player } from '../core/types'
import { EVALUATION_LINES, scoreLine, SHAPE_VALUES, type LineFeatures } from './evaluate'

/**
 * 增量局面评估（Phase 10B 原型，Phase 10C 起接入生产搜索）。
 *
 * 搜索的 `negamax` / `searchRoot` 在每次落子与撤销时同步调用 `place` / `undo`，
 * 叶子取分走 `score(player)`。接入后的语义由三处一起钉住：
 * 本文件的随机差分、`search.equivalence.test.ts` 的固定深度快照、
 * 以及旧版 vs 新版的逐手对局（见 `docs/ai-research/ENGINE_AB_RESULTS.md`）。
 *
 * ## 它解决什么
 *
 * `evaluateBoard()` 每次都要扫完全部 72 条线段。搜索里绝大多数节点的分数来自
 * 叶子评估，这一步因此是当前引擎最贵的单项（见 `docs/ai-research/CPU_PROFILE.md`）。
 *
 * 但落下一颗棋子只可能改变**经过该交叉点**的那几条线：横、竖、两条斜向，
 * 最多 4 条（边角上长度不足 5 的斜线不在评估集合里，所以常常只有 2–3 条）。
 * 其余 68 条以上的线分数原封不动。
 *
 * ## 它保证什么
 *
 * **与 `evaluateBoard()` 逐位相等**，不是近似：
 *
 * - 每条线仍调用同一个 `scoreLine()`（`evaluate.ts` 导出，**只有这一份实现**）；
 * - 总分维护的是「每条线各自的黑分、白分之和」，整数运算，不引入浮点误差；
 * - 撤销恢复的是落子前**存下来的旧值**，不是重算——重算会让「撤销」也变成一次
 *   全量更新的开销，而这个原型要回答的正是「更新 + 撤销」加起来值不值。
 *
 * 一致性由 `incrementalEvaluate.test.ts` 钉住：手写局面 + 随机差分（含随机穿插
 * 撤销），每一步都比对黑白两个视角。
 *
 * ## 它不是什么
 *
 * - **不是新的启发式**。分值规则完全沿用现有评估，不调整任何权重。
 * - **只服务搜索**。`evaluateBoard()` 仍保留为测试与剖析的参照实现，不是并行生产路径。
 * - **不拥有全局状态**。每个实例自带棋盘副本与撤销栈，可以同时存在多个。
 */

/**
 * 交叉点 → 经过它的线段下标集合。
 *
 * 一个点最多被横、竖、两条斜向共 4 条线经过；边角上的斜线可能因长度不足 5
 * 而不在评估集合里，所以实际是 2–4 条。增量评估靠它把「一次落子」的更新范围
 * 从 72 条线缩到这几条。
 *
 * 建在本模块而不是 `evaluate.ts`：只有这里用它，放到那边会让**生产模块加载时**
 * 白建一张 225 项的表，还顺带把 `LINES_BY_CELL` 变成公开 API。
 */
const LINES_BY_CELL: readonly (readonly number[])[] = (() => {
  const byCell: number[][] = Array.from({ length: CELL_COUNT }, () => [])
  EVALUATION_LINES.forEach((line, lineIndex) => {
    for (const cell of line) byCell[cell]!.push(lineIndex)
  })
  return byCell
})()

/** 一个交叉点最多被 4 条评估线段经过（横 / 竖 / 两条斜向）。 */
const MAX_LINES_PER_CELL = 4

/**
 * 这条线上有没有「4 颗己方子 + 1 个空位」的五格窗口——那个空位下一手就成五。
 *
 * `score` 是这条线的现成分值：含四的线至少有一个冲四的分，达不到就不必扫窗口。
 * 反过来不成立（一条线上两个活三也超过冲四），所以超过之后仍要扫。
 */
function lineHasFivePoint(
  board: Board,
  line: readonly number[],
  player: Player,
  score: number,
): boolean {
  if (score < SHAPE_VALUES.four) return false

  for (let from = 0; from + WIN_LENGTH <= line.length; from++) {
    let own = 0
    let empty = 0
    for (let k = from; k < from + WIN_LENGTH; k++) {
      const cell = board[line[k]!]
      if (cell === player) own++
      else if (cell === 0) empty++
    }
    if (own === WIN_LENGTH - 1 && empty === 1) return true
  }
  return false
}

/** 一条线的成五点标记，按位：1 = 黑有，2 = 白有。 */
function fivePointFlags(
  board: Board,
  line: readonly number[],
  blackScore: number,
  whiteScore: number,
): number {
  return (
    (lineHasFivePoint(board, line, BLACK, blackScore) ? 1 : 0) |
    (lineHasFivePoint(board, line, WHITE, whiteScore) ? 2 : 0)
  )
}

interface Frame {
  cell: number
  count: number
  readonly lineIds: Int32Array
  readonly oldBlack: Float64Array
  readonly oldWhite: Float64Array
  readonly oldFlags: Uint8Array
  totalBlack: number
  totalWhite: number
  fiveBlack: number
  fiveWhite: number
  threeWindowBlack: number
  threeWindowWhite: number
  readonly oldThreeWindow: Uint8Array
}

export interface IncrementalEvaluator {
  /**
   * 当前棋盘（**内部副本**，只读）。
   *
   * 构造时传入的棋盘不会被修改；要落子请走 `place()`。
   */
  readonly board: Board
  /** 当前撤销栈深度，等于已落子且未撤销的手数。 */
  readonly depth: number
  /** `player` 视角的总分，与 `evaluateBoard(board, player)` 相等。 */
  score(player: Player): number
  /** `player` 有没有成五点（轮到该方走时下一手就赢）。读计数器，不扫盘。 */
  hasFivePoint(player: Player): boolean
  /**
   * Phase 13B.2 实验 B：是否存在含「3 颗己方子 + 2 个空位」五格窗口的线段
   * （即存在一步做成四的落点）。只读计数器，不扫盘。
   */
  hasThreeWindow(player: Player): boolean
  /**
   * Phase 13B.2 实验 B：含有「3 颗己方子 + 2 个空位」五格窗口的线段下标列表，
   * 按线段下标升序（无时为空）。只读计数器。
   */
  threeWindowLines(player: Player): number[]
  /** `player` 的全部成五点（格子下标，去重）。只扫带标记的线段；没有成五点时不扫。 */
  fivePoints(player: Player): number[]
  /** 落一子并更新受影响的线段。只接受空点。 */
  place(index: number, player: Player): void
  /** 撤销最近一次 `place()`，恢复它之前的全部分数。 */
  undo(): void
}

export interface IncrementalEvaluatorOptions {
  /**
   * Phase 13B.2 实验开关：仅在显式开启时维护三窗口 / 强威胁线段特征。
   * 关闭时（默认）评估路径与 `search-4` 完全一致，不产生任何额外扫描成本。
   */
  readonly features?: boolean
}

export function createIncrementalEvaluator(
  source: Board,
  options: IncrementalEvaluatorOptions = {},
): IncrementalEvaluator {
  if (source.length !== CELL_COUNT) {
    throw new Error(`棋盘长度应为 ${CELL_COUNT}，收到 ${source.length}`)
  }
  const trackFeatures = options.features === true

  // 副本：调用方的棋盘永远不会被这里改动（搜索靠这一条保证输入不变）
  const board = source.slice()
  const lineCount = EVALUATION_LINES.length
  const lineBlack = new Float64Array(lineCount)
  const lineWhite = new Float64Array(lineCount)
  const lineFlags = new Uint8Array(lineCount)
  // Phase 13B.2 实验 B 特征：黑/白是否各有「3 子 + 2 空」窗口；只在对应一方
  // 有活三档线段时才被读取，但维护成本只是每条受影响线段两次扫描的布尔置位。
  const lineThreeWindow = new Uint8Array(lineCount)
  const feature: LineFeatures = { hasThreeWindow: false }

  let totalBlack = 0
  let totalWhite = 0
  // 有成五点的线段条数
  let fiveBlack = 0
  let fiveWhite = 0
  // 含有「3 子 + 2 空」窗口的线段条数
  let threeWindowBlack = 0
  let threeWindowWhite = 0

  for (let lineId = 0; lineId < lineCount; lineId++) {
    const line = EVALUATION_LINES[lineId]!
    const black = trackFeatures ? scoreLine(board, line, BLACK, feature) : scoreLine(board, line, BLACK)
    const black3 = feature.hasThreeWindow
    feature.hasThreeWindow = false
    const white = trackFeatures ? scoreLine(board, line, WHITE, feature) : scoreLine(board, line, WHITE)
    if (trackFeatures) {
      const flags3 = (black3 ? 1 : 0) | (feature.hasThreeWindow ? 2 : 0)
      lineThreeWindow[lineId] = flags3
      if ((flags3 & 1) !== 0) threeWindowBlack++
      if ((flags3 & 2) !== 0) threeWindowWhite++
    }
    lineBlack[lineId] = black
    lineWhite[lineId] = white
    totalBlack += black
    totalWhite += white
    const flags = fivePointFlags(board, line, black, white)
    lineFlags[lineId] = flags
    fiveBlack += flags & 1
    fiveWhite += flags >> 1
  }

  const frames: Frame[] = []
  let depth = 0

  /** 复用同一深度上的帧对象，避免每次落子都分配一个新对象。 */
  function frameAt(level: number): Frame {
    const existing = frames[level]
    if (existing !== undefined) return existing
    const frame: Frame = {
      cell: -1,
      count: 0,
      lineIds: new Int32Array(MAX_LINES_PER_CELL),
      oldBlack: new Float64Array(MAX_LINES_PER_CELL),
      oldWhite: new Float64Array(MAX_LINES_PER_CELL),
      oldFlags: new Uint8Array(MAX_LINES_PER_CELL),
      totalBlack: 0,
      totalWhite: 0,
      fiveBlack: 0,
      fiveWhite: 0,
      threeWindowBlack: 0,
      threeWindowWhite: 0,
      oldThreeWindow: new Uint8Array(MAX_LINES_PER_CELL),
    }
    frames[level] = frame
    return frame
  }

  return {
    get board(): Board {
      return board
    },

    get depth(): number {
      return depth
    },

    score(player: Player): number {
      // `evaluateBoard` 的语义是「己方总分 − 对手总分」，不是「己方总分」。
      // 两种颜色的线分都维护着，是因为落子/撤销都要按线回滚；对外只暴露差值。
      return player === BLACK ? totalBlack - totalWhite : totalWhite - totalBlack
    },

    hasFivePoint(player: Player): boolean {
      return (player === BLACK ? fiveBlack : fiveWhite) > 0
    },

    hasThreeWindow(player: Player): boolean {
      return (player === BLACK ? threeWindowBlack : threeWindowWhite) > 0
    },

    threeWindowLines(player: Player): number[] {
      const found: number[] = []
      const bit = player === BLACK ? 1 : 2
      for (let lineId = 0; lineId < lineCount; lineId++) {
        if ((lineThreeWindow[lineId]! & bit) !== 0) found.push(lineId)
      }
      return found
    },

    fivePoints(player: Player): number[] {
      const found: number[] = []
      if ((player === BLACK ? fiveBlack : fiveWhite) === 0) return found
      const bit = player === BLACK ? 1 : 2
      for (let lineId = 0; lineId < lineCount; lineId++) {
        if ((lineFlags[lineId]! & bit) === 0) continue
        const line = EVALUATION_LINES[lineId]!
        for (let from = 0; from + WIN_LENGTH <= line.length; from++) {
          let own = 0
          let gap = -1
          let gaps = 0
          for (let k = from; k < from + WIN_LENGTH; k++) {
            const cell = board[line[k]!]
            if (cell === player) own++
            else if (cell === 0) {
              gaps++
              gap = line[k]!
            }
          }
          if (own === WIN_LENGTH - 1 && gaps === 1 && !found.includes(gap)) found.push(gap)
        }
      }
      return found
    },

    place(index: number, player: Player): void {
      if (!Number.isInteger(index) || index < 0 || index >= CELL_COUNT) {
        throw new Error(`落子下标越界：${index}`)
      }
      if (board[index] !== 0) {
        throw new Error(`交叉点 ${index} 已被占用`)
      }

      const lineIds = LINES_BY_CELL[index]!
      const frame = frameAt(depth)
      frame.cell = index
      frame.count = lineIds.length
      frame.totalBlack = totalBlack
      frame.totalWhite = totalWhite
      frame.fiveBlack = fiveBlack
      frame.fiveWhite = fiveWhite
      frame.threeWindowBlack = threeWindowBlack
      frame.threeWindowWhite = threeWindowWhite

      board[index] = player

      for (let i = 0; i < lineIds.length; i++) {
        const lineId = lineIds[i]!
        const line = EVALUATION_LINES[lineId]!
        const oldB = lineBlack[lineId]!
        const oldW = lineWhite[lineId]!

        frame.lineIds[i] = lineId
        frame.oldBlack[i] = oldB
        frame.oldWhite[i] = oldW
        if (trackFeatures) frame.oldThreeWindow[i] = lineThreeWindow[lineId]!

        const nextB = trackFeatures ? scoreLine(board, line, BLACK, feature) : scoreLine(board, line, BLACK)
        const black3 = feature.hasThreeWindow
        feature.hasThreeWindow = false
        const nextW = trackFeatures ? scoreLine(board, line, WHITE, feature) : scoreLine(board, line, WHITE)
        if (trackFeatures) {
          const oldThree = lineThreeWindow[lineId]!
          if ((oldThree & 1) !== 0) threeWindowBlack--
          if ((oldThree & 2) !== 0) threeWindowWhite--
          const nextThree = (black3 ? 1 : 0) | (feature.hasThreeWindow ? 2 : 0)
          lineThreeWindow[lineId] = nextThree
          if ((nextThree & 1) !== 0) threeWindowBlack++
          if ((nextThree & 2) !== 0) threeWindowWhite++
        }

        totalBlack += nextB - oldB
        totalWhite += nextW - oldW
        lineBlack[lineId] = nextB
        lineWhite[lineId] = nextW

        const oldFlags = lineFlags[lineId]!
        const nextFlags = fivePointFlags(board, line, nextB, nextW)
        frame.oldFlags[i] = oldFlags
        lineFlags[lineId] = nextFlags
        fiveBlack += (nextFlags & 1) - (oldFlags & 1)
        fiveWhite += (nextFlags >> 1) - (oldFlags >> 1)
      }

      depth++
    },

    undo(): void {
      if (depth === 0) throw new Error('撤销栈为空')

      depth--
      const frame = frames[depth]!
      board[frame.cell] = 0

      for (let i = 0; i < frame.count; i++) {
        const lineId = frame.lineIds[i]!
        lineBlack[lineId] = frame.oldBlack[i]!
        lineWhite[lineId] = frame.oldWhite[i]!
        lineFlags[lineId] = frame.oldFlags[i]!
        if (trackFeatures) lineThreeWindow[lineId] = frame.oldThreeWindow[i]!
      }

      totalBlack = frame.totalBlack
      totalWhite = frame.totalWhite
      fiveBlack = frame.fiveBlack
      fiveWhite = frame.fiveWhite
      threeWindowBlack = frame.threeWindowBlack
      threeWindowWhite = frame.threeWindowWhite
    },
  }
}
