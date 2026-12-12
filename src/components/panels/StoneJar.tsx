import type { Player } from '../../core/types'
import { StoneDot } from './StoneDot'

/**
 * 棋罐（第七轮 F16，所有者定「加纸质与棋罐」）：一只小罐、罐盖上放一颗该色的棋子，代替状态条两侧原先的圆点。
 *
 * 20px 高、18px 宽，**不比原先那一行高**——状态条的高度是棋盘尺寸预算的一部分（`BattleScreen` 中列的纵向预算）。
 * 棋子就是面板里的小圆点（`StoneDot`，黑点深色下是实心中灰盘），罐身是内联的两条 path：
 * 浅底、一道 1px 的次要色轮廓，不加图片、不加依赖。装饰，对读屏隐藏；执哪色由旁边的文字说。
 */
export function StoneJar({ player }: { player: Player }) {
  return (
    <span aria-hidden="true" data-testid={`match-jar-${player}`} className="relative inline-block h-5 w-[18px] shrink-0">
      <svg
        viewBox="0 0 18 12"
        className="absolute bottom-0 left-0 h-3 w-[18px] fill-surface-2 stroke-muted"
        strokeWidth={1}
        strokeLinejoin="round"
      >
        {/* 罐身：窄口、鼓肚、圆底 */}
        <path d="M2.5 2.5C2.5 9 4.5 11.3 9 11.3S15.5 9 15.5 2.5Z" />
        {/* 罐口与盖 */}
        <ellipse cx="9" cy="2.2" rx="7.2" ry="1.7" />
      </svg>
      <StoneDot player={player} size={10} className="absolute top-0 left-1/2 -translate-x-1/2" />
    </span>
  )
}
