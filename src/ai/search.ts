import { idx, opponentOf, samePoint } from '../core/board'
import { BOARD_SIZE, type Board, type Player, type Point } from '../core/types'
import { candidateMoves, NEIGHBOR_RADIUS } from './candidates'
import { countCall } from './metrics'
import { DIFFICULTY_PARAMS, type DifficultyParams } from './difficulty'
import { EVALUATION_LINES, WIN_SCORE } from './evaluate'
import { createIncrementalEvaluator, type IncrementalEvaluator } from './incrementalEvaluate'
import {
  analyzeFast,
  analyzePoint,
  completesFive,
  dominantThreat,
  isWinningPoint,
  shapeScore,
  threatAt,
  threatScoreWith,
  type ThreatScoreOut,
} from './patterns'
import { findForcedWin, isForcedWinStart, type ThreatSearchOptions } from './threat'
import {
  computeKey,
  createTranspositionTable,
  toggleStone,
  toggleTurn,
  type TranspositionTable,
  type TtFlag,
  type ZobristKey,
} from './transposition'
import {
  confidenceOf,
  type MoveSuggestion,
  type SearchReason,
  type SearchRequest,
  type SearchResponse,
  type Urgency,
} from './types'

const CENTER: Point = { x: Math.floor(BOARD_SIZE / 2), y: Math.floor(BOARD_SIZE / 2) }

/**
 * 高分值到这个范围内就当作「必胜分」，存表/查表时要按 ply 归一化。
 *
 * 内部节点判出的必胜分是 `WIN_SCORE - 距根的步数`，耦合了「距根多远」：同一局面若在
 * 不同 ply 上被搜到，直接存表会得到不同分值，让 AI 去追一条「更早赢」的假路线。
 * **在当前引擎里这层换算是防御性的**：表只活在一次搜索内、每层恰好落一子，同一局面
 * 只会出现在同一个 ply（`AI_ENGINE.md`「置换表」有实测）；表若改成跨搜索复用，它就是必需的。
 */
const MATE_MARGIN = 1_000

/** 每层最多记两个杀手着法：同一 ply 里造成过 beta 截断的着法，同一层（同一 ply）的其它节点、含后续迭代，优先试。 */
const KILLER_SLOTS = 2


/**
 * 算杀能占用的预算比例。
 *
 * 给满会出事：没杀的局面下算杀会一路搜到超时，主搜索只剩 0 预算，
 * 高档反而比低档更弱。约三分之一（0.35）是实测下来算杀够用、主搜索也留得下余地的比例。
 */
const THREAT_BUDGET_SHARE = 0.35

/**
 * 搜索选项 = 难度参数 + 协议层补的三项。
 *
 * **继承而不是逐字复制字段**，这点是刻意的：这里曾经把 `DifficultyParams` 的七个
 * 字段手抄一遍，结果一次重构漏抄了 `attack` / `defense`，`beginner.defense = 0.6`
 * 静默失效而类型检查一声不吭。继承之后，难度参数新增字段会自动流进来，
 * 漏抄成了编译错误。
 */
export interface SearchOptions extends Omit<DifficultyParams, 'depth'> {
  /** 搜索深度上限，对应 `DifficultyParams.depth`。 */
  readonly maxDepth: number
  /** 关闭只用于对照基准，不用于实战。 */
  readonly transposition: boolean
  /**
   * 是否额外算出提示用的候选与紧急度。
   *
   * 实测约 0.5 ms（44 个候选点、攻防各分析一次），相对数百毫秒的预算可以忽略；
   * 做成开关不是为了省钱，而是因为出着法时这两个字段根本不会出现在响应里，
   * 没必要算。
   */
  readonly diagnostics?: boolean
  /**
   * 候选预筛：先按便宜信号粗筛，再对保留下来的候选跑完整打分。
   *
   * **默认关闭**（`undefined`）。关闭时 `orderMoves` 走的路径与优化前逐字节相同，
   * `search.equivalence.test.ts` 的固定深度快照一个数字都不变；打开时会改变
   * 进入搜索的候选集合，属于**策略变更**——必须先过棋力 A/B（见
   * `docs/superpowers/specs/2026-10-31-candidate-prescreen-design.md`）。
   */
  readonly prescreen?: PrescreenOptions
  /**
   * Phase 13B.2 实验 B：威胁感知叶子评估。
   *
   * 开启后，`settleLeaf` 在没有强制成五点、且轮走方有「3 子 + 2 空」窗口时，
   * 检查轮走方是否有一个「一步做出至少两个成五点」（活四 / 双四）的落点；
   * 有则按 3 手内强制胜结算（`WIN_SCORE - (ply + 2)`），而不是只取静态分。
   * `searchOptionsFor` 默认开启（Phase 13B.2 / `search-5`）；显式传 `false`
   * 可退回 `search-4` 的静态叶子评估，供 A/B 与回归对照。
   */
  readonly threatEval?: boolean
  /**
   * Phase 13B.2 实验 A：选择性战术延伸。
   *
   * `maxPlies` 是一条搜索路径上最多额外延伸的层数（0 = 关闭）。仅当叶子处
   * 存在强制成五点（唯一应手）或轮走方有活三档以上威胁时，才把叶子当作
   * depth=1 的内部节点多展开一层；延伸节点不写置换表。**默认关闭**。
   */
  readonly extension?: ExtensionOptions
  /**
   * 时间管理（H-1）：迭代加深在某一层超时时，除了上一层完整结果之外，
   * 若这一未满层里已经有**完整搜完的根着法**，保留其中最好的一个结论。
   *
   * 只采用未被 deadline 中断的根着法；被中断的根着法整支丢弃。上一层的最佳
   * 着法因 hint 加分排在该层第一个搜，一旦它完整搜完，之后任何完整搜完且
   * 分值更高的根着法都是该层的真结论（alpha-beta 窗口下完整无截断）。报告的
   * `depth` 仍是最后一层**全部**根着法搜完的深度（不把部分层冒充完整层）；
   * 对局/复盘对 `timeout` 的保守处理不变。`searchOptionsFor` 默认开启。
   */
  readonly retainPartialRoot?: boolean
}

