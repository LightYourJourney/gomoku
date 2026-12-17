import type { Board, Player, Point } from '../core/types'

/** 成五的分值。搜索中见到它就意味着这一步已经分出胜负。 */
export const WIN_SCORE = 1_000_000

export type Difficulty = 'beginner' | 'easy' | 'medium' | 'hard' | 'expert'

export type SearchReason =
  /**
   * 必胜：己方能直接成五，**或**算杀（VCF / VCT）命中、这一手是杀棋的首手——
   * 后者盘上可能一颗四都没有，界面不能把它说成「补成五」。
   */
  | 'win'
  /** 对手下一手能成五，必须堵 */
  | 'block'
  /** 完成了一次完整搜索 */
  | 'search'
  /** 空盘开局，下天元 */
  | 'opening'
  /**
   * 时间预算内没搜满。`depth ≥ 1` 时至少有一层完整搜完；默认时间管理
   * （`retainPartialRoot`）会在未满层里保留已完整搜完的最佳根着法，故
   * `move`/`score` 可能来自该未满层的完整根结论，但 `depth` 绝不把它算作完整层。
   * 只有 `depth === 0` 时才是一步贪心的兜底。
   */
  | 'timeout'
  /** 没有可落子的位置（棋盘已满） */
  | 'no_move'

/**
 * 这一手是怎么得出来的，也就是它有多可靠。由 `reason` 与 `depth` **唯一决定**
 * （`confidenceOf`），界面与复盘必须用这个显式分类，**不许靠 nodes / elapsedMs 反推**
 * ——那些是度量，不是语义：一次算杀可能 0 节点（规则扫描直接命中）。
 *
 * 四类是按**事实**分的，不按「信不信得过」打分：
 */
export type Confidence =
  /** 没有展开常规搜索，由规则或快速路径直接确定：成五、算杀链首手、必防、开局天元、无棋可走 */
  | 'shortcut'
  /** 搜满了这一档的深度 */
  | 'complete'
  /** 时间到了没搜满；用的是限时内已完整搜完的最佳结论（`depth ≥ 1`，不把未满层当完整层） */
  | 'partial'
  /** 一层都没搜完，只有一步贪心的估计。只有这一类需要警示「不保证最优」 */
  | 'fallback'

/**
 * `reason × depth` → 可靠度。穷举，新增 reason 时这里会编译失败。
 *
 * 为什么要看 `depth`：`timeout` 只说「没搜满」。迭代加深在第 N+1 层超时的时候，
 * 交出来的是第 N 层的完整结果——那是一次完整的 N 层搜索，不是兜底。只有一层都没
 * 搜完（`depth === 0`）时，手里才只有那一步贪心。此前不看深度、把两者都叫「启发式」，
 * 于是专家档搜完六七层的着法顶着「不保证最优」的警示，而入门档搜满一层却标「精确」。
 */
export function confidenceOf(reason: SearchReason, depth: number): Confidence {
  switch (reason) {
    case 'win':
    case 'block':
    case 'opening':
    case 'no_move':
      return 'shortcut'
    case 'search':
    case 'timeout':
      if (depth === 0) return 'fallback'
      return reason === 'search' ? 'complete' : 'partial'
  }
}

/** 棋型等级，由高到低。提示界面按它显示中文说明。 */
export type ThreatKind = 'five' | 'openFour' | 'four' | 'openThree' | 'three' | 'none'

/** 一条推荐着法，带攻防两面的棋型标注。 */
export interface MoveSuggestion {
  readonly move: Point
  /** 综合推荐度，越大越推荐 */
  readonly score: number
  /** 我在这里落子能形成的最好棋型 */
  readonly attack: ThreatKind
  /** 对手在这里落子能形成的最好棋型，也就是我这一手堵掉了什么 */
  readonly defense: ThreatKind
}

