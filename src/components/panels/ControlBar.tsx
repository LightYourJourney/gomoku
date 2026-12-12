import type { Ref } from 'react'
import { cx } from '../../lib/cx'
import { Button } from '../ui/Button'
import { useFocusHandoff } from '../ui/useFocusHandoff'
import type { ResultDialogProps } from './ResultDialog'

export interface ControlBarProps {
  canUndo: boolean
  /** 此刻能不能求提示：轮到自己、对局进行中（= `canHumanPlay`）。 */
  canHint: boolean
  /** 已经有一个提示请求在飞。 */
  hintThinking: boolean
  canResign: boolean
  onUndo: () => void
  onHint: () => void
  onRestart: () => void
  onResign: () => void
  /**
   * 「重新开始」按钮的 ref。
   *
   * 对局结束后它是棋盘上唯一还有意义的操作，所以终局弹窗关闭时把焦点送到这里
   * （见 `ResultDialog` 的 `focusAfterClose`）——键盘用户不必从页面最开头重新 Tab。
   */
  restartButtonRef?: Ref<HTMLButtonElement>
  /** 「求提示」按钮的 ref。提示面板的「收起」把焦点交还到这里（见 `HintPanel` 的 `focusAfterClear`）。 */
  hintButtonRef?: Ref<HTMLButtonElement>
  /**
   * 跳到「对局设置」。**只在设置不在棋盘旁边的布局里传**（窄屏与两栏：设置排在右栏最底下，
   * 手机上改一次难度要滑过整页）。传了就在「认输」左边多一颗齿轮键；宽桌面设置就在左栏，不传。
   */
  onOpenSettings?: () => void
  /** 对局已结束。结束后「求提示」没有意义，那一格换成「复盘这一局」（有可复盘的局时，见 `review`）。 */
  gameOver?: boolean
  /**
   * 「复盘这一局」，与终局弹窗里那颗同一个入口（含义见 `ResultDialogProps.review`）。
   * **只在 `gameOver` 时生效**；不传（存档失败、不在库里……）那一格仍是禁用的「求提示」。
   */
  review?: ResultDialogProps['review']
  /** 复盘是不是主按钮（输给 AI 时）；其余情形是常规键。只在换成复盘键时生效。 */
  reviewPrimary?: boolean
  /**
   * 合进根元素的类名，给调用方定位这一栏用（对战页手机横屏时钉在右列第三行）。
   * 只传**不与自带排布类冲突**的类（栅格位置之类）：Tailwind 的同名工具类没有优先级，谁在生成的 CSS 里靠后谁赢。
   */
  className?: string
}

/**
 * 对战工具栏。棋盘正下方，**常用操作都在这一个地方**。
 *
 * 它此前是缩在右栏「对局」面板里的三颗按钮，而「求提示」另在「AI 提示」面板里——
 * 同一个请求两个入口，同一个功能两处散落。任务书 §四 要求收拢到棋盘附近，
 * 并明确「不得导致同一请求被多个入口重复触发」，所以提示的入口**只在这里**，
 * 结果与说明仍留在右栏的 `HintPanel`。
 *
 * 认输是破坏性操作：`ml-auto` 推到行的另一端，窄屏（`flex-wrap`）换行时落在
 * 自己那一行的右端——**可发现，但不与日常操作挤在一起**。
 */