export interface ExtensionOptions {
  /** 每条路径最多额外延伸几层；0 等价于关闭。 */
  readonly maxPlies: number
}

export interface PrescreenOptions {
  /** 候选数**超过**它才启用；否则走原路径。 */
  readonly threshold: number
  /** 保留的候选数 = `width × keepFactor`。 */
  readonly keepFactor: number
}

/**
 * 把难度参数翻译成搜索选项。
 *
 * 协议层与测试都走这一个入口，不要各写一份逐字段搬运。
 */
export function searchOptionsFor(
  params: DifficultyParams,
  overrides: {
    readonly budgetMs?: number
    readonly diagnostics?: boolean
    readonly threatEval?: boolean
    readonly retainPartialRoot?: boolean
  } = {},
): SearchOptions {
  const { depth, budgetMs, ...rest } = params

  return {
    ...rest,
    maxDepth: depth,
    budgetMs: overrides.budgetMs ?? budgetMs,
    transposition: true,
    diagnostics: overrides.diagnostics,
    threatEval: overrides.threatEval ?? true,
    retainPartialRoot: overrides.retainPartialRoot ?? true,
  }
}

export interface SearchOutcome {
  readonly move: Point | null
  readonly score: number
  /** 实际完整搜完的深度。0 表示没有任何一层搜完（捷径，或一步贪心兜底）。 */
  readonly depth: number
  readonly nodes: number
  /** 置换表命中次数，用于判断置换表是否真的在起作用。 */
  readonly ttHits: number
  readonly reason: SearchReason
  /** 引擎首选在前，其余按静态分降序，最多 3 条。未开启 diagnostics 时是空数组。 */
  readonly candidates: readonly MoveSuggestion[]
  /** 未开启 diagnostics 时是 'normal'。 */
  readonly urgency: Urgency
}

interface OrderedMoves {
  readonly points: readonly Point[]
  /** 非 null 表示轮到我方可以立刻成五，这个点就是制胜点 */
  readonly winNow: Point | null
}

interface SearchContext {
  readonly options: SearchOptions
  readonly now: () => number
  readonly deadline: number
  readonly table: TranspositionTable | null
  readonly killers: Array<Array<Point | null>>
  /**
   * 与棋盘同步的增量评估器：`place` / `undo` 必须与搜索里对棋盘的那对写操作
   * **紧邻成对**执行，否则叶子分数会偏离当前局面。取分一律走 `score(player)`，
   * 它在任意局面上都等于 `evaluateBoard(board, player)`（见 incrementalEvaluate.test.ts）。
   */
  readonly evaluator: IncrementalEvaluator
  nodes: number
  ttHits: number
  expired: boolean
}

function hasExpired(ctx: SearchContext): boolean {
  if (!ctx.expired && ctx.now() >= ctx.deadline) ctx.expired = true
  return ctx.expired
}

/** 存表前把「距根的步数」换算成「距该节点的步数」，查表时再换算回来。导出只为单测。 */
export function toTableScore(score: number, ply: number): number {
  if (score > WIN_SCORE - MATE_MARGIN) return score + ply
  if (score < -WIN_SCORE + MATE_MARGIN) return score - ply
  return score
}

export function fromTableScore(score: number, ply: number): number {
  if (score > WIN_SCORE - MATE_MARGIN) return score - ply
  if (score < -WIN_SCORE + MATE_MARGIN) return score + ply
  return score
}

function recordKiller(ctx: SearchContext, ply: number, move: Point): void {
  const slot = ctx.killers[ply]
  if (slot === undefined) return
  if (slot[0] !== null && samePoint(slot[0], move)) return
  for (let i = slot.length - 1; i > 0; i--) slot[i] = slot[i - 1]
  slot[0] = move
}

