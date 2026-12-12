import type { AiInfo, ThreatKind } from '../../ai/types'
import { formatPoint } from '../../lib/coords'
import { threatLabel } from '../../learn/shape-labels'

/** AI 这一手在落子前盘面上的静态棋型（见 `AiPanelProps.moveShape`）。 */
export type MoveShape = { attack: ThreatKind; defense: ThreatKind }

/**
 * 这一手的棋型事实，一句话；两边都没有棋型时返回 `null`。
 *
 * 这与 `AiPanel.tsx` 里 `REASON_TEXT` 注释的规矩「`player` 只能由 `reason` 生成、不许加引擎没说过的推断」并不冲突：
 * 那条禁的是**编造理由**（「因为对手有活三」）。这一句不是理由，是对局面的**静态棋型分析结果**——
 * 这一点落下之后连成了什么、你在这一点本来能连成什么，是算得出、可复核的事实，
 * 而且只陈述「是什么」，不说「所以 AI 才这么走」。
 */
function moveShapeSentence(shape: MoveShape): string | null {
  const { attack, defense } = shape
  // 「做成了成五」「本能做成成五」读不通：成五就是连成五子
  const made = attack === 'five' ? '连成了五子' : `做成了${threatLabel(attack)}`
  /*
   * 防守那一半说的是「你在这一点**试放一子**能做成的棋型」（`defense` 是对方在这点的静态棋型），
   * 不是「你已经有一个」——所以写「占了你在这里本能做成 X 的点」，不写「挡住了你在这一点的 X」，
   * 后者会被读成盘上已经有一个 X。
   */
  const taken = `占了你在这里本能${defense === 'five' ? '连成五子' : `做成${threatLabel(defense)}`}的点`

  if (attack !== 'none' && defense !== 'none') return `这一手${made}，也${taken}。`
  if (attack !== 'none') return `这一手${made}。`
  if (defense !== 'none') return `这一手${taken}。`
  return null
}

/**
 * 默认层「这一手做成了…/占了…/AI 在 A14 连成五子。」那一句；没有可说的返回 `null`。
 * AI 这一手直接连成五子时只说「AI 在 X 连成五子。」——对局到此结束，
 * 不再接「走了这条路线上的下一手」或「占了你在这里本能做成…的点」。
 * 面板自己与横屏布局的右列共用这一个函数，不要各写一份。
 * 它住在单独的 `.ts` 里而不是 `AiPanel.tsx`：组件文件再导出函数，lint（`--deny-warnings`）的 fast-refresh 规则会红。
 */
export function describeAiMove(info: AiInfo, moveShape?: MoveShape | null): string | null {
  if (!moveShape) return null
  if (moveShape.attack === 'five') return `AI 在 ${formatPoint(info.move)} 连成五子。`
  return moveShapeSentence(moveShape)
}
