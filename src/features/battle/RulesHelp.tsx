import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { InfoButton } from '../../components/ui/InfoDisclosure'
import { RULE_SENTENCE } from './battleCopy'

export interface RulesHelpProps {
  /** 「去教学」。导航由调用方做（与右栏「本局」里那颗同一个出口）。 */
  onOpenLearn: () => void
}

/** 外部 pointerdown 关浮层后，等不到那一下 click（键盘回车触发的 click 没有 pointerdown）时多久自己撤掉。 */
const SWALLOW_MS = 1000

/**
 * 吞掉紧随其后的**一次** click（捕获阶段、`stopPropagation` + `preventDefault`）。
 * 点在棋盘上关浮层时，pointerdown 关了浮层、随后的 click 还会落到棋盘格上落一子——用这个挡住。
 * 撤掉的时机：吞了一次、下一次 pointerdown（这一回合没产生 click，例如拖动、长按）、或 `SWALLOW_MS` 后，
 * 免得误吞之后无关的点击。
 */
function swallowNextClick(): void {
  const release = () => {
    window.removeEventListener('click', swallow, true)
    document.removeEventListener('pointerdown', release, true)
    clearTimeout(timer)
  }
  const swallow = (event: Event) => {
    event.stopPropagation()
    event.preventDefault()
    release()
  }
  const timer = setTimeout(release, SWALLOW_MS)
  window.addEventListener('click', swallow, true)
  document.addEventListener('pointerdown', release, true)
}

/**
 * 状态条右端常驻的「?」（第七轮 F8，所有者定）：点开是规则、棋盘上的快捷键与「去教学」。
 * 之前这些只在首访引导与提示面板的「?」里，看过一次就再也找不到了。
 *
 * 浮层是**绝对定位**的：状态条的高度是棋盘尺寸预算的一部分，展开不能把它撑高、把棋盘往下推。
 * 键位以 `Board.tsx` 的 `handleKeyDown` 为准（方向键移动、回车或空格落子、H / U）。
 */
export function RulesHelp({ onOpenLearn }: RulesHelpProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLSpanElement>(null)
  const panelId = useId()

  // 点在外面就收起（浮层不是模态，不盖遮罩）；那一下点击本身不再生效（见 `swallowNextClick`）
  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return
      setOpen(false)
      // 标成已经用掉：棋盘的「按住瞄准」不走 click，见到这个标记就不起（`TouchAim`）
      event.preventDefault()
      swallowNextClick()
    }
    // Escape 挂在 document 上而不是根节点：Safari 点按钮不给按钮焦点，焦点留在 body，根节点收不到按键
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      rootRef.current?.querySelector('button')?.focus()
    }
    // 捕获阶段：要赶在棋盘自己的监听之前
    document.addEventListener('pointerdown', close, true)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', close, true)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  return (
    <span
      ref={rootRef}
      // `-mx-1`：360 宽、几十手时状态条一行刚好放下「?」，往两边各让出 4px 才不折成两行（状态条高度是棋盘预算的一部分）
      className="-mx-1 shrink-0"
      // 焦点离开浮层与按钮（Tab 出去）就收起；`relatedTarget` 在根里（按钮 ↔ 浮层之间）不算离开
      onBlur={(event) => {
        if (open && !rootRef.current?.contains(event.relatedTarget as Node | null)) setOpen(false)
      }}
    >
      <InfoButton
        open={open}
        onToggle={() => setOpen((value) => !value)}
        label="规则与快捷键"
        controls={open ? panelId : undefined}
        // 键本身 28px；触屏上用 `::after` 各向外扩 8px 到 44px（状态条不变高）。9px 而不是 8px：`inset` 从内边距盒算起，边框占 1px（同 `Button`）
        className="relative pointer-coarse:after:absolute pointer-coarse:after:-inset-[9px] pointer-coarse:after:content-['']"
      />
      {open && (
        <div
          id={panelId}
          // 可聚焦（不在 Tab 序里）：点在浮层的文字上时焦点落到这里，而不是丢到 body 触发上面的「焦点离开」
          tabIndex={-1}
          className="absolute top-full right-0 z-20 mt-1 w-full max-w-[20rem] space-y-2 rounded-lg border border-border bg-raised p-3 text-sm text-muted shadow-panel"
        >
          <p>{RULE_SENTENCE}</p>
          <p>焦点在棋盘上时：方向键移动，回车或空格落子；H 求提示，U 悔棋。</p>
          <Button variant="secondary" onClick={onOpenLearn}>
            去教学
          </Button>
        </div>
      )}
    </span>
  )
}