function isKiller(ctx: SearchContext, ply: number, move: Point): boolean {
  const slot = ctx.killers[ply]
  if (slot === undefined) return false
  return slot.some((killer) => killer !== null && samePoint(killer, move))
}

/**
 * 粗筛：按「邻域密度 + 最近棋子距离 + 方向潜力」打分，保留 `keepTarget` 个。
 *
 * 信号全部是本节点的廉价几何量，**不调用 `analyzeFast`**——那正是要省掉的部分。
 * 置换表着法与杀手着法无条件保留（它们带的是跨节点的信息），所以实际保留数会
 * 略多于 `keepTarget`。
 *
 * 与 `analyzeFast` 的分数**不可比**：这里只用来决定谁进下一轮，候选集一旦定下，
 * 排序仍由完整棋型分决定。
 */
export function prescreenCandidates(
  board: Board,
  candidates: readonly Point[],
  player: Player,
  keepTarget: number,
  ctx: SearchContext,
  ply: number,
  tableMove: Point | null,
): readonly Point[] {
  const opponent = opponentOf(player)
  const exempt: Point[] = []
  const scored: Array<{ point: Point; score: number }> = []

  for (const point of candidates) {
    /*
     * 跨节点的着法：**永不筛**，直接单独收走。
     *
     * 不能靠「给个极大的分数再统一 slice」——豁免数超过 keepTarget 时，
     * 它们会连同其余着法一起被截掉，而这正是 §3.2 明令禁止的情形。
     */
    if (
      (tableMove !== null && samePoint(point, tableMove)) ||
      isKiller(ctx, ply, point) ||
      // 立即成五同样**永不筛**：它比任何排序都重要，漏掉就是少赢一局。
      // 放进豁免集后，下面的打分循环仍会在它上面命中 `winNow` —— 判成五只在这一处。
      completesFive(board, point, player)
    ) {
      exempt.push(point)
      continue
    }
    scored.push({ point, score: roughScore(board, point, player, opponent) })
  }

  scored.sort((a, b) => b.score - a.score)
  // `slice` 越界时就是全取，不需要先比长度。结果拼进同一个数组，避免多建两个。
  const kept = exempt
  for (const entry of scored.slice(0, Math.max(0, keepTarget - exempt.length))) {
    kept.push(entry.point)
  }
  return kept
}

/**
 * 粗筛用的廉价几何分：一个 5×5 窗口（最多 25 次读格）加一次距离比较。
 *
 * 规格 §4.2 原本还写了「沿四方向各数 3 格」的第三信号；这一版用窗口内的
 * **两侧平衡**顶替它——两者的意图相同（判断这一带有没有战场），而窗口版只
 * 扫一遍。这个替换已记在方案 §8 里，不是悄悄改的。
 *
 * 权重不是调参结果，而是**排序意图的直译**：邻域越密越可能有战术，离已有棋子
 * 越近越可能是好点。真正的取舍由棋力 A/B 决定，这里只保证信号单调。
 */
function roughScore(board: Board, point: Point, player: Player, opponent: Player): number {
  let nearest = BOARD_SIZE
  let mineNear = 0
  let theirsNear = 0

  for (let dy = -NEIGHBOR_RADIUS; dy <= NEIGHBOR_RADIUS; dy++) {
    const y = point.y + dy
    if (y < 0 || y >= BOARD_SIZE) continue
    for (let dx = -NEIGHBOR_RADIUS; dx <= NEIGHBOR_RADIUS; dx++) {
      const x = point.x + dx
      if (x < 0 || x >= BOARD_SIZE) continue
      const cell = board[idx(x, y)]
      if (cell === 0) continue
      const distance = Math.max(Math.abs(dx), Math.abs(dy))
      if (distance < nearest) nearest = distance
      if (cell === player) mineNear++
      else if (cell === opponent) theirsNear++
    }
  }

  /*
   * 棋盘上只有空、己方、对方三种值，所以棋子总数就是 `mineNear + theirsNear`，
   * 不必再单独数一遍。`Math.min` 在两个都为 0 时本来就是 0，不需要守卫。
   * 「两侧都有子」多半比单边连接更有前途，所以给它额外权重。
   */
  return (mineNear + theirsNear) * 4 + Math.min(mineNear, theirsNear) * 6 - nearest
}

/**
 * 排序：置换表、杀手着法优先，再按攻防价值排；截断时保留必防点或己方的双成五点。
 * alpha-beta 的剪枝效率几乎全靠着法排序。
 *
 * 排序这一遍顺带把「我能不能立刻成五」判掉并返回 null——原来那是一次独立的
 * 扫描，而它对每个候选都要重算一遍棋型分。搜索每个节点都要跑这两件事，
 * 合并之后省掉整整一遍扫描，这是实测里最划算的一处优化。
 */
