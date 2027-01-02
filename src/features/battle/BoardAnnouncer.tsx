import type { MoveSuggestion } from '../../ai/types'
import type { GameState } from '../../core/game'
import type { GameMode } from '../../core/types'
import { formatPoint } from '../../lib/coords'
import { describeStatus } from './status'

export interface BoardAnnouncerProps {
  readonly game: GameState
  readonly aiThinking: boolean
  readonly mode: GameMode
  readonly humanColor: 1 | 2
  /** 见 `StatusInput.revealing`。 */
  readonly revealing?: boolean
  /** 提示候选；null / 缺省表示没有提示在展示。 */
  readonly hint?: readonly MoveSuggestion[] | null
  /** 提示请求失败的原因。 */
  readonly hintError?: string | null
  /** 提示正在算：那句提示先撤掉，算完重新插入——结果与上一次相同时，读屏也会再念一遍。 */
  readonly hintThinking?: boolean
}

/**
 * 状态播报（`aria-live`）。
 *
 * 为什么不住在 `Board` 里：棋盘只知道「可不可交互」这一个布尔，
 * 说不出**为什么**不能落子——是 AI 在思考、还是没轮到你、还是对局已经结束。
 * 键盘用户按 Enter 没反应却听不到原因，就会以为界面坏了。这些信息
 * `BattleScreen` 本来就握着。
 *
 * **提示的结果也由它念**（用户裁定：借用这唯一一个播报区，不再新增 live region）。
 * 「求提示」是键盘可达的按钮，按下后焦点留在按钮上，候选出现在右栏——
 * 播报区内容不变的话读屏什么也不会念。两句话各占一个子节点：提示出现 / 撤掉只增删
 * 它自己的节点，局面播报那一段的节点不被改写，所以两者不会互相吞掉，
 * 「收起提示」也不会把局面播报再念一遍（节点被移除不触发播报）。
 */
export function BoardAnnouncer({
  game,
  aiThinking,
  mode,
  humanColor,
  revealing,
  hint,
  hintError,
  hintThinking = false,
}: BoardAnnouncerProps) {
  const hintText = hintThinking ? null : describeHint(hint ?? null, hintError ?? null)
  return (
    <div role="status" aria-live="polite" data-testid="board-announcer" className="sr-only">
      <p>{describe(game, aiThinking, mode, humanColor, revealing)}</p>
      {hintText !== null && <p data-testid="hint-announcement">{hintText}</p>}
    </div>
  )
}

function describeHint(hint: readonly MoveSuggestion[] | null, error: string | null): string | null {
  if (error !== null) return `提示失败：${error}`
  if (hint === null) return null
  const first = hint[0]
  if (first === undefined) return '提示：没有可用的候选着法'
  return `提示：首选 ${formatPoint(first.move)}，共 ${hint.length} 个候选`
}

function describe(
  game: GameState,
  aiThinking: boolean,
  mode: GameMode,
  humanColor: 1 | 2,
  revealing: boolean | undefined,
): string {
  // 终局复用可见状态条的措辞：同一个屏幕上，「你认输了」和「白棋获胜」
  // 两种说法各说各的会让人以为说的是两件事。
  if (game.status !== 'playing') {
    return `${describeStatus({ game, mode, humanColor, aiThinking, revealing }).label}，共 ${game.moves.length} 手`;
  }

  const last = game.lastMove === null ? '开局，棋盘是空的' : `最后一手在 ${formatPoint(game.lastMove)}`
  if (aiThinking) return `${last}。AI 正在思考，请稍候`

  /*
   * 本地双人**沿用状态条那句话**（「轮到黑方」/「轮到白方」）。
   *
   * 这里原先一律说「轮到你落子」——同一块屏幕上坐着两个人，这话指谁都是错的，
   * 而且它与状态条各说各的：眼睛看到「轮到黑方」，耳朵听到「轮到你落子」，
   * 而任务书 §三 明确要求两者一致。终局那一支早就是这么做的（复用
   * `describeStatus`），中盘这一支是漏网的。
   */
  if (mode === 'pvp') {
    return `${last}。${describeStatus({ game, mode, humanColor, aiThinking }).label}`
  }

  const mine = game.current === humanColor
  return `${last}。${mine ? '轮到你落子' : '等待对手落子'}`
}
