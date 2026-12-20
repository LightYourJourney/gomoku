import { useId, useState, type ReactNode } from 'react'
import { cx } from '../../lib/cx'
import { motionClass } from '../../lib/motion'
import { preventRepeatedEnter } from './preventRepeatedEnter'

/** 内容区留白。三档够用：常规、紧凑（列表）、宽松（空状态）。 */
export type PanelPadding = 'normal' | 'tight' | 'roomy'

const PADDING_CLASS: Record<PanelPadding, string> = {
  normal: 'p-3',
  tight: 'p-2',
  roomy: 'p-8',
}

export interface PanelProps {
  title?: string
  children: ReactNode
  className?: string
  /**
   * 内容区的**排布**类（间距、对齐），例如 `space-y-3 text-center`。
   *
   * **内边距不要写在这里**，用 `padding`。原因不是洁癖：Tailwind 的同名工具类
   * 之间没有优先级，谁在生成的 CSS 里靠后谁赢——实测 `.p-2.5` 排在 `.p-3.5`
   * 之前，所以 `bodyClassName="p-2.5"` 会被面板自带的 `p-3.5` 静默盖掉，
   * 而 `p-8` 恰好排在后面所以生效。同一个 API 一处生效一处不生效，
   * 查起来要翻构建产物。
   */
  bodyClassName?: string
  padding?: PanelPadding
  /**
   * 标题行变成可折叠的开关。默认 `false`——未传参的调用点行为逐字不变。
   *
   * 只有对战页左栏那两组设置用它（`SettingsPanel`）。为此给 `Panel` 加一个属性
   * 是刻意的：另一条路是在调用方自己搭一套折叠头，那会把面板的边框、标题字号、
   * 内边距复制一份出去，而「这几种 CSS 不能各写一遍」正是这个组件存在的理由。
   *
   * 层级是 **`<h2><button>`**，不是 `<button><h2>`——后者不合法（`<button>` 只接受
   * 短语内容），而且会让标题在无障碍树里失去 heading 角色。
   */
  collapsible?: boolean
  /** 初始展开与否。只读一次，之后由用户操作决定。 */
  defaultOpen?: boolean
  /**
   * 标题行右端的动作位。目前只放 `InfoButton`（渐进披露的「?」）。
   *
   * 不传时**渲染出的结构不变**——`{undefined}` 什么都不产出，
   * 面板仍是「header 里只有一个 h2」。传了才会在 h2 右边多一个控件，
   * 那时 h2 靠 `flex-1 min-w-0` 让位，不会被挤扁。
   */
  actions?: ReactNode
}

export function Panel({
  title,
  children,
  className,
  bodyClassName,
  padding = 'normal',
  collapsible = false,
  defaultOpen = false,
  actions,
}: PanelProps) {
  const [open, setOpen] = useState(defaultOpen)
  // 是不是用户刚点开的：只有这种展开才播动效，默认展开的面板随页面一起出现，不该自己再动一下
  const [toggled, setToggled] = useState(false)
  const bodyId = useId()

  const expanded = !collapsible || open

  return (
    <section
      className={cx(
        /*
          两副样子，由所在位置决定（第二轮改版）：

          - 平常是一张卡：描边 + 面板底色 + 一道贴地的接触影。
          - **在侧栏里（`rail:`）不成卡**：侧栏本身就是那张纸，面板只是纸上的一节，
            与上一节之间隔一条细线。原先右栏四块面板是四张带阴影的卡叠着，
            层级全靠盒子表达；现在靠标题与细线。第一节上面没有线（`first:`）。

          标题栏与内容之间也不再有分隔线——一块面板里上下各一条线，
          四块面板就是八条，眼睛先看见的是格子不是内容。
        */
        'overflow-hidden rounded-xl border border-border bg-surface shadow-panel',
        'rail:overflow-visible rail:rounded-none rail:border-0 rail:border-t rail:bg-transparent rail:pt-1 rail:shadow-none first:rail:border-t-0 first:rail:pt-0',
        className,
      )}
    >
      {title !== undefined && (
        <header
          className={cx(
            'flex items-center gap-2 px-3 pt-3 rail:px-0 rail:pt-2',
            // 折起来时标题栏就是整块面板，下面要自己留白；展开时由内容区的内边距接着
            !expanded && 'pb-3 rail:pb-2',
          )}
        >
          {/*
            标题是 14px 而不是更小：它比面板**里面**的正文还小的话，容器的标签
            弱于内容，层级就是反的。字号提上来、颜色压到 muted，
            与正文（14px / text-fg）靠字重与颜色区分，不靠字号。

            `flex-1 min-w-0`：有动作位时让标题让位、但不被压到溢出。
          */}
          <h2 className="min-w-0 flex-1 text-sm font-semibold text-muted">
            {collapsible ? (
              <button
                type="button"
                aria-expanded={open}
                // 折叠时**不输出** `aria-controls`：内容区那时被卸载了，
                // 留着一个指向不存在元素的 IDREF 是无效 ARIA
                // （`aria-controls` 必须解析到文档中的元素）。
                aria-controls={open ? bodyId : undefined}
                onClick={() => {
                  setToggled(true)
                  setOpen((value) => !value)
                }}
                // 按住回车不连着开合
                onKeyDown={preventRepeatedEnter}
                // `min-h-7`（28px）：探针的 `smallTargets` 量到过 20px——
                // 标题文字本身只有 20px 高，**低于 WCAG 2.5.8 的 24px 下限**。
                // 判据是「under24 里只允许剩下棋盘交叉点」，由 `yarn ui:probe` 守。
                // 触屏上真的加高到 44px：面板外层是 `overflow-hidden`，透明的点击区扩展会被裁掉
                className="flex min-h-7 w-full items-center gap-2 text-left transition hover:text-fg pointer-coarse:min-h-11"
              >
                {title}
                <Chevron open={open} />
              </button>
            ) : (
              title
            )}
          </h2>
          {actions}
        </header>
      )}
      {expanded && (
        <div
          id={bodyId}
          className={cx(
            PADDING_CLASS[padding],
            // 有标题时标题与内容只隔 8px（标题栏已经没有分隔线，离远了像两块东西）；
            // 侧栏里左右不再缩进——侧栏自己有内边距，再缩一层内容就比标题窄一截。
            title !== undefined && 'pt-2',
            'rail:px-0 rail:pb-1',
            collapsible && toggled && motionClass('panelExpand'),
            bodyClassName,
          )}
        >
          {children}
        </div>
      )}
    </section>
  )
}

/** 折叠指示。`aria-hidden`——开合状态由 `aria-expanded` 表达，不需要念两遍。 */
function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      className={cx(
        'ml-auto h-3.5 w-3.5 shrink-0 transition-transform motion-reduce:transition-none',
        open && 'rotate-180',
      )}
    >
      <path
        d="M4 6.5 8 10.5 12 6.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
