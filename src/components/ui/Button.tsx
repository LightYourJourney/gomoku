import type { ButtonHTMLAttributes, Ref } from 'react'
import { cx } from '../../lib/cx'
import { preventRepeatedEnter } from './preventRepeatedEnter'

/**
 * 按钮等级。规范见 `DESIGN.md` §7.1。
 *
 * `default` 保留为 `secondary` 的别名——它曾经是唯一的默认档，
 * 现有调用方里还有人显式写着 `variant="default"`。改名不该让调用方跟着改。
 */
export type ButtonVariant = 'primary' | 'secondary' | 'default' | 'ghost' | 'danger'

/** 只有两档。第三档（`xs`）没有真实需求，不做。 */
export type ButtonSize = 'md' | 'sm'

/**
 * 粗指针设备上，把 36px 高的控件的点击区上下各扩 4px（到 44px），外观与版面不变。
 * 用在周围有留白的地方；被 `overflow: hidden` 的容器包着的控件扩了也会被裁掉，那里得真的加高。
 */
const TOUCH_EXTEND_Y =
  // 5px 而不是 4px：`inset` 从内边距盒算起，按钮有 1px 的边，要多退 1px 才是「边框之外 4px」
  "relative pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-[5px] pointer-coarse:after:content-['']"

const VARIANT_CLASS: Record<Exclude<ButtonVariant, 'default'>, string> = {
  /** 当前唯一该做的事。一屏最多一个。 */
  primary:
    'bg-accent text-accent-fg border-transparent shadow-panel hover:brightness-110 active:brightness-95',
  /**
   * 常规操作。一枚「浮起的键」。深色下 `raised` 明显比页面与面板亮，不靠那条几乎看不见的
   * 描边也立得住（原先的 `surface-2` 在深色里只比面板亮一点点）。浅色下它是纯白：
   * 压在页面底上有底色差，压在面板（`surface`）上则几乎同色（1.03:1），
   * 那时靠的是描边与一道接触影——是一枚白键，不是一个色块。
   *
   * `aria-pressed`：切换型按钮（编辑器的工具与下一手颜色）按下去的那一颗用
   * 「当前选中项」的配色（强调色浅底），而不是换成 `primary`——
   * `primary` 是「下一步该做的事」，一屏只许一颗；「选中」不是动作。
   * 选中不只靠颜色：字重加到 600、描边换成实的强调色——两种底色的亮度只差 1.2:1 上下，
   * 色觉障碍或低对比屏幕上光凭底色分不出哪一颗按着。
   */
  secondary:
    'bg-raised text-fg border-border shadow-panel hover:border-border-strong active:brightness-95 aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:font-semibold aria-pressed:text-accent aria-pressed:shadow-none',
  /**
   * 低权重操作（错误条里的「重试」、提示面板的「收起」）。
   *
   * 保留下划线是刻意的：这几个按钮长在 `role="alert"` 或说明文字旁边，
   * 去掉下划线后它们看起来就是普通文字，没人知道能点。
   */
  ghost:
    'bg-transparent text-muted border-transparent underline underline-offset-2 hover:bg-surface-2 hover:text-fg active:brightness-95',
  /**
   * 破坏性操作（认输）。
   *
   * 带一道同色的细边：浅底只比周围亮一点点（深色主题下 1.25:1），没有边的话
   * 它读起来像背景的一部分，或者像一颗被禁用的按钮。
   */
  danger: 'bg-danger-soft text-danger border-danger/30 hover:brightness-110 active:brightness-95',
}

/**
 * 两档的高度都是**下限**（`min-h-*`），不是固定值——文案换行或放大字号时
 * 按钮跟着长高，而不是把内容裁掉。
 *
 * `sm` 的 24px 是 WCAG 2.5.8 的下限，不能再小；`md` 的 36px 是触控的常见建议值。
 * 这两条由 `Button.test.tsx` 钉住。
 */
const SIZE_CLASS: Record<ButtonSize, string> = {
  /*
   * 触屏上的点击区是 44px：外观仍是 36px，上下各用一条透明的 `::after` 多接 4px。
   * 不直接加高——加高会把手机上的操作栏、弹窗按钮都撑大，而它们与棋盘共用一屏的高度。
   * 只在粗指针设备上生效；同排的按钮只往上下扩，左右相邻的互不侵占。
   * `sm` 不扩：它用在成排成列的密集处，上下相邻只隔 8px，扩了会互相盖住。
   */
  md: `min-h-9 px-3 py-2 text-sm ${TOUCH_EXTEND_Y}`,
  sm: 'min-h-6 px-2 py-1 text-xs',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  block?: boolean
  /** React 19 里 `ref` 是普通 prop，会随 `...rest` 落到 `<button>` 上。 */
  ref?: Ref<HTMLButtonElement>
}

export function Button({
  variant = 'secondary',
  size = 'md',
  block = false,
  className,
  type = 'button',
  // 原生按钮会在每个重复 keydown 上点击，甚至点到刚接过焦点的「求提示」「重新开始」。
  onKeyDown = preventRepeatedEnter,
  ...rest
}: ButtonProps) {
  const resolved = variant === 'default' ? 'secondary' : variant

  return (
    <button
      type={type}
      onKeyDown={onKeyDown}
      className={cx(
        // 按下去沉 1px：键是有行程的。`motion-reduce` 时只留亮度变化
        'inline-flex items-center justify-center gap-2 rounded-lg border font-medium whitespace-nowrap transition active:translate-y-px motion-reduce:active:translate-y-0',
        'disabled:cursor-not-allowed disabled:opacity-40',
        SIZE_CLASS[size],
        VARIANT_CLASS[resolved],
        block && 'w-full',
        className,
      )}
      {...rest}
    />
  )
}
