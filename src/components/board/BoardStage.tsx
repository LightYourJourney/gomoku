import type { ReactNode, Ref } from 'react'
import { cx } from '../../lib/cx'

export interface BoardStageProps {
  children: ReactNode
  /**
   * 追加的布局类。**位置（`order`）与占位（`flex-1`）属于父布局，不属于这里**——
   * 同一个 `order-1` 在「棋盘在前」的页面是对的，在对战页的新中列里会把棋盘
   * 排到工具栏后面去。所以这个组件只说「我是一个正方形棋盘容器」，
   * 不说「我排第几」。
   */
  className?: string
  /** 容器节点。终局弹窗靠它找到棋盘、停靠到棋盘右侧（见 `Modal` 的 `beside`）。 */
  ref?: Ref<HTMLElement>
}

/**
 * 棋盘容器：容器查询 + 正方形约束 + 圆角边框。对战、课程、残局、复盘四处共用。
 *
 * 抽出来是因为这几行 CSS 有几处**不能各写一遍**的硬约束：
 * `container-type: size` 是 `min(100cqw, 100cqh)` 能生效的前提，落下一个
 * 棋盘就不再自适应；窄屏的固定高度决定了棋盘出现在面板之前、且最多占半屏高。
 * 散成四份，改一处忘三处只是时间问题。
 *
 * **宽屏时高度由父容器决定**（`wide-layout:h-auto` + 调用方给的 `wide-layout:flex-1`
 * 或栅格行高），
 * 而且父容器的高度必须是**确定的**——`container-type: size` 遇上 `auto` 高度会
 * 循环求值，棋盘会塌成 0。窄屏那档固定高度就是为这件事存在的。
 *
 * **手机横屏（`phone-landscape`）时它脱离版面、固定在视口左侧**，边长 `--landscape-board`，右列怎么滚都不动；
 * 页面里有没有这个节点（`data-board-stage`）也决定这一档是否生效。**它的祖先不能有 `transform`**
 * （换页动画只动透明度），否则 `fixed` 会改按祖先定位。
 */
export function BoardStage({ children, className, ref }: BoardStageProps) {
  return (
    <section
      ref={ref}
      data-board-stage=""
      className={cx(
        /*
          窄屏那档给一个**确定高度**（`56dvh`，但不低于棋盘 320 所需的 322px + 上下内边距），两栏起就解除、交给 flex 分配——
          它的条件必须与 `PageShell` 的两栏条件一致（`wide-layout`），否则会出现
          「已经是两栏了，可棋盘还按 `56dvh` 算」：768–1023 横屏那一档实测只剩
          256px（900×500），远低于 §7.5.1 的 320px 底线。

          窄屏横向内边距是 `px-1`、高度是 `min(100vw−0.5rem, max(56dvh, 322px+1.5rem))`。原先是 `px-3` +
          `100vw−1.5rem`：对战页中列自己还有 `px-3`，360 宽时内容宽 = 360−24−24 = 312；
          其余页面没有那层外边距，可高度是边框盒、要再扣 `py-3`，内容高 = 336−24 = 312。
          两头都是 312，低于 §7.5.1 的 320（`e2e/layout.spec.ts` 的 360×800 那条）。
          现在内容宽 = 100vw−24−8、内容高 = (100vw−8)−24，两者相等，对战页正好是正方形；
          其余页面内容宽更宽，棋盘由高度决定，两侧各留几 px。360 宽时棋盘 328（含边框）。

          `wide-layout:py-2` 而不是 `py-3`：对战页中列的纵向开销直接压棋盘，
          而棋盘在 ≥1440 是被高度卡住的（见 `BattleScreen` 的注释）。
          **这个值只能改在这里**——调用方用 `className` 传同一变体下的同名工具类是没用的，
          Tailwind 的同名工具类之间没有优先级，谁在生成的 CSS 里靠后谁赢。
          （另一个变体下的可以：下面那组 `phone-landscape:` 生成在无变体的 `h-` / `px-` / `py-` 之后，盖得过。）
        */
        'flex h-[min(calc(100vw-0.5rem),max(56dvh,calc(322px+1.5rem)))] items-center justify-center px-1 py-3 wide-layout:h-auto wide-layout:min-h-[var(--board-stage-min,0px)] wide-layout:px-6 wide-layout:py-2',
        'phone-landscape:fixed phone-landscape:top-[calc(env(safe-area-inset-top)+4px)] phone-landscape:left-[calc(env(safe-area-inset-left)+12px)] phone-landscape:h-[var(--landscape-board)] phone-landscape:w-[var(--landscape-board)] phone-landscape:p-0',
        className,
      )}
      style={{ containerType: 'size' }}
    >
      {/*
        棋盘是一块有厚度的木板：`shadow-board` 画出顶沿的受光、底下 3px 的侧面与落在桌面上的影子
        （全是 box-shadow，不占布局——中列的纵向预算一像素没动）。
        圆角用控件那一档（8px）而不是浮层的 16px：木板的角不该像药丸。
      */}
      <div className="aspect-square w-[min(100cqw,100cqh)] overflow-hidden rounded-lg border border-board-edge/50 shadow-board">
        {children}
      </div>
    </section>
  )
}
