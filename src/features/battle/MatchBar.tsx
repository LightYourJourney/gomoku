import { DIFFICULTY_LABELS } from '../../ai/difficulty'
import type { Difficulty } from '../../ai/types'
import { StoneJar } from '../../components/panels/StoneJar'
import { StatusPill } from '../../components/panels/StatusPill'
import type { GameState } from '../../core/game'
import type { ReactNode } from 'react'
import { BLACK, WHITE, type GameMode, type Player } from '../../core/types'
import { cx } from '../../lib/cx'
import { describeStatus, playerName } from './status'

export interface MatchBarProps {
  readonly game: GameState
  readonly mode: GameMode
  readonly humanColor: Player
  readonly difficulty: Difficulty
  readonly aiThinking: boolean
  /** 见 `StatusInput.revealing`。 */
  readonly revealing?: boolean
  /**
   * 状态条最右端、「N 手」之后的一个位置（下一波放「规则与快捷键」的「?」键）。
   * **不传时状态条一个元素都不多**：它只是子节点，没有占位容器。
   */
  readonly trailing?: ReactNode
}

/**
 * 对局状态呈现区。棋盘正上方，**双方信息 → 当前回合 → 棋盘** 这条线上的中间一站。
 *
 * 三条设计约束：
 *
 * 1. **左黑右白是固定的空间映射**，与「你」在哪一侧无关。人机模式下玩家的那一侧
 *    标「你」、另一侧标「AI · 难度」；本地双人标「黑方 / 白方」。
 *    任务书点名：双人时**不能沿用单人对 AI 的「你」视角**——同一块屏幕上两个人，
 *    谁是「你」？
 * 2. **状态的标签与色调一律来自 `describeStatus`**，这里一个胜负判断都不复制。
 *    否则界面可见状态与 `BoardAnnouncer` 的读屏播报迟早分叉（任务书要求两者一致）。
 * 3. 行动方用强调色表示——`DESIGN.md` §2.2 里「当前所在位置」的既定映射：名字变 `text-accent`，
 *    棋罐下一道 2px 的 `border-accent` 细线（第七轮 F16 起不再铺 `bg-accent-soft` 的胶囊色块）。
 *    **不用 `surface-2`**：它在浅色比 `bg` 深、深色比 `bg` 浅，同一套类名
 *    一张下沉一张浮起，表达不了「当前」。
 */
export function MatchBar({ game, mode, humanColor, difficulty, aiThinking, revealing, trailing }: MatchBarProps) {
  const status = describeStatus({ game, mode, humanColor, aiThinking, revealing })
  // 行动方也用 `status.player`，不自己重推一遍手番——那句「一个判断都不复制」才是真的
  const playing = game.status === 'playing'

  return (
    <section
      aria-label="对局状态"
      /*
       * **一行放不下就换行，不叠压。**
       *
       * 这里试过三种排法，前两种都在极端情形下出问题（都是量出来的）：
       *
       * 1. `grid-cols-[1fr_auto_1fr]`（最初）：两侧各分固定一半，390 下右侧
       *    同时装「AI · 初级」与「12 手」装不下，被 `truncate` 切成「A」「初…」；
       * 2. `grid-cols-[auto_minmax(0,1fr)_auto]`：两侧按内容占宽之后正常了，
       *    但**文字放大到 200% 时药丸压在两侧上面**——它是全条唯一不能缩的
       *    （`whitespace-nowrap`），实测 390 下药丸 85.5~304.5 压在左侧（止于 149.2）
       *    之上，文字叠文字；
       * 3. `grid-cols-[minmax(0,auto)_minmax(min-content,1fr)_minmax(0,auto)]`：
       *    以为下界给 0 两侧就会让位，实测**没用**——轨道合计 408px 撑破了 366px 的条。
       *
       * 换成能换行的 flex：放得下时就是一行（与 grid 版观感一致），
       * 放不下时整块折到下一行——**给位而不是叠压**。工具栏（`ControlBar`）
       * 用的是同一个办法。
       *
       * 这条为什么需要专门的断言：`clipped` 要求元素自身 `overflow-x:hidden`、
       * `overflowing` 只看视口，**两种叠压它们都看不见**；
       * 而 200% 缩放那条 e2e 原先只走教学/残局/复盘，从不进对战页。
       * 现在 `e2e/layout.spec.ts` 里有两条直接量几何的（100% 与 200%）。
       *
       * 横向间隙是 4px（原先 12px）：右端多了 28px 的「?」（第七轮 F8），360 宽、三位数手数时一行刚好放得下，
       * 间隙再宽就折成两行、状态条从 30px 变 62px。放得下时两端对齐会把富余的宽度分给间隙，所以宽屏的样子不变。
       * 量法见 `e2e/refresh7-layout.spec.ts`。
       */
      // 浮层以整条为定位基准：「?」折到下一行时未必还在右端。
      className="relative flex flex-wrap items-center justify-between gap-x-1 gap-y-1"
    >
      <Side player={BLACK} mode={mode} humanColor={humanColor} difficulty={difficulty}
        active={playing && status.player === BLACK} />

      <StatusPill status={status} busy={aiThinking} className="justify-self-center" />

      <div className="flex min-w-0 items-center justify-end gap-2">
        <Side player={WHITE} mode={mode} humanColor={humanColor} difficulty={difficulty}
          active={playing && status.player === WHITE} />
        <span
          data-testid="match-moves"
          className="shrink-0 text-xs tabular-nums text-faint"
        >
          {game.moves.length} 手
        </span>
        {trailing}
      </div>
    </section>
  )
}

interface SideProps {
  readonly player: Player
  readonly mode: GameMode
  readonly humanColor: Player
  readonly difficulty: Difficulty
  readonly active: boolean
}

function Side({ player, mode, humanColor, difficulty, active }: SideProps) {
  const name = playerName(player, mode, humanColor)
  const detail = mode === 'pve' && player !== humanColor ? DIFFICULTY_LABELS[difficulty] : null

  return (
    <div
      data-testid={`match-side-${player}`}
      data-active={active || undefined}
      className={cx(
        // `w-fit`：下划线只跟着这一侧的**内容**走，不铺满整格——
        // 状态条两侧的轨道宽度由内容决定（`auto`），块级元素默认会把整格撑满，
        // 于是「你 · 黑」下面拖出一条 300px 的线，看着像进度条。
        // 高 = 罐 20 + `py-0.5` 4 + 细线 2 = 26，不超过药丸的 30：状态条不因这一侧变高。
        // 非行动方的细线是透明的、不是没有：轮换时两侧占位一样，状态条不抖。
        'flex w-fit min-w-0 items-center gap-2 border-b-2 py-0.5',
        active ? 'border-accent text-accent' : 'border-transparent text-muted',
      )}
    >
      <StoneJar player={player} />
      <span className="truncate text-xs font-medium">
        {name}
        {mode === 'pve' && player === humanColor && (
          // 执黑还是执白必须说出来：棋罐是 aria-hidden 的装饰，光靠它读屏软件读不到
          <span className="font-normal"> · {player === BLACK ? '黑' : '白'}</span>
        )}
      </span>
      {detail !== null && (
        /*
         * 行动方那一侧的难度字跟着名字变强调色（继承 `text-accent`），不用 `text-faint`：
         * 强调色压在页面底上过 4.5:1，faint 是非行动方的次要色。不变量由
         * `yarn ui:probe` 的 `contrastViolations` 守着。
         */
        <span className={cx('truncate text-xs', !active && 'text-faint')}>{detail}</span>
      )}
    </div>
  )
}
