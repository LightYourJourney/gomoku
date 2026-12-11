import type { Ref } from 'react'
import { cx } from '../../lib/cx'
import { Button } from '../ui/Button'
import { useFocusHandoff } from '../ui/useFocusHandoff'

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
  className,
}: ControlBarProps) {
  const handoff = useFocusHandoff()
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
      <Button
        ref={hintButtonRef}
        variant="primary"
        onClick={hintThinking ? undefined : onHint}
        disabled={!canHint}
        aria-disabled={hintThinking || undefined}
        className="aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
      >
        求提示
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