function orderMoves(
  board: Board,
  candidates: readonly Point[],
  player: Player,
  width: number,
  ctx: SearchContext,
  ply: number,
  tableMove: Point | null,
): OrderedMoves {
  countCall('orderMoves')

  let order: readonly Point[] = candidates
  // 只在这里读一次开关；不另立谓词函数——那样同一个判断会写两遍，
  // 还得在调用处补 `!` 来保住非空类型。
  const prescreen = ctx.options.prescreen
  if (prescreen !== undefined && candidates.length > prescreen.threshold) {
    order = prescreenCandidates(
      board,
      candidates,
      player,
      width * prescreen.keepFactor,
      ctx,
      ply,
      tableMove,
    )
    countCall('prescreenKept', order.length)
  }

  const opponent = opponentOf(player)
  const scored: Array<{ point: Point; score: number; priority: number }> = []
  const mineScore: ThreatScoreOut = { score: 0, fourThree: false }
  let strongest = 0

  for (const point of order) {
    countCall('orderCandidates')
    const mine = analyzeFast(board, point, player)
    if (mine.five) return { points: [], winNow: point }

    const theirs = analyzeFast(board, point, opponent)
    // 必防优先；没有必防时，双成五点已证明能赢，四三却可能被对手一挡反先。
    // 两者同级会让高分四三挤掉全部胜着。这里只保护截断名额，不改排序分。
    let score = threatScoreWith(board, point, player, mine, mineScore)
    const priority = theirs.five ? 3 : mine.winningPoints.length >= 2 ? 2 : mineScore.fourThree ? 1 : 0
    score += threatScoreWith(board, point, opponent, theirs)

    if (tableMove !== null && point.x === tableMove.x && point.y === tableMove.y) score += 1_000_000
    else if (isKiller(ctx, ply, point)) score += 500_000

    if (priority > strongest) strongest = priority
    scored.push({ point, score, priority })
  }

  scored.sort((a, b) => b.score - a.score)
  const kept = scored.slice(0, width)
  // 仅当截断会漏掉最高优先级的全部候选时，替换末位。
  // 已保留同类着法时，不扰动置换表 / 杀手着法带来的搜索顺序。
  if (strongest > 0 && kept.length > 0 && !kept.some((entry) => entry.priority === strongest)) {
    kept[kept.length - 1] = scored.find((entry) => entry.priority === strongest)!
  }
  return { points: kept.map((entry) => entry.point), winNow: null }
}

/**
 * 仅测试/诊断用：按根节点当前排序规则返回宽度截断后的候选（与 `orderMoves`
 * 共用同一实现，不另立排序规则）。`hintMove` 为上一层迭代最佳着法，
 * 与 `searchRoot` 一样获得 +1,000,000 的置换表/提示加分。
 */
export function orderRootCandidates(
  board: Board,
  player: Player,
  width: number,
  hintMove: Point | null = null,
): readonly Point[] {
  const options: SearchOptions = {
    width,
    maxDepth: 1,
    budgetMs: 0,
    attack: 1,
    defense: 1,
    threatPlies: 0,
    threatThrees: false,
    transposition: false,
  }
  const ctx: SearchContext = {
    options,
    now: () => 0,
    deadline: Infinity,
    table: null,
    killers: [
      [null, null],
      [null, null],
    ],
    evaluator: createIncrementalEvaluator(board),
    nodes: 0,
    ttHits: 0,
    expired: false,
  }
  const ordered = orderMoves(board, candidateMoves(board), player, width, ctx, 0, hintMove)
  if (ordered.winNow !== null) return [ordered.winNow]
  return ordered.points
}

/** 一个点的提示条目：攻防两边的棋型与静态分。 */
function suggestionAt(board: Board, point: Point, player: Player): MoveSuggestion {
  const attack = analyzePoint(board, point, player)
  const defense = analyzePoint(board, point, opponentOf(player))
  return {
    move: point,
    score: shapeScore(attack) + shapeScore(defense),
    attack: dominantThreat(attack),
    defense: dominantThreat(defense),
  }
}

/**
 * 提示用的候选着法。
 *
 * 这里**用完整棋型分析**（含精确三判定与隔子型）——它不是搜索热路径，
 * 一次只算几十个点，换取更准的攻防标注是划算的。
 */
function buildSuggestions(board: Board, player: Player, urgency: Urgency): MoveSuggestion[] {
  const scored = candidateMoves(board).map((point) => suggestionAt(board, point, player))
  // 必须先过滤再截断：双方都能成五时，不能让对手的成五点挤掉自己的胜着。
  const eligible = scored.filter(({ attack, defense }) => {
    if (urgency === 'win') return attack === 'five'
    if (urgency === 'mustBlock') return defense === 'five'
    return true
  })
  eligible.sort((a, b) => b.score - a.score)
  return eligible.slice(0, 3)
}

/**
 * 首选始终是搜索选中的那一手。补充候选按静态分排，但不能与已确定的胜负、必防矛盾。
 *
 * `confidence` 说的是这次搜索的结论是怎么来的；候选若全来自静态排序，
 * 界面在它们旁边标搜索结论的可靠度就是张冠李戴——第一个候选可能根本不是搜索选的那一手。
 */
