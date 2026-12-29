import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { cx } from '../../lib/cx'
import { motionClass } from '../../lib/motion'
import { createPortal } from 'react-dom'

export interface ModalProps {
  open: boolean
  title: string
  onClose?: () => void
  children: ReactNode
  footer?: ReactNode
  /**
   * 关闭之后把焦点送到这个元素上。
   *
   * 传了就按传的来（终局弹窗指定为「重新开始」按钮，它是对局结束后棋盘上唯一
   * 还有意义的操作）。**不传**时走下面那条「还给打开它的控件」的规则。
   */
  focusAfterClose?: RefObject<HTMLElement | null>
  /**
   * 弹窗落点。默认居中——**不传时行为逐字不变**。
   *
   * `'bottom'` 是给终局弹窗用的：它压在棋盘正中的时候，
   * 五颗获胜子里有两颗被盖住（H 列正好穿过棋盘中线，是几何必然）。
   * 贴到下沿之后棋盘的上半部分整个露出来，玩家不用先点「看看棋盘」才看得到连线。
   *
   * 贴下沿的弹窗**用紧凑间距**（`p-4` / 正文 `mt-2` / 页脚 `mt-3`，比居中那档矮 20px）：
   * 单栏布局里棋盘下沿离视口下沿很近，每一像素都直接决定遮不遮子。两栏布局传了 `beside`
   * 时停靠在棋盘右侧、不再贴下沿（原先 1024×768 压 18px、1280×800 压 11px 的那一颗已不压）。
   * 停靠时竖直方向与棋盘**底边**对齐（第七轮 F24）：右栏上部是棋谱，原先竖直居中的弹窗在 1440×900 下
   * 压住了棋谱的第 3、4 行；贴棋盘底边就落在右栏下半部。对齐后顶边会出视口时退回竖直居中。
   */
  placement?: 'center' | 'bottom'
  /**
   * 标题退成一行小字（14px、次要色）。给「正文里另有一句更大的结论」的弹窗用——
   * 终局弹窗里要读的是「你赢了」，「本局结束」只是这句话的出处。
   * 弹窗的可访问名仍是 `title`，与字号无关。
   */
  quietTitle?: boolean
  /**
   * 贴下沿的弹窗要避开的元素（终局弹窗传棋盘）。它右边放得下弹窗时（两栏布局：棋盘在左、侧栏在右），
   * 弹窗**停靠在它右侧**、竖直居中，落在侧栏上方，一颗子都不盖；放不下（单栏）时照旧贴下沿。
   *
   * 只贴下沿的话，高度 500 上下的两栏窗口（768×500）里弹窗顶到棋盘下半部分，压住最低几颗
   * 获胜子（2026-12-01 审查实测，所有者裁定两栏时停靠侧栏）。按棋盘的实际位置算，而不是照抄
   * 侧栏的栅格宽度：两栏、三栏、超宽三档的侧栏宽各不相同，抄一份迟早分叉。
   */
  beside?: () => Element | null
  /**
   * 压暗页面时，把 `beside` 指的那个元素留在亮处（遮罩在它的位置留一个洞）。
   *
   * 终局弹窗用：赢的那一刻，刚画出连线的棋盘不该是灰的。弹窗照旧是模态的——
   * 洞只是不压暗，点击仍然被遮罩接住，落不到棋盘上。只在 `placement="bottom"` 时生效。
   */
  spotlight?: boolean
}

/** 停靠在 `beside` 右侧时与它、与视口右沿各留的空隙。 */
const SIDE_GAP = 16
/**
 * 停靠时弹窗的最大 / 最小宽度：最大与居中那档的 `max-w-sm` 一致；窄于最小宽度就不停靠。
 * 最小取 260：手机横屏 640×360 下棋盘右侧只剩 274px，退回贴下沿会盖住棋盘。
 */
const SIDE_MAX_WIDTH = 384
const SIDE_MIN_WIDTH = 260
/** 遮罩自带的内边距（`p-4`），弹窗与视口边缘至少留这么多 */
const OVERLAY_PAD = 16

