import { verdictLabel, type MoveVerdict } from '../../analysis/analyze'

export type LossLevel = 1 | 2 | 3

/**
 * 一手的亏损属于哪一档。**不另立阈值**：档位就是 `verdictLabel` 已经在用的那三句话
 *（分差很小 / 分差约 N 子 / 分差极大），这里只把措辞折成 1–3，好画成高矮不同的刻度。
 * 没有亏损、没算出分差的手不属于任何一档。
 */
export function lossLevel(verdict: MoveVerdict): LossLevel | null {
  const label = verdictLabel(verdict)
  if (label.startsWith('分差极大')) return 3
  if (label.startsWith('分差约')) return 2
  if (label.startsWith('分差很小')) return 1
  return null
}