function leadWithChosenMove(
  outcome: SearchOutcome,
  board: Board,
  player: Player,
  clock: Pick<ThreatSearchOptions, 'now' | 'deadline'>,
): SearchOutcome {
  const chosen = outcome.move
  if (chosen === null) return outcome
  const first = suggestionAt(board, chosen, player)
  // 只在对手不能下一手成五时，双成五点才足以直接证明胜势。不能拿分值猜：
  // 必防捷径的贪心分也可能是 +WIN_SCORE。
  const threats = (point: Point) => analyzeFast(board, point, player).winningPoints.length
  const count = threats(chosen)
  // 单冲四也可能引出强制胜。只用提示剩余的时间，限定实际选中的首手，复核
  // 最多七手的连续冲四（首着 + 四步强制应手 + 堵一端、另端成五）。
  const won = outcome.reason === 'win' ||
    (outcome.reason !== 'block' && count >= 2) ||
    (outcome.reason === 'search' && count === 1 &&
      isForcedWinStart(board, player, chosen, { ...clock, maxPlies: 7, allowThrees: false }))
  const rest = outcome.candidates.filter(({ move }) => {
    if (samePoint(move, chosen)) return false
    // 只证明了首着的杀棋，不能把未经验证的静态备选也推荐成胜着。
    return !won || first.attack === 'five' || threats(move) >= 2
  })
  return {
    ...outcome,
    urgency: won ? 'win' : outcome.urgency,
    candidates: [first, ...rest].slice(0, 3),
  }
}

/** 当前局面对该走的一方的紧急程度。 */
function computeUrgency(board: Board, player: Player): Urgency {
  const opponent = opponentOf(player)
  const near = candidateMoves(board, 1)

  if (near.some((point) => isWinningPoint(board, point, player))) return 'win'
  if (near.some((point) => isWinningPoint(board, point, opponent))) return 'mustBlock'

  // 对手一手就能做出活四，说明防线已经漏了
  for (const point of candidateMoves(board)) {
    if (analyzeFast(board, point, opponent).winningPoints.length >= 2) return 'danger'
  }

  return 'normal'
}

/**
 * 一步贪心：只评估这一手本身的攻防价值，不做任何展开。
 * 用作搜索的兜底（保证任何情况下都能给出一个合法且不愚蠢的着法）。
 */
function bestGreedy(
  board: Board,
  candidates: readonly Point[],
  player: Player,
  params: Pick<DifficultyParams, 'attack' | 'defense'>,
): { move: Point; score: number } {
  const opponent = opponentOf(player)
  let best = candidates[0]
  let bestScore = -Infinity
  let firstFourThree: { move: Point; score: number } | null = null
  const mineScore: ThreatScoreOut = { score: 0, fourThree: false }

  for (const point of candidates) {
    const mine = analyzeFast(board, point, player)
    const score =
      threatScoreWith(board, point, player, mine, mineScore) * params.attack +
      threatAt(board, point, opponent) * params.defense
    // 对方能成五时调用方只传堵点；记下第一个四三，但继续找双成五点。
    if (mine.winningPoints.length >= 2) return { move: point, score }
    if (mineScore.fourThree) firstFourThree ??= { move: point, score }
    if (score > bestScore) {
      bestScore = score
      best = point
    }
  }

  return firstFourThree ?? { move: best, score: bestScore }
}

/** 叶子上最多顺着「只有一个成五点、必须堵」的强制应手往下走几步。 */
const LEAF_FORCED_PLIES = 4

/**
 * Phase 13B.2 实验 B 的威胁识别：`player` 是否有一步落子能做出两个及以上成五点
 * （活四或跨方向双四）。在轮走方已有活三档线段时才调用，是「活三→活四」这一
 * 步强制胜的必要条件。
 */
function hasOpenFourMaker(
  board: Board,
  player: Player,
  threeWindowLines: readonly number[],
): boolean {
  // 一步做活四/双四的落点必须在某条含「3 子 + 2 空」窗口的线段上（覆盖该线段内的
  // 所有空格，含隔子型）；逐线枚举并去重，避免为每个叶子重扫全部半径 2 候选。
  const checked: Point[] = []
  for (const lineId of threeWindowLines) {
    const line = EVALUATION_LINES[lineId]!
    for (const index of line) {
      if (board[index] !== 0) continue
      const x = index % BOARD_SIZE
      const y = Math.floor(index / BOARD_SIZE)
      if (checked.some((point) => point.x === x && point.y === y)) continue
      const point: Point = { x, y }
      checked.push(point)
      if (analyzeFast(board, point, player).winningPoints.length >= 2) return true
    }
  }
  return false
}

/** Phase 13B.2 实验 A 的延伸触发：唯一强制应手，或轮走方有活三档以上威胁。 */
function shouldExtendLeaf(ctx: Pick<SearchContext, 'evaluator'>, player: Player): boolean {
  const evaluator = ctx.evaluator
  const opponent = opponentOf(player)
  if (evaluator.hasFivePoint(opponent)) {
    return evaluator.fivePoints(opponent).length === 1
  }
  return evaluator.hasThreeWindow(player)
}

