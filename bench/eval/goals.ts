import { opponentOf } from '../../src/core/board'
import { validateMove } from '../../src/core/rules'
import type { Board, Point } from '../../src/core/types'
import type { SearchReason } from '../../src/ai/types'
import { parseBoardLines } from '../../src/lib/board-lines'
import {
  allForcingWinMoves,
  allWinWithin3Moves,
  allWinWithin5Moves,
  defenseProfile,
  findDefenseMoves,
  proveForcingWin,
  winningPoints,
} from './prover'
import type {
  DerivedGoal,
  EvalPosition,
  TacticCaseResult,
  TacticVerdict,
  TimeoutClass,
} from './types'
import { pointKey, pointLabel } from './types'

/**
 * 目标推导：把题目的**目标谓词**翻译成可接受答案集合与独立证明依据。
 *
 * 这里没有存储任何「标准答案坐标」；每次都由规则扫描 / 独立证明器现算。
 */

export function boardLinesOf(position: EvalPosition): Board {
  return parseBoardLines(position.lines)
}

export function deriveGoal(position: EvalPosition, board: Board = boardLinesOf(position)): DerivedGoal {
  const player = position.player
  const opponent = opponentOf(player)
  const goal = position.goal

  switch (goal.kind) {
    case 'win-in-1': {
      const accepted = winningPoints(board, player)
      return {
        formal: true,
        goalKind: goal.kind,
        accepted,
        exact: true,
        basis: '核心规则：枚举全部 5 格窗口，找出当前方所有一步成五点',
        proofDepth: 1,
        nodes: 0,
        limited: false,
        proof: null,
      }
    }
    case 'must-block': {
      if (winningPoints(board, player).length > 0) {
        throw new Error(`${position.id}：must-block 题当前方不应有立即成五点`)
      }
      const threats = winningPoints(board, opponent)
      if (threats.length !== 1) {
        throw new Error(
          `${position.id}：must-block 题要求对手恰好 1 个成五点，实际 ${threats.length} 个`,
        )
      }
      return {
        formal: true,
        goalKind: goal.kind,
        accepted: [threats[0]!],
        exact: true,
        basis: `核心规则：对手唯一成五点 ${pointLabel(threats[0]!)}，只有占住它不立即输`,
        proofDepth: 1,
        nodes: 0,
        limited: false,
        proof: null,
        opponentThreats: threats,
      }
    }
    case 'win-within-3': {
      const result = allWinWithin3Moves(board, player)
      if (result.limited) {
        throw new Error(`${position.id}：精确 3 手证明触及节点上限，不能给出正式答案`)
      }
      return {
        formal: true,
        goalKind: goal.kind,
        accepted: result.moves,
        exact: true,
        basis: '精确 3 手穷举证明（成五/双成五点；相关点半径 4），不含搜索引擎',
        proofDepth: 3,
        nodes: result.nodes,
        limited: false,
        proof: null,
      }
    }
    case 'win-within-5': {
      const result = allWinWithin5Moves(board, player)
      if (result.limited) {
        throw new Error(`${position.id}：精确 5 手证明触及节点上限，不能给出正式答案`)
      }
      return {
        formal: true,
        goalKind: goal.kind,
        accepted: result.moves,
        exact: true,
        basis: '精确 5 手穷举证明（全盘首手与对手全部相关应手；应手半径 4，含弃手），不含搜索引擎',
        proofDepth: 5,
        nodes: result.nodes,
        limited: false,
        proof: null,
      }
    }
    case 'forcing-win': {
      const result = allForcingWinMoves(board, player, goal.maxPlies)
      if (result.limited) {
        throw new Error(`${position.id}：连续冲四证明触及节点上限，不能给出正式答案`)
      }
      return {
        formal: true,
        goalKind: goal.kind,
        accepted: result.moves,
        exact: true,
        basis: `连续冲四模型（VCF/四三链）内精确证明，≤${goal.maxPlies} 手；相关点半径 4，不含搜索引擎`,
        proofDepth: goal.maxPlies,
        nodes: result.nodes,
        limited: false,
        proof: null,
      }
    }
    case 'defend-forcing-win': {
      const result = findDefenseMoves(board, player, goal.maxPlies)
      if (result.limited) {
        throw new Error(`${position.id}：防守证明触及节点上限，不能给出正式答案`)
      }
      return {
        formal: true,
        goalKind: goal.kind,
        accepted: result.accepted,
        exact: true,
        basis: `精确 ${goal.maxPlies} 手防守证明：逐个合法着法检查后，对手不存在强制胜（含对手立即成五点）`,
        proofDepth: goal.maxPlies,
        nodes: result.nodes,
        limited: false,
        proof: result.opponentProof,
        opponentThreats: winningPoints(board, opponent),
      }
    }
    case 'lost-diagnostic': {
      if (winningPoints(board, player).length > 0) {
        throw new Error(`${position.id}：必败诊断题当前方不应有立即成五点`)
      }
      const threats = winningPoints(board, opponent)
      if (threats.length < 2) {
        throw new Error(
          `${position.id}：必败诊断题要求对手至少 2 个立即成五点，实际 ${threats.length} 个`,
        )
      }
      return {
        formal: false,
        goalKind: goal.kind,
        accepted: [],
        exact: true,
        basis: `核心规则：对手有 ${threats.length} 个立即成五点且当前方无立即成五点，必败；只记录防守画像`,
        proofDepth: 1,
        nodes: 0,
        limited: false,
        proof: null,
        opponentThreats: threats,
      }
    }
    case 'quiet-diagnostic': {
      return {
        formal: false,
        goalKind: goal.kind,
        accepted: [],
        exact: false,
        basis: '安静局面诊断：没有正式答案集合；只记录合法性与是否出现未证明的必胜宣称',
        proofDepth: 0,
        nodes: 0,
        limited: false,
        proof: null,
      }
    }
  }
}