interface SidePlacement {
  readonly left: number
  readonly width: number
  /** 弹窗的下外边距：让它的底边落在棋盘底边上；`null` = 对齐后会出视口，退回竖直居中 */
  readonly bottomGap: number | null
}

interface Hole {
  readonly top: number
  readonly left: number
  readonly width: number
  readonly height: number
}

/** 棋盘底下露着 3px 的侧面外加 1px 的收边（`--shadow-board`），洞要把它们一起留在亮处 */
const HOLE_BLEED_BOTTOM = 4

function sameHole(a: Hole | null, b: Hole): boolean {
  return a !== null && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height
}

/**
 * 弹窗关掉时留一份影子淡出去。
 *
 * 真正的弹窗已经被 React 摘掉了（焦点也已经还回去），这里只是把它最后的样子克隆一份、
 * 放 120ms 的淡出。影子不可交互、读屏不可见，不带 `id` / `data-testid` / `role`——
 * 任何按这些找弹窗的代码都只会得到「已经没有了」。
 *
 * 影子本身是看不见的（`.motion-leave` 的 `opacity: 0`），只在动画期间显形：
 * 减少动态时动画被关掉，它就直接不出现。环境没有动画引擎（jsdom）时不出影子——
 * 那里没有「动画结束」这回事。
 */
function leaveGhost(source: HTMLElement): void {
  if (typeof source.getAnimations !== 'function') return

  const ghost = source.cloneNode(true) as HTMLElement
  for (const node of [ghost, ...ghost.querySelectorAll('*')]) {
    for (const name of ['id', 'data-testid', 'role', 'aria-modal', 'aria-label', 'aria-describedby', 'tabindex']) {
      node.removeAttribute(name)
    }
    // 克隆出来的节点一进文档就会把入场动画重放一遍
    node.classList.remove(motionClass('scrimIn'), motionClass('panelIn'))
  }
  ghost.inert = true
  ghost.setAttribute('aria-hidden', 'true')
  ghost.classList.add(motionClass('leave'))

  const remove = (): void => ghost.remove()
  ghost.addEventListener('animationend', (event) => {
    if (event.target === ghost) remove()
  })
  // 动画没播（减少动态）或结束事件丢了，也不能让它留在文档里
  setTimeout(remove, 400)
  document.body.append(ghost)
}

/** 弹窗内可聚焦的元素。`[tabindex]` 那一支排除了 -1（不可 Tab 到的）。 */
const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * 关闭弹窗时还能不能把焦点还回去。
 *
 * **只有一个条件：打开时确实有东西持有焦点。** 一开始写的版本还查了
 * 「是否已禁用」「`tabindex` 是不是 -1」「节点还在不在文档里」，反向验证时发现
 * 那三条**全都观测不到**——禁用控件与已卸载的节点本来就 `focus()` 不动，
 * 浏览器与 jsdom 都不会把焦点给它们，撤掉判据用例照样绿。
 * 观测不到的判据就是没有判据，按「不做没验证的复杂度」删掉。
 */
function canRestoreFocus(element: HTMLElement | null): element is HTMLElement {
  return element !== null && element !== document.body
}

