import { BLACK } from '../../core/types'
import type { GameRecord } from '../../persist/gameRecords'
import { formatLocalMinute } from '../../lib/time-format'

/** 结果一栏的人话：谁赢了 / 认输 / 和棋。 */
export function resultLabel(record: GameRecord): string {
  if (record.winner === null) return '和棋'
  const winnerName = record.winner === BLACK ? '黑' : '白'
  return record.resignedBy !== null ? `${winnerName}方胜（对手认输）` : `${winnerName}方胜`
}

/** 这局下完的时间。阶段 D 之前的棋谱没有时间，如实说，不编造。 */
export function timeLabel(record: GameRecord): string {
  return (record.createdAt === null ? null : formatLocalMinute(record.createdAt)) ?? '时间未知'
}