/**
 * 叶子取分。静态分不含「轮到谁走」，四的归属必须先算清，而且**两边要一样算**：
 *
 * - 轮走方有成五点：下一手就赢。
 * - 对方有成五点：轮走方只能去堵。两个以上堵不过来，判负；只有一个就堵上再取分。
 *
 * 只做前一条会偏：己方在视界上做的四被算清了（对方必堵，四作废），对方最后一手做的四
 * 却还按「一个没人管的冲四」计分。
 */
export function settleLeaf(
  board: Board,
  player: Player,
  ply: number,
  ctx: Pick<SearchContext, 'evaluator'> & { readonly options?: SearchOptions },
  forcedLeft: number = LEAF_FORCED_PLIES,
): number {
  const evaluator = ctx.evaluator
  if (evaluator.hasFivePoint(player)) return WIN_SCORE - ply

  const opponent = opponentOf(player)
  if (!evaluator.hasFivePoint(opponent)) {
    if (ctx.options?.threatEval === true && evaluator.hasThreeWindow(player)) {
      countCall('threatEvalChecks')
      if (hasOpenFourMaker(board, player, evaluator.threeWindowLines(player))) {
        countCall('threatEvalHits')
        // 轮走方一步做活四/双四：对手没有立即成五点，堵不完两个成五点，3 手内必胜。
        return WIN_SCORE - (ply + 2)
      }
    }
    return evaluator.score(player)
  }

  const threats = evaluator.fivePoints(opponent)
  if (threats.length !== 1) return -(WIN_SCORE - (ply + 1))
  // 预算只限制再走一步；双成五点无需继续展开就能判负。
  if (forcedLeft <= 0) return evaluator.score(player)

  const index = threats[0]!
  board[index] = player
  evaluator.place(index, player)
  const value = -settleLeaf(board, opponent, ply + 1, ctx, forcedLeft - 1)
  evaluator.undo()
  board[index] = 0
  return value
}

/**
 * Negamax + alpha-beta + 置换表。
 *
 * 返回值从 `player` 的视角度量。每个节点（含叶子）先看「轮到的一方能不能
 * 立刻成五」，不能才继续展开或取纯局面评估——这比让评估函数去近似先手优势更准。
 */
function negamax(
  board: Board,
  player: Player,
  key: ZobristKey,
  depth: number,
  ply: number,
  alpha: number,
  beta: number,
  ctx: SearchContext,
  extensionsLeft: number,
): number {
  ctx.nodes++

  if (hasExpired(ctx)) return ctx.evaluator.score(player)

  // depth <= 0 的叶子在本搜索内数学上不可能命中写表（每层必落 1 子且只写 depth >= 1 的节点），
  // 提前返回免去占搜索树绝大多数的必未命中查表。
  // 静态分不含「轮到谁走」：轮走方的冲四下一手就成五，光看分值可能还是负的，必须先判。
  let extendedAtLeaf = false
  if (depth <= 0) {
    if (extensionsLeft > 0 && shouldExtendLeaf(ctx, player)) {
      // Phase 13B.2 实验 A：选择性战术延伸；延伸节点不写置换表，避免路径预算差异串表。
      countCall('tacticalExtensions')
      depth = 1
      extensionsLeft -= 1
      extendedAtLeaf = true
    } else {
      return settleLeaf(board, player, ply, ctx)
    }
  }

  const cached = extendedAtLeaf ? null : (ctx.table?.probe(key, depth) ?? null)

  if (cached !== null) {
    ctx.ttHits++
    const cachedScore = fromTableScore(cached.score, ply)
    if (cached.flag === 'exact') return cachedScore
    if (cached.flag === 'lower') {
      if (cachedScore > alpha) alpha = cachedScore
    } else if (cachedScore < beta) {
      beta = cachedScore
    }
    if (alpha >= beta) return cachedScore
  }

  const candidates = orderMoves(
    board,
    candidateMoves(board),
    player,
    ctx.options.width,
    ctx,
    ply,
    // 深度不足的条目也交出着法（上一轮迭代的最佳着法）——只用于排序，分数与界仍只认 `probe`。
    ctx.table?.moveFor(key) ?? null,
  )

  if (candidates.winNow !== null) return WIN_SCORE - ply
  if (candidates.points.length === 0) return ctx.evaluator.score(player)

  let best = -Infinity
  let bestMove: Point | null = null
  let lowerBound = alpha

  for (const point of candidates.points) {
    const index = idx(point.x, point.y)
    board[index] = player
    ctx.evaluator.place(index, player)
    const childKey = toggleTurn(toggleStone(key, index, player))
    const value = -negamax(
      board,
      opponentOf(player),
      childKey,
      depth - 1,
      ply + 1,
      -beta,
      -lowerBound,
      ctx,
      extensionsLeft,
    )
    ctx.evaluator.undo()
    board[index] = 0

    if (value > best) {
      best = value
      bestMove = point
    }
    if (best > lowerBound) lowerBound = best

    if (lowerBound >= beta) {
      if (!isKiller(ctx, ply, point)) recordKiller(ctx, ply, point)
      break
    }
  }

  if (!extendedAtLeaf && ctx.table !== null && !ctx.expired && bestMove !== null) {
    // 按**查表调整后**的窗口判边界：alpha 若被表里的下界抬高过，`best ≤ alpha` 只说明它是上界
    // （按调整前的 alpha 判会把它存成 exact，2026-12-01 审查）。
    const flag: TtFlag = best <= alpha ? 'upper' : best >= beta ? 'lower' : 'exact'
    ctx.table.store(key, {
      lo: key.lo,
      depth,
      score: toTableScore(best, ply),
      flag,
      move: bestMove,
    })
  }

  return best
}