export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  focusAfterClose,
  placement = 'center',
  quietTitle = false,
  beside,
  spotlight = false,
}: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  const [side, setSide] = useState<SidePlacement | null>(null)
  const [hole, setHole] = useState<Hole | null>(null)
  const besideRef = useRef(beside)
  useLayoutEffect(() => {
    besideRef.current = beside
  })

  /*
   * 绘制前就定好落点，免得先贴下沿闪一帧再跳到侧边。之后三种时机重新量：
   *   - 窗口尺寸变了：当场量一次，**下一帧再量一次**——三栏布局是对战页在 React 里按媒体查询切的，
   *     `resize` 事件那一刻页面还没换布局，量到的是旧位置（2026-12-01 第六次审查：1280×800 拉到
   *     1440×900，弹窗压住棋盘右侧 113px，三种浏览器同样读数）；
   *   - 棋盘自己变了尺寸（`ResizeObserver`）；
   *   - 棋盘节点换了（布局切换时重新挂载）：每次量都重新认一次锚点、改观察对象。
   */
  useLayoutEffect(() => {
    if (!open || placement !== 'bottom') return
    let observed: Element | null = null
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => update())
    // 弹窗自己的高度也要盯着：存档结果那一行是后来才出现的，对齐能不能放得下取决于它
    const dialog = dialogRef.current
    if (dialog !== null) observer?.observe(dialog)
    const update = (): void => {
      const anchor = besideRef.current?.() ?? null
      if (anchor !== observed) {
        if (observed !== null) observer?.unobserve(observed)
        if (anchor !== null) observer?.observe(anchor)
        observed = anchor
      }
      if (anchor === null) {
        setSide(null)
        setHole(null)
        return
      }
      const rect = anchor.getBoundingClientRect()
      if (rect.width <= 0 || rect.right < 0) {
        setSide(null)
        setHole(null)
        return
      }
      if (spotlight) {
        const next = { top: rect.top, left: rect.left, width: rect.width, height: rect.height + HOLE_BLEED_BOTTOM }
        setHole((current) => (sameHole(current, next) ? current : next))
      } else {
        setHole(null)
      }
      const left = rect.right + SIDE_GAP
      const width = Math.min(SIDE_MAX_WIDTH, window.innerWidth - left - SIDE_GAP)
      // 与棋盘底边对齐：弹窗底边 = min(棋盘底, 视口底 − 16)；顶边出了视口（或量不到高度）就不对齐
      const bottom = Math.min(rect.bottom, window.innerHeight - OVERLAY_PAD)
      const height = dialogRef.current?.offsetHeight ?? 0
      const bottomGap = height > 0 && bottom - height >= OVERLAY_PAD ? window.innerHeight - OVERLAY_PAD - bottom : null
      setSide((current) =>
        width < SIDE_MIN_WIDTH
          ? null
          : current?.left === left && current.width === width && current.bottomGap === bottomGap
            ? current
            : { left, width, bottomGap },
      )
    }
    let frame = 0
    const onResize = (): void => {
      update()
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('resize', onResize)
    // 弹窗开着时页面照样能滚（单栏布局里棋盘下面还有内容），洞得跟着棋盘走。
    // 捕获阶段：滚的可能是页面里某个自己滚动的容器，`scroll` 不冒泡。
    const scrolling = { capture: true, passive: true }
    if (spotlight) window.addEventListener('scroll', update, scrolling)
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', update, scrolling)
      cancelAnimationFrame(frame)
      observer?.disconnect()
    }
  }, [open, placement, spotlight])

  // 退场的影子。布局阶段清理：和弹窗被摘掉在同一次提交里，中间不会漏出一帧「什么都没有」。
  useLayoutEffect(() => {
    if (!open) return
    const overlay = overlayRef.current
    return () => {
      // 只在弹窗真的被摘掉之后留影子；开发模式下 StrictMode 的那次模拟清理，节点还连着
      if (overlay !== null && !overlay.isConnected) leaveGhost(overlay)
    }
  }, [open])
  /**
   * 正文的 id：对话框用 `aria-describedby` 指向它。
   *
   * 只有 `aria-label` 的话，读屏软件念出标题就停了——**后果描述读不到**，
   * 而「清楚的标题与后果描述」是任务书对确认弹窗的硬要求。
   * 顺带把 `ConfirmDialog` 头顶那句承诺变成真的。
   */
  const bodyId = useId()

  /**
   * 把最新的 `onClose` 放进 ref，好让下面的 effect 只依赖 `open`。
   *
   * 不能把 `onClose` 写进依赖数组：调用方传的多半是内联箭头函数，每次渲染都换
   * 引用，effect 于是每渲染一次就重跑一遍——重跑会给 `document` 重新挂一遍
   * 键盘处理器，还会把弹窗自己再 `focus()` 一次。
   */
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  /*
   * **「关闭后把焦点还给打开它的那个控件」为什么加过又撤掉、这次又加回来。**
   *
   * 加过、撤掉的那一次（F-28）：当时本应用唯一的 `Modal` 是终局结果弹窗，
   * 它**不是被某个控件打开的**（对局结束自动弹），而打开前持有焦点的元素在对局结束时
   * 必然变得不可聚焦——五连终局时整盘 `interactive` 变假、格子失去 `tabindex`；
   * 认输终局时「认输」按钮已 `disabled`。实测两条路径还原都不生效，
   * 于是按「不做没验证的复杂度」撤掉了。
   *
   * Phase 02 加回来，因为**确认弹窗的形态不一样**：它是被按钮点开的，
   * 触发控件在关闭之后仍然有效（唯一例外是「认输」，那时终局弹窗会接管焦点）。
   * 而且这次它有可红的判据：`Modal.test.tsx` 里那条「取消之后焦点回到触发它的按钮」。
   *
   * 两条规则并存，优先级明确：
   *
   * 1. 调用方给了 `focusAfterClose` → 听调用方的（终局弹窗走这条，行为与之前逐字相同）。
   * 2. 否则，**且关闭这一刻焦点已经掉到 `<body>`** → 还给打开时持有焦点的那个控件。
   *    为什么必须加「已经掉到 body」这个前提：弹窗开着的时候焦点有可能被别处拿走
   *    （程序化 `focus()`、浏览器行为），那种情况下抢回来是帮倒忙。
   *    `Modal.test.tsx` 有一条用例专门钉住这个前提。
   */
  useEffect(() => {
    if (!open) return

    // **必须在把焦点搬进弹窗之前取**——下面那一行一执行，activeElement 就变了。
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null

    dialogRef.current?.focus()

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onCloseRef.current?.()
        return
      }
      if (event.key !== 'Tab') return

      const root = dialogRef.current
      if (root === null) return

      /*
       * `aria-modal="true"` 向读屏软件声明「弹窗外的东西是惰性的」，
       * 那 Tab 就必须真的出不去——否则是声明了一件假的事。
       *
       * jsdom 不做真实的 Tab 顺序，所以这条只能靠这里的显式循环 +
       * `e2e/a11y.spec.ts` 里的一条 Playwright 用例共同保证。
       */
      const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)]
      if (items.length === 0) {
        event.preventDefault()
        root.focus()
        return
      }

      const first = items[0]!
      const last = items[items.length - 1]!
      const active = document.activeElement
      /*
       * 打开瞬间焦点就在 dialog 根上（它 `tabIndex=-1`，不在上面那份 FOCUSABLE 里）。
       * 根节点也要算「不在可聚焦项内」：否则第一次 Shift+Tab 既不是从 first 出发、
       * `inside` 又为真，判据落空，焦点直接退到背景页面——`aria-modal` 就成了假话。
       */
      const inside = active !== null && active !== root && root.contains(active)

      const leftTheStart = event.shiftKey && (active === first || !inside)
      const leftTheEnd = !event.shiftKey && (active === last || !inside)

      if (leftTheStart || leftTheEnd) {
        event.preventDefault()
        const wrapTo = event.shiftKey ? last : first
        wrapTo.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)

    // 在 effect 里取一次 DOM 节点，cleanup 用这个局部变量。
    // 不要在 cleanup 里读 `focusAfterClose.current`（exhaustive-deps 会告警，
    // 而且那条告警有道理：清理时 ref 指向的节点可能已经换过了）。
    // 这里「重新开始」按钮在对局结束前后是同一个 DOM 节点，取一次就够了。
    const focusTarget = focusAfterClose?.current ?? null

    return () => {
      document.removeEventListener('keydown', handleKeyDown)

      // 调用方指定了去处就听它的。
      if (focusTarget !== null) {
        focusTarget.focus()
        return
      }

      // 焦点已经被别处拿走（不是卸载导致的 body），就别抢。
      const active = document.activeElement
      if (active !== null && active !== document.body) return

      if (canRestoreFocus(opener)) opener.focus()
    }
  }, [open, focusAfterClose])

  if (!open) return null

  const dock = placement === 'bottom'
  const activeSide = dock ? side : null
  const activeHole = dock && spotlight ? hole : null

  return createPortal(
    <div
      ref={overlayRef}
      className={cx(
        // 遮罩只压暗、不模糊：终局弹窗特意停靠在棋盘旁边，为的是让人还看得清那五颗子，
        // 模糊会把这层用意抵消掉（原先是 45% 黑 + 模糊，整盘发灰）。
        // 留洞时这一层自己是透明的（仍然接住全部点击），压暗交给下面那层。
        'fixed inset-0 z-50 grid p-4',
        activeHole === null && 'bg-scrim',
        motionClass('scrimIn'),
        // 贴下沿**且水平居中**。只写 `place-items-end` 是两个轴都靠末端，
        // 弹窗会跑到右下角去——那是我第一版写错的，截图当场看出来了。
        placement === 'center'
          ? 'place-items-center'
          : activeSide !== null
            ? activeSide.bottomGap === null
              ? 'items-center'
              : 'items-end'
            : 'items-end justify-items-center',
      )}
    >
      {/*
        留洞的压暗层：一块与棋盘同位置、同圆角的透明方块，用一圈足够大的外扩阴影把它以外的地方压暗。
        不直接在遮罩上挖洞——弹窗是遮罩的子节点，会被一起裁掉；挖掉的地方还会把点击漏给棋盘。
      */}
      {activeHole !== null && (
        <div
          aria-hidden="true"
          data-testid="modal-spotlight"
          // `-z-10`：定位元素默认画在弹窗（未定位）之上，会连弹窗一起压暗；压到遮罩这个层叠上下文的最底下
          className="pointer-events-none fixed -z-10 rounded-lg shadow-[0_0_0_200vmax_var(--c-scrim)]"
          style={activeHole}
        />
      )}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        aria-describedby={bodyId}
        tabIndex={-1}
        // 停靠侧边：遮罩自带 `p-4`（16px），左边距要扣掉它；贴棋盘底边时再给一个下外边距把底边抬到棋盘底边上。
        style={
          activeSide === null
            ? undefined
            : {
                justifySelf: 'start',
                marginLeft: activeSide.left - OVERLAY_PAD,
                width: activeSide.width,
                ...(activeSide.bottomGap === null ? {} : { marginBottom: activeSide.bottomGap }),
              }
        }
        className={cx(
          // 浮层用 shadow-overlay：它压在整页之上，比面板高一档
          'w-full max-w-sm rounded-2xl border border-border bg-surface shadow-overlay outline-none',
          dock ? 'p-4' : 'p-5',
          /*
           * 限高 + 自己滚：遮罩是 `fixed inset-0` 且不滚，对话框比视口高时
           * （横屏手机 915×412 上的分支确认框）居中后上下都被裁掉，底部按钮
           * 既看不见也点不到。`2rem` 是遮罩的 `p-4` 上下各 1rem。
           * Tab 到被裁掉的按钮时，浏览器会把它滚进这个容器的可视区。
           * `e2e/mobile.spec.ts`「弹窗比视口高」钉着。
           */
          'max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain',
          motionClass('panelIn'),
        )}
      >
        <h2 className={quietTitle ? 'text-sm font-medium text-muted' : 'text-lg font-semibold text-fg'}>{title}</h2>
        <div id={bodyId} className={cx('text-body text-muted', quietTitle ? 'mt-1' : dock ? 'mt-2' : 'mt-3')}>
          {children}
        </div>
        {/*
          按钮顺序：**次要操作在左、主操作在右**。
          用 DOM 顺序表达，不用 `flex-row-reverse`——反排会让 Tab 顺序与视觉顺序相反，
          键盘用户从右往左跳，看起来像界面错了。
        */}
        {footer !== undefined && <div className={cx('flex gap-2', dock ? 'mt-3' : 'mt-5')}>{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}
