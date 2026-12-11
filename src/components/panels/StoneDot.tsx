import { cx } from '../../lib/cx'
import type { Player } from '../../core/types'

export interface StoneDotProps {
  player: Player
  size?: number
  className?: string
}

/**
 * 与棋盘棋子用同一套渐变，面板里的小圆点才不会看起来像另一个东西。
 *
 * 黑子的投影与深色下的浅描边写在 `index.css` 的 `.stone-dot-black` 里，**不在内联样式里**：
 * 内联的 `box-shadow` 优先级高于样式表，会把深色下那道描边盖掉（黑点压在深色面板上只有约 1.2:1，见该处注释）。
 */
export function StoneDot({ player, size = 13, className }: StoneDotProps) {
  return (
    <span
      aria-hidden="true"
      className={cx('inline-block shrink-0 rounded-full', player === 1 && 'stone-dot-black', className)}
      style={{
        width: size,
        height: size,
        background:
          player === 1
            ? 'radial-gradient(circle at 35% 30%, var(--c-stone-black-a), var(--c-stone-black-b))'
            : 'radial-gradient(circle at 35% 30%, var(--c-stone-white-a), var(--c-stone-white-b))',
        boxShadow:
          player === 1 ? undefined : 'inset 0 0 0 1px rgb(70 56 30 / 0.22), 0 1px 1.5px rgb(0 0 0 / 0.2)',
      }}
    />
  )
}
