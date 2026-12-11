import { opponentOf } from '../../core/board'
import { replay } from '../../core/game'
import type { Player, Point } from '../../core/types'
import { analyzePoint, dominantThreat, type ThreatKind } from '../../ai/patterns'

/**
 * AI 面板「这一手」的棋型事实：这一手让 AI 自己做出了什么（进攻），
 * 又挡住了对方在这一点本来能做出的什么（防守）。
 *
 * 必须在**落子之前**的盘面上算：落下之后这一点已经有子，
 * 「对方在这里能做出什么」就无从谈起。所以这里从手顺里重放到那一手之前，
 * 与 `ai/search.ts` 的 `suggestionAt` 用同一套静态分析（`analyzePoint` + `dominantThreat`），
 * 与提示面板的候选标注口径一致。
 *
 * `aiMove` 在手顺里**最后一次出现**的位置就是 AI 落的那一手（悔棋后重下同一点也认最新的）。
 * 找不到、或重放在那一手之前就走不通（此时手数与手顺位置对不上，落子方也就判不出来）都返回 null，
 * 由调用方什么也不写——只写算得出的事实。
 */
export function aiMoveShape(
  moves: readonly Point[],
  firstPlayer: Player,
  aiMove: Point,
): { attack: ThreatKind; defense: ThreatKind } | null {
  const index = moves.findLastIndex((move) => move.x === aiMove.x && move.y === aiMove.y)
  if (index < 0) return null

  const before = replay(moves.slice(0, index), firstPlayer)
  if (before.moves.length !== index) return null

  // 手顺严格交替：落在 index 的是先手方（偶数位）或后手方（奇数位）
  const aiPlayer = index % 2 === 0 ? firstPlayer : opponentOf(firstPlayer)
  return {
    attack: dominantThreat(analyzePoint(before.board, aiMove, aiPlayer)),
    defense: dominantThreat(analyzePoint(before.board, aiMove, opponentOf(aiPlayer))),
  }
}