/** 当前局面对「该我走」的一方有多紧急。win 包括直接成五和已经证实的杀棋。 */
export type Urgency = 'win' | 'mustBlock' | 'danger' | 'normal'

/**
 * 请求用途。
 *
 * - `play`：出着法。
 * - `hint`：只做分析，**绝不落子**。走同一条引擎、同一套过期校验，
 *   但响应只写提示状态，不碰棋局。
 * - `analyze`：复盘分析用的只读请求，语义与 `hint` 相同（绝不落子），
 *   但预算独立（分析一次要跑很多手，各走各的）。`moveIndex` 标明分析的是
 *   第几手，响应原样带回，供分析管线配对。
 */
export type RequestPurpose = 'play' | 'hint' | 'analyze'

export interface SearchRequest {
  readonly requestId: number
  /** 对应的棋局版本。主线程据此作废过期响应。 */
  readonly gameVersion: number
  readonly board: Board
  /** 该由谁来走 */
  readonly player: Player
  readonly difficulty: Difficulty
  /** 覆盖难度自带的时间预算，单位毫秒。 */
  readonly budgetMs?: number
  readonly purpose: RequestPurpose
  /** `analyze` 用：分析的是第几手（0-based）。响应原样带回。 */
  readonly moveIndex?: number
}

export interface SearchResponse {
  readonly requestId: number
  readonly gameVersion: number
  /** `analyze` 请求原样带回的手序号，供分析管线配对。 */
  readonly moveIndex?: number
  /** null 表示无棋可走。 */
  readonly move: Point | null
  readonly score: number
  /** 实际完整搜完的深度。0 表示没有任何一层搜完（捷径，或一步贪心兜底）。 */
  readonly depth: number
  readonly nodes: number
  readonly elapsedMs: number
  readonly confidence: Confidence
  readonly reason: SearchReason
  /**
   * 引擎首选在前，其余按静态分降序，最多 3 条。必防时只列堵点。
   *
   * 必填而非可选：可选会让每个消费点都要处理 `undefined`，而「没有候选」
   * 本来就有「空数组」这个自然表示。`purpose` 为 `play` 时是空数组。
   */
  readonly candidates: readonly MoveSuggestion[]
  /** `purpose` 为 `play` 时为 `normal`。 */
  readonly urgency: Urgency
}

/** 最近一手 AI 落子的搜索信息，供 AI 面板显示。 */
export interface AiInfo {
  readonly depth: number
  readonly nodes: number
  readonly elapsedMs: number
  readonly score: number
  readonly confidence: Confidence
  readonly reason: SearchReason
  /**
   * AI 落在哪。默认层要把它写成「落点 H8」——
   * 任务书 §七 给玩家视图举的例就是「推荐落点：H8」。
   *
   * **类型是 `Point`，不是 `Point | null`**：引擎确实会在 `no_move`（棋盘已满）时
   * 返回 `move: null`，但 `store/gameStore` 的 `requestAiMove` 在**写 `aiInfo` 之前**就把这一档挡掉了
   * （`aiThinking` 归零后直接返回，整个 `aiInfo` 保持原样）。所以这里永远拿得到坐标，
   * 面板不必编一个、也不必防一个不会发生的 null。钉住这条不变量的用例在
   * `store/gameStore.test.ts` 的「引擎给出 move: null……不写 aiInfo」——闸门一旦被删，
   * 那里会红，而不是等到界面上多出一个假坐标。
   *
   * **为什么存一份快照、而不是让面板去读 `game.lastMove`**：两者**会分叉**——
   * `playHuman` 不清 `aiInfo`，所以玩家一落子，`game.lastMove` 就是玩家那一手，
   * 而这份分析说的仍是 AI 的那一手；照着 `lastMove` 渲染，面板会给 AI 的分析
   * 贴上玩家的坐标。AI 欠着一手、玩家刚悔棋之类的时刻也一样。
   * 一个字段换掉这层耦合，值这个价。
   */
  readonly move: Point
}