export interface EngineSnapshot {
  readonly move: Point | null
  readonly score: number
  readonly reason: SearchReason
  readonly depth: number
  readonly nodes: number
  readonly ttHits: number
  readonly elapsedMs: number
}

export type EngineOutcome = EngineSnapshot | { readonly error: string }

export function timeoutClassOf(reason: SearchReason | 'engine-error', depth: number): TimeoutClass {
  if (reason === 'engine-error') return 'none'
  if (reason === 'timeout') {
    return depth >= 1 ? 'timeout-completed-depth' : 'timeout-fallback-depth0'
  }
  if (reason === 'search' && depth === 0) return 'search-depth0'
  if (reason === 'win' || reason === 'block' || reason === 'opening' || reason === 'no_move') {
    return 'shortcut'
  }
  return 'none'
}

function expectedLabel(derived: DerivedGoal): string {
  if (derived.goalKind === 'win-in-1') return `立即成五（${derived.accepted.length} 个可接受点）`
  if (derived.goalKind === 'must-block') {
    return derived.accepted.length === 1
      ? `唯一防点 ${pointLabel(derived.accepted[0]!)}`
      : `可接受防点 ${derived.accepted.length} 个`
  }
  if (derived.goalKind === 'lost-diagnostic') return '必败局面（只记录防守画像，不计分）'
  if (derived.goalKind === 'quiet-diagnostic') return '安静局面（诊断，不计分）'
  return `可接受首手 ${derived.accepted.length} 个`
}

export function judgeTacticCase(
  position: EvalPosition,
  board: Board,
  derived: DerivedGoal,
  outcome: EngineOutcome,
): TacticCaseResult {
  if (derived.formal && derived.limited) {
    throw new Error(`${position.id}：证明被节点上限截断，不能用于正式计分`)
  }
  const isError = 'error' in outcome
  const result: EngineSnapshot = isError
    ? { move: null, score: 0, reason: 'search', depth: 0, nodes: 0, ttHits: 0, elapsedMs: 0 }
    : outcome
  const move = result.move
  const legalMove = move !== null && validateMove(board, move) === null
  const reason: SearchReason | 'engine-error' = isError ? 'engine-error' : result.reason
  const timeoutClass = timeoutClassOf(reason, result.depth)
  const acceptedKeys = derived.accepted.map(pointKey)
  const moveKey = move === null ? null : pointKey(move)
  const accepted = legalMove && moveKey !== null && acceptedKeys.includes(moveKey)

  let verdict: TacticVerdict
  let correct: boolean | null
  let defense: TacticCaseResult['defense']
  let claimedForcedWin: boolean | undefined
  let proverConfirmedForcedWin: boolean | undefined
  let proverLimited: boolean | undefined
  let unverifiedWinClaim: boolean | undefined

  if (position.goal.kind === 'lost-diagnostic') {
    verdict = 'diagnostic'
    correct = null
    defense = defenseProfile(board, position.player, move)
  } else if (position.goal.kind === 'quiet-diagnostic') {
    verdict = 'diagnostic'
    correct = null
    claimedForcedWin = reason === 'win'
    if (claimedForcedWin) {
      const proof = legalMove
        ? proveForcingWin(board, position.player, { maxPlies: 13, requiredFirst: move })
        : { wins: false, limited: false }
      proverConfirmedForcedWin = proof.wins
      proverLimited = proof.limited
      unverifiedWinClaim = !proof.wins && !proof.limited
    }
  } else {
    correct = accepted
    verdict = correct ? 'pass' : 'fail'
  }

  return {
    positionId: position.id,
    category: position.category,
    tags: position.tags,
    formal: derived.formal,
    goalKind: derived.goalKind,
    proofBasis: derived.basis,
    proofDepth: derived.proofDepth,
    proofLimited: derived.limited,
    acceptedMoves: acceptedKeys,
    expectedLabel: expectedLabel(derived),
    move,
    moveKey,
    legalMove,
    verdict,
    correct,
    reason,
    depth: result.depth,
    nodes: result.nodes,
    ttHits: result.ttHits,
    elapsedMs: result.elapsedMs,
    timeoutClass,
    timedOut: reason === 'timeout',
    fallback: timeoutClass === 'timeout-fallback-depth0',
    ...(defense === undefined ? {} : { defense }),
    ...(claimedForcedWin === undefined ? {} : { claimedForcedWin }),
    ...(proverConfirmedForcedWin === undefined ? {} : { proverConfirmedForcedWin }),
    ...(proverLimited === undefined ? {} : { proverLimited }),
    ...(unverifiedWinClaim === undefined ? {} : { unverifiedWinClaim }),
    ...(isError ? { error: outcome.error } : {}),
  }
}
