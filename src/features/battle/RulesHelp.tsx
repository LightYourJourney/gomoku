import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { InfoButton } from '../../components/ui/InfoDisclosure'
import { RULE_SENTENCE } from './battleCopy'

export interface RulesHelpProps {
  /** 「去教学」。导航由调用方做（与右栏「本局」里那颗同一个出口）。 */
  onOpenLearn: () => void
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

  // 点在外面就收起（浮层不是模态，不盖遮罩）
  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  return (
    <span
      ref={rootRef}
      // `-mx-1`：360 宽、几十手时状态条一行刚好放下「?」，往两边各让出 4px 才不折成两行（状态条高度是棋盘预算的一部分）
      className="relative -mx-1 shrink-0"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return
        setOpen(false)
        rootRef.current?.querySelector('button')?.focus()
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
          className="absolute top-full right-0 z-20 mt-1 w-[min(20rem,calc(100vw-1.5rem))] space-y-2 rounded-lg border border-border bg-raised p-3 text-sm text-muted shadow-panel"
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