export function ControlBar({
  canUndo,
  canHint,
  hintThinking,
  canResign,
  onUndo,
  onHint,
  onRestart,
  onResign,
  restartButtonRef,
  hintButtonRef,
  onOpenSettings,
  gameOver = false,
  review,
  reviewPrimary = false,
  className,
}: ControlBarProps) {
  const handoff = useFocusHandoff()
  // 同一个 `<Button>` 节点换用途（不是换一颗）：按钮总数与 `hintButtonRef` 都不变，工具栏宽度也只多出几个字
  const reviewing = gameOver && review !== undefined
  return (
    <div role="group" aria-label="对局操作" className={cx('flex flex-wrap items-center gap-2', className)}>
      {/*
        悔到不能再悔时这颗被原生禁用，焦点没人接（棋盘的接管只在「可交互 / 焦点」变化时才跑）：
        交给同组里下一颗还能按的按钮（轮到自己时是「求提示」，否则「重新开始」）。
      */}
      <Button
        onClick={(event) => {
          const source = event.currentTarget
          handoff(source, () => source.parentElement?.querySelector<HTMLButtonElement>('button:not(:disabled)') ?? null)
          onUndo()
        }}
        disabled={!canUndo}
        // 快捷键只在焦点于棋盘时生效（`Board` 的 `onShortcut`），所以只用悬停提示说明、不挂 `aria-keyshortcuts`
        // （那个属性说的是「焦点在这颗键上时按它」；声明在棋盘 grid 上）。终局后棋盘不接键，提示也就不说了
        title={gameOver ? undefined : '悔棋（棋盘上按 U）'}
      >
        悔棋
      </Button>
      {/*
        `primary`：它是「主动去问引擎」的那一颗，也是这一屏唯一的下一步。
        提示正在算的时候必须不可用——否则能连点，而提示与落子共用同一只引擎。

        「正在算」用 `aria-disabled` 而不是原生 `disabled`：原生禁用的那一刻焦点掉到
        `<body>`（生产构建 Chrome 实测），按回车求提示的键盘用户当场丢了位置。
        `aria-disabled` 让读屏照样说「不可用」、焦点留在原处，连点由 onClick 挡掉。
        轮不到自己（`!canHint`）仍用原生禁用——那不是按这颗按钮造成的。
      */}
      {/*
        终局后这一格换成「复盘这一局」（第七轮 F2 / D5）：关掉终局弹窗之后复盘入口不再消失。
        输给 AI 时它是主按钮（输棋的结尾引向「哪里下错了」），其余是常规键；存档中禁用。
        复盘键不带 H 快捷键的说明——那是求提示的。
        窄屏（< 640）只写「复盘」：多出的两个字会把 360 宽的这一排挤到换行（与「设置」键同一个办法，可访问名仍是完整的「复盘这一局」）。
      */}
      <Button
        ref={hintButtonRef}
        variant={reviewing && !reviewPrimary ? 'secondary' : 'primary'}
        onClick={reviewing ? (review.state === 'ready' ? review.onReview : undefined) : hintThinking ? undefined : onHint}
        disabled={reviewing ? review.state === 'pending' : !canHint}
        aria-disabled={(!reviewing && hintThinking) || undefined}
        aria-label={reviewing ? '复盘这一局' : undefined}
        title={gameOver ? undefined : '求提示（棋盘上按 H）'}
        className="aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
      >
        {reviewing ? (
          // 套一层：按钮是 `gap-2` 的 flex，文字与 span 并排会被隔开 8px
          <span>
            复盘<span className="hidden sm:inline">这一局</span>
          </span>
        ) : (
          '求提示'
        )}
      </Button>
      <Button ref={restartButtonRef} onClick={onRestart}>
        重新开始
      </Button>
      {/*
        窄屏（< 640）只有图标：这一排在 360 宽下已经排了四颗带字的键，再加两个字就要换行，而换行压的是棋盘。
        `sm` 起图标后面加「设置」两个字（F22：只有图标的键认不出是什么）。
        与同排按钮等高（36px）、用按钮自己的左右内边距，窄屏宽 46px；可访问名是「跳到对局设置」
        （包含可见的「设置」，WCAG 2.5.3），悬停提示照旧。
      */}
      {onOpenSettings !== undefined && (
        <Button
          aria-label="跳到对局设置"
          title="对局设置"
          className="ml-auto"
          onClick={onOpenSettings}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            className="h-5 w-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          >
            {/* 三条滑杆：比齿轮更像「调一调」，也不与系统设置的图标混淆 */}
            <path d="M3 5.5h8M15 5.5h2M3 10h2M9 10h8M3 14.5h9M16 14.5h1" />
            <circle cx="13" cy="5.5" r="1.8" />
            <circle cx="7" cy="10" r="1.8" />
            <circle cx="14" cy="14.5" r="1.8" />
          </svg>
          <span className="hidden sm:inline">设置</span>
        </Button>
      )}
      <Button
        variant="danger"
        className={onOpenSettings === undefined ? 'ml-auto' : undefined}
        onClick={onResign}
        disabled={!canResign}
      >
        认输
      </Button>
    </div>
  )
}