interface RootResult {
  readonly move: Point
  readonly score: number
  readonly depth: number
}

/**
 * 返回 null 表示这一层没能在预算内搜完，调用方应丢弃整层结果。
 *
 * `hintMove` 是上一层迭代搜出来的最佳着法，由调用方显式传进来。
 *
 * 这里**不能**靠查置换表拿它：根节点不写表（见本函数末尾），表里没有根局面的条目——
 * 根节点的「置换表着法优先」曾经是一段永远拿不到值的死代码。
 *
 * 顺手修好它带来的收益**不大**：实测高级档开局 10,559 → 10,076 节点（约 5%），
 * 完成深度没有变化。这条留着是因为它本来就是这段注释承诺的行为，不代表它是
 * 什么性能杠杆。
 */
function searchRoot(
  board: Board,
  player: Player,
  key: ZobristKey,
  depth: number,
  ctx: SearchContext,
  hintMove: Point | null,
): { readonly complete: boolean; readonly best: RootResult | null } {
  const ordered = orderMoves(
    board,
    candidateMoves(board),
    player,
    ctx.options.width,
    ctx,
    0,
    hintMove,
  )

  if (ordered.winNow !== null) {
    return { complete: true, best: { move: ordered.winNow, score: WIN_SCORE, depth } }
  }

  let alpha = -Infinity
  let best: RootResult | null = null

  for (const point of ordered.points) {
    if (hasExpired(ctx)) return { complete: false, best }

    const index = idx(point.x, point.y)
    board[index] = player
    ctx.evaluator.place(index, player)
    ctx.nodes++
    const childKey = toggleTurn(toggleStone(key, index, player))
    const value = -negamax(
      board,
      opponentOf(player),
      childKey,
      depth - 1,
      1,
      -Infinity,
      -alpha,
      ctx,
      ctx.options.extension?.maxPlies ?? 0,
    )
    ctx.evaluator.undo()
    board[index] = 0

    // 这个根着法被 deadline 打断了：它返回的是过期后的近似值（`negamax` 一过期就
    // 返回静态评估），整支丢弃，不能进入「已完整搜完的根着法」集合。此前已完整
    // 搜完的根着法仍有效——那是 partial root 时间管理能安全采用的部分。
    if (ctx.expired) return { complete: false, best }

    if (best === null || value > best.score) best = { move: point, score: value, depth }
    if (value > alpha) alpha = value
  }

  // 根节点**不写置换表**：根局面的 key 不可能被任何后代命中（后代都多至少一颗子），
  // 写进去只会是一条永远读不到的记录。
  return { complete: true, best }
}

/**
 * 搜索主体：纯同步、无副作用（**不改传入的棋盘**），Worker 只是它的外壳。
 *
 * `now` 注入进来是为了让超时行为可测——测试可以确定性地让时钟跳过预算，
 * 不必依赖真实时间，也不会因为机器快慢而 flaky。
 */
export function searchBoard(
  board: Board,
  player: Player,
  options: SearchOptions,
  now: () => number,
): SearchOutcome {
  const startedAt = now()
  const outcome = runSearch(board, player, options, now, startedAt)
  // `runSearch` 不改传入的棋盘，所以这里拿到的仍是搜索前的局面。
  return options.diagnostics === true
    ? leadWithChosenMove(outcome, board, player, { now, deadline: startedAt + options.budgetMs })
    : outcome
}

