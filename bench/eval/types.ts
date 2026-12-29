import type { Player, Point } from '../../src/core/types'
import type { Difficulty, SearchReason } from '../../src/ai/types'
import type { DefenseProfile, WinProof } from './prover'

/** 评测体系 2.0 的公共类型。 */

export type TacticCategory =
  | 'win-now'
  | 'must-block'
  | 'open-four'
  | 'rush-four'
  | 'double-four'
  | 'four-three'
  | 'vcf'
  | 'open-three'
  | 'double-three'
  | 'forced-defense'
  | 'counter-initiative'
  | 'edge-corner'
  | 'complex-midgame'
  | 'lost-diagnostic'
  | 'quiet-diagnostic'

export type TacticGoal =
  /** 当前方必须走一手立即成五；可接受全部成五点。 */
  | { readonly kind: 'win-in-1' }
  /** 对手只有一个立即成五点、当前方没有立即成五：只有堵那一点不立即输。 */
  | { readonly kind: 'must-block' }
  /** 精确 3 手内强制胜（A→B→A）。 */
  | { readonly kind: 'win-within-3' }
  /** 精确 5 手内强制胜（A→B→A→B→A），含双活三这类非强制首手。 */
  | { readonly kind: 'win-within-5' }
  /** 连续冲四模型内 ≤maxPlies 强制胜（VCF / 四三链）。 */
  | { readonly kind: 'forcing-win'; readonly maxPlies: 3 | 5 | 7 | 9 | 11 | 13 }
  /** 不让对手在 maxPlies 内精确强制取胜。 */
  | { readonly kind: 'defend-forcing-win'; readonly maxPlies: 3 | 5 }
  /** 必败局面：只记录选择与防守画像，不计分。 */
  | { readonly kind: 'lost-diagnostic'; readonly reason: 'open-four' | 'double-four' }
  /** 安静局面：用于性能/搜索质量与「不误报必胜」诊断，不计分。 */
  | { readonly kind: 'quiet-diagnostic' }

export interface EvalPosition {
  readonly id: string
  readonly category: TacticCategory
  readonly tags: readonly string[]
  readonly player: Player
  /** 15 行 × 15 列，`.` 空、`B` 黑、`W` 白；与 `parseBoardLines` 一致。 */
  readonly lines: readonly string[]
  readonly source: string
  readonly note: string
  readonly synthetic?: true
  readonly formal: boolean
  readonly goal: TacticGoal
  /** 题目声称的证明上界（手数）。实际由证明器重新计算并在报告中记录。 */
  readonly proofDepth: number
  /** 1 = 基础，2 = 中间，3 = 复杂。 */
  readonly level: 1 | 2 | 3
  /** 覆盖单题预算；缺省使用所在档位的正式预算。 */
  readonly budgetMs?: number
}

export interface DerivedGoal {
  readonly formal: boolean
  readonly goalKind: TacticGoal['kind']
  readonly accepted: readonly Point[]
  /** `true` 表示证明器给出的是精确结果（有限层穷举 / 规则扫描）。 */
  readonly exact: boolean
  /** 证明模型/依据的人类可读说明。 */
  readonly basis: string
  readonly proofDepth: number
  readonly nodes: number
  /** 证明器触及节点上限时为 true，此时结论不得用于正式计分。 */
  readonly limited: boolean
  readonly proof: WinProof | null
  readonly opponentThreats?: readonly Point[]
}

export type TacticVerdict = 'pass' | 'fail' | 'diagnostic'

export type TimeoutClass =
  | 'none'
  | 'shortcut'
  | 'timeout-completed-depth'
  | 'timeout-fallback-depth0'
  | 'search-depth0'

export interface TacticCaseResult {
  readonly positionId: string
  readonly category: TacticCategory
  readonly tags: readonly string[]
  readonly formal: boolean
  readonly goalKind: TacticGoal['kind']
  readonly proofBasis: string
  readonly proofDepth: number
  readonly proofLimited: boolean
  readonly acceptedMoves: readonly string[]
  readonly expectedLabel: string
  readonly move: Point | null
  readonly moveKey: string | null
  readonly legalMove: boolean
  readonly verdict: TacticVerdict
  /** 正式计分题：这一手是否属于可接受答案集合；诊断题为 null。 */
  readonly correct: boolean | null
  readonly reason: SearchReason | 'engine-error'
  readonly depth: number
  readonly nodes: number
  readonly ttHits: number
  readonly elapsedMs: number
  readonly timeoutClass: TimeoutClass
  readonly timedOut: boolean
  readonly fallback: boolean
  readonly defense?: DefenseProfile
  /** 安静局面诊断：引擎是否宣称找到强制胜，以及独立证明器是否证实。 */
  readonly claimedForcedWin?: boolean
  readonly proverConfirmedForcedWin?: boolean
  readonly proverLimited?: boolean
  readonly unverifiedWinClaim?: boolean
  readonly budgetMs?: number | null
  readonly clock?: 'real' | 'fixed'
  readonly error?: string
}

export interface TacticTierReport {
  readonly difficulty: Difficulty
  readonly label: string
  readonly budgetMs: number | null
  readonly cases: readonly TacticCaseResult[]
  readonly formal: number
  readonly passed: number
  readonly strictPassed: number
  readonly failed: number
  readonly diagnostic: number
  readonly legal: number
  readonly timeouts: number
  readonly timeoutCompletedDepth: number
  readonly timeoutFallbackDepth0: number
}

export function pointLabel(point: Point): string {
  return `(${point.x},${point.y})`
}

export function pointKey(point: Point): string {
  return `${point.x},${point.y}`
}
