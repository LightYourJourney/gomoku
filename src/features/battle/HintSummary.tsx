import type { ThreatKind } from '../../ai/patterns'
import type { MoveSuggestion } from '../../ai/types'
import { formatPoint } from '../../lib/coords'
import { threatLabel } from '../../learn/shape-labels'

/** 强弱顺序：靠前的更强。摘要里每个候选只写进攻与防守里更强的那一个（一样强取进攻）。 */
const STRENGTH: readonly ThreatKind[] = ['five', 'openFour', 'four', 'openThree', 'three', 'none']

/**
 * 这个候选在摘要里写什么：进攻写「成X」、防守写「堵X」，两样都有时取更强的那个并带它的动词；
 * 都没有返回 `null`。动词的颜色与 `HintPanel` 里「进攻 / 防守」标签同色（`text-accent` / `text-warn`）。
 * 「成五」的 X 是「五」，免得写成「成成五」。
 */
function shapeOf({ attack, defense }: MoveSuggestion): { verb: '成' | '堵'; tone: string; label: string } | null {
  const isAttack = STRENGTH.indexOf(attack) <= STRENGTH.indexOf(defense)
  const kind = isAttack ? attack : defense
  if (kind === 'none') return null
  const label = kind === 'five' ? '五' : threatLabel(kind)
  return isAttack ? { verb: '成', tone: 'text-accent', label } : { verb: '堵', tone: 'text-warn', label }
}

/** 摘要最多列几个：与棋盘上的 1/2/3 标记同数。 */
const MAX_ITEMS = 3

/**
 * 提示的一行摘要：「1 I8 成活三 · 2 F6 堵冲四 · 3 E5 堵冲四」。
 *
 * 单列布局里提示面板在棋盘下方很远的地方，求到提示后棋盘上只有 1/2/3 三个圆标，
 * 看不出各是什么棋型；这一行紧贴工具栏，补上「第几个、在哪、做什么」。
 * 编号用与棋盘标记同款的小圆徽标（`bg-accent`），同一个 1/2/3 在两处是同一个东西。
 *
 * **不是 live region**：求到提示后的播报归 `BoardAnnouncer`，这里再念一遍就是重复。
 */
export function HintSummary({ candidates }: { readonly candidates: readonly MoveSuggestion[] }) {
  const shown = candidates.slice(0, MAX_ITEMS)
  if (shown.length === 0) return null

  return (
    <p
      data-testid="hint-summary"
      className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums text-muted"
    >
      {shown.map((candidate, index) => {
        const shape = shapeOf(candidate)
        return (
          <span key={`${candidate.move.x}-${candidate.move.y}`} className="inline-flex items-center gap-1">
            {index > 0 && (
              <span aria-hidden="true" className="mr-1 text-faint">
                ·
              </span>
            )}
            <span className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold leading-none text-accent-fg">
              {index + 1}
            </span>
            <span className="font-semibold text-fg">{formatPoint(candidate.move)}</span>
            {shape !== null && (
              <span>
                <span className={shape.tone}>{shape.verb}</span>
                {shape.label}
              </span>
            )}
          </span>
        )
      })}
    </p>
  )
}
