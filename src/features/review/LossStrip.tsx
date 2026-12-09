import type { MoveVerdict } from '../../analysis/analyze'
import { cx } from '../../lib/cx'
import { lossLevel, type LossLevel } from './lossLevel'

const LEVEL_HEIGHT: Record<LossLevel, string> = { 1: 'h-1', 2: 'h-2', 3: 'h-3' }

/** 卡片上的档位标记：三格里亮几格。与分布条的刻度高矮是同一件事的两种画法。 */
export function LossPips({ level }: { readonly level: LossLevel }) {
  return (
    <span aria-hidden="true" data-testid="loss-pips" data-level={level} className="inline-flex items-end gap-px">
      {([1, 2, 3] as const).map((step) => (
        <span
          key={step}
          className={cx('w-1 rounded-sm', LEVEL_HEIGHT[step], step <= level ? 'bg-danger' : 'bg-border-strong')}
        />
      ))}
    </span>
  )
}

export interface LossStripProps {
  readonly verdicts: readonly MoveVerdict[]
  /** 这一局一共多少手。 */
  readonly total: number
  /** 回放游标（已看到第几手）。 */
  readonly cursor: number
}

/**
 * 亏损分布：一条横轴是整盘手数，哪几手亏了就在那儿立一根刻度，亏得多的高。
 *
 * 榜单只列亏损最大的三手；这条让人一眼看出亏损是集中在开局、中盘还是收官，
 * 以及现在看到的这一手（轴下面那个小三角）在什么位置。纯图示——每一档的说法在榜单与
 * 「当前第 N 手」那行里，读屏跳过它。
 */
export function LossStrip({ verdicts, total, cursor }: LossStripProps) {
  if (total === 0) return null
  // 第 n 手落在轴上的位置：把轴分成 total 份，取这一份的正中
  const at = (move: number): string => `${Number((((move - 0.5) / total) * 100).toFixed(3))}%`
  const ticks = verdicts.flatMap((verdict) => {
    const level = lossLevel(verdict)
    return level === null ? [] : [{ move: verdict.moveIndex + 1, level }]
  })

  return (
    <div aria-hidden="true" data-testid="loss-strip" className="pt-1">
      <div className="relative h-3 border-b border-border-strong">
        {ticks.map((tick) => (
          <span
            key={tick.move}
            data-testid="loss-tick"
            data-move={tick.move}
            data-level={tick.level}
            className={cx('absolute bottom-0 w-0.5 -translate-x-1/2 rounded-t-sm bg-danger', LEVEL_HEIGHT[tick.level])}
            style={{ left: at(tick.move) }}
          />
        ))}
      </div>
      <div className="relative h-2">
        {cursor > 0 && (
          <span
            data-testid="loss-cursor"
            className="absolute top-0.5 h-0 w-0 -translate-x-1/2 border-x-4 border-b-[5px] border-x-transparent border-b-accent"
            style={{ left: at(cursor) }}
          />
        )}
      </div>
    </div>
  )
}