function runSearch(
  board: Board,
  player: Player,
  options: SearchOptions,
  now: () => number,
  startedAt: number,
): SearchOutcome {
  const own = board.slice()
  const opponent = opponentOf(player)

  const urgency: Urgency = options.diagnostics === true ? computeUrgency(own, player) : 'normal'
  const diagnostics = {
    candidates: options.diagnostics === true ? buildSuggestions(own, player, urgency) : [],
    urgency,
  }

  // 四条捷径（开局、无子可下、一手成五、必防）都不做搜索，因此节点数与置换表命中数都是 0。
  const shortcut = { depth: 0, nodes: 0, ttHits: 0, ...diagnostics } as const

  if (!own.some((cell) => cell !== 0)) {
    return { ...shortcut, move: CENTER, score: 0, reason: 'opening' }
  }

  const candidates = candidateMoves(own)
  if (candidates.length === 0) {
    return { ...shortcut, move: null, score: 0, reason: 'no_move' }
  }

  for (const point of candidates) {
    if (isWinningPoint(own, point, player)) {
      return { ...shortcut, move: point, score: WIN_SCORE, reason: 'win' }
    }
  }

  const threats = candidates.filter((point) => isWinningPoint(own, point, opponent))
  if (threats.length > 0) {
    // 必防时用一步贪心在若干个成五点里挑对我方最有价值的那个。
    const block = bestGreedy(own, threats, player, options)
    return { ...shortcut, move: block.move, score: block.score, reason: 'block' }
  }

  const deadline = startedAt + options.budgetMs

  // 算杀放在主搜索之前。严格共用同一份预算会出问题：算杀在没杀的局面下会一直
  // 搜到超时，把预算吃干净，主搜索只剩时间预算 0——专家档于是变得又慢又不强。
  // 所以给它**一个上限比例**，剩下的留给迭代加深。
  if (options.threatPlies > 0) {
    const forced = findForcedWin(own, player, {
      maxPlies: options.threatPlies,
      allowThrees: options.threatThrees,
      deadline: startedAt + Math.floor(options.budgetMs * THREAT_BUDGET_SHARE),
      now,
    })

    if (forced.move !== null) {
      return {
        move: forced.move,
        score: WIN_SCORE,
        depth: 0,
        nodes: forced.nodes,
        ttHits: 0,
        reason: 'win',
        ...diagnostics,
      }
    }
  }

  const ctx: SearchContext = {
    options,
    now,
    deadline,
    // 在算杀之后创建：算杀会临时落子，虽然它成对还原，但这里没有理由
    // 让评估器去承担那份「还原是否完整」的假设。
    evaluator: createIncrementalEvaluator(own, {
      features: options.threatEval === true || (options.extension?.maxPlies ?? 0) > 0,
    }),
    table: options.transposition ? createTranspositionTable() : null,
    killers: Array.from({ length: options.maxDepth + 2 }, () =>
      Array.from({ length: KILLER_SLOTS }, () => null as Point | null),
    ),
    nodes: 0,
    ttHits: 0,
    expired: false,
  }

  const greedy = bestGreedy(own, candidates, player, options)
  const key = computeKey(own, player)

  // 先用贪心结果兜底，再逐层加深——这样超时也总能交出一个合法着法。
  let best: RootResult = { move: greedy.move, score: greedy.score, depth: 0 }
  let timedOut = false
  // 上一层迭代的结论，喂给下一层做首选着法
  let hint: Point | null = null

  for (let depth = 1; depth <= options.maxDepth; depth++) {
    const found = searchRoot(own, player, key, depth, ctx, hint)

    if (!found.complete) {
      timedOut = true
      // H-1 时间管理：未满层里已完整搜完的根着法可以保留。上一层最佳着法作为
      // hint 第一个搜；只要它完整结束，`found.best` 要么就是它，要么是之后
      // 完整搜完且同深度下严格更高的根着法。被中断的根着法已在 searchRoot 丢弃。
      // `depth` 仍报告上一层完整搜完的深度，绝不把部分层冒充完整层。
      if (
        options.retainPartialRoot === true &&
        best.depth >= 1 &&
        found.best !== null &&
        !samePoint(found.best.move, best.move)
      ) {
        // 只有未满层给出了与上一层不同的、已完整搜完且更高的根着法才替换；
        // 同一着法保留上一层完整结果（分值与 depth 保持同一量纲）；零层仍走贪心兜底。
        best = { move: found.best.move, score: found.best.score, depth: best.depth }
      }
      break
    }
    best = found.best!
    hint = found.best!.move
  }

  return {
    move: best.move,
    score: best.score,
    depth: best.depth,
    nodes: ctx.nodes,
    ttHits: ctx.ttHits,
    reason: timedOut ? 'timeout' : 'search',
    ...diagnostics,
  }
}

/**
 * 协议外壳：把 difficulty 换算成搜索选项，再交给 `searchBoard`。
 *
 * 保证：除非棋盘已满，否则一定返回一个落在空位上的着法。
 */
export function chooseMove(request: SearchRequest): SearchResponse {
  const startedAt = Date.now()
  const params = DIFFICULTY_PARAMS[request.difficulty]

  const outcome = searchBoard(
    request.board,
    request.player,
    searchOptionsFor(params, {
      budgetMs: request.budgetMs,
      diagnostics: request.purpose === 'hint',
    }),
    Date.now,
  )

  return {
    requestId: request.requestId,
    gameVersion: request.gameVersion,
    moveIndex: request.moveIndex,
    move: outcome.move,
    score: outcome.score,
    depth: outcome.depth,
    nodes: outcome.nodes,
    elapsedMs: Date.now() - startedAt,
    confidence: confidenceOf(outcome.reason, outcome.depth),
    reason: outcome.reason,
    candidates: outcome.candidates,
    urgency: outcome.urgency,
  }
}
