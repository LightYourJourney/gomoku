import { opponentOf } from '../../core/board'
import type { GameState } from '../../core/game'
import type { GameStatusDescriptor } from '../../components/panels/StatusPill'
import { BLACK, type GameMode, type Player } from '../../core/types'

export interface StatusInput {
  readonly game: GameState
  readonly mode: GameMode
  readonly humanColor: Player
  readonly aiThinking: boolean
  /** 刚连成五子、正在一颗颗圈出来（`useWinReveal`）：只说连成了，先不说谁赢了。 */
  readonly revealing?: boolean
}

/**
 * 某一方的称呼。**全页唯一的一处**——状态条与确认弹窗的后果描述都用它。
 *
 * 任务书的硬要求：本地双人下**不存在「你」**（同一块屏幕上坐着两个人，
 * 「你」指谁都是错的），所以人机模式的「你 / AI」与双人的「黑方 / 白方」
 * 必须来自同一个函数。两处各写一遍，迟早会在某一处漏掉这条。
 *
 * 放在这个模块里而不是组件文件里：它是**命名规则**，与「状态怎么说」是同一类东西，
 * 而且留在组件文件里会破坏 Fast Refresh（一个文件只导出组件）。
 */
export function playerName(player: Player, mode: GameMode, humanColor: Player): string {
  if (mode === 'pvp') return player === BLACK ? '黑方' : '白方'
  return player === humanColor ? '你' : 'AI'
}

function describeResult(input: StatusInput): GameStatusDescriptor | null {
  const { game, mode, humanColor } = input
  const winner = game.winner

  if (input.revealing === true) return { tone: 'result', label: '连成五子', player: winner }

  if (game.status === 'won' && winner !== null) {
    if (mode === 'pve') {
      return {
        tone: 'result',
        label: winner === humanColor ? '你赢了' : 'AI 获胜',
        player: winner,
      }
    }
    // 双人模式的结论统一称「黑方 / 白方」（与 `playerName` 同一套，不再另写一份）
    return { tone: 'result', label: `${playerName(winner, mode, humanColor)}获胜`, player: winner }
  }

  if (game.status === 'resigned' && winner !== null) {
    if (mode === 'pve') {
      return {
        tone: 'result',
        label: winner === humanColor ? '对方认输，你赢了' : '你认输了',
        // 圆点表示这句话的主语：「你认输了」画认输的你，其余画赢家
        player: winner === humanColor ? winner : humanColor,
      }
    }
    return {
      tone: 'result',
      label: `${playerName(opponentOf(winner), mode, humanColor)}认输，${playerName(winner, mode, humanColor)}获胜`,
      player: winner,
    }
  }

  if (game.status === 'draw') {
    return { tone: 'result', label: '和棋', player: null }
  }

  return null
}

export function describeStatus(input: StatusInput): GameStatusDescriptor {
  const result = describeResult(input)
  if (result !== null) return result

  const { game, mode, humanColor, aiThinking } = input

  if (mode === 'pve') {
    if (game.current === humanColor) {
      return { tone: 'playing', label: '轮到你落子', player: humanColor }
    }
    return {
      tone: 'thinking',
      label: aiThinking ? 'AI 思考中…' : '轮到 AI',
      player: game.current,
    }
  }

  // 双人模式的手番与结论都用「黑方 / 白方」（第六轮 F18）：与状态条两侧的称呼一致，不再一处「黑棋」一处「黑方」。
  return { tone: 'playing', label: `轮到${playerName(game.current, mode, humanColor)}`, player: game.current }
}
