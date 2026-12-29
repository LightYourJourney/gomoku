import { DIFFICULTY_PARAMS } from '../../src/ai/difficulty'
import { searchBoard, searchOptionsFor } from '../../src/ai/search'
import type { Difficulty } from '../../src/ai/types'
import type { Board, Player } from '../../src/core/types'
import type { EngineOutcome } from './goals'

/**
 * 评测侧调用当前引擎的唯一入口。
 *
 * 不修改生产接口、不改搜索行为；只是把固定的评测配置翻译成 `SearchOptions`
 * 并调用公开的 `searchBoard`（与生产 `chooseMove` 走同一条路径，区别只是时钟与
 * 是否计入外部耗时）。
 */

/** 确定性模式：时钟永远停在同一时刻，预算给到用不完。 */
const FIXED_CLOCK = (): number => 0
const FIXED_BUDGET_MS = 1_000_000_000

export interface EvalEngineConfig {
  readonly difficulty: Difficulty
  readonly clock: 'real' | 'fixed'
  /** 真实时钟下覆盖难度预算；确定性模式忽略。 */
  readonly budgetMs?: number
  /** 固定深度模式必须给；真实时钟模式不允许覆盖深度。 */
  readonly maxDepth?: number
  readonly width?: number
  readonly threatPlies?: number
  readonly threatThrees?: boolean
  readonly transposition?: boolean
  /** Phase 13B.2 实验 B：威胁感知叶子评估（undefined 时沿用 `searchOptionsFor` 默认；对照需显式 false）。 */
  readonly threatEval?: boolean
  /** Phase 13B.2 实验 A：选择性战术延伸路径预算。 */
  readonly extensionMaxPlies?: number
  /** 时间管理 H-1：超时保留未满层已完整搜完的根着法（缺省沿用 searchOptionsFor 默认 true）。 */
  readonly retainPartialRoot?: boolean
}

function resolveBudgetMs(config: EvalEngineConfig): number {
  if (config.clock === 'fixed') return FIXED_BUDGET_MS
  return config.budgetMs ?? DIFFICULTY_PARAMS[config.difficulty].budgetMs
}

export function runEngine(board: Board, player: Player, config: EvalEngineConfig): EngineOutcome {
  const params = DIFFICULTY_PARAMS[config.difficulty]
  if (config.clock === 'real' && config.maxDepth !== undefined) {
    throw new Error('真实时钟模式不允许覆盖 maxDepth：那测的是固定深度，不是正式棋力')
  }
  if (config.clock === 'fixed' && config.maxDepth === undefined) {
    throw new Error('确定性模式必须显式给 maxDepth')
  }

  const baseOptions = searchOptionsFor(params, {
    budgetMs: resolveBudgetMs(config),
    ...(config.retainPartialRoot === undefined ? {} : { retainPartialRoot: config.retainPartialRoot }),
  })
  const options = {
    ...baseOptions,
    ...(config.maxDepth === undefined ? {} : { maxDepth: config.maxDepth }),
    ...(config.width === undefined ? {} : { width: config.width }),
    ...(config.threatPlies === undefined ? {} : { threatPlies: config.threatPlies }),
    ...(config.threatThrees === undefined ? {} : { threatThrees: config.threatThrees }),
    ...(config.transposition === undefined ? {} : { transposition: config.transposition }),
    ...(config.threatEval === undefined ? {} : { threatEval: config.threatEval }),
    ...(config.extensionMaxPlies === undefined ? {} : { extension: { maxPlies: config.extensionMaxPlies } }),
  }
  const clock = config.clock === 'fixed' ? FIXED_CLOCK : Date.now

  try {
    const startedAt = clock()
    const outcome = searchBoard(board, player, options, clock)
    return {
      move: outcome.move,
      score: outcome.score,
      reason: outcome.reason,
      depth: outcome.depth,
      nodes: outcome.nodes,
      ttHits: outcome.ttHits,
      elapsedMs: clock() - startedAt,
    }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}
