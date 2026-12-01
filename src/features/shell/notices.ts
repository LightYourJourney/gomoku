import { useState } from 'react'
import { useLearnStore } from '../../store/learnStore'

export const PREFS_FAILED_TEXT = '设置没能保存到浏览器（存储已满或被禁用），本次照常生效，刷新后会恢复原样。'

/**
 * 学习进度保存失败的提示此刻该不该显示。
 *
 * 失败之后的那次写（点「重试」或下一次进度变更）进行中，状态是 `saving`：提示要留着，
 * 写成功（`idle`）才收。按状态直接卸载的话，点「重试」的那一刻焦点掉到 body，
 * 再失败时 alert 重新插入、同一句再念一遍（2026-12-01 审查）。
 */
export function useProgressFailedNotice(): boolean {
  const persistState = useLearnStore((state) => state.persistState)
  const [shown, setShown] = useState(persistState === 'failed')
  if (persistState === 'failed' && !shown) setShown(true)
  if (persistState === 'idle' && shown) setShown(false)
  return shown
}
